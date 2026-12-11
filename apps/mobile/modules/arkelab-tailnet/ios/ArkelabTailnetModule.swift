import ExpoModulesCore
import Compression
import Foundation
import TailscaleKit

// One userspace Tailscale node for the app. ArkeLab Desktop signs the node in and hands over its state in
// the pairing QR code, so the phone needs no login, no Tailscale app and no VPN profile.
actor TailnetNode {
  static let shared = TailnetNode()
  private var node: TailscaleNode?
  private var session: URLSession?
  private var failure: String?

  private var directory: URL {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("tailnet", isDirectory: true)
  }

  private var stateFile: URL { directory.appendingPathComponent("tailscaled.state") }

  // Replaces this phone's node with the one in the QR code (the desktop's raw-deflated state file).
  func importIdentity(_ packed: String) async throws {
    guard let data = Data(base64Encoded: packed), let state = inflate(data),
          (try? JSONSerialization.jsonObject(with: state)) is [String: Any] else { throw TailnetFailure.badIdentity }
    await logout()
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try state.write(to: stateFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  private func inflate(_ data: Data) -> Data? {
    var size = 64 * 1024
    while size <= 4 * 1024 * 1024 {
      var out = Data(count: size)
      let written = out.withUnsafeMutableBytes { target in
        data.withUnsafeBytes { source in
          compression_decode_buffer(target.bindMemory(to: UInt8.self).baseAddress!, size, source.bindMemory(to: UInt8.self).baseAddress!, data.count, nil, COMPRESSION_ZLIB)
        }
      }
      if written == 0 { return nil }
      if written < size { return out.prefix(written) }
      size *= 4
    }
    return nil
  }

  // authKey: the one-time key from the pairing code; the node signs itself in with it (no web login). Without
  // one, the node already on the phone is started; a fresh node would ask for a web login, so none is made.
  func start(hostName: String, authKey: String?) async throws {
    if let authKey, !authKey.isEmpty {
      await logout()
    } else {
      if node != nil { return }
      guard FileManager.default.fileExists(atPath: stateFile.path) else { return }
    }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let key = (authKey?.isEmpty == false) ? authKey : nil
    let config = Configuration(hostName: hostName, path: directory.path, authKey: key, controlURL: kDefaultControlURL, ephemeral: false)
    let created = try TailscaleNode(config: config, logger: FileLog(directory.appendingPathComponent("arkelab-tailnet.log")))
    node = created
    failure = nil
    // up() returns only after the login finishes; status() reports the login link meanwhile.
    Task { do { try await created.up() } catch { await self.failed(error) } }
  }

  private func failed(_ error: Error) { failure = String(describing: error) }

  func status() async -> [String: Any] {
    guard let node else { return ["state": FileManager.default.fileExists(atPath: stateFile.path) ? "Stopped" : "NoIdentity"] }
    guard let data = try? await node.statusJSON(),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return failure.map { ["state": "Error", "error": $0] } ?? ["state": "Starting"]
    }
    var out: [String: Any] = ["state": json["BackendState"] as? String ?? "Starting"]
    if let me = json["Self"] as? [String: Any], let name = me["DNSName"] as? String, !name.isEmpty {
      out["dnsName"] = name.hasSuffix(".") ? String(name.dropLast()) : name
    }
    if let failure { out["error"] = failure }
    return out
  }

  private func urlSession() async throws -> URLSession {
    if let session { return session }
    guard let node else { throw TailnetFailure.notStarted }
    let (config, _) = try await URLSessionConfiguration.tailscaleSession(node)
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    let created = URLSession(configuration: config)
    session = created
    return created
  }

  func request(url: String, method: String, body: String, timeout: Double) async throws -> [String: Any] {
    guard let target = URL(string: url) else { throw TailnetFailure.badURL }
    var request = URLRequest(url: target, timeoutInterval: timeout)
    request.httpMethod = method
    if !body.isEmpty {
      request.httpBody = body.data(using: .utf8)
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    do {
      return try await send(request)
    } catch {
      // iOS may take back the node's local proxy while the app is suspended; a new one is made once.
      session = nil
      return try await send(request)
    }
  }

  private func send(_ request: URLRequest) async throws -> [String: Any] {
    let (data, response) = try await urlSession().data(for: request)
    return ["status": (response as? HTTPURLResponse)?.statusCode ?? 0, "body": String(data: data, encoding: .utf8) ?? ""]
  }

  // Forgets the node; the phone joins again with a new QR code.
  func logout() async {
    if let node { try? await node.close() }
    node = nil
    session = nil
    failure = nil
    try? FileManager.default.removeItem(at: directory)
  }
}

// The node's own log, kept on the phone (last run only) so a failed join can be looked at afterwards.
final class FileLog: LogSink, @unchecked Sendable {
  let logFileHandle: Int32?
  init(_ url: URL) {
    let fd = open(url.path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
    logFileHandle = fd >= 0 ? fd : nil
  }
  func log(_ message: String) {
    guard let fd = logFileHandle, let data = (message + "\n").data(using: .utf8) else { return }
    _ = data.withUnsafeBytes { write(fd, $0.baseAddress, data.count) }
  }
}

enum TailnetFailure: Error {
  case notStarted
  case badURL
  case badIdentity
}

public class ArkelabTailnetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ArkelabTailnet")

    AsyncFunction("start") { (hostName: String, authKey: String?) async throws -> [String: Any] in
      try await TailnetNode.shared.start(hostName: hostName, authKey: authKey)
      return await TailnetNode.shared.status()
    }

    AsyncFunction("status") { () async -> [String: Any] in
      await TailnetNode.shared.status()
    }

    AsyncFunction("request") { (url: String, method: String, body: String, timeout: Double) async throws -> [String: Any] in
      try await TailnetNode.shared.request(url: url, method: method, body: body, timeout: timeout)
    }

    AsyncFunction("importIdentity") { (packed: String) async throws in
      try await TailnetNode.shared.importIdentity(packed)
    }

    AsyncFunction("logout") { () async in
      await TailnetNode.shared.logout()
    }
  }
}
