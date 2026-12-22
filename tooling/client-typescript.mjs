/**
 * The TypeScript compiler an Uplink client has installed.
 *
 * The tooling here installs nothing of its own, so a check that parses source
 * borrows the compiler of whichever client has been installed.
 */
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const uplinks = join(dirname(fileURLToPath(import.meta.url)), "..", "uplinks");

const client = readdirSync(uplinks)
  .map((name) => join(uplinks, name, "client"))
  .find((dir) => existsSync(join(dir, "node_modules", "typescript")));

if (!client) {
  throw new Error("no Uplink client is installed, so there is no TypeScript to parse with: run `npm ci` in one uplinks/<name>/client");
}

export const ts = createRequire(join(client, "package.json"))("typescript");
