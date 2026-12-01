// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";

/*
 * The prediction runs in a Worker, which has no `window` or `document`, and it
 * loads this Uplink's wait-end module there. The module is the one
 * `uplink-tools bundle` builds from the package's `gonogo.pilots` entry and
 * carries inside the client bundle, read back out of it here.
 */
describe("the scan wait end in a worker", () => {
  it("loads in a thread with no window and no document, and carries its rule", async () => {
    const out = mkdtempSync(join(tmpdir(), "scansat-bundle-"));
    execFileSync(
      join(process.cwd(), "node_modules", ".bin", "uplink-tools"),
      ["bundle", "--client", process.cwd(), "--out", out],
      { stdio: "pipe" },
    );
    const bundle = readFileSync(join(out, "scansat", "scansat.client.js"), "utf8");
    const carried = /"scansat\.scan":("(?:[^"\\]|\\.)*")/.exec(bundle);
    if (!carried?.[1]) throw new Error("the bundle carries no scansat.scan pilot");
    const pilot = JSON.parse(carried[1]) as string;
    const dir = mkdtempSync(join(tmpdir(), "scansat-pilot-"));
    const file = join(dir, "pilot.mjs");
    writeFileSync(file, pilot);
    const answer = await new Promise<{
      window: string;
      document: string;
      begin: string;
    }>((resolve, reject) => {
      const worker = new Worker(
        `import { parentPort } from "node:worker_threads";
         const m = await import(${JSON.stringify(pathToFileURL(file).href)});
         parentPort.postMessage({
           window: typeof window,
           document: typeof document,
           begin: typeof m.scanWaitEnd?.begin,
         });`,
        { eval: true },
      );
      worker.once("message", resolve);
      worker.once("error", reject);
    });
    expect(answer).toEqual({
      window: "undefined",
      document: "undefined",
      begin: "function",
    });
  });
});
