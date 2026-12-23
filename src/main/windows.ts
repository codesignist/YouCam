// The other two windows, which are opened from the camera window: the screen
// light (light.ts) and the settings (settings.ts).
import { availableMonitors, PhysicalPosition } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { monitorAt } from "../common";
import { t } from "../i18n";
import { changed } from "./store";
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
  });
  void w.once("tauri://destroyed", () => {
    light = null;
    changed();
  });
}

// ---- Settings window -----------------------------------------------------------

// Logical pixels
const SETTINGS_WIDTH = 400;
const SETTINGS_HEIGHT = 504; // the tallest tab, Shape, without scrolling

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
  void w.once("tauri://created", async () => {
    const at = await besideCamera();
    if (at) await w.setPosition(at);
  });
  void w.once("tauri://error", (e) => console.error("settings:", e.payload));
}

// Beside the camera window on whichever side has room, top edges lined up,
// within the monitor; centred on it if neither side has room
async function besideCamera(): Promise<PhysicalPosition | undefined> {
  const monitors = await availableMonitors();
  const b = bounds();
  const monitor = monitorAt(monitors, b.x + b.width / 2, b.y + b.height / 2) ?? monitors[0];
  if (!monitor) return undefined;
  const { position: area, size: areaSize } = monitor.workArea;
  const width = SETTINGS_WIDTH * monitor.scaleFactor;
  const height = SETTINGS_HEIGHT * monitor.scaleFactor;
  const gap = 16 * monitor.scaleFactor;
  let x = b.x + b.width + gap;
  if (x + width > area.x + areaSize.width) x = b.x - gap - width;
  if (x < area.x) x = area.x + (areaSize.width - width) / 2;
  const y = Math.min(Math.max(b.y, area.y), area.y + areaSize.height - height);
  return new PhysicalPosition(Math.round(x), Math.round(Math.max(y, area.y)));
}
