const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("arke", {
  call: (action, args) => ipcRenderer.invoke("arke", action, args),
  onNexusClose: (fn) => { const listener=()=>fn();ipcRenderer.on('nexus-flush-close',listener);return ()=>ipcRenderer.removeListener('nexus-flush-close',listener); },
  onAgent: (fn) => {
    const listener = () => fn();
    ipcRenderer.on("agent-update", listener);
    return () => ipcRenderer.removeListener("agent-update", listener);
  },
  onTerminal: (fn) => {
    const listener = (_, event) => fn(event);
    ipcRenderer.on("terminal", listener);
    return () => ipcRenderer.removeListener("terminal", listener);
  },
});
