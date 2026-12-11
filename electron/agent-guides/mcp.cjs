// The agent inherits a project-scoped bridge grant from its ArkeLab terminal.
// No Jira credentials or bridge token are written to provider configuration.
const { spawn } = require('node:child_process');
const cli = process.env.ARKELAB_CLI_PATH;
if (!cli || !process.env.ARKELAB_ENDPOINT || !process.env.ARKELAB_TOKEN) {
  process.stderr.write('Open a new agent terminal from inside the app for ArkeLab MCP.\n');
  process.exit(1);
}
const child = spawn(process.execPath, [cli, 'mcp'], {
  stdio: ['pipe', 'inherit', 'inherit'],
  windowsHide: true,
});
process.stdin.pipe(child.stdin);
child.on('error', (error) => {
  process.stderr.write('ArkeLab MCP could not start: ' + error.message + '\n');
  process.exit(1);
});
child.on('exit', (code) => { process.exitCode = code ?? 1; });
