// The camera window's size and place on the screen.
import { invoke } from "@tauri-apps/api/core";
import {
  availableMonitors,
  getCurrentWindow,
  PhysicalPosition,
  PhysicalSize,
  type Monitor,
} from "@tauri-apps/api/window";
import { debounced, followBounds, monitorAt, restoreBounds, type Bounds } from "../common";
import { turnPicture } from "./look";
import { changed, keep, settings } from "./store";

export const win = getCurrentWindow();
export let bounds: () => Bounds; // from openWindow() on
let monitors: Monitor[] = [];

// Physical pixels per CSS pixel on the window's current monitor
const pixelRatio = () => window.devicePixelRatio;

// Shown before there is a picture: until then it is fully transparent
export async function openWindow(): Promise<void> {
  keepRatio();
  await restoreBounds(win, "bounds");
  await win.show();
  bounds = await followBounds(win, "bounds", {
    settled: () => {
      // In case something else resized it, e.g. a tool that snaps windows. The
      // page only knows its size in whole logical pixels, so it may be a bit off.
      fitAspectRatio(3 * pixelRatio());
      changed(); // the settings window shows the size
    },
  });
  monitors = await availableMonitors();
}

function resizeWindow(width: number, height: number): void {
  void win.setSize(new PhysicalSize(Math.round(width), Math.round(height)));
}

// The selected aspect ratio's width and height, or null if it is Free
const selectedRatio = () =>
  settings.aspectRatio === "None" ? null : settings.aspectRatio.split(":").map(Number);

// Window height that matches the selected aspect ratio for the given width
function heightForWidth(width: number, fallback: number): number {
  const ratio = selectedRatio();
  return ratio ? Math.round((width / ratio[0]) * ratio[1]) : fallback;
}

// While the window is resized by its edges, the ratio is kept by the Rust side
// (src-tauri/src/resize.rs), which has to know it
const keepRatio = () => void invoke("keep_ratio", { ratio: selectedRatio() });

export function updateAspectRatio(): void {
  keepRatio();
  fitAspectRatio();
}

function fitAspectRatio(slack = 0): void {
  const { width, height } = bounds();
  const wanted = heightForWidth(width, height);
  if (Math.abs(wanted - height) > slack) resizeWindow(width, wanted);
}

// Width in logical pixels; the height follows the aspect ratio, or keeps the
// window's proportions
export function setWidth(logical: number): void {
  const now = bounds();
  const width = logical * pixelRatio();
  resizeWindow(width, heightForWidth(width, (width * now.height) / now.width));
}

// Turns the picture, and the window with it
export function rotate(by: number): void {
  turnPicture(by);
  // "16:9" turns into "9:16", which the swapped size already matches
  keep("aspectRatio", settings.aspectRatio.split(":").reverse().join(":"));
  keepRatio();
  const { width, height } = bounds();
  resizeWindow(height, width);
}

// Scales the window around its center, keeping its proportions. A burst of
// wheel events works from its own state, since the window's bounds only
// catch up once each resize has actually happened.
const MIN_SIZE = 140; // logical pixels, for the shorter side
let burst: { centerX: number; centerY: number; width: number; ratio: number } | null = null;
const endBurst = debounced(() => {
  burst = null;
}, 300);

export function scaleWindow(scale: number): void {
  if (!burst) {
    const b = bounds();
    burst = {
      centerX: b.x + b.width / 2,
      centerY: b.y + b.height / 2,
      width: b.width,
      ratio: b.height / b.width,
    };
    // Monitors rarely change; refresh the list for the next burst
    void availableMonitors().then((m) => (monitors = m));
  }
  endBurst();
  const area = (monitorAt(monitors, burst.centerX, burst.centerY) ?? monitors[0])?.workArea.size;
  const minSize = MIN_SIZE * pixelRatio();
  // Keep both sides between MIN_SIZE and the size of the current monitor,
  // without ever growing on zoom out (or shrinking on zoom in) when the
  // window is already outside those limits
  const minW = Math.min(Math.max(minSize, minSize / burst.ratio), burst.width);
  const maxW = area
    ? Math.max(Math.min(area.width, area.height / burst.ratio), burst.width)
    : Infinity;
  burst.width = Math.min(Math.max(burst.width * scale, minW), maxW);
  const width = Math.round(burst.width);
  const height = heightForWidth(width, Math.round(width * burst.ratio));
  resizeWindow(width, height);
  void win.setPosition(
    new PhysicalPosition(
      Math.round(burst.centerX - width / 2),
      Math.round(burst.centerY - height / 2)
    )
  );
}
