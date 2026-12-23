// The hexagon's outline, from the file the camera window also masks its
// video with (see app.css).
import svg from "../assets/hexagon.svg?raw";

const attribute = (name: string) => new RegExp(`\\s${name}="([^"]+)"`).exec(svg)?.[1] ?? "";

export const hexagonPath = `${attribute("d")}Z`; // closed
export const hexagonViewBox = attribute("viewBox");
