/**
 * Draws the skin diagram for the home page's ingredients section and saves it as
 * src/components/skin-diagram.svg. Run it again only to change the drawing:
 *
 *   node scripts/draw-skin.mjs
 *
 * A small block of skin seen slightly from above: the top is the skin's surface, the front
 * is cut open to show the three layers (surface, epidermis, dermis), the right side is in
 * shade. Cells and fibres are placed by a fixed pseudo-random sequence, so every run draws
 * exactly the same picture.
 *
 * IngredientsExplorer.tsx draws the moving parts (glow, drop, particles) on top, in the same
 * coordinates: the front face is x 20–500, y 110–460. Colours follow theme.css.
 */
import { writeFileSync } from "node:fs";

// A steady pseudo-random number between 0 and 1.
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const round = (value) => Number(value.toFixed(1));

/** One SVG element as text: tag("rect", { x: 1 }) gives <rect x="1"/>. */
const tag = (name, attrs) =>
  `<${name} ${Object.entries(attrs).map(([key, value]) => `${key}="${value}"`).join(" ")}/>`;

// Where the epidermis meets the dermis: a wave, the dermis rising into the epidermis in
// five bumps, as in real skin.
const junction = (x) => 250 + 16 * Math.sin(((x - 20) / 480) * Math.PI * 10 + Math.PI / 2);

function junctionPoints(from, to) {
  const step = from < to ? 4 : -4;
  let points = "";
  for (let x = from; from < to ? x <= to : x >= to; x += step) points += ` L${x} ${round(junction(x))}`;
  return points;
}

const epidermisShape = `M20 110 H500${junctionPoints(500, 20)} Z`;

function defs() {
  return `<defs>
    <linearGradient id="dermis" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#efbcc6"/><stop offset="1" stop-color="#e49fae"/></linearGradient>
    <linearGradient id="epidermis" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdf3f5"/><stop offset="1" stop-color="#f9e2e6"/></linearGradient>
    <linearGradient id="top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#fbe9ec"/></linearGradient>
    <clipPath id="front"><rect x="20" y="110" width="480" height="350"/></clipPath>
    <clipPath id="top-shape"><polygon points="20,110 500,110 570,60 90,60"/></clipPath>
    <clipPath id="epidermis-shape"><path d="${epidermisShape}"/></clipPath>
  </defs>`;
}

/** The right side, in shade: the same three layers as plain bands. */
function side() {
  const band = (top, bottom, color) =>
    tag("polygon", { points: `500,${round(top)} 570,${round(top - 50)} 570,${round(bottom - 50)} 500,${round(bottom)}`, fill: color });
  return band(110, 132, "#f1dbe0") + band(132, junction(500), "#f0d3d9") + band(junction(500), 460, "#d98d9e");
}

/** The top: the skin's surface, with a loose net of fine lines. */
function top() {
  let lines = "";
  for (let i = 0; i < 26; i++) {
    const x = 20 + rand() * 560;
    const y = 60 + rand() * 50;
    const length = 30 + rand() * 50;
    const angle = (rand() > 0.5 ? 0.25 : -0.5) + (rand() - 0.5) * 0.3;
    lines += tag("line", { x1: round(x), y1: round(y), x2: round(x + Math.cos(angle) * length), y2: round(y + Math.sin(angle) * length) });
  }
  return (
    tag("polygon", { points: "20,110 500,110 570,60 90,60", fill: "url(#top)" }) +
    `<g clip-path="url(#top-shape)" stroke="#eccdd3" stroke-width="0.8">${lines}</g>`
  );
}

/** The dermis: wavy collagen bundles, a few fibroblast cells, a capillary loop in each bump. */
function dermis() {
  let out = tag("rect", { x: 20, y: 110, width: 480, height: 350, fill: "url(#dermis)" });

  for (let i = 0; i < 6; i++) {
    const y = 300 + i * 26 + rand() * 8;
    const wave = 6 + rand() * 6;
    let d = `M10 ${round(y)}`;
    for (let x = 10; x <= 510; x += 60) {
      const bend = (i % 2 ? wave : -wave) * (rand() > 0.5 ? 1 : -1);
      d += ` Q ${x + 30} ${round(y + bend)} ${x + 60} ${round(y + (rand() - 0.5) * 6)}`;
    }
    out += tag("path", { d, fill: "none", stroke: "#d27a8e", "stroke-opacity": 0.3, "stroke-width": 1.6, "stroke-linecap": "round" });
    out += tag("path", { d, fill: "none", stroke: "#fff", "stroke-opacity": 0.35, "stroke-width": 0.8, transform: "translate(0 4)" });
  }

  for (let i = 0; i < 14; i++) {
    out += tag("ellipse", { cx: round(40 + rand() * 440), cy: round(290 + rand() * 160), rx: 4.5, ry: 1.6, fill: "#c9677c", "fill-opacity": 0.35 });
  }

  for (let k = 0; k < 5; k++) {
    const x = 20 + (k + 0.5) * 96; // the top of a bump
    const y = round(junction(x) + 8);
    out += tag("path", {
      d: `M${x - 6} ${y + 40} C ${x - 6} ${y + 6}, ${x - 2} ${y}, ${x} ${y} S ${x + 6} ${y + 6}, ${x + 6} ${y + 40}`,
      fill: "none", stroke: "#c4506a", "stroke-opacity": 0.42, "stroke-width": 1.3, "stroke-linecap": "round",
    });
  }
  return out;
}

/** The epidermis: cells round at the bottom, flatter and wider towards the surface. */
function epidermis() {
  let cells = "";
  const rows = 7;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1); // 0 at the bottom row, 1 at the top
    const rx = 12 + t * 9;
    const ry = 10 - t * 5.5;
    let x = 20 - rx + (r % 2) * rx;
    while (x < 520) {
      const bottom = junction(x);
      const y = bottom - 12 - r * ((bottom - 138) / rows) + (rand() - 0.5) * 3;
      const width = rx * (0.85 + rand() * 0.3);
      const height = ry * (0.85 + rand() * 0.3);
      cells += tag("ellipse", {
        cx: round(x), cy: round(y), rx: round(width), ry: round(height),
        fill: "#fff", "fill-opacity": round(0.45 - t * 0.15), stroke: "#e08a97", "stroke-opacity": 0.28,
      });
      cells += tag("ellipse", {
        cx: round(x + (rand() - 0.5) * 3), cy: round(y), rx: round(2.6 - t * 0.8), ry: round(2.4 - t), fill: "#d4788a", "fill-opacity": 0.5,
      });
      x += width * 2 + 1.5;
    }
  }
  return (
    tag("path", { d: epidermisShape, fill: "url(#epidermis)" }) +
    `<g clip-path="url(#epidermis-shape)">${cells}</g>` +
    tag("path", { d: `M20 ${round(junction(20))}${junctionPoints(20, 500)}`, fill: "none", stroke: "#d27a8e", "stroke-opacity": 0.6, "stroke-width": 1.3 })
  );
}

/** The surface layer: thin flat cells stacked like roof tiles. */
function surface() {
  let out = tag("rect", { x: 20, y: 110, width: 480, height: 22, fill: "#fdf3f5" });
  for (let r = 0; r < 3; r++) {
    let x = 20 - rand() * 40;
    while (x < 500) {
      const width = 34 + rand() * 22;
      out += tag("rect", {
        x: round(x), y: 113 + r * 6, width: round(width), height: 4, rx: 2,
        fill: "#fff", "fill-opacity": 0.8, stroke: "#efd3d8", "stroke-width": 0.8,
      });
      x += width + 3;
    }
  }
  return out;
}

/** Thin light edges where the faces meet, so the block reads as one object. */
function edges() {
  return (
    tag("polyline", { points: "20,110 500,110 570,60", fill: "none", stroke: "#fff", "stroke-width": 1.2, "stroke-opacity": 0.9 }) +
    tag("line", { x1: 500, y1: 110, x2: 500, y2: 460, stroke: "#fff", "stroke-width": 1, "stroke-opacity": 0.6 })
  );
}

const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 480" width="600" height="480">` +
  defs() +
  side() +
  top() +
  `<g clip-path="url(#front)">${dermis()}${epidermis()}${surface()}</g>` +
  edges() +
  `</svg>\n`;

const file = new URL("../src/components/skin-diagram.svg", import.meta.url);
writeFileSync(file, svg);
console.log(`Saved ${file.pathname} (${(svg.length / 1024).toFixed(1)} KB)`);
