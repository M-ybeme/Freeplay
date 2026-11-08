import { AIR, REINFORCED, ROCK, type Rect, type Terrain } from "./terrain";

/*
 * Turns terrain cells into pixels, one pixel per cell, into an image the
 * renderer scales onto the screen. Only the area a blast changed is
 * repainted. Exposed edges glow so every crater wall, tunnel roof and
 * overhang reads clearly, even small on a phone.
 *
 * Materials differ in brightness and texture as well as hue, so they tell
 * apart without colour too, and the texture is coarse (blocks of cells)
 * so it survives the field being scaled down three times on a phone:
 * soil is the plain purple gradient, rock is lighter slate in uneven
 * chunks, reinforced ground is bright steel plating with dark seams.
 */

export type RGB = [number, number, number];

export interface TerrainPalette {
  /** Ground colour near the top of the field and at the bottom. */
  top: RGB;
  deep: RGB;
  /** The glowing rim where ground meets air. */
  edge: RGB;
  /** The brightest line, right on the surface. */
  rim: RGB;
  /** Rock near the top and at the bottom. */
  rock: RGB;
  rockDeep: RGB;
  /** Reinforced plating and the seams between plates. */
  steel: RGB;
  seam: RGB;
}

/** Defaults for the materials; the renderer takes the soil colours from the theme. */
export const MATERIAL_COLOURS = {
  rock: [86, 94, 124] as RGB,
  rockDeep: [46, 50, 72] as RGB,
  steel: [150, 166, 190] as RGB,
  seam: [62, 70, 92] as RGB,
};

/** Gems: pale gold with a dark edge, readable on soil, rock, steel and sky alike. */
export const GEM_COLOURS = {
  fill: "#ffe98a",
  edge: "#2a1238",
  glow: "rgba(255, 210, 90, 0.9)",
};

/** A fixed pseudo-random value in [0, 1) for a grid position: texture that never shimmers. */
function hash2(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Size of rock chunks and steel plates, in cells. */
const CHUNK = 6;
const PLATE_W = 16;
const PLATE_H = 8;

function materialBase(m: number, x: number, y: number, depth: number, soil: RGB, pal: TerrainPalette): RGB {
  if (m === ROCK) {
    const c = mix(pal.rock, pal.rockDeep, depth);
    // Uneven chunks: each block of cells a little lighter or darker, offset every other row of blocks.
    const by = Math.floor(y / CHUNK);
    const k = 0.82 + 0.3 * hash2(Math.floor((x + (by & 1) * 3) / CHUNK), by);
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  if (m === REINFORCED) {
    // Plates in staggered rows, with a dark seam round each.
    const row = Math.floor(y / PLATE_H);
    const px = (x + (row & 1) * (PLATE_W / 2)) % PLATE_W;
    if (y % PLATE_H === 0 || px === 0) return pal.seam;
    return pal.steel;
  }
  return soil;
}

/** How far down from an exposed top the glow fades. */
const GLOW_DEPTH = 7;
/** Faint grid lines inside the ground, every this many cells. */
const GRID = 32;

export function hexToRgb(hex: string, fallback: RGB): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * Repaints `rect` (grown a little, since uncovering a cell changes the
 * glow on its neighbours) into `img`, which must be terrain-sized.
 * Returns the area actually painted, for putImageData.
 */
export function paintTerrain(img: ImageData, t: Terrain, rect: Rect, pal: TerrainPalette): Rect {
  const r: Rect = {
    x0: Math.max(0, rect.x0 - 2),
    y0: Math.max(0, rect.y0 - 2),
    x1: Math.min(t.w, rect.x1 + 2),
    y1: Math.min(t.h, rect.y1 + GLOW_DEPTH + 2),
  };
  const { cells, w } = t;
  const data = img.data;
  const air = (x: number, y: number) => y < 0 || (x >= 0 && x < w && y < t.h && cells[y * w + x] === AIR);
  for (let y = r.y0; y < r.y1; y++) {
    const depth = Math.min(1, y / t.h) ** 0.8;
    const soil = mix(pal.top, pal.deep, depth);
    const gridRow = y % GRID === 0;
    for (let x = r.x0; x < r.x1; x++) {
      const o = (y * w + x) * 4;
      const m = cells[y * w + x];
      if (m === AIR) {
        data[o + 3] = 0;
        continue;
      }
      const base = materialBase(m, x, y, depth, soil, pal);
      let up = 0;
      while (up < GLOW_DEPTH && !air(x, y - up - 1)) up++;
      let c: RGB;
      if (up === 0) c = pal.rim;
      else if (up < GLOW_DEPTH) c = mix(base, pal.edge, 0.85 * (1 - up / GLOW_DEPTH) ** 1.5);
      else c = base;
      if (up > 0 && (air(x - 1, y) || air(x + 1, y))) c = mix(c, pal.edge, 0.7);
      else if (up > 0 && air(x, y + 1)) c = mix(c, pal.edge, 0.45);
      else if (up >= GLOW_DEPTH && (gridRow || x % GRID === 0)) c = mix(c, pal.edge, 0.08);
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    }
  }
  return r;
}
