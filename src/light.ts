// Screen light: a plain window to light your face with a monitor, or to
// add a coloured accent light. Right-click picks the colour; double-click
// or F / F11 toggles fullscreen, Esc leaves it, L closes it.
import { listen } from "@tauri-apps/api/event";
import { Menu } from "@tauri-apps/api/menu";
import { availableMonitors, getCurrentWindow, Window } from "@tauri-apps/api/window";
import {
  centerOf,
  debounced,
  followBounds,
  getBounds,
  monitorAt,
  noBrowserKeys,
  queue,
  restoreBounds,
  saveBounds,
} from "./common";
import { option, savedLanguage, setLanguage, t } from "./i18n";
import { isColor, STATE, type State } from "./options";

const win = getCurrentWindow();

// ---- Colour ----------------------------------------------------------------------

// Named in the menu by id (light.<id> in i18n.ts)
interface LightColor {
  id: string;
  color: string;
  accent?: boolean;
}

// Colour temperatures, the presets video lights (ring lights, bi-colour LED
// panels) offer. 6500K is the monitor's own white (sRGB's white point) and
// the brightest; the others are blackbody colours converted to sRGB with
// Tanner Helland's approximation.
const lightColors: LightColor[] = [
  { id: "6500", color: "#ffffff" }, // White
  { id: "5600", color: "#ffefe1" }, // Daylight
  { id: "4500", color: "#ffdabb" }, // Neutral
  { id: "3200", color: "#ffb87b" }, // Warm
  // The accent colours streamers use most for a coloured side or back light,
  // in colour wheel order. Fully saturated, so apart from cyan they give far
  // less light than white (red and pink ~1/5 of it, purple and blue ~1/10)
  { id: "red", color: "#ff0000", accent: true },
  { id: "pink", color: "#ff0080", accent: true },
  { id: "purple", color: "#8000ff", accent: true },
  { id: "blue", color: "#0000ff", accent: true },
  { id: "cyan", color: "#00ffff", accent: true },
];
// Any other colour, picked with the colour picker
const savedCustom = localStorage.getItem("lightCustomColor");
const customColor: LightColor = {
  id: "custom",
  color: isColor(savedCustom) ? savedCustom : "#ffffff",
  accent: true,
};
lightColors.push(customColor);
let lightColor =
  lightColors.find((c) => c.id === localStorage.getItem("lightColor")) ?? lightColors[0];

function setLightColor(c: LightColor): void {
  lightColor = c;
  localStorage.setItem("lightColor", c.id);
  if (c === customColor) localStorage.setItem("lightCustomColor", c.color);
  document.body.style.backgroundColor = c.color;
}

// The picker opens next to its input, so that goes where the menu was opened
const customInput = document.getElementById("custom-color") as HTMLInputElement;
function pickCustomColor(x: number, y: number): void {
  customInput.value = lightColor.color; // start from the current light
  customInput.style.left = `${x}px`;
  customInput.style.top = `${y}px`;
  // The browser only opens it within 5 seconds of a click in the page, such
  // as the one that opened the menu. After that, the next click opens it.
  if (navigator.userActivation.isActive) customInput.click();
  else document.addEventListener("click", () => customInput.click(), { once: true });
}
// Fires while changing the colour in the picker too, so the light follows
customInput.addEventListener("input", () => {
  customColor.color = customInput.value;
  setLightColor(customColor);
});

// ---- Fullscreen --------------------------------------------------------------------

// Tracked here rather than asked from the window, which lags behind while
// it is still animating in or out of fullscreen
let fullscreen = false;

async function setFullscreen(on: boolean): Promise<void> {
  if (on === fullscreen) return;
  // Remember the windowed size and spot; leaving fullscreen returns there
  if (on) saveBounds("lightBounds", bounds());
  fullscreen = on;
  localStorage.setItem("lightFullscreen", String(on));
  await win.setFullscreen(on);
}

// ---- Menu --------------------------------------------------------------------------

// Made anew each time it opens, with the current marks and language. One
// after another, as making or closing a menu while one is open freezes the
// app (tauri-apps/tauri#16847).
const queued = queue("menu");
let menu: Menu | undefined;
async function openMenu(x: number, y: number): Promise<void> {
  const previous = menu;
  menu = await Menu.new({
    items: [
      ...lightColors.flatMap((c, i) => [
        // A separator between the white light presets and the accent colours
        ...(c.accent && !lightColors[i - 1].accent ? [{ item: "Separator" as const }] : []),
        {
          text: option("light", c.id),
          checked: c === lightColor,
          action: () => (c === customColor ? pickCustomColor(x, y) : setLightColor(c)),
        },
      ]),
      { item: "Separator" },
      {
        text: t("light.fullscreen"),
        checked: fullscreen,
        action: () => void setFullscreen(!fullscreen),
      },
      { text: t("light.close"), action: () => void win.close() },
    ],
  });
  await previous?.close();
  await menu.popup();
}

// ---- Start -------------------------------------------------------------------------

// The first time, open in the middle of a different monitor than the camera
// window, or of the camera's own monitor if there is only one
async function placeFirstTime(): Promise<void> {
  const monitors = await availableMonitors();
  const camera = await Window.getByLabel("main");
  const cam = camera ? await getBounds(camera) : null;
  const camMonitor = cam
    ? monitorAt(monitors, cam.x + cam.width / 2, cam.y + cam.height / 2)
    : undefined;
  const target = monitors.find((m) => m !== camMonitor) ?? camMonitor;
  if (target) await win.setPosition(centerOf(target, await win.innerSize()));
}

// Apply the saved colour before showing, so the window doesn't flash white
setLightColor(lightColor);
if (!(await restoreBounds(win, "lightBounds"))) await placeFirstTime();
// The windowed bounds; fullscreen is kept as its own setting
const bounds = await followBounds(win, "lightBounds", { paused: () => fullscreen });

noBrowserKeys();
document.body.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  void queued(() => openMenu(ev.clientX, ev.clientY));
});
document.addEventListener("dblclick", () => void setFullscreen(!fullscreen));
window.addEventListener("keydown", (ev) => {
  if (ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  switch (ev.key.toLowerCase()) {
    case "f":
    case "f11":
      ev.preventDefault();
      void setFullscreen(!fullscreen);
      break;
    case "escape":
      void setFullscreen(false);
      break;
    case "l":
      void win.close();
      break;
  }
});

// Hide the cursor once it rests, so it doesn't sit in the middle of the light
const hideCursor = debounced(() => document.body.classList.add("idle"), 2000);
hideCursor();
document.addEventListener("mousemove", () => {
  document.body.classList.remove("idle");
  hideCursor();
});

// Follows the language picked in the settings window, which the camera
// window sends with every change
let language = savedLanguage();
void listen<State>(STATE, ({ payload }) => {
  if (payload.language === language) return;
  language = payload.language;
  setLanguage(language);
  void win.setTitle(t("title.light"));
});

await win.show();
await win.setFocus();
if (localStorage.getItem("lightFullscreen") === "true") await setFullscreen(true);
