// How the picture looks in the window: its shape, rotation, mirroring,
// opacity, image adjustments and border. app.css does the drawing.
import { hexagonPath, hexagonViewBox } from "../hexagon";
import { shapes } from "../options";
import { updateFraming } from "./framing";
import { keep, settings } from "./store";

// Unbounded copy of settings.deg for the CSS transform, so the transition
// always turns 90deg the short way (270 -> 360 instead of spinning back to 0)
let rotation = settings.deg;

export function turnPicture(by: number): void {
  rotation += by;
  keep("deg", settings.deg + by); // which brings it back within [0, 360)
  updateLook();
}

export function updateLook(): void {
  const { shape, deg, brightness, contrast, borderColor, borderWidth } = settings;
  const { classList } = document.body;
  const docStyle = document.documentElement.style;

  docStyle.setProperty("--scaleX", settings.mirror ? "-1" : "1");
  docStyle.setProperty("--rotate", `${rotation}deg`);
  docStyle.setProperty("--radius", shapes.find((s) => s.label === shape)?.radius ?? "50%");
  docStyle.setProperty("--opacity", String(settings.opacity / 100));
  classList.toggle("hexagon", shape === "Hexagon");
  classList.toggle("sideways", deg % 180 !== 0);

  // The filter goes on the video and on the background effect's canvas
  const filters: string[] = [];
  if (brightness !== 100) filters.push(`brightness(${brightness}%)`);
  if (contrast !== 100) filters.push(`contrast(${contrast}%)`);
  if (settings.blackAndWhite) filters.push("grayscale(1)");
  docStyle.setProperty("--filter", filters.join(" ") || "none");

  const bordered = borderColor !== "off";
  classList.toggle("bordered", bordered);
  if (bordered) {
    docStyle.setProperty("--border-color", borderColor);
    docStyle.setProperty("--border-width", `${borderWidth}vmin`);
    docStyle.setProperty("--border-mask", hexagonBorderMask(borderWidth));
  }

  updateFraming(); // turning sideways swaps the video's box
}

// The hexagon can't take a border-radius shape's inset box-shadow, so its
// border is a mask: the outline stroked twice as wide and cut to the
// hexagon, which leaves the inner half, laid over the video like its mask
function hexagonBorderMask(widthPercent: number): string {
  const size = Number(hexagonViewBox.split(" ")[2]);
  const stroke = ((widthPercent / 100) * size * 2).toFixed(2);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${hexagonViewBox}">` +
    `<clipPath id="c"><path d="${hexagonPath}"/></clipPath>` +
    `<path d="${hexagonPath}" fill="none" stroke="#000" stroke-width="${stroke}" clip-path="url(#c)"/>` +
    `</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
