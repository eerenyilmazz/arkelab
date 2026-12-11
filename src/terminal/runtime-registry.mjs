const runtimes = new Map();
export function registerTerminalRuntime(sessionId, runtime) {
  runtimes.set(sessionId, runtime);
  return () => {
    if (runtimes.get(sessionId) === runtime) runtimes.delete(sessionId);
  };
}
export function terminalRuntime(sessionId) {
  return runtimes.get(sessionId) || null;
}
