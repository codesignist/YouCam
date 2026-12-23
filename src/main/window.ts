// The camera window's size and place on the screen.
import {
  availableMonitors,
  getCurrentWindow,
  PhysicalPosition,
  PhysicalSize,
  type Monitor,
} from "@tauri-apps/api/window";
import { debounced, followBounds, monitorAt, restoreBounds, type Bounds } from "../common";
import { turnPicture } from "./look";
import { changed, keep, settings, turnedRatio } from "./store";

export const win = getCurrentWindow();
export let bounds: () => Bounds; // from openWindow() on
let monitors: Monitor[] = [];

// Physical pixels per CSS pixel on the window's current monitor
const pixelRatio = () => window.devicePixelRatio;

// On Windows the frameless window still has a title bar and borders until it
// is first shown, and loses them a moment later; sizes set before that come
// out wrong. So show it first (it is fully transparent until the camera
// starts) and wait for the frame to go before restoring its bounds.
export async function openWindow(): Promise<void> {
  await win.show();
  await untilFrameless();
  await restoreBounds(win, "bounds");
  bounds = await followBounds(win, "bounds", {
    settled: () => {
      fitAspectRatio();
      changed(); // the settings window shows the size
    },
  });
  fitAspectRatio();
  monitors = await availableMonitors();
}

async function untilFrameless(): Promise<void> {
  const deadline = performance.now() + 1500;
  while (performance.now() < deadline) {
    const [inner, outer] = await Promise.all([win.innerSize(), win.outerSize()]);
    const frameless = inner.width === outer.width && inner.height === outer.height;
    // ...and for the page's viewport, which bounds() reads, to catch up
    const viewportCaughtUp =
      Math.round(window.innerWidth * pixelRatio()) === inner.width &&
      Math.round(window.innerHeight * pixelRatio()) === inner.height;
    if (frameless && viewportCaughtUp) return;
    await new Promise((r) => setTimeout(r, 16));
  }
}

function resizeWindow(width: number, height: number): void {
  void win.setSize(new PhysicalSize(Math.round(width), Math.round(height)));
}

// Window height that matches the selected aspect ratio for the given width
function heightForWidth(width: number, fallback: number): number {
  if (settings.aspectRatio === "None") return fallback;
  const [ratioW, ratioH] = settings.aspectRatio.split(":").map(Number);
  return Math.round((width / ratioW) * ratioH);
}

export function fitAspectRatio(): void {
  const { width, height } = bounds();
  const wanted = heightForWidth(width, height);
  if (wanted !== height) resizeWindow(width, wanted);
}

// Width in logical pixels; the height follows the aspect ratio
export function setWidth(logical: number): void {
  const width = logical * pixelRatio();
  resizeWindow(width, heightForWidth(width, width));
}

// Turns the picture, and the window with it
export function rotate(by: number): void {
  turnPicture(by);
  // The swapped size already matches the turned ratio
  keep("aspectRatio", turnedRatio(settings.aspectRatio));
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
