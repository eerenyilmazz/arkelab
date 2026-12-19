// Shared helpers for the Electron smoke tests.
import path from "node:path";

/** Launch options: the packaged app when ARKE_PACKAGED_EXE is set, otherwise the app from this folder. */
export function launchOptions(env, packagedExe = process.env.ARKE_PACKAGED_EXE) {
  return packagedExe ? { executablePath: path.resolve(packagedExe), env } : { args: ["."], env };
}

/** The app now opens on the terminal view; tests that start from the overview switch to it first. */
export async function openOverview(page) {
  const overview = page.getByRole("button", { name: "Overview", exact: true });
  await overview.waitFor();
  await overview.click();
  await page.getByRole("heading", { name: "Continue production from here." }).waitFor();
}
