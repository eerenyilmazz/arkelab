// Builds native/tailnet (ArkeLab's own Tailscale node) into build/tailnet/<os>-<arch>, where the app finds it
// in a source checkout and electron-builder copies it from. Usage: [--target mac-arm64,win-x64] [--optional]
// The node is always built with Go's newest stable release, so its security fixes reach the next update: a
// Go on PATH fetches that toolchain itself (checked by Go's checksum database); without Go, the release is
// downloaded from go.dev into ~/.arkelab/tools and checked against its published SHA-256. Offline, the
// newest copy already there or the release pinned below is used. --optional (the installed-app updater):
// if all of that fails, the app is still packaged and only phone access is missing.
// After building, govulncheck looks for known vulnerabilities in the code the node actually calls (Go and
// Tailscale's libraries included). If it finds one, the node is left out and blocked.txt says why: phone
// access stays off until a fixed release is out, rather than shipping the hole.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Offline fallback only, from https://go.dev/dl/?mode=json for this release.
const GO = "go1.27.3";
const GO_ARCHIVES = {
  "darwin-arm64": ["go1.27.3.darwin-arm64.tar.gz", "dd3908cf20959d798c1e06ebe5b72213f0505ce01373b40ce3110975a6cd99c2"],
  "darwin-x64": ["go1.27.3.darwin-amd64.tar.gz", "b6f8e931e4ab497fcde6da8ae4499a58f9d258e55c8a80824a516eae5950a750"],
  "win32-x64": ["go1.27.3.windows-amd64.zip", "f26081f438319757f8a1b46d7d0b2c5ec7583d4038e485e0aa725cfde7885fff"],
  "win32-arm64": ["go1.27.3.windows-arm64.zip", "c507872ff21f8a7cd3c1c217b059c6f7271a4a9d8e692810ef9dd3e1f601197c"],
};

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const here = (process.platform === "darwin" ? "mac" : process.platform === "win32" ? "win" : process.platform) + "-" + process.arch;
const flag = process.argv.indexOf("--target");
const targets = flag > 0 ? process.argv[flag + 1].split(",") : [here];
const goos = { mac: "darwin", win: "windows", linux: "linux" };
const goarch = { arm64: "arm64", x64: "amd64" };

const works = (file) => { try { execFileSync(file, ["version"], { stdio: "ignore" }); return true; } catch { return false; } };

const platform = { darwin: "darwin", win32: "windows" }[process.platform], cpu = { arm64: "arm64", x64: "amd64" }[process.arch];
const tools = path.join(os.homedir(), ".arkelab", "tools");

// Go's newest stable release and its archive for this computer, from go.dev; null when offline.
async function latestGo() {
  try {
    const response = await fetch("https://go.dev/dl/?mode=json", { signal: AbortSignal.timeout(15000) });
    const release = (await response.json()).find((entry) => entry.stable);
    const file = release?.files.find((f) => f.kind === "archive" && f.os === platform && f.arch === cpu);
    if (/^go\d+\.\d+(\.\d+)?$/.test(release?.version || "")) return { version: release.version, archive: file && [file.filename, file.sha256] };
  } catch {}
  return null;
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.slice(2).split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

async function download(version, [name, sha256]) {
  const home = path.join(tools, version);
  const bin = path.join(home, "go", "bin", process.platform === "win32" ? "go.exe" : "go");
  if (works(bin)) return bin;
  console.log("tailnet: Go " + version + " downloading (~70 MB)…");
  const response = await fetch("https://dl.google.com/go/" + name);
  if (!response.ok) throw Error("Could not download Go: HTTP " + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(data).digest("hex") !== sha256) throw Error("Could not verify the downloaded Go (SHA-256 differs)");
  const work = home + ".part";
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const file = path.join(work, name);
  fs.writeFileSync(file, data);
  try {
    if (name.endsWith(".zip")) {
      // Windows' tar (bsdtar) stops at an entry of Go's .zip ("empty or unreadable filename"), so .NET's
      // ZipFile extracts it. The paths reach PowerShell as environment variables, never inside the command.
      const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
        "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:ARKELAB_GO_ZIP, $env:ARKELAB_GO_DIR)"],
      { env: { ...process.env, ARKELAB_GO_ZIP: file, ARKELAB_GO_DIR: work }, stdio: "inherit" });
    } else {
      execFileSync("tar", ["-xf", file, "-C", work], { stdio: "inherit" });
    }
  } catch (error) {
    fs.rmSync(work, { recursive: true, force: true });
    throw Error("Could not extract the downloaded Go: " + error.message);
  }
  fs.rmSync(file);
  fs.rmSync(home, { recursive: true, force: true });
  fs.renameSync(work, home);
  if (!works(bin)) throw Error("The downloaded Go did not run");
  // Older copies are removed once the new one works.
  for (const entry of fs.readdirSync(tools)) if (/^go\d/.test(entry) && entry !== version) fs.rmSync(path.join(tools, entry), { recursive: true, force: true });
  return bin;
}

// { bin, env }: the Go to build with, set to the newest stable release whenever go.dev can be reached.
async function findGo() {
  const latest = await latestGo();
  if (works("go")) return { bin: "go", env: latest ? { GOTOOLCHAIN: latest.version } : {} };
  if (latest?.archive) return { bin: await download(latest.version, latest.archive), env: { GOTOOLCHAIN: "local" } };
  // Offline: the newest copy already downloaded, else the pinned release.
  let cached = [];
  try { cached = fs.readdirSync(tools).filter((entry) => /^go\d+\.\d+(\.\d+)?$/.test(entry)).sort((a, b) => (newer(a, b) ? -1 : 1)); } catch {}
  for (const version of cached) {
    const bin = path.join(tools, version, "go", "bin", process.platform === "win32" ? "go.exe" : "go");
    if (works(bin)) return { bin, env: { GOTOOLCHAIN: "local" } };
  }
  const archive = GO_ARCHIVES[process.platform + "-" + process.arch];
  if (!archive) throw Error("Go not found and there is no automatic install for this system");
  return { bin: await download(GO, archive), env: { GOTOOLCHAIN: "local" } };
}

let go;
try {
  go = await findGo();
} catch (error) {
  if (!process.argv.includes("--optional")) throw error;
  for (const target of targets) fs.mkdirSync(path.join(root, "build", "tailnet", target), { recursive: true });
  console.log("tailnet: " + error.message + "; phone access will not be in this build.");
  process.exit(0);
}
for (const target of targets) {
  const [system, arch] = target.split("-");
  if (!goos[system] || !goarch[arch]) throw Error("Unknown target: " + target);
  const out = path.join(root, "build", "tailnet", target, system === "win" ? "arkelab-net.exe" : "arkelab-net");
  execFileSync(go.bin, ["build", "-trimpath", "-ldflags", "-s -w", "-o", out, "."], {
    cwd: path.join(root, "native", "tailnet"),
    env: { ...process.env, ...go.env, GOOS: goos[system], GOARCH: goarch[arch], CGO_ENABLED: "0" },
    stdio: "inherit",
  });
  console.log("tailnet: " + path.relative(root, out) + (go.env.GOTOOLCHAIN && go.env.GOTOOLCHAIN !== "local" ? " (" + go.env.GOTOOLCHAIN + ")" : ""));
}

// Exit 3 is govulncheck's "your code calls a known vulnerability". `go run` turns any non-zero exit of the
// program into its own exit 1, so govulncheck is installed and run directly to see its real exit code.
// A scan that cannot run (offline) does not block the build; it says so.
const audit = (() => {
  // govulncheck calls `go list`, so the Go used here goes first on PATH (`go run` used to do this).
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") || "PATH";
  const goDir = path.isAbsolute(go.bin) ? path.dirname(go.bin) : null;
  const cwd = path.join(root, "native", "tailnet");
  const env = { ...process.env, ...go.env, ...(goDir && { [pathKey]: goDir + path.delimiter + (process.env[pathKey] || "") }) };
  const gobin = path.join(tools, "govulncheck-v1.9.0");
  const scanner = path.join(gobin, process.platform === "win32" ? "govulncheck.exe" : "govulncheck");
  try {
    if (!fs.existsSync(scanner)) execFileSync(go.bin, ["install", "golang.org/x/vuln/cmd/govulncheck@v1.9.0"], { cwd, env: { ...env, GOBIN: gobin, GOOS: "", GOARCH: "" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    return { ok: true, skipped: (error.stderr || error.message).trim().split("\n").at(-1) };
  }
  try {
    execFileSync(scanner, ["./..."], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true };
  } catch (error) {
    if (error.status !== 3) return { ok: true, skipped: (error.stderr || error.message).trim().split("\n").at(-1) };
    return { ok: false, ids: [...new Set(String(error.stdout).match(/GO-\d{4}-\d+/g) || [])] };
  }
})();
for (const target of targets) {
  const dir = path.join(root, "build", "tailnet", target), blocked = path.join(dir, "blocked.txt");
  fs.rmSync(blocked, { force: true });
  if (audit.ok) continue;
  for (const file of ["arkelab-net", "arkelab-net.exe"]) fs.rmSync(path.join(dir, file), { force: true });
  fs.writeFileSync(blocked, audit.ids.join(" ") + "\n");
}
if (audit.skipped) console.log("tailnet: could not run the security scan (" + audit.skipped + ")");
else if (audit.ok) console.log("tailnet: security scan clean");
else {
  console.log("tailnet: known vulnerability (" + audit.ids.join(", ") + "); the network component was not packaged, phone access will stay off.");
  if (!process.argv.includes("--optional")) process.exit(1);
}
