const http = require("node:http");

// The phone's HTTP endpoint. It listens on loopback only: phones reach it through ArkeLab's own tailnet
// node, which forwards to it, and the endpoint they pair with is that node's MagicDNS address.
class MobileTransport {
  constructor({ request, pair }) {
    this.request = request;
    this.pair = pair;
    this.server = null;
    this.endpoint = null;
  }
  status() {
    return { running: !!this.server && !!this.endpoint, endpoint: this.server ? this.endpoint : null };
  }
  get port() {
    return this.server?.address()?.port || null;
  }
  async listen() {
    if (this.server) return this.port;
    const server = http.createServer((req, res) => this.handle(req, res));
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.server = server;
    return this.port;
  }
  // endpoint: the address phones use, known once the tailnet node is signed in; null while it is not.
  publish(endpoint) {
    this.endpoint = endpoint || null;
  }
  async stop() {
    if (!this.server) return this.status();
    const server = this.server;
    this.server = null;
    this.endpoint = null;
    await new Promise((resolve) => server.close(resolve));
    return this.status();
  }
  async handle(req, res) {
    const reply = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(data));
    };
    if (req.method !== "POST" || !["/v1/request", "/v1/pair"].includes(req.url) || req.headers.origin) return reply(404, { error: "Not found" });
    let body = "";
    const limit = req.url === "/v1/request" ? 620000 : 65536;
    req.setEncoding("utf8");
    req.on("data", (part) => {
      if (res.writableEnded) return;
      body += part;
      if (Buffer.byteLength(body) > limit) {
        body = "";
        reply(413, { error: "File too large" });
      }
    });
    req.on("end", async () => {
      if (res.writableEnded) return;
      try {
        const payload = JSON.parse(body);
        if (payload.action !== "chat.send" && Buffer.byteLength(body) > 65536) return reply(413, { error: "Request too large" });
        const result = await (req.url === "/v1/pair" ? this.pair(payload) : this.request(payload));
        reply(200, { result });
      } catch (error) {
        // Authentication and request-shape errors deliberately have the same
        // response so this endpoint cannot be used to enumerate devices. Only
        // errors raised after a device authenticated carry their reason.
        if (error?.mobileVisible) reply(400, { error: String(error.message || "The operation could not complete").slice(0, 300) });
        else reply(403, { error: "Mobile request rejected" });
      }
    });
  }
}

module.exports = { MobileTransport };
