import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  act,
  screen,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { renderWithRail as render } from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { KscComplexes } from "./index.js";

interface SceneFixture {
  _scene: {
    augment?: string;
    before?: { press?: string }[];
    paints?: string[];
  };
  _stream: { emits: { topic: string; payload: unknown }[] };
}

const FIXTURE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "__fixtures__",
);

const FIXTURES = readdirSync(FIXTURE_DIR)
  .filter((file) => file.endsWith(".json"))
  .map((file): [string, SceneFixture] => [
    file,
    JSON.parse(readFileSync(join(FIXTURE_DIR, file), "utf8")),
  ])
  .filter(([, fixture]) => fixture._scene.augment === "rp1-ksc-complexes");

/** The text of the choices a closed list keeps out of sight. */
function unchosen(container: HTMLElement): string[] {
  return [...container.querySelectorAll("option")]
    .filter((option) => !option.selected)
    .map((option) => option.textContent ?? "");
}

/** Everything drawn, without the choices a closed list keeps out of sight. */
function drawn(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  const options = [...container.querySelectorAll("option")];
  [...copy.querySelectorAll("option")].forEach((option, i) => {
    if (!options[i]?.selected) option.remove();
  });
  return copy.textContent ?? "";
}

describe("what a scene says it paints", () => {
  it("finds the scenes", () => {
    expect(FIXTURES.length).toBeGreaterThan(5);
  });

  it.each(FIXTURES)(
    "%s names no text that only a closed list holds",
    async (_file, scene) => {
      const user = userEvent.setup();
      const fixture = setupStreamFixture();
      const { container } = render(
        <fixture.Provider>
          <KscComplexes />
        </fixture.Provider>,
      );
      act(() => {
        for (const { topic, payload } of scene._stream.emits) {
          fixture.emit(topic, payload);
        }
      });
      await waitFor(() => expect(container.textContent).not.toBe(""));
      for (const { press } of scene._scene.before ?? []) {
        if (press === undefined) continue;
        await user.click(await screen.findByRole("button", { name: press }));
      }

      const hidden = unchosen(container);
      const text = drawn(container);
      expect(
        (scene._scene.paints ?? []).filter(
          (entry) =>
            !text.includes(entry) && hidden.some((o) => o.includes(entry)),
        ),
      ).toEqual([]);
    },
  );
});
