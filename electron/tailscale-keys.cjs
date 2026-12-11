const fs = require("node:fs");

// A Tailscale OAuth client the user creates once in the admin console (scope: auth keys, one tag). With it this
// computer makes a one-time auth key for each phone it adds, so adding a phone never opens a browser. The secret
// is kept encrypted with the OS keychain (Electron safeStorage) in this computer's app data, never in a profile.
const API = "https://api.tailscale.com/api/v2";
const TAG = /^tag:[a-z0-9][a-z0-9-]{0,49}$/;

class TailscaleKeys {
  constructor({ file, safeStorage, fetchImpl = fetch }) {
    this.file = file;
    this.safeStorage = safeStorage;
    this.fetch = fetchImpl;
  }
  read() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return { clientId: saved.clientId, tag: saved.tag, secret: this.safeStorage.decryptString(Buffer.from(saved.secret, "base64")) };
    } catch {
      return null;
    }
  }
  status() {
    const saved = this.read();
    return saved ? { configured: true, clientId: saved.clientId, tag: saved.tag } : { configured: false };
  }
  // Checked against Tailscale by making a token before it is kept.
  async save({ clientId, secret, tag = "tag:arkelab-phone" }) {
    clientId = String(clientId || "").trim();
    secret = String(secret || "").trim();
    tag = String(tag || "").trim();
    if (!clientId || !secret) throw Error("OAuth client ID and secret key are required");
    if (!TAG.test(tag)) throw Error("The tag must be in the form tag:arkelab-phone");
    if (!this.safeStorage.isEncryptionAvailable()) throw Error("A secure key store is not available on this computer");
    await this.token({ clientId, secret });
    fs.writeFileSync(this.file, JSON.stringify({ clientId, tag, secret: this.safeStorage.encryptString(secret).toString("base64") }), { mode: 0o600 });
    return this.status();
  }
  clear() {
    fs.rmSync(this.file, { force: true });
    return this.status();
  }
  async token({ clientId, secret }) {
    const response = await this.fetch(API + "/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "client_credentials" }).toString(),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) throw Error("The Tailscale OAuth key was not accepted (" + (data.message || data.error || "HTTP " + response.status) + ")");
    return data.access_token;
  }
  // A single-use, pre-approved key for one phone, valid for ten minutes.
  async phoneKey() {
    const saved = this.read();
    if (!saved) throw Error("Tailscale key not set");
    const response = await this.fetch(API + "/tailnet/-/keys", {
      method: "POST",
      headers: { Authorization: "Bearer " + (await this.token(saved)), "Content-Type": "application/json" },
      body: JSON.stringify({ capabilities: { devices: { create: { reusable: false, ephemeral: false, preauthorized: true, tags: [saved.tag] } } }, expirySeconds: 600, description: "ArkeLab phone" }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.key !== "string") throw Error("Could not create the Tailscale key for the phone (" + (data.message || "HTTP " + response.status) + "). The OAuth client must have Auth Keys write permission and the " + saved.tag + " tag.");
    return data.key;
  }
}

module.exports = { TailscaleKeys };
