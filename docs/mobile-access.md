# Mobile access

Chat with your projects' agents from your phone:

- Each project is a chat. You write to the agent; the steps it takes while working ("Run the tests", "Edited: App.js") show as short lines, and the message it writes when done shows as a bubble.
- If no agent is open, your first message starts an agent in the project (Claude, Codex, Gemini, OpenCode).
- If the agent asks for permission ("Do you want to proceed?"), the options come as buttons.
- Open terminals, see the screens of open terminals and close them.
- Answer programmatic agent approvals while seeing the command to approve.
- See the computer's screen in landscape and control it by touch/keyboard (permission is granted separately per phone).

There is no separate server. The phone connects directly to ArkeLab on the computer over Tailscale's encrypted network. Tailscale is **embedded in both apps**: no Tailscale app is installed on the computer or the iPhone and no VPN permission is requested. The computer must be on and ArkeLab running.

Architecture decision: [architecture.md → ADR-005](architecture.md#adr-005--mobile-control-profile-bound-pairing). Phone app source: [`apps/mobile`](../apps/mobile/README.md).

## Setup (once)

### 1. Tailscale account

The only thing you need is a Tailscale account (free; open it with Google, Microsoft or GitHub). Sign-in happens only on the computer; Tailscale is not installed on the phone and there is no sign-in on the phone:

- **Computer:** Connections → Mobile → **Open**. If the Tailscale app is installed and connected on the computer, ArkeLab uses it: it publishes the mobile endpoint with **Tailscale Funnel** at `https://<computer>.ts.net:8443`. No Tailscale on the phone, no extra sign-in on the phone or computer; the phone only scans a QR code and connects on mobile data too. If Funnel is off in the tailnet, the Mobile tab shows a *Turn on Funnel* button once (Tailscale's approval page, first time only). The address is reachable from the internet; only the paired phone's key gets in, and publishing stops when the connection is closed (or ArkeLab quits). If Tailscale is installed but not connected, connect in the app first. If it is not installed, ArkeLab sets up its own network connection; in that case the phone also joins with the embedded network.
- **iPhone:** When you press *Add phone*, ArkeLab creates a separate record for the phone in the network. The Tailscale approval page opens in the computer's browser (one click if you are already signed in to Tailscale in the browser: *Connect*). After approval the QR code that appears also carries this record; when the phone scans it, it joins the network and pairs. The phone shows up in the network as something like `arkelab-phone-1`. If the code is not used within 5 minutes, the record is removed from the network automatically.
- Because the QR code carries the phone's network record, show it only on your own screen and briefly; don't share a screenshot.

**MagicDNS** must be on in the Tailscale admin console (on by default in new networks): the phone connects to the computer as `arkelab-<computer-name>.tailXXXX.ts.net`. The Android build has no embedded network yet; install the Tailscale app on the phone there.

The computer-side network component is built automatically when ArkeLab updates (macOS and Windows). It is always built with Go's latest stable release, so Go's security fixes arrive with the next update. If Go is missing on the computer, that release is downloaded from go.dev (~70 MB, verified with SHA-256, kept under `~/.arkelab/tools`, the old one deleted); nothing else needs installing. After the build, Go's official vulnerability scanner (govulncheck) looks for known vulnerabilities in the code the component actually calls (including the Tailscale library); if it finds one, the component is not packaged and the Mobile tab shows why: phone access stays off until a fix is released and ArkeLab is updated again. In a development copy running from source: `npm run tailnet:build` (`npm run pack` does this itself).

### 2. Phone app

Install and build steps are in [`apps/mobile/README.md`](../apps/mobile/README.md). In short:

| Target | Needs | Command (in `apps/mobile`) |
|---|---|---|
| iPhone | macOS + Xcode + Go, phone connected over USB and unlocked, iOS 18.1+ | `npm install`, `./scripts/build-tailscalekit.sh` (embedded Tailscale, once), then `npx expo run:ios --configuration Release --device "<phone name>"` |
| Android | Android Studio + SDK (macOS, Windows or Linux) | `npm install` then `npx expo run:android --variant release` |

An iPhone build cannot be made from Windows (Apple requires Xcode). On Windows you can build Android or build the iPhone app on a Mac; the desktop side works fully on Windows.

## Pairing

1. ArkeLab → **Connections** → **Mobile** tab → **Open** (Tailscale sign-in the first time).
2. **Add phone**. Press **Connect** on the Tailscale page that opens in the computer's browser; a large QR code appears. The code is valid for 5 minutes and single use; it is not written to disk.
3. On the phone, ArkeLab → **Scan the QR code**, fit the code in the frame. The paired phone shows up in the list and the QR closes by itself.
4. The first time an agent starts in a project, the CLI may ask whether to trust the folder; the question arrives in the chat as numbered buttons and your first message is sent once it is answered.

The paired phone's access key is kept only in the phone's secure store (iOS Keychain / Android Keystore). Only the key's digest is kept in the profile. In Connections → Mobile, the 🗑 next to a phone removes its access immediately.

## Use

- **Projects:** On the home page each project is a row: last message, time and open session count (blue: an agent is working now). The search at the bottom filters projects; the `>_` at the bottom left lists all open sessions.
- **Project page:** Inside a project you see *Running agents*, *Terminals* and *Previous conversations*. A task written in the box at the bottom starts a new agent in the project; choose Claude, Codex, Gemini or OpenCode with **+**. The `>_` at the top right opens a new terminal. Long-press an agent row to close it; the ✕ on a terminal row closes the terminal.
- **Chat:** Your message goes to that agent. Writing to a previous conversation reopens it where it left off (Claude `--resume`, Codex `resume`). The agent's steps flow as single lines while it works; tapping a line expands all the steps in between. When done, its message arrives as a bubble.
- **Permission questions:** While the agent CLI waits on a numbered choice screen, the question and options appear as buttons below the chat.
- **Terminal screen:** The `>_` at the top right of the chat opens the agent's terminal screen; a terminal row opens the shell's screen. A command written in the box at the bottom runs. **•••** → *Interrupt the running job* (Ctrl+C) or *close*.
- **What is shown:** The chat is read from Claude's and Codex's own session records (`~/.claude/projects`, `~/.codex/sessions`): your messages, what the agent wrote and one line per step. Command output, file contents, thinking text and sub-agent conversations are not sent to the phone. Gemini and OpenCode keep no records, so the terminal screen is used for them.
- **Waiting for approval:** Programmatic agents' command approvals, with the command text.
- **The computer's screen:** The monitor icon at the top right of the home page. The phone turns to landscape and shows the computer's main screen. Tap clicks, long-press right-clicks, drag drags; scroll with two fingers, pinch to zoom (while zoomed, two fingers pan the picture, **1×** goes back). **⌨** opens the keyboard, **⌘** sends shortcuts like copy/paste/undo (with Ctrl on Windows).
  - First turn on **Screen** next to that phone in Connections → Mobile on the desktop. While it is off, the phone says why.
  - macOS asks once for **Screen & System Audio Recording** and **Accessibility** permission (System Settings → Privacy & Security). Restart ArkeLab after granting Screen Recording.
  - While a phone uses the screen, a "… is controlling this screen" bar stays at the top of the computer; **Cut** ends the session and turns off that phone's screen permission.

A connection left on starts by itself when ArkeLab reopens; closed with **Close**, it stays closed. It closes when the profile changes, and restarts in the new profile if it was left on there. The phone's pairing is kept; no new QR is needed.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Card: "The ArkeLab network component is missing in this installation" | Go could not be downloaded or the build did not run during the update: check your internet connection and update ArkeLab again. In a copy running from source: `npm run tailnet:build`. |
| Card: "Waiting for network sign-in" | Sign in to your Tailscale account with **Sign in in the browser**. |
| Card: "MagicDNS is off in the Tailscale network" | Tailscale admin console → DNS → turn on MagicDNS. |
| Phone: "Cannot reach the desktop" | Is ArkeLab open on the computer and the Mobile connection on? |
| Phone: "Pair again" | The phone's network record expired or was deleted from the admin console. Scan a new QR from *Add phone* on the computer. To avoid expiry, choose *Disable key expiry* for the device in the Tailscale admin console. |
| Screen: "Screen Recording permission is off" / "Accessibility permission is off" | Turn ArkeLab on in System Settings → Privacy & Security; restart ArkeLab after Screen Recording. |
| Screen: "This phone's screen permission is off" | On the desktop, Connections → Mobile → **Screen** next to the phone. |
| Windows: the phone can't reach it | The network component (`arkelab-net.exe`) may ask for Windows Firewall permission on first start; allow it. If you missed the prompt, add it under *Windows Security → Firewall → Allow an app*. |
| Phone: "This phone's access was removed…" | Access was removed on the card or the profile changed on the desktop. **Pair again**. |
| Pairing: "The pairing address is not a Tailscale address" | The QR carries a non-Tailscale address. Update the desktop and create a new QR. |
| The app closes right after opening on iPhone | The scene lifecycle is required on iOS 27. `apps/mobile/plugins/with-scene-lifecycle.js` provides it; regenerate the `ios/` folder with `npx expo prebuild --platform ios --clean`. |

## Security summary

- **Listen address:** The mobile endpoint only listens on `127.0.0.1`. Only ArkeLab's own Tailscale node (`native/tailnet`, Tailscale's `tsnet` library) forwards requests from the network to it; nothing listens on the LAN. Network state is kept under `tailnet/` in the ArkeLab data folder.
- **Pairing:** With a single-use, 5-minute QR secret kept only in memory. The device key is stored in the profile only as a digest (hash).
- **Profile boundary:** Every request is verified against the active profile and the device's permissions: `read`, `start`, `interact`, `stop`, `respond`, `screen`.
- **Screen control:** The `screen` permission does not come with pairing; it is turned on per phone on the desktop. Mouse/keyboard events are validated one by one (position in the 0–1 range, allowed key names, at most 500 characters of text). While in use there is a visible warning bar and a **Cut** button on the desktop.
- **Error messages:** Unverified requests always get the same "rejected" reply; details are only shown to paired devices.
- **Protocol scope:** Profile switching, file access and Git publishing are not in the mobile protocol. Starting terminals and agents goes through the same code path as the desktop.
- **Chat content:** Read only for a paired device, with the `interact` permission and only for the active profile's projects. Command output and file contents are not sent; no extra record is kept on the desktop.
- **iOS HTTP permission:** Only granted for the `ts.net` domain; requests go through the Tailscale node inside the app (TailscaleKit).
