// Digital zoom, and moving the picture inside the window: which part of the
// camera image is shown.
import type { Crop } from "../background";
import { qualities, zoomRange } from "../options";
import { video } from "./camera";
import { WHOLE_PICTURE, changed, keep, settings } from "./store";

// The point of the camera image to keep in the middle of the window, as far
// as the image's edges allow, in fractions of its width and height
interface Framing {
  zoom: number;
  x: number;
  y: number;
}

const framing = (): Framing => ({
  zoom: settings.zoom,
  x: settings.framingX,
  y: settings.framingY,
});

// The part of the camera image shown in a box of the given size (only its
// proportions count): what object-fit: cover would show, made smaller by the
// zoom, with its middle as close to the framing point as the edges allow
export function cropFor(width: number, height: number, f = framing()): Crop {
  const { videoWidth, videoHeight } = video;
  const scale = Math.min(videoWidth / width, videoHeight / height) / f.zoom;
  const sw = width * scale;
  const sh = height * scale;
  const start = (middle: number, size: number, whole: number) =>
    Math.min(Math.max(middle * whole - size / 2, 0), whole - size);
  return { sx: start(f.x, sw, videoWidth), sy: start(f.y, sh, videoHeight), sw, sh };
}

// What the video shows now; undefined until the camera has a picture
function shownCrop(): Crop | undefined {
  const { videoWidth, clientWidth, clientHeight } = video;
  return videoWidth && clientWidth && clientHeight
    ? cropFor(clientWidth, clientHeight)
    : undefined;
}

// The background effect draws the same crop itself (see effect.ts)
export function updateFraming(): void {
  const crop = shownCrop();
  let viewBox = "none";
  if (crop) {
    const { videoWidth: w, videoHeight: h } = video;
    const { sx, sy, sw, sh } = crop;
    const percent = (part: number, whole: number) =>
      `${((part / whole) * 100).toFixed(4)}%`;
    viewBox = `inset(${percent(sy, h)} ${percent(w - sx - sw, w)} ${percent(h - sy - sh, h)} ${percent(sx, w)})`;
  }
  document.documentElement.style.setProperty("--view-box", viewBox);
}

export function startFraming(): void {
  // The camera's picture changes size with the camera and the quality, the
  // box it is shown in with the window
  video.addEventListener("resize", () => {
    updateFraming();
    changed(); // for zoomSoft()
  });
  window.addEventListener("resize", updateFraming);
}

function setFraming({ zoom, x, y }: Framing): void {
  keep("zoom", zoom);
  keep("framingX", x);
  keep("framingY", y);
  updateFraming();
}

export const resetFraming = () => setFraming(WHOLE_PICTURE);

export function isReframed(): boolean {
  const { zoom, x, y } = framing();
  return zoom !== WHOLE_PICTURE.zoom || x !== WHOLE_PICTURE.x || y !== WHOLE_PICTURE.y;
}

// A move on the screen as a move across the picture, which may be mirrored
// and turned
function onPicture(x: number, y: number): [number, number] {
  const mx = settings.mirror ? -x : x;
  const angle = (settings.deg * Math.PI) / 180;
  const cos = Math.round(Math.cos(angle));
  const sin = Math.round(Math.sin(angle));
  return [cos * mx + sin * y, cos * y - sin * mx];
}

// Zooms to `zoom`, keeping the point (atX, atY) CSS pixels from the middle
// of the window in place (the mouse, or the middle itself), and moves the
// picture by (byX, byY). What is saved is where the edges of the image
// stopped it, so moving back from an edge starts at once.
export function reframe(zoom: number, atX = 0, atY = 0, byX = 0, byY = 0): void {
  if (!Number.isFinite(zoom)) return;
  zoom = Math.min(Math.max(zoom, zoomRange.min), zoomRange.max);
  const now = framing();
  const shown = shownCrop();
  if (!shown) {
    setFraming({ ...now, zoom });
    return;
  }
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
  const perPixel = shown.sw / clientWidth; // camera pixels per CSS pixel
  const [ax, ay] = onPicture(atX, atY);
  const [bx, by] = onPicture(byX, byY);
  // The point at (ax, ay) is that far from the middle at the new zoom too
  const kept = 1 - now.zoom / zoom;
  const crop = cropFor(clientWidth, clientHeight, {
    zoom,
    x: (shown.sx + shown.sw / 2 + (ax * kept - bx) * perPixel) / videoWidth,
    y: (shown.sy + shown.sh / 2 + (ay * kept - by) * perPixel) / videoHeight,
  });
  // Already at an edge, or at the end of the zoom range
  const moved =
    Math.abs(crop.sx - shown.sx) > 0.01 || Math.abs(crop.sy - shown.sy) > 0.01;
  if (zoom === now.zoom && !moved) return;
  setFraming({
    zoom,
    x: (crop.sx + crop.sw / 2) / videoWidth,
    y: (crop.sy + crop.sh / 2) / videoHeight,
  });
}

// Zoomed in so far that the window has more pixels across than the part of
// the camera image it shows, while a higher quality would give it more
export function zoomSoft(): boolean {
  const crop = shownCrop();
  return (
    crop !== undefined &&
    settings.zoom > 1 &&
    settings.quality !== qualities[qualities.length - 1].label &&
    crop.sw < video.clientWidth * window.devicePixelRatio
  );
}
