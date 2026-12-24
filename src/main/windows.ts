// The other two windows, which are opened from the camera window: the screen
// light (light.ts) and the settings (settings.ts).
import { availableMonitors, PhysicalPosition } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { monitorAt } from "../common";
import { t } from "../i18n";
import { changed, settings } from "./store";
import { bounds } from "./window";

// ---- Screen light ------------------------------------------------------------

export let light: WebviewWindow | null = null; // while it is open
let lightOpening = false;

// A separate plain window (light.html) to light your face with a monitor,
// e.g. the second one in fullscreen
export function toggleScreenLight(): void {
  if (light) {
    void light.close(); // light.ts saves its bounds, then it is destroyed
    return;
  }
  if (lightOpening) return;
  lightOpening = true;
  const w = new WebviewWindow("light", {
    url: "light.html",
    title: t("title.light"),
    width: 800,
    height: 600,
    decorations: true,
    transparent: false,
    resizable: true,
    visible: false, // light.ts shows it once its saved bounds are applied
  });
  void w.once("tauri://created", () => {
    lightOpening = false;
    light = w;
    changed();
  });
  void w.once("tauri://error", (e) => {
    lightOpening = false;
    console.error("screen light:", e.payload);
    changed(); // its switch in the settings window goes back
  });
  void w.once("tauri://destroyed", () => {
    light = null;
    changed();
  });
}

// ---- Settings window -----------------------------------------------------------

// Logical pixels
const SETTINGS_WIDTH = 400;
const SETTINGS_HEIGHT = 512; // every tab fits without scrolling
const FRAME_HEIGHT = 39; // of its title bar and borders

// Opens it next to the camera window, so changes can be seen while making
// them, or brings it to the front if it is open (also after a dev-server
// reload of this page)
export async function openSettings(): Promise<void> {
  const open = await WebviewWindow.getByLabel("settings");
  if (open) {
    await open.unminimize();
    await open.setFocus();
    return;
  }
  const w = new WebviewWindow("settings", {
    url: "settings.html",
    title: t("title.settings"),
    width: SETTINGS_WIDTH,
    height: SETTINGS_HEIGHT,
    minWidth: 360,
    minHeight: 360,
    resizable: true,
    visible: false, // settings.ts shows it once it has the state
  });
  void w.once("tauri://created", () => void placeBesideCamera(w));
  void w.once("tauri://error", (e) => console.error("settings:", e.payload));
}

// Beside the camera window on whichever side has room, top edges lined up,
// within the monitor. If neither side has room, in the middle of the monitor
// and as much on top as the camera window, which would cover it.
async function placeBesideCamera(w: WebviewWindow): Promise<void> {
  const monitors = await availableMonitors();
  const b = bounds();
  const monitor = monitorAt(monitors, b.x + b.width / 2, b.y + b.height / 2) ?? monitors[0];
  if (!monitor) return;
  const { position: area, size: areaSize } = monitor.workArea;
  const width = SETTINGS_WIDTH * monitor.scaleFactor;
  const height = (SETTINGS_HEIGHT + FRAME_HEIGHT) * monitor.scaleFactor;
  const gap = 16 * monitor.scaleFactor;
  let x = b.x + b.width + gap;
  if (x + width > area.x + areaSize.width) x = b.x - gap - width;
  if (x < area.x) {
    x = area.x + (areaSize.width - width) / 2;
    await w.setAlwaysOnTop(settings.alwaysOnTop);
  }
  const y = Math.max(Math.min(b.y, area.y + areaSize.height - height), area.y);
  await w.setPosition(new PhysicalPosition(Math.round(x), Math.round(y)));
}
