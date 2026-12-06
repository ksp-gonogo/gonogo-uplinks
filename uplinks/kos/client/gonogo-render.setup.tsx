import { defineRenderSetup } from "@ksp-gonogo/uplink-tools/render-probe";
import { createScriptEditorScene } from "./src/test/scriptEditorScene.js";

const SCENE = "script-editor-with-flight";

let scene: ReturnType<typeof createScriptEditorScene> | undefined;

export default defineRenderSetup({
  beforeScene({ scene: payload }) {
    scene = payload.fixture.includes(SCENE) ? createScriptEditorScene() : undefined;
  },
  async afterMount({ scene: payload, starve }) {
    if (payload.fixture.includes(SCENE) && !starve) await scene?.listAndOpen();
  },
  wrap(children, { scene: payload }) {
    return payload.fixture.includes(SCENE) && scene ? scene.wrap(children) : children;
  },
});
