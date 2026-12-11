// Profile-scoped mobile-device authorization. This module deliberately has no
// listener: a transport (LAN, VPN or a native mobile relay) must opt in and
// authenticate each request through this policy first.
const { createHash, randomBytes, randomUUID, timingSafeEqual } = require("node:crypto");

const PAIRING_TTL_MS = 5 * 60 * 1000;
// screen: seeing and controlling this computer's screen; granted per phone from the desktop, never by pairing alone.
const DEVICE_CAPABILITIES = new Set(["read", "start", "interact", "stop", "respond", "screen", "github"]);

const digest = (value) => createHash("sha256").update(value).digest("hex");
const now = () => new Date().toISOString();

function state(services) {
  if (!services.data.mobileAccess)
    services.data.mobileAccess = { schema: 1, devices: [] };
  return services.data.mobileAccess;
}

function label(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 80)
    throw Error("Device name must be 1–80 characters");
  return value.trim();
}

function capabilities(values) {
  if (!Array.isArray(values) || !values.length || values.some((v) => !DEVICE_CAPABILITIES.has(v)))
    throw Error("Invalid mobile device permissions");
  return [...new Set(values)].sort();
}

class MobileAccess {
  constructor() {
    // Pairing secrets never enter profile state or disk. A desktop restart
    // invalidates an unfinished QR code by design.
    this.pending = new Map();
    this.used = new Set();
  }

  purge() {
    const cutoff = Date.now() - PAIRING_TTL_MS;
    for (const [id, value] of this.pending)
      if (value.createdAt < cutoff) this.pending.delete(id);
  }

  createPairing(services, profileId, values) {
    this.purge();
    const requested = capabilities(values.capabilities);
    if (requested.includes("github")) throw Error("GitHub permission is granted from the desktop after pairing");
    const pairing = {
      id: randomUUID(),
      secret: randomBytes(32).toString("base64url"),
      profileId,
      name: label(values.name),
      capabilities: requested,
      createdAt: Date.now(),
    };
    this.pending.set(pairing.id, pairing);
    return {
      pairingId: pairing.id,
      pairingSecret: pairing.secret,
      profileId,
      name: pairing.name,
      capabilities: pairing.capabilities,
      expiresAt: new Date(pairing.createdAt + PAIRING_TTL_MS).toISOString(),
    };
  }

  completePairing(services, profileId, pairingId, pairingSecret, deviceName) {
    this.purge();
    const pending = this.pending.get(pairingId);
    if (!pending || pending.profileId !== profileId) throw Error("Pairing request not found or expired");
    if (typeof pairingSecret !== "string" || pairingSecret.length < 32 || !timingSafeEqual(Buffer.from(digest(pairingSecret)), Buffer.from(digest(pending.secret))))
      throw Error("Pairing verification failed");
    this.pending.delete(pairingId);
    this.used.add(pairingId);
    const token = randomBytes(32).toString("base64url");
    const device = {
      id: randomUUID(),
      name: label(deviceName || pending.name),
      capabilities: pending.capabilities,
      tokenHash: digest(token),
      createdAt: now(),
      lastSeenAt: null,
    };
    state(services).devices.push(device);
    services.save();
    return { device: this.publicDevice(device), token };
  }

  authenticate(services, deviceId, token, requiredCapability) {
    if (!DEVICE_CAPABILITIES.has(requiredCapability)) throw Error("Invalid mobile operation permission");
    const device = state(services).devices.find((entry) => entry.id === deviceId);
    if (!device || typeof token !== "string" || token.length < 32) throw Error("No mobile device permission");
    if (!timingSafeEqual(Buffer.from(digest(token)), Buffer.from(device.tokenHash))) throw Error("No mobile device permission");
    if (!device.capabilities.includes(requiredCapability)) throw Error("This mobile device has no operation permission");
    // The phone polls every few seconds; last-seen is written at most once a minute.
    if (!device.lastSeenAt || Date.now() - Date.parse(device.lastSeenAt) > 60000) {
      device.lastSeenAt = now();
      services.save();
    }
    return device;
  }

  list(services) {
    return state(services).devices.map((device) => this.publicDevice(device));
  }

  setScreen(services, id, allowed) {
    return this.setOptional(services, id, "screen", allowed);
  }

  setOptional(services, id, capability, allowed) {
    if (!["screen", "github"].includes(capability)) throw Error("Invalid mobile device permission");
    const device = state(services).devices.find((entry) => entry.id === id);
    if (!device) throw Error("Mobile device not found");
    device.capabilities = capabilities(allowed ? [...device.capabilities, capability] : device.capabilities.filter((c) => c !== capability));
    services.save();
    return this.list(services);
  }

  revoke(services, id) {
    const data = state(services);
    const index = data.devices.findIndex((device) => device.id === id);
    if (index < 0) throw Error("Mobile device not found");
    data.devices.splice(index, 1);
    services.save();
    return this.list(services);
  }

  publicDevice(device) {
    const { tokenHash, ...publicDevice } = device;
    return publicDevice;
  }
}

module.exports = { MobileAccess, PAIRING_TTL_MS, DEVICE_CAPABILITIES };
