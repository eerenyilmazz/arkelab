// Poll API promises from the test process. Electron contextBridge promises must
// settle before a predicate counts as evidence; never count a Promise as truthy.
export function installStateWait(page) {
  if (page.arkeStateWaitInstalled) return;
  page.arkeStateWaitInstalled = true;
  const original = page.waitForFunction.bind(page);
  page.waitForFunction = async (fn, arg, options = {}) => {
    if (fn.constructor.name !== "AsyncFunction")
      return original(fn, arg, options);
    const deadline = Date.now() + (options.timeout || 15000);
    while (Date.now() < deadline) {
      if (await page.evaluate(fn, arg)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error(
      "The real API status condition was not met in time: " + fn.toString(),
    );
  };
}
