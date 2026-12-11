const { Worker } = require("node:worker_threads");
const path = require("node:path");
module.exports = {
  contextJob(method, args) {
    const snapshot = {
      projects: this.data.projects,
      scopeNotes:method==='scope'?(this.data.scopeNotes||{}):Object.fromEntries(require('./scope-notes.cjs').chain(this,args[0]).map(item=>[item.type+':'+item.id,this.data.scopeNotes?.[item.type+':'+item.id]||{}])),
      scans: {},
    };
    const data = JSON.parse(JSON.stringify(snapshot)),
      roots = data.projects.map((p) => [p.id, p.path]);
    this._indexPending = (this._indexPending || 0) + 1;
    const execute = () => {
      if (this._indexClosing)
        throw Error("The app is closing; the index operation was not started");
      return new Promise((resolve, reject) => {
        const worker = new Worker(path.join(__dirname, "index-worker.cjs"), {
          workerData: {
            method,
            args,
            data,
            file: this.file,
            privateRoot: this.privateRoot,
          },
        });
        let received = false;
        this._indexWorkers ||= new Set();
        this._indexWorkers.add(worker);
        const timer = setTimeout(() => {
          worker.terminate();
          reject(Error("The index operation exceeded its time limit"));
        }, 60000);
        worker.once("message", (message) => {
          received = true;
          if (
            roots.some(
              ([id, root]) =>
                this.data.projects.find((p) => p.id === id)?.path !== root,
            )
          )
            reject(
              Error("The project location changed during the operation; the result was not used"),
            );
          else if (message.error) reject(Error(message.error));
          else resolve(message.result);
        });
        worker.once("error", reject);
        worker.once("exit", (code) => {
          clearTimeout(timer);
          this._indexWorkers.delete(worker);
          if (code || !received)
            reject(Error("The index worker stopped unexpectedly"));
        });
      });
    };
    const pending = (this._indexQueue || Promise.resolve())
      .catch(() => {})
      .then(execute);
    this._indexQueue = pending;
    return pending.finally(() => {
      this._indexPending--;
    });
  },
  contextIndexAsync(projectId, force = false) {
    this.project(projectId);
    return this.contextJob("index", [projectId, force]);
  },
  contextSearchAsync(projectId, query) {
    this.project(projectId);
    return this.contextJob("search", [projectId, query]);
  },
  scopeSearchAsync(scope, query) {
    return this.contextJob("scope", [scope, query]);
  },
};
