const path = require('node:path');
const { execFileSync } = require('node:child_process');
module.exports = async context => {
  if (context.electronPlatformName !== 'win32') return;
  // Resource editing only: no signing certificate, network download or source executable mutation.
  execFileSync(path.join(__dirname, '..', 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe'), [path.join(context.appOutDir, 'ArkeLab Dev.exe'), '--set-icon', path.join(__dirname, '..', 'assets', 'app-icon.ico')], { windowsHide: true, stdio: 'pipe' });
};
