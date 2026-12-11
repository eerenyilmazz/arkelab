const nodeApi = {
  format: "arkelab-file-package",
  schema: 1,
  kind: "starter",
  id: "arke.node-http",
  version: "1.0.0",
  name: "Node HTTP starter",
  parameters: {
    name: { type: "string", default: "my-api", maxLength: 60, format: "slug" },
    message: { type: "string", default: "Merhaba ArkeLab", maxLength: 120 },
  },
  source: {
    description:
      "A dependency-free Node HTTP sample shipped with ArkeLab; only generates the reviewed files",
  },
  files: [
    {
      path: "package.json",
      content:
        '{\n  "name": {{name|json}},\n  "version": "1.0.0",\n  "private": true,\n  "scripts": { "start": "node server.cjs", "dev": "node server.cjs", "test": "node --test contract.test.cjs" }\n}\n',
    },
    {
      path: "server.cjs",
      content:
        'const http = require("node:http");\nconst message = {{message|json}};\nfunction createServer() { return http.createServer((req, res) => {\n  res.setHeader("Content-Type", "application/json; charset=utf-8");\n  if (req.method === "GET" && req.url === "/health") return res.end(JSON.stringify({ ok: true }));\n  if (req.method === "GET" && req.url === "/api/message") return res.end(JSON.stringify({ message }));\n  res.statusCode = 404; res.end(JSON.stringify({ error: "Not found" }));\n}); }\nif (require.main === module) createServer().listen(Number(process.env.PORT || 3000), "127.0.0.1", () => console.log("HTTP ready"));\nmodule.exports = { createServer };\n',
    },
    {
      path: "contract.test.cjs",
      content:
        'const { test } = require("node:test");\nconst assert = require("node:assert/strict");\nconst { createServer } = require("./server.cjs");\ntest("health and missing routes", async t => {\n const server = createServer(); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));\n t.after(() => new Promise(resolve => server.close(resolve)));\n const origin = "http://127.0.0.1:" + server.address().port;\n assert.deepEqual(await (await fetch(origin + "/health")).json(), { ok: true });\n assert.equal((await fetch(origin + "/missing")).status, 404);\n});\n',
    },
    {
      path: "README.md",
      content:
        "# {{name}}\n\nDependency-free Node HTTP starter. Needs Node 22+.\n\n- `npm test`: real local HTTP contract check\n- `npm start`: run only on 127.0.0.1\n- `PORT`: default 3000\n- `/health` and `/api/message`: GET endpoints\n\nNo authentication, database or production deployment included. ArkeLab does not run these commands while generating the files.\n",
    },
    {
      path: "arkelab.project.json",
      content:
        '{\n "schema": 1,\n "name": {{name|json}},\n "commands": { "start": { "type": "npm-script", "name": "start" }, "test": { "type": "npm-script", "name": "test" } },\n "taskSource": "local",\n "doneCriteria": "npm test and human review",\n "automation": { "autoStart": false, "continueOnQuota": false }\n}\n',
    },
  ],
};
const docs = {
  format: "arkelab-file-package",
  schema: 1,
  kind: "feature",
  id: "arke.project-note",
  version: "1.0.0",
  name: "Parameterized project note",
  parameters: {
    name: { type: "string", default: "design-notes", format: "slug" },
    title: { type: "string", default: "Project notes" },
  },
  files: [
    {
      path: "docs/{{name}}.md",
      content:
        "# {{title}}\n\n## Verified facts\n\nNo evidence added yet.\n\n## Decisions and uncertainties\n\nAdd the source, date and next check step.\n",
    },
  ],
  source: { description: "ArkeLab model-free document sample" },
};
module.exports = { "arke.node-http": nodeApi, "arke.project-note": docs };
