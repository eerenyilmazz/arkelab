const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const digest = value => createHash("sha256").update(value).digest("hex");
const literal = text => "'" + text.replace(/'/g, "''") + "'";
module.exports = {
  launcherPlan(locations) {
    const build = this.build(this.data.selectedId);
    if (!build.tested || !build.reviewed) throw Error("Choose a personal version with a test and review record first");
    const script = path.join(this.root, "arkelab-launcher.ps1");
    const content = `\uFEFF$ErrorActionPreference = 'Stop'\ntry {\n  $registry = Get-Content -LiteralPath ${literal(this.file)} -Raw | ConvertFrom-Json\n  $build = @($registry.builds | Where-Object { $_.id -eq $registry.selectedId })\n  if ($build.Count -ne 1 -or $build[0].tested -ne $true -or $build[0].reviewed -ne $true) { throw 'A personal version with a test and review record must be selected.' }\n  $build = $build[0]\n  $null = [guid]::Parse($build.id)\n  $expected = Join-Path ${literal(this.root)} ('data\\' + $build.id)\n  if ([IO.Path]::GetFullPath($build.dataDir) -ne [IO.Path]::GetFullPath($expected)) { throw 'The personal data path is not within the expected record scope.' }\n  if ((Get-FileHash -LiteralPath $build.exe -Algorithm SHA256).Hash -ne $build.exeHash -or (Get-FileHash -LiteralPath $build.archive -Algorithm SHA256).Hash -ne $build.archiveHash) { throw 'The EXE or app.asar changed. Review the package again.' }\n  $env:ARKELAB_DATA_DIR = $expected\n  $env:ARKELAB_PREVIEW_LABEL = $build.label\n  $env:ARKELAB_CHANNEL = 'personal'\n  Start-Process -FilePath $build.exe -WorkingDirectory ([IO.Path]::GetDirectoryName($build.exe)) -WindowStyle Normal\n} catch {\n  Add-Type -AssemblyName System.Windows.Forms\n  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'ArkeLab Personal') | Out-Null\n  exit 1\n}\n`;
    const plan = { id: randomUUID(), selectedId: build.id, script, content, shortcuts: [path.join(locations.desktop, "ARKELAB.lnk"), path.join(locations.programs, "ARKELAB.lnk")], powershell: locations.powershell, createdAt: Date.now() };
    plan.hash = digest(JSON.stringify(plan)); this._launcherPlan = plan; return plan;
  },
  launcherApply(id, hash, writeLink, readLink = () => {throw Error('Could not read the shortcut');}) {
    const plan = this._launcherPlan;
    if (!plan || plan.id !== id || plan.hash !== hash || this.data.selectedId !== plan.selectedId || Date.now() - plan.createdAt > 15 * 60000) throw Error("Review the launcher plan again");
    const build = this.build(plan.selectedId);
    if (fs.existsSync(plan.script) && fs.readFileSync(plan.script, "utf8") !== plan.content) throw Error("The launcher file has different content; review the personal change manually");
    if (!fs.existsSync(plan.script)) fs.writeFileSync(plan.script, plan.content, { flag: "wx" });
    let written = 0;
    try {
      for (const target of plan.shortcuts) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        let appUserModelId='lab.arke.desktop';
        if(fs.existsSync(target)){try{appUserModelId=readLink(target).appUserModelId||appUserModelId;}catch{}}
        if (!writeLink(target, { target: plan.powershell, args: `-NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${plan.script}"`, cwd: this.root, description: "ArkeLab — the selected and reviewed version", icon: build.exe, iconIndex: 0, appUserModelId })) throw Error("Could not write the shortcut");
        written++;
      }
    } catch (error) { throw Error(`${written} shortcuts written; the remaining operation could not complete: ${error.message}`); }
    const removed=require('./shortcut-cleanup.cjs').cleanupShortcuts(plan.shortcuts.map(file=>path.dirname(file)),path.join(this.root,'shortcut-backups'),readLink);
    this._launcherPlan = null; return { written, shortcuts: plan.shortcuts, removed };
  },
};
