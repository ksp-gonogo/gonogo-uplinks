import { createTestTelemetryClient, StubTransport, TelemetryProvider } from "@ksp-gonogo/sitrep-sdk/testing";
import type { ReactNode } from "react";
import { FakeKosArchive } from "./FakeKosArchive.js";
import { FakeKosDoc } from "./FakeKosDoc.js";

const CIRCULARISE = `// circularise.ks: burn at apoapsis
runoncepath("0:/lib/staging.ks").

local r is body:radius + apoapsis.
local vCirc is sqrt(body:mu / r).
local tApo is time:seconds + eta:apoapsis.
local vApo is velocityat(ship, tApo):orbit:mag.
local dv is vCirc - vApo.
local a is ship:availablethrust / ship:mass.
local t is dv / a.

lock steering to prograde.
wait until eta:apoapsis <= t / 2.
lock throttle to 1.
wait until ship:periapsis >= apoapsis * 0.99.
lock throttle to 0.
unlock steering.
`;

const CURSOR_AFTER = "local t is dv / a.";

/**
 * An Archive with circularise.ks and a second screen, "Flight", already in it
 * with its cursor on the burn-time line. Used by the Script Editor's render
 * scene, which needs an open file and a collaborator, neither of which a
 * recorded stream can give.
 */
export function createScriptEditorScene() {
  const transport = new StubTransport();
  const client = createTestTelemetryClient(transport);
  const archive = new FakeKosArchive(transport);
  const docs = new FakeKosDoc(transport, archive);
  transport.setCommandHandler((command: string, args: unknown) => {
    const a = (args ?? {}) as Record<string, unknown>;
    if (command.startsWith("kos.doc.")) return docs.handle(command, a);
    if (command.startsWith("kos.archive.")) return archive.handle(command, a);
    return { success: true };
  });
  archive.folders.add("boot");
  archive.folders.add("lib");
  archive.disk.set("boot/probe.ks", 'print "probe online".\n');
  archive.disk.set("lib/staging.ks", "function stage_when_empty {\n  parameter t.\n  return false.\n}\n");
  archive.disk.set("circularise.ks", CIRCULARISE);
  archive.disk.set("launch.ks", 'runoncepath("0:/lib/staging.ks").\nlock steering to up.\nstage.\n');

  const cursor = CIRCULARISE.indexOf(CURSOR_AFTER) + CURSOR_AFTER.length;
  const flight = { path: "circularise.ks", clientId: "flight-1", name: "Flight", requestId: "scene" };
  docs.handle("kos.doc.open", flight);
  docs.handle("kos.doc.cursor", { ...flight, head: cursor, anchor: cursor, version: 0 });

  return {
    /** Lists the Archive to the editor, opens circularise.ks in it, and waits for the text to draw. */
    async listAndOpen() {
      archive.publishFiles();
      await new Promise((resolve) => setTimeout(resolve, 400));
      const row = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
        (el) => el.textContent?.startsWith("circularise.ks"),
      );
      row?.click();
      await new Promise((resolve) => setTimeout(resolve, 800));
    },
    wrap: (children: ReactNode) => <TelemetryProvider client={client}>{children}</TelemetryProvider>,
  };
}
