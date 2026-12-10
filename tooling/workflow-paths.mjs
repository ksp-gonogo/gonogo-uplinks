/**
 * Every repository script a workflow or composite action names, and the ones
 * that do not exist. A workflow that calls a moved script fails only when it
 * runs, and a scheduled one runs where nobody is watching.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPT = /(?<![\w./-])((?:tooling|scripts)\/[\w./-]+\.(?:mjs|cjs|js|ts|sh|py))/g;

/** The repository scripts a workflow's text names. */
export const scriptsNamedIn = (text) => [...new Set([...text.matchAll(SCRIPT)].map((m) => m[1]))];

/** The workflow and composite action files under `.github`, relative to `root`. */
export function workflowFiles(root) {
  const files = [];
  const workflows = join(root, ".github", "workflows");
  for (const entry of readdirSync(workflows)) {
    if (/\.ya?ml$/.test(entry)) files.push(join(".github", "workflows", entry));
  }
  const actions = join(root, ".github", "actions");
  if (existsSync(actions)) {
    for (const entry of readdirSync(actions)) {
      for (const name of ["action.yml", "action.yaml"]) {
        if (existsSync(join(actions, entry, name))) files.push(join(".github", "actions", entry, name));
      }
    }
  }
  return files;
}

/**
 * A workflow's steps as text, each with the directory its commands run in.
 * A step's script is resolved against its own `working-directory`, and a step
 * whose directory is not in this tree runs in another repository checked out
 * at run time, so its scripts are not this repository's to check.
 */
function stepsOf(text) {
  return text.split(/\n(?=\s*- )/).map((step) => ({
    step,
    dir: /^\s*working-directory:\s*["']?([^"'\s#]+)/m.exec(step)?.[1],
  }));
}

/** Each named script that is not in the tree, with the file that names it. */
export function missingScripts(root, files = workflowFiles(root)) {
  return files.flatMap((file) =>
    stepsOf(readFileSync(join(root, file), "utf8"))
      .filter(({ dir }) => dir === undefined || existsSync(join(root, dir)))
      .flatMap(({ step, dir }) =>
        scriptsNamedIn(step)
          .filter((script) => !existsSync(join(root, dir ?? ".", script)))
          .map((script) => ({ file, script })),
      ),
  );
}
