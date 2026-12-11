import AVFoundation
import BackgroundTasks
import ExpoModulesCore
import Foundation
import PhotosUI
import Security
import UIKit
import UserNotifications

// Agent replies as local notifications. Apple push needs a paid team, so the phone asks the desktop itself:
// while the app is open (JS hands over each status), for about half a minute after it goes to the background,
// and whenever iOS wakes it for a background app refresh. Detection lives here only, so a reply is announced once.
enum Replies {
  static let task = "lab.arke.mobile.replies"
  private static let seenKey = "arkelab.replies.seen"
  private static let workingKey = "arkelab.replies.working"
  // Whether an agent was still writing at the last look; while one is, the app stays awake in the background.
  static var working: Bool { UserDefaults.standard.bool(forKey: workingKey) }
  private static let service = "lab.arke.mobile.replies"

  // The paired desktop, readable after the first unlock so a refresh while the phone is locked still works.
  static func saveConnection(_ json: String) {
    let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "connection"]
    SecItemDelete(query as CFDictionary)
    guard !json.isEmpty, let data = json.data(using: .utf8) else { return }
    var item = query
    item[kSecValueData as String] = data
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    SecItemAdd(item as CFDictionary, nil)
  }

  static func connection() -> [String: Any]? {
    let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "connection", kSecReturnData as String: true]
    var out: AnyObject?
    guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  // Same rule as protocol.js newReplies: a project's conversation moved on, ends with the agent's message and no
  // agent is still writing. The first look only learns where every project stands.
  @discardableResult
  static func announce(_ chats: [[String: Any]], open: String?) -> Int {
    let stored = UserDefaults.standard.dictionary(forKey: seenKey) as? [String: String]
    var seen = stored ?? [:]
    var replies: [[String: Any]] = []
    for chat in chats {
      guard let id = chat["projectId"] as? String, let at = chat["at"] as? String else { continue }
      if chat["working"] as? Bool == true { continue }
      let known = seen[id]
      seen[id] = at
      if let known, at > known, let preview = chat["preview"] as? String, !preview.isEmpty, !preview.hasPrefix("Sen: ") { replies.append(chat) }
    }
    UserDefaults.standard.set(seen, forKey: seenKey)
    // Still writing, or the person's message is the last one in a project with an agent open: a reply is coming.
    let waiting = chats.contains { chat in
      chat["working"] as? Bool == true || ((chat["preview"] as? String)?.hasPrefix("Sen: ") == true && !((chat["live"] as? [Any]) ?? []).isEmpty)
    }
    UserDefaults.standard.set(waiting, forKey: workingKey)
    guard stored != nil else { return 0 }
    let names = ["claude": "Claude", "codex": "Codex", "gemini": "Gemini", "opencode": "OpenCode"]
    for chat in replies where (chat["projectId"] as? String) != open {
      let content = UNMutableNotificationContent()
      let tool = chat["tool"] as? String ?? "claude"
      content.title = (names[tool] ?? tool) + " · " + (chat["name"] as? String ?? "")
      content.body = String((chat["preview"] as? String ?? "").prefix(180))
      content.sound = .default
      // expo-notifications reads a notification's data from "body".
      content.userInfo = ["body": ["projectId": chat["projectId"] ?? "", "name": chat["name"] ?? ""]]
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }
    return replies.count
  }

  // Asks the desktop for its status. Only a Funnel (HTTPS) address can be reached without the app's tailnet node.
  static func check(completion: @escaping (Bool) -> Void) {
    guard let connection = connection(), let endpoint = connection["endpoint"] as? String, endpoint.hasPrefix("https://"),
          let url = URL(string: endpoint + "/request"), let device = connection["device"] as? [String: Any] else { return completion(false) }
    var request = URLRequest(url: url, timeoutInterval: 15)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["profileId": connection["profileId"] ?? "", "deviceId": device["id"] ?? "", "token": connection["token"] ?? "", "action": "status.read", "args": [String: Any]()])
    URLSession.shared.dataTask(with: request) { data, response, _ in
      guard (response as? HTTPURLResponse)?.statusCode == 200, let data,
            let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
            let chats = (body["result"] as? [String: Any])?["chats"] as? [[String: Any]] else { return completion(false) }
      announce(chats, open: nil)
      completion(true)
    }.resume()
  }

  static func schedule() {
    let request = BGAppRefreshTaskRequest(identifier: task)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    try? BGTaskScheduler.shared.submit(request)
  }
}

// A silent, looping sound that keeps the app running in the background while an agent works, so its reply is
// noticed when it lands rather than at iOS's next background refresh. It mixes with other audio and stops
// as soon as nothing is being written. (A personal, self-signed build; an App Store build could not do this.)
enum KeepAwake {
  private static var player: AVAudioPlayer?

  static func start() {
    guard player == nil else { return }
    try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
    try? AVAudioSession.sharedInstance().setActive(true)
    guard let created = try? AVAudioPlayer(data: silence()) else { return }
    created.numberOfLoops = -1
    created.volume = 0
    created.play()
    player = created
  }

  static func stop() {
    guard let current = player else { return }
    current.stop()
    player = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
  }

  // One second of 8 kHz mono silence as a WAV file.
  private static func silence() -> Data {
    let samples = 8000, bytes = samples * 2
    var data = Data()
    func put<T>(_ value: T) { withUnsafeBytes(of: value) { data.append(contentsOf: $0) } }
    data.append(contentsOf: Array("RIFF".utf8)); put(UInt32(36 + bytes).littleEndian)
    data.append(contentsOf: Array("WAVEfmt ".utf8)); put(UInt32(16).littleEndian); put(UInt16(1).littleEndian); put(UInt16(1).littleEndian)
    put(UInt32(8000).littleEndian); put(UInt32(16000).littleEndian); put(UInt16(2).littleEndian); put(UInt16(16).littleEndian)
    data.append(contentsOf: Array("data".utf8)); put(UInt32(bytes).littleEndian)
    data.append(Data(count: bytes))
    return data
  }
}

public class ArkelabRepliesAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  private var background: UIBackgroundTaskIdentifier = .invalid
  private var timer: Timer?
  private var since = Date()
  private var idle = 0

  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Replies.task, using: nil) { task in
      Replies.schedule()
      task.expirationHandler = { task.setTaskCompleted(success: false) }
      Replies.check { ok in task.setTaskCompleted(success: ok) }
    }
    // The app runs on scenes, so leaving and coming back arrive as notifications, not app delegate calls.
    NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in self?.left(application) }
    NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in self?.stop(application) }
    return true
  }

  // Leaving the app: the desktop is asked every 8 seconds. With an agent writing, the app stays awake until it
  // has finished (at most 2 hours); otherwise iOS's short grace period ends the checks.
  private func left(_ application: UIApplication) {
    Replies.schedule()
    stop(application)
    since = Date()
    idle = 0
    background = application.beginBackgroundTask(withName: "ArkeLab replies") { [weak self] in if !Replies.working { self?.stop(application) } }
    if Replies.working { KeepAwake.start() }
    timer = Timer.scheduledTimer(withTimeInterval: 8, repeats: true) { [weak self] _ in self?.tick(application) }
    tick(application)
  }

  private func tick(_ application: UIApplication) {
    Replies.check { _ in
      DispatchQueue.main.async { [weak self] in
        guard let self, self.timer != nil else { return }
        if Replies.working { self.idle = 0; KeepAwake.start() } else { self.idle += 1 }
        // Nothing written for two checks in a row, or two hours gone: the app may sleep again.
        if self.idle >= 2 && Date().timeIntervalSince(self.since) > 20 || Date().timeIntervalSince(self.since) > 7200 { self.stop(application) }
      }
    }
  }

  private func stop(_ application: UIApplication) {
    timer?.invalidate()
    timer = nil
    KeepAwake.stop()
    if background != .invalid { application.endBackgroundTask(background) }
    background = .invalid
  }
}

private final class MobilePhotoPicker: NSObject, PHPickerViewControllerDelegate {
  private let promise: Promise
  init(_ promise: Promise) { self.promise = promise }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    guard let provider = results.first?.itemProvider else {
      promise.resolve(nil)
      return
    }
    provider.loadObject(ofClass: UIImage.self) { [promise] item, _ in
      guard let image = item as? UIImage, image.size.width > 0, image.size.height > 0 else {
        promise.reject("IMAGE_READ", "Could not open the image")
        return
      }
      let scale = min(1, 1200 / max(image.size.width, image.size.height))
      let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      let compressed = UIGraphicsImageRenderer(size: size, format: format).image { context in
        UIColor.white.setFill()
        context.fill(CGRect(origin: .zero, size: size))
        image.draw(in: CGRect(origin: .zero, size: size))
      }
      for quality in [0.78, 0.58, 0.38] {
        if let data = compressed.jpegData(compressionQuality: quality), data.count <= 400_000 {
          promise.resolve(data.base64EncodedString())
          return
        }
      }
      promise.reject("IMAGE_SIZE", "Choose a smaller image")
    }
  }
}

public class ArkelabRepliesModule: Module {
  private var photoPicker: MobilePhotoPicker?

  public func definition() -> ModuleDefinition {
    Name("ArkelabReplies")

    AsyncFunction("pickPhoto") { (promise: Promise) in
      guard let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("IMAGE_PICKER", "Could not open the photo picker")
        return
      }
      var config = PHPickerConfiguration()
      config.filter = .images
      config.selectionLimit = 1
      let delegate = MobilePhotoPicker(promise)
      self.photoPicker = delegate
      let picker = PHPickerViewController(configuration: config)
      picker.delegate = delegate
      presenter.present(picker, animated: true)
    }.runOnQueue(.main)

    AsyncFunction("configure") { (json: String) in
      Replies.saveConnection(json)
    }

    AsyncFunction("announce") { (json: String, open: String) -> Int in
      let chats = ((try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [[String: Any]]) ?? []
      return Replies.announce(chats, open: open.isEmpty ? nil : open)
    }
  }
}
