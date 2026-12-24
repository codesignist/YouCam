// The camera window's settings: read back from localStorage at start, and
// checked, saved and applied here whenever one changes, wherever the change
// comes from (the menu, a key, the settings window).
import { availableMonitors } from "@tauri-apps/api/window";
import { loadBounds, monitorAt } from "../common";
import { languages } from "../i18n";
import {
  aspectRatios,
  backgrounds,
  borderWidthRange,
  hideShortcuts,
  isColor,
  opacityRange,
  pictureRange,
  qualities,
  shapes,
  zoomRange,
  type Settings,
} from "../options";

// The settings that are kept as they are, and what the camera window keeps
// for itself. The camera is kept by camera.ts.
interface Kept extends Omit<Settings, "deviceId" | "screenLight"> {
  deg: number; // how far the picture is turned: 0, 90, 180 or 270
  framingX: number; // see framing.ts
  framingY: number;
  customBorderColor: string; // the last colour picked for the border
}

interface Rule<T> {
  initial: T;
  // What to make of a value from localStorage (as text) or from the settings
  // window; undefined if it can't be used
  check: (value: unknown) => T | undefined;
  savedAs?: string; // the localStorage key, if it isn't the setting's name
}

const flag = (initial: boolean): Rule<boolean> => ({
  initial,
  check: (value) => {
    const text = String(value);
    return text === "true" ? true : text === "false" ? false : undefined;
  },
});

const oneOf = <T extends string>(choices: readonly T[], initial: T): Rule<T> => ({
  initial,
  check: (value) => choices.find((choice) => choice === value),
});

const between = (range: { min: number; max: number }, initial: number): Rule<number> => ({
  initial,
  check: (value) => {
    const number = parseFloat(String(value));
    return Number.isFinite(number)
      ? Math.min(Math.max(number, range.min), range.max)
      : undefined;
  },
});

const labels = (options: { label: string }[]) => options.map((o) => o.label);

// Snapped to a multiple of 90 within [0, 360)
const normalizeDeg = (value: number) =>
  (((Math.round(value / 90) * 90) % 360) + 360) % 360;

// The picture before it is zoomed or moved: all of it, bottom-aligned
export const WHOLE_PICTURE = { zoom: 1, x: 0.5, y: 1 };

const rules: { [K in keyof Kept]: Rule<Kept[K]> } = {
  quality: oneOf(labels(qualities), "720p"),
  mirror: { ...flag(false), savedAs: "isMirror" },
  shape: oneOf(labels(shapes), "Hexagon"),
  aspectRatio: oneOf(aspectRatios, "1:1"),
  zoom: between(zoomRange, WHOLE_PICTURE.zoom),
  framingX: between({ min: 0, max: 1 }, WHOLE_PICTURE.x),
  framingY: between({ min: 0, max: 1 }, WHOLE_PICTURE.y),
  deg: {
    initial: 0,
    check: (value) => {
      const deg = normalizeDeg(parseFloat(String(value)));
      return Number.isNaN(deg) ? undefined : deg;
    },
  },
  background: oneOf(backgrounds, "Blur"),
  brightness: between(pictureRange, 100),
  contrast: between(pictureRange, 100),
  blackAndWhite: flag(false),
  borderColor: {
    initial: "off",
    check: (value) => (value === "off" || isColor(value) ? value : undefined),
  },
  customBorderColor: {
    initial: "#ffffff",
    check: (value) => (isColor(value) ? value : undefined),
    savedAs: "borderCustomColor",
  },
  borderWidth: {
    ...between(borderWidthRange, borderWidthRange.initial),
    savedAs: "borderWidthPx",
  },
  alwaysOnTop: flag(true),
  opacity: between(opacityRange, 100),
  clickThrough: flag(false),
  hideShortcut: oneOf(labels(hideShortcuts), hideShortcuts[0].label),
  language: oneOf(languages, "system"),
  checkUpdates: flag(true),
};

// Up to 2.2.0 the border's width was saved in percent of the window's shorter
// side, 3.5 unless changed. It becomes the pixels the settings showed for it.
if (localStorage.getItem("borderWidthPx") === null) {
  let width = borderWidthRange.initial;
  const bounds = loadBounds("bounds"); // none before the first start
  if (bounds) {
    const { x, y, width: w, height: h } = bounds;
    const monitor = monitorAt(await availableMonitors(), x + w / 2, y + h / 2);
    const side = Math.min(w, h) / (monitor?.scaleFactor ?? window.devicePixelRatio);
    width = (side * parseFloat(localStorage.getItem("borderWidth") ?? "3.5")) / 100;
  }
  localStorage.setItem("borderWidthPx", String(Math.round(width)));
}

const savedAs = (name: keyof Kept) => rules[name].savedAs ?? name;

function saved<K extends keyof Kept>(name: K): Kept[K] {
  return rules[name].check(localStorage.getItem(savedAs(name))) ?? rules[name].initial;
}

export const settings = Object.fromEntries(
  (Object.keys(rules) as (keyof Kept)[]).map((name) => [name, saved(name)])
) as unknown as Kept;

// What to do once a setting has changed, given by main.ts
type Appliers = Partial<Record<keyof Kept, () => void>>;
let appliers: Appliers = {};
export function applyWith(given: Appliers): void {
  appliers = given;
}

// Changes a setting without applying it; returns whether the value was fine
export function keep<K extends keyof Kept>(name: K, value: Kept[K]): boolean {
  const checked = rules[name].check(value);
  if (checked === undefined) return false;
  settings[name] = checked;
  localStorage.setItem(savedAs(name), String(checked));
  changed();
  return true;
}

export function set<K extends keyof Kept>(name: K, value: Kept[K]): void {
  if (keep(name, value)) appliers[name]?.();
}

// ---- Telling the others ------------------------------------------------------

const listeners: (() => void)[] = [];
export function onChange(listener: () => void): void {
  listeners.push(listener);
}

// Something the menu or the settings window shows has changed. Changes made
// together (e.g. by one drag of a slider) are told once.
let pending = false;
export function changed(): void {
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    for (const listener of listeners) listener();
  });
}
