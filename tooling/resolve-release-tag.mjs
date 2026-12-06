#!/usr/bin/env node
/**
 * Turns a release tag (`<uplink id>-v<version>`) into the one Uplink it releases,
 * and the `client.url` the release will carry.
 *
 * What is committed holds the placeholder version in the URL, and a release
 * stamps the tag's version over it before it builds. The URL is baked into the
 * DLL, so it is what every install fetches for the life of that release. A tree
 * whose URL names some other version than the placeholder would be stamped
 * wrongly or not at all, and ship a DLL fetching a directory named for another
 * version, so it is refused.
 *
 * A release's client bundle is published under its own tag, `<id>-client-v<version>`,
 * which is never a release tag: it names a commit that holds only that release's
 * folder, and the URL carries it as the ref.
 *
 * Usage:
 *   resolve-release-tag.mjs <tag>            human summary
 *   resolve-release-tag.mjs <tag> --github   key=value lines for $GITHUB_OUTPUT
 */

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const tag = process.argv[2];
if (tag && /-client-v\d/.test(tag)) {
  console.error(
    `✖ ${tag} is a client bundle tag, which a release publishes and never starts from. ` +
      "A release tag is <uplink id>-v<semver>, e.g. scansat-v0.0.2.",
  );
  process.exit(2);
}
const match = tag && /^(.+)-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag);
if (!match) {
  console.error(
    `✖ ${tag ?? "(no tag)"} is not a release tag. A release tag is <uplink id>-v<semver>, e.g. scansat-v0.0.2.`,
  );
  process.exit(2);
}
const [, id, version] = match;

const matrix = spawnSync("node", [join(ROOT, "tooling", "uplink-matrix.mjs")], {
  encoding: "utf8",
});
if (matrix.status !== 0) {
  process.stderr.write(matrix.stderr);
  process.exit(1);
}
const leg = JSON.parse(matrix.stdout).find((l) => l.id === id);
if (!leg) {
  console.error(`✖ ${tag}: no Uplink under uplinks/ declares the id ${id}.`);
  process.exit(1);
}
if (!leg.mod_csproj) {
  console.error(`✖ ${tag}: ${leg.name} has no mod project, and a release ships the plugin.`);
  process.exit(1);
}

const PLACEHOLDER = "0.0.0-development";
const clientRef = (version) => `${id}-client-v${version}`;
const committed = JSON.parse(
  readFileSync(join(ROOT, "uplinks", leg.name, "uplink.json"), "utf8"),
).client?.url;
if (
  leg.client &&
  (!committed?.split("/").includes(PLACEHOLDER) ||
    !committed.includes(`@${clientRef(PLACEHOLDER)}/`))
) {
  console.error(
    `✖ ${tag}: uplinks/${leg.name}/uplink.json declares client.url\n` +
      `    ${committed ?? "(none)"}\n` +
      `  which has no /${PLACEHOLDER}/ directory or no @${clientRef(PLACEHOLDER)} tag. A release stamps its version over both, so\n` +
      "  what is committed must name the placeholder: " +
      `.../@${clientRef(PLACEHOLDER)}/uplinks/releases/${id}/${PLACEHOLDER}/${id}.client.js`,
  );
  process.exit(1);
}
const url = !leg.client
  ? ""
  : committed
      .split(`@${clientRef(PLACEHOLDER)}/`)
      .join(`@${clientRef(version)}/`)
      .split(`/${PLACEHOLDER}/`)
      .join(`/${version}/`);

const out = { name: leg.name, id, version, url, leg: JSON.stringify(leg) };
if (process.argv.includes("--github")) {
  for (const [key, value] of Object.entries(out)) console.log(`${key}=${value}`);
} else {
  console.log(`${tag}: ${leg.name} ${version}\n  client ${url || "(none, a plugin alone)"}`);
}
