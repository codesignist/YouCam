// Hiding and showing the camera window: from the menu, the tray icon, H, and
// a shortcut that works with any app in front.
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { queue } from "../common";
import { t } from "../i18n";
import { hideShortcuts } from "../options";
import { firstFrame, pauseCamera } from "./camera";
import { showNotice } from "./message";
import { changed, settings } from "./store";
import { win } from "./window";

export let hidden = false;
export let shortcutTaken = false; // by another app

// focus: false shows the window without taking the focus from the app in
// front: the shortcut may be pressed in a game, which would lose its keys to
// this window (and Q would close it).
export async function setHidden(value: boolean, focus = true): Promise<void> {
  if (value === hidden) {
    if (!hidden && focus) await win.setFocus(); // brings it to the front
    return;
  }
  hidden = value;
  changed();
  pauseCamera(hidden);
  if (hidden) {
    await win.hide();
    return;
  }
  // Rather than an empty shape until the camera has started
  await firstFrame();
  if (hidden) return; // hidden again in the meantime
  if (focus) {
    await win.show();
    await win.setFocus();
  } else {
    // On Windows show() also activates the window, unless it can't take
    // the focus
    await win.setFocusable(false);
    await win.show();
    await win.setFocusable(true);
  }
}

// Registrations run one after another, so a quick change of mind can't
// leave two shortcuts registered
const queued = queue("shortcut");
export function applyHideShortcut(): void {
  void queued(async () => {
    // Also drops the one a previous page load registered (a dev-server reload)
    await unregisterAll().catch((err) => console.error("shortcut:", err));
    const { label, accelerator } =
      hideShortcuts.find((s) => s.label === settings.hideShortcut) ?? hideShortcuts[0];
    shortcutTaken = false;
    if (accelerator) {
      try {
        await register(accelerator, (event) => {
          if (event.state === "Pressed") void setHidden(!hidden, false);
        });
      } catch (err) {
        console.error("shortcut:", err);
        shortcutTaken = true;
        showNotice({
          title: t("message.shortcutTaken", { shortcut: label }),
          hint: t("message.shortcutTakenHint"),
        });
      }
    }
    changed();
  });
}
