# ArkeLab Mobile

Setup, pairing, use and troubleshooting: [docs/mobile-access.md](../../docs/mobile-access.md).

An Expo-based iOS/Android client. It has no server of its own; it connects to ArkeLab Desktop over a Tailscale network. On iOS, Tailscale is embedded in the app (`modules/arkelab-tailnet`, Tailscale's TailscaleKit/libtailscale library); the Tailscale app is not needed.

```bash
npm install
npm start
```

There is no sign-in on the phone. On the desktop, under **Connections → Mobile**, press **Open**, then **Add phone**; the desktop creates the network record for the phone (one approval in the computer's browser), then shows a large QR code that also carries this record. Scan it in the app with **Scan the QR code**; the code is valid for 5 minutes and single use. Paired phones are listed on the same page and their access can be removed from there.

From the app you can start a new agent (Codex, Claude, Gemini, OpenCode), write to an open session, stop a session and answer programmatic agent approvals. The computer must be on and ArkeLab running; when the app restarts, the connection is reopened from the desktop. For Expo's physical-device development steps use the [official Expo guide](https://docs.expo.dev/get-started/start-developing/).

## iOS native development build

The `ios/` and `android/` folders are generated from `app.json` and are not added to Git. Replace the `appleTeamId` in `app.json` with your own Apple developer team.

The native development client is configured. For the embedded Tailscale, TailscaleKit is built once (needs Xcode and Go; it downloads Tailscale's libtailscale repository at a pinned commit and places it as `modules/arkelab-tailnet/ios/TailscaleKit.xcframework`, not added to Git). The app requires iOS 18.1 or later. Connect an unlocked iPhone over USB, trust the Mac on the device, then:

```bash
./scripts/build-tailscalekit.sh
npx expo prebuild --platform ios
npm run ios:device
```

On the first run Xcode may ask for an Apple account and signing team. After installing, on iOS 16 and later enable **Settings → Privacy & Security → Developer Mode**. After JavaScript changes `npm start` is enough; if native dependencies or `app.json` change, rebuild with `npm run ios:device`.

## Android

On a machine with Android Studio and the SDK installed (macOS, Windows or Linux), with the phone connected and USB debugging on:

```bash
npm install
npx expo run:android --variant release
```

The Android build has no embedded Tailscale yet; install the Tailscale app on the phone. The Android build only allows plain HTTP for the Tailscale tunnel (`expo-build-properties` → `usesCleartextTraffic`). An iPhone build cannot be made from Windows; iOS builds need macOS and Xcode.

## Icons

`assets/icon.png` and `assets/adaptive-icon.png` are generated from the desktop's `assets/app-icon.svg`. From the repository root, once per icon:

```bash
node_modules/.bin/electron apps/mobile/scripts/generate-icons.cjs icon.png
node_modules/.bin/electron apps/mobile/scripts/generate-icons.cjs adaptive-icon.png
```
