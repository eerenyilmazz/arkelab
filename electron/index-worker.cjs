const { parentPort, workerData } = require("node:worker_threads");
const { Services } = require("./services.cjs");
try {
  const s = Object.create(Services.prototype);
  s.file = workerData.file;
  s.privateRoot = workerData.privateRoot;
  s.data = workerData.data;
  let result;
  if (workerData.method === "search")
    result = s.contextSearch(...workerData.args);
  else if (workerData.method === "scope")
    result = s.scopeSearch(...workerData.args);
  else if (workerData.method === "index") {
    result = s.contextIndex(...workerData.args);
    result.entries = Object.fromEntries(
      Object.entries(result.entries).map(([name, entry]) => [
        name,
        { hash: entry.hash },
      ]),
    );
  } else throw Error("Invalid index worker operation");
  parentPort.postMessage({ result });
} catch (error) {
  parentPort.postMessage({ error: error.message });
}
parentPort.close();
