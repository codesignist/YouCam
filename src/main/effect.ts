// The background effect: runs background.ts while one is on.
import type { BackgroundEffect, BackgroundMode } from "../background";
import { t } from "../i18n";
import { video } from "./camera";
import { cropFor } from "./framing";
import { showNotice } from "./message";
import { set, settings } from "./store";

const canvas = document.getElementById("background") as HTMLCanvasElement;

// The effect is drawn on a canvas over the video, so the plain video keeps
// showing while the model loads. This is a promise of the controller from
// background.ts while an effect is on.
let effect: Promise<BackgroundEffect | undefined> | null = null;

export function updateBackground(): void {
  const mode = settings.background;
  document.body.classList.toggle("background-effect", mode !== "Off");
  if (mode === "Off") {
    void effect?.then((e) => e?.stop());
    effect = null;
  } else if (effect) {
    void effect.then((e) => e?.setMode(mode));
  } else {
    effect = start(mode);
  }
}

async function start(mode: BackgroundMode): Promise<BackgroundEffect | undefined> {
  try {
    const { startBackground } = await import("../background");
    return await startBackground(video, canvas, mode, cropFor, (err) => {
      effect = null;
      if (err) failed(err);
      else updateBackground();
    });
  } catch (err) {
    failed(err);
    return undefined;
  }
}

function failed(err: unknown): void {
  console.error("background:", err);
  set("background", "Off");
  showNotice({
    title: t("message.backgroundFailed"),
    hint: t("message.backgroundFailedHint"),
  });
}
