// Wire protocol of ArkeLab Desktop's mobile endpoint, kept free of React Native so it can be tested with Node.
export const PROVIDERS = ["shell", "codex", "claude", "gemini", "opencode"];
export const AGENTS = ["claude", "codex", "gemini", "opencode"];
const NAMES = { shell: "Terminal", claude: "Claude", codex: "Codex", gemini: "Gemini", opencode: "OpenCode" };
export const agentName = (value) => NAMES[value] || value || "Agent";
export const providerLabel = (value) => (value === "shell" ? "terminal" : value);
// A shell running an agent CLI is shown as that CLI.
export const sessionLabel = (session) => (session.provider === "shell" ? (session.cli ? session.cli + " · terminal" : "terminal") : session.provider);

// Plain HTTP only inside the tailnet; a Funnel address (the desktop published by its own Tailscale) is HTTPS.
const tailscaleHost = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d{1,5})?\/v1$|^http:\/\/(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|\[fd7a:115c:a1e0:[0-9a-f:]+\]|[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net)(:\d{1,5})?\/v1$/i;

// The QR code carries a one-time pairing; anything that does not point at a Tailscale address is refused.
export function parsePairing(raw) {
  let value;
  try {
    value = JSON.parse(String(raw).trim());
  } catch {
    throw Error("Could not read pairing data");
  }
  for (const key of ["endpoint", "profileId", "pairingId", "pairingSecret"])
    if (typeof value?.[key] !== "string" || !value[key]) throw Error("Pairing data is incomplete");
  if (!tailscaleHost.test(value.endpoint)) throw Error("The pairing address is not a Tailscale address");
  if (value.expiresAt && Date.parse(value.expiresAt) < Date.now()) throw Error("The QR code has expired; create a new one on the desktop");
  return value;
}

export class MobileError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
  // 403 means the device token or profile is no longer accepted; the phone must pair again.
  get revoked() {
    return this.status === 403;
  }
}

async function post(url, body, fetchImpl, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  try {
    response = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
  } catch {
    throw new MobileError("Cannot reach the desktop. The computer must be on and the connection open in ArkeLab under Connections → Mobile.", 0);
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await response.json();
  } catch {}
  if (!response.ok) throw new MobileError(data?.error || "Request rejected", response.status);
  return data?.result;
}

export function pair(pairing, fetchImpl = fetch, timeout = 15000) {
  return post(`${pairing.endpoint}/pair`, { profileId: pairing.profileId, pairingId: pairing.pairingId, pairingSecret: pairing.pairingSecret, deviceName: pairing.name || "ArkeLab Mobile" }, fetchImpl, timeout).then((result) => ({
    endpoint: pairing.endpoint,
    profileId: pairing.profileId,
    device: result.device,
    token: result.token,
  }));
}

export function request(connection, action, args = {}, fetchImpl = fetch, timeout = 15000) {
  return post(`${connection.endpoint}/request`, { profileId: connection.profileId, deviceId: connection.device.id, token: connection.token, action, args }, fetchImpl, timeout);
}

// A project whose newest conversation moved on, ends with the agent's message and has no agent still working.
export function newReplies(chats, seen) {
  const next = { ...seen }, replies = [];
  for (const chat of chats || []) {
    if (!chat.at) continue;
    const known = seen[chat.projectId];
    if (chat.working) continue;
    next[chat.projectId] = chat.at;
    if (known && chat.at > known && chat.preview && !chat.preview.startsWith("You: ")) replies.push(chat);
  }
  return { next, replies };
}
