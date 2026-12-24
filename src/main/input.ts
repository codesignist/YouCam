// The keyboard and the mouse on the camera window.
import { invoke } from "@tauri-apps/api/core";
import { noBrowserKeys } from "../common";
import { backgrounds } from "../options";
import { reframe, resetFraming } from "./framing";
import { setHidden } from "./hiding";
import { set, settings } from "./store";
import { rotate, scaleWindow, win } from "./window";
import { openSettings, toggleScreenLight } from "./windows";

// B steps through Off -> Blur -> Dark blur
function nextBackground(): void {
  const next = (backgrounds.indexOf(settings.background) + 1) % backgrounds.length;
  set("background", backgrounds[next]);
}

function onKey(ev: KeyboardEvent): void {
  // Ctrl+0 is for the zoom, like Ctrl+wheel; other combinations aren't ours
  if (ev.repeat || ev.altKey || ev.metaKey || (ev.ctrlKey && ev.key !== "0")) return;
  switch (ev.key.toLowerCase()) {
    case "b":
      nextBackground();
      break;
    case "m":
      set("mirror", !settings.mirror);
      break;
    case "r":
      rotate(ev.shiftKey ? -90 : 90);
      break;
    case "t":
      set("alwaysOnTop", !settings.alwaysOnTop);
      break;
    case "l":
      toggleScreenLight();
      break;
    case "h":
      void setHidden(true);
      break;
    case "s":
      void openSettings();
      break;
    case "0":
      resetFraming();
      break;
    case "q":
    case "escape":
      void win.close();
      break;
  }
}

// Drag the frameless window with the left button; the OS does the moving.
// With Ctrl held, the drag moves the picture instead.
let panFrom: { x: number; y: number } | null = null;

function onMouseDown(ev: MouseEvent): void {
  // The status message's buttons are there to be clicked
  if (ev.button !== 0 || (ev.target as Element).closest("button")) return;
  if (ev.ctrlKey) {
    ev.preventDefault();
    panFrom = { x: ev.clientX, y: ev.clientY };
    document.body.classList.add("panning");
  } else {
    void invoke("drag"); // see src-tauri/src/main.rs
  }
}

// The mouse keeps being followed outside the window while the button is held
function onMouseMove(ev: MouseEvent): void {
  if (!panFrom) return;
  if (!(ev.buttons & 1)) {
    endPan(); // let go where the mouseup wasn't seen
    return;
  }
  reframe(settings.zoom, 0, 0, ev.clientX - panFrom.x, ev.clientY - panFrom.y);
  panFrom = { x: ev.clientX, y: ev.clientY };
}

function endPan(): void {
  panFrom = null;
  document.body.classList.remove("panning");
}

// The wheel scales the window; with Ctrl, it zooms the picture where the
// mouse is
function onWheel(ev: WheelEvent): void {
  ev.preventDefault(); // also stops Ctrl+wheel from zooming the page
  const scale = Math.exp(-ev.deltaY / 1000); // ~10% per wheel notch
  if (ev.ctrlKey) {
    reframe(
      settings.zoom * scale,
      ev.clientX - window.innerWidth / 2,
      ev.clientY - window.innerHeight / 2
    );
  } else {
    scaleWindow(scale);
  }
}

export function startInput(): void {
  noBrowserKeys();
  window.addEventListener("keydown", onKey);
  document.body.addEventListener("mousedown", onMouseDown);
  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("mouseup", endPan);
  document.body.addEventListener("wheel", onWheel, { passive: false });
}
