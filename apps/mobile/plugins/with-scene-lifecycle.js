// iOS 27 stops apps at launch unless they adopt the scene life cycle. Expo ships the scene
// delegate (ExpoAppSceneDelegate) but its prebuild template does not use it yet, so this plugin
// registers it in Info.plist and lets it, instead of the app delegate, open the window.

function adoptScenes(source) {
  let next = source.replace(
    /class AppDelegate: ExpoAppDelegate \{/,
    "class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {",
  );
  // The scene delegate creates the window and starts React Native into it.
  next = next.replace(
    // \r?\n: a Windows checkout may turn line endings into CRLF.
    /(\r?\n)#if os\(iOS\) \|\| os\(tvOS\)\r?\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\r?\n\s*factory\.startReactNative\([\s\S]*?\)\r?\n#endif\r?\n/,
    "$1",
  );
  if (!next.includes("ExpoReactNativeFactoryProvider") || next.includes("factory.startReactNative("))
    throw Error("with-scene-lifecycle: AppDelegate.swift has an unexpected shape; update the plugin");
  return next;
}

module.exports = function withSceneLifecycle(config) {
  // Loaded here so the AppDelegate rewrite can be tested without Expo installed.
  const { withAppDelegate, withInfoPlist } = require("expo/config-plugins");
  config = withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          { UISceneConfigurationName: "Default Configuration", UISceneDelegateClassName: "EXExpoAppSceneDelegate" },
        ],
      },
    };
    return mod;
  });
  return withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== "swift") throw Error("with-scene-lifecycle: only the Swift AppDelegate is supported");
    mod.modResults.contents = adoptScenes(mod.modResults.contents);
    return mod;
  });
};
module.exports.adoptScenes = adoptScenes;
