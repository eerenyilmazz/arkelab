// @ts-check
// The built-in "arke.landing" template: its files per version and which project can be updated.

const TEMPLATE_ID = "arke.landing";
const FROM_VERSION = "1.0.0";
const TO_VERSION = "1.1.0";

/** @param {string} name @param {string} version @returns {Record<string, string>} */
function render(name, version) {
  if (
    typeof name !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,49}$/.test(name) ||
    !["1.0.0", "1.1.0"].includes(version)
  )
    throw Error("Template parameter or version not supported");
  const files = {
    "index.html": `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${name}</title><style>body{margin:0;background:#191918;color:#e9e6df;font:20px system-ui;display:grid;place-content:center;min-height:100vh}h1{font-size:64px;letter-spacing:-.04em}a{color:#d6a584}</style><main><p>A fresh start.</p><h1>${name}</h1><p>Made with ArkeLab. Bring your idea to life.</p></main></html>`,
    "README.md": `# ${name}\n\nOpen index.html in a browser. No model or dependencies required.\n`,
  };
  if (version === "1.1.0") {
    files["index.html"] = files["index.html"].replace(
      "<main>",
      '<main id="content" aria-label="Main content">',
    );
    files["README.md"] +=
      "\n## Accessibility\n\nThe main content region is named. Review the headings and links together with the content before publishing.\n";
  }
  return files;
}

/** @param {any} metadata the parsed arkelab.project.json */
function assertUpdatable(metadata) {
  if (metadata.schema !== 1 || metadata.template !== TEMPLATE_ID || metadata.version !== FROM_VERSION)
    throw Error("This update is for arke.landing 1.0.0 → 1.1.0; it is not applied to a current or different template");
}

module.exports = { render, assertUpdatable, TO_VERSION };
