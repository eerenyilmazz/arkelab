import { requireOptionalNativeModule } from "expo-modules-core";

// The app's own Tailscale node (TailscaleKit). Missing on web and on builds made without the framework.
const native = requireOptionalNativeModule("ArkelabTailnet");

export const tailnetAvailable = !!native;

// { state: "NoIdentity" | "Stopped" | "Starting" | "NeedsLogin" | "Running" | ..., dnsName?, error? }
// authKey: the one-time key from the pairing code; the node signs in with it and replaces any earlier one.
export const startTailnet = (hostName, authKey = null) => native.start(hostName, authKey);
// The node from the pairing QR code (signed in by the desktop); replaces any earlier one.
export const importTailnetIdentity = (packed) => native.importIdentity(packed);
export const tailnetStatus = () => native.status();
export const logoutTailnet = () => native.logout();

// fetch() for tailnet addresses: the request goes through the embedded node, not the phone's network.
export async function tailnetFetch(url, options = {}) {
  const response = await native.request(url, options.method || "GET", options.body || "", options.timeout || 20);
  return { ok: response.status >= 200 && response.status < 300, status: response.status, json: async () => JSON.parse(response.body) };
}
