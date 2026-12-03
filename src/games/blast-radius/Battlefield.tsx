import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { dragAim, guideLength, roundAim, type DragAim } from "./aiming";
import { approach, fitCamera, followCamera, prefersFollow, toScreen, toWorld, visibleSpan, type Camera, type Viewport } from "./camera";
import { burstWeapon, damageLabel, jitter, lookOf, shooterOf, shotEnding, type Ending, type Rgb, type WeaponLook } from "./effects";
import type { Gem } from "./gems";
import type { LastShot } from "./logic";
import { GEM_COLOURS, MATERIAL_COLOURS, hexToRgb, paintTerrain, type TerrainPalette } from "./paint";
import type { Aim, ShotSim } from "./shot";
import { DOME_R, HULL_H, TANK_H, TANK_W, muzzle, turretPivot, type PlayerId, type Tank } from "./tanks";
import { AIR, type Rect, type Terrain } from "./terrain";

/*
 * Draws the battlefield on one canvas: a cached sky, the terrain image
 * (repainted only where it changed) placed through the camera, then the
 * tanks, the shell in flight and short-lived blast flashes and damage
 * numbers. Tanks are drawn at true scale, the same box shells hit;
 * names, health bars and the turn marker are drawn at a fixed screen
 * size so they stay readable when the tanks are small.
 *
 * Input on the field: in play, drag anywhere to move the end of the aim
 * guide (see aiming.ts): along the barrel for power, across it to turn.
 * With the development tools on, it blasts, tunnels or adds ground
 * instead. Upright phones get a minimap strip for looking around, so
 * looking never fights with aiming.
 *
 * Feedback on the current player's last shot: a faint copy of the guide
 * they used and a marker where it came down. No trajectory is drawn.
 *
 * Gems (rules 4+) are drawn only once revealed: a hidden gem is never
 * drawn, on the field or the minimap, and the terrain image knows nothing
 * of gems. A gem whose cell a blast removes pops (+value) as it goes,
 * labelled with who collected it.
 *
 * Shot effects (Phase 7d, see effects.ts) come only from the shot's own
 * events, so they show what happened and never change it: each weapon's
 * own trail and blast, a Spike's tunnel, ground crumbling, a ring on a tank
 * that's hit, a flare on one destroyed, damage numbers with their cause in
 * words, and a word where a shot that hurt nobody ended ("No damage",
 * "Blocked", "Off the field"). With reduced motion nothing moves or grows:
 * the same marks appear still, and fade.
 */

export type Tool = "small" | "medium" | "large" | "tunnel" | "dirt" | "rock" | "steel";

export type ToolAction =
  | { kind: "blast"; x: number; y: number }
  | { kind: "tunnel"; x0: number; y0: number; x1: number; y1: number }
  | { kind: "dirt"; x: number; y: number };

export interface FieldWorld {
  terrain: Terrain;
  tanks: Tank[];
  /** Gems in the ground; only revealed ones are drawn. */
  gems?: readonly Gem[];
}

interface Props {
  world: FieldWorld;
  /** Changes whenever the world changed and the frame needs redrawing. */
  version: number;
  /** Hands over the area the terrain changed in since last asked ("all" after a new map). */
  takeDirty: () => Rect | "all" | null;
  /** The shot playing now, if any (read every frame). */
  getSim: () => ShotSim | null;
  /** Each player's barrel angle; the active player's comes from `aim`. */
  aims: readonly [Aim, Aim];
  /** Whose turn it is to aim, or null while a shot plays or the match is over. */
  active: PlayerId | null;
  aim: Aim;
  onAim: (aim: Aim) => void;
  /** The current player's previous shot, if they've had one. */
  lastShot: LastShot | null;
  /** The column the follow view should centre on; `focusKey` changing re-applies it. */
  focusX: number;
  focusKey: number | string;
  overview: boolean;
  /** Keep redrawing every frame (a shot is playing). */
  animating: boolean;
  reducedMotion: boolean;
  onFollowChange: (follow: boolean) => void;
  /** The player looked around by hand (minimap or arrow keys on the field). */
  onPan: () => void;
  /** Development tools: when set, the field edits the ground instead of aiming. */
  tool: Tool | null;
  onTool: (action: ToolAction) => void;
  /**
   * A fortification being placed (rules 5+): the cells it would fill, drawn
   * over the field in the player's colour where it can go, or striped in
   * orange where it can't. Replaces the aim guide while shown.
   */
  plan?: { cells: readonly number[]; ok: boolean } | null;
  /** Deployment (rules 6+): the deploying player's territory, everything outside it dimmed and its edges marked. */
  zone?: { x0: number; x1: number; player: PlayerId } | null;
  /** Buttons either side of the minimap (the row shows only in the follow view). */
  navStart?: ReactNode;
  navEnd?: ReactNode;
  /** The tanks' labels on the field: "P1"/"P2", or "You"/"CPU" solo. */
  names?: readonly [string, string];
  /** Laid over the field's corner: the Help button and first-match tips (they never resize it). */
  overlay?: ReactNode;
}

const CAMERA_EASE = 7;
const FLASH_MS = 420;
const FLOAT_MS = 1300;
const TRAIL = 26;
const NAMES = ["P1", "P2"] as const;

interface Tokens {
  players: [string, string];
  palette: TerrainPalette;
  text: string;
  orange: string;
}

/** Short-lived marks on the field, each from one event of the shot. */
type Fx = { start: number; ms: number } & (
  | { kind: "blast"; x: number; y: number; r: number; look: WeaponLook }
  /** A puff of soil: a Dirt Bomb landing, or a tank landing after a fall. */
  | { kind: "dust"; x: number; y: number; r: number }
  /** A Scatter shell splitting. */
  | { kind: "split"; x: number; y: number }
  /** A Spike's tunnel, glowing along the path it bored. */
  | { kind: "bore"; x0: number; y0: number; x1: number; y1: number; look: WeaponLook }
  /** Unsupported ground crumbling away. */
  | { kind: "collapse"; x: number; y: number; r: number }
  /** A ring round a tank that's just been hurt. */
  | { kind: "hit"; id: PlayerId }
  /** A tank destroyed: a flare in its colour. */
  | { kind: "flare"; id: PlayerId }
  /** Where a shot that hurt nobody ended, in words. */
  | { kind: "note"; ending: Ending }
);

interface Floater {
  id: PlayerId;
  text: string;
  /** The cause in words ("Direct hit", "Fall"), or null for a plain blast. */
  note: string | null;
  start: number;
  cause: string;
}

const SOIL: Rgb = [176, 136, 92];
const rgba = (c: Rgb, a: number) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;

/**
 * Gems collected mid-shot, rising from where they were. Gems taken together (one blast, close by) share a
 * single "+total" label, so a rich pocket reads as one number rather than a pile of overlapping ones.
 */
interface GemPop {
  gems: { x: number; y: number; value: number }[];
  total: number;
  start: number;
  /** Who collected them (the shooter), if known. */
  owner: PlayerId | null;
}

/** How close (cells) and how soon (ms) collected gems must be to share one label. */
const POP_JOIN = { cells: 48, ms: 160 };

/** A gem: a faceted diamond, bigger for more value (value is told by size and the number of facets, not colour). */
function drawGem(ctx: CanvasRenderingContext2D, x: number, y: number, value: number, s: number): void {
  const r = Math.max(4, 2.1 * s) * (0.72 + 0.28 * value);
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.72, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.72, y);
  ctx.closePath();
  ctx.fillStyle = GEM_COLOURS.fill;
  ctx.shadowColor = GEM_COLOURS.glow;
  ctx.shadowBlur = 6;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = GEM_COLOURS.edge;
  ctx.stroke();
  // Facets: one line per point of value above the first.
  ctx.beginPath();
  if (value >= 2) {
    ctx.moveTo(x - r * 0.72, y);
    ctx.lineTo(x + r * 0.72, y);
  }
  if (value >= 3) {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
  }
  ctx.stroke();
}

function readTokens(el: Element): Tokens {
  const css = getComputedStyle(el);
  const tok = (name: string, fb: string) => css.getPropertyValue(name).trim() || fb;
  const edge = hexToRgb(tok("--toxic", "#8cff00"), [140, 255, 0]);
  return {
    players: [tok("--laser-blue", "#00d9ff"), tok("--hot-pink", "#ff2bd6")],
    text: tok("--text", "#f4f1ff"),
    orange: tok("--orange", "#ff8a00"),
    palette: {
      top: [64, 30, 116],
      deep: [20, 12, 44],
      edge: [edge[0] * 0.75, edge[1] * 0.75, edge[2] * 0.75 + 40],
      rim: [Math.min(255, edge[0] + 120), 255, Math.min(255, edge[2] + 150)],
      ...MATERIAL_COLOURS,
    },
  };
}

/** A night sky: gradient, a horizon glow and seeded stars. Drawn once per size. */
function paintSky(canvas: HTMLCanvasElement, w: number, h: number, dpr: number): void {
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#05040d");
  grad.addColorStop(0.65, "#120a26");
  grad.addColorStop(1, "#2a0f3a");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < Math.round((w * h) / 2600); i++) {
    g.globalAlpha = 0.25 + rnd() * 0.55;
    g.fillStyle = "#e9e4ff";
    const r = rnd() < 0.1 ? 1.3 : 0.7;
    g.fillRect(rnd() * w, rnd() * h * 0.8, r, r);
  }
  g.globalAlpha = 1;
}

/** A tank at true scale: the hull and dome fill exactly its hit box. Returns the screen point above it for its label. */
function drawTank(ctx: CanvasRenderingContext2D, tank: Tank, cam: Camera, color: string, angle: number): { x: number; y: number } {
  const s = cam.scale;
  const p = toScreen(cam, tank.x, tank.y);
  const dead = tank.health <= 0;
  const body = dead ? "#4a4560" : color;
  // Barrel, in world angle (independent of the hull's tilt).
  const pivot = toScreen(cam, turretPivot(tank).x, turretPivot(tank).y);
  const tip = toScreen(cam, muzzle(tank, angle).x, muzzle(tank, angle).y);
  ctx.save();
  if (!dead) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
  }
  ctx.strokeStyle = body;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.5, 2.6 * s);
  ctx.beginPath();
  ctx.moveTo(pivot.x, pivot.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.stroke();
  ctx.translate(p.x, p.y);
  ctx.rotate(tank.tilt);
  ctx.scale(s, s);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, -HULL_H, DOME_R, Math.PI, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-TANK_W / 2, 0);
  ctx.lineTo(TANK_W / 2, 0);
  ctx.lineTo(TANK_W / 2 - 3, -HULL_H);
  ctx.lineTo(-TANK_W / 2 + 3, -HULL_H);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(8, 6, 18, 0.7)";
  ctx.fillRect(-TANK_W / 2 + 2.5, -2.6, TANK_W - 5, 1.5);
  ctx.restore();
  const top = Math.min(p.y - (TANK_H + 2) * s, tip.y - 2);
  return { x: p.x, y: top };
}

/** Name, health and (on its turn) a marker above a tank, always the same size on screen. */
function drawLabel(ctx: CanvasRenderingContext2D, x: number, y: number, name: string, health: number, color: string, text: string, active: boolean): void {
  const w = 34;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.font = "700 10px Orbitron, 'Segoe UI', sans-serif";
  ctx.fillStyle = text;
  ctx.fillText(name, x, y - 7);
  ctx.fillStyle = "rgba(8, 6, 18, 0.85)";
  ctx.fillRect(x - w / 2, y - 5, w, 4);
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y - 5, (w * Math.max(0, health)) / 100, 4);
  if (active) {
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 30);
    ctx.lineTo(x + 6, y - 30);
    ctx.lineTo(x, y - 22);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

/** An arrow on the screen's edge pointing at a tank that's out of view. */
function drawPointer(ctx: CanvasRenderingContext2D, vp: Viewport, side: -1 | 1, y: number, name: string, color: string): void {
  const x = side < 0 ? 4 : vp.w - 4;
  const cy = Math.min(vp.h - 18, Math.max(18, y));
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(x, cy);
  ctx.lineTo(x - side * 12, cy - 9);
  ctx.lineTo(x - side * 12, cy + 9);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.font = "700 10px Orbitron, 'Segoe UI', sans-serif";
  ctx.textAlign = side < 0 ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.fillText(name, x - side * 16, cy);
}

/** The dashed aim guide out of the barrel; its length shows the power. Returns its far end. */
function drawGuide(ctx: CanvasRenderingContext2D, cam: Camera, tank: Tank, aim: Aim, color: string, alpha: number): { x: number; y: number } {
  const m = toScreen(cam, muzzle(tank, aim.angle).x, muzzle(tank, aim.angle).y);
  const a = (aim.angle * Math.PI) / 180;
  const len = guideLength(aim.power);
  const end = { x: m.x + Math.cos(a) * len, y: m.y - Math.sin(a) * len };
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(m.x, m.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  return end;
}

/** Where the player's last shot came down: a small cross in a ring. */
function drawImpactMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.moveTo(x - 3.5, y - 3.5);
  ctx.lineTo(x + 3.5, y + 3.5);
  ctx.moveTo(x + 3.5, y - 3.5);
  ctx.lineTo(x - 3.5, y + 3.5);
  ctx.stroke();
  ctx.restore();
}

/** The last shot flew off this side: a double chevron pointing out. */
function drawOffMarker(ctx: CanvasRenderingContext2D, x: number, y: number, side: -1 | 1, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2;
  for (const o of [-3, 3]) {
    ctx.beginPath();
    ctx.moveTo(x + o - side * 4, y - 6);
    ctx.lineTo(x + o + side * 2, y);
    ctx.lineTo(x + o - side * 4, y + 6);
    ctx.stroke();
  }
  ctx.restore();
}

/** While dragging: the aim, next to the guide's end (the finger is usually somewhere else). */
function drawReadout(ctx: CanvasRenderingContext2D, x: number, y: number, aim: Aim, color: string, w: number, h: number): void {
  const text = `${aim.angle <= 90 ? aim.angle : 180 - aim.angle}°  ${aim.power}`;
  ctx.font = "700 11px Orbitron, 'Segoe UI', sans-serif";
  const tw = ctx.measureText(text).width + 10;
  const bx = Math.min(w - tw - 2, Math.max(2, x - tw / 2));
  const by = Math.min(h - 20, Math.max(2, y - 26));
  ctx.fillStyle = "rgba(8, 6, 18, 0.8)";
  ctx.fillRect(bx, by, tw, 17);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + 5, by + 9);
}

/** A projectile: a round shell, a dart pointing along its path (Spike, Breacher), or a lumpy clod (Dirt Bomb). */
function drawHead(ctx: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, look: WeaponLook, s: number): void {
  const r = Math.max(look.size * 0.75, look.size * 0.8 * s);
  ctx.save();
  ctx.fillStyle = look.head2;
  ctx.shadowColor = look.trail;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  if (look.head === "dart") {
    const a = Math.atan2(vy, vx);
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.moveTo(r * 1.8, 0);
    ctx.lineTo(-r * 1.2, -r * 0.6);
    ctx.lineTo(-r * 1.2, r * 0.6);
    ctx.closePath();
  } else if (look.head === "clod") {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const k = r * (0.8 + 0.3 * ((i * 5) % 3) / 2);
      if (i === 0) ctx.moveTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
      else ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
    }
    ctx.closePath();
  } else ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Outlined text, always readable over the sky or the ground. */
function outlined(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, font: string): void {
  ctx.font = font;
  ctx.lineJoin = "round";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(8, 6, 18, 0.92)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/**
 * One shot effect, `el` ms after it began. Restrained: nothing covers the
 * field, nothing flashes more than once, and with reduced motion nothing
 * grows, rises or falls (the same marks show still, then fade).
 */
function drawFx(ctx: CanvasRenderingContext2D, f: Fx, el: number, cam: Camera, vp: Viewport, reduced: boolean, tanks: readonly Tank[], t: Tokens): void {
  const s = cam.scale;
  const k = Math.min(1, el / f.ms);
  ctx.save();
  switch (f.kind) {
    case "blast": {
      const { look } = f;
      const c0 = toScreen(cam, f.x, f.y);
      const kf = Math.min(1, el / FLASH_MS);
      const base = Math.max(2, f.r * s * look.flash);
      if (kf < 1) {
        const r = base * (reduced ? 1 : 0.55 + 0.6 * kf);
        const g = ctx.createRadialGradient(c0.x, c0.y, 0, c0.x, c0.y, r);
        g.addColorStop(0, rgba(look.blast[0], 0.95 * (1 - kf)));
        g.addColorStop(0.45, rgba(look.blast[1], 0.75 * (1 - kf)));
        g.addColorStop(1, rgba(look.blast[2], 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(c0.x, c0.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Shock rings: the Mortar's one, the Heavy Mortar's two (moving, so not with reduced motion).
      if (!reduced) {
        for (let i = 0; i < look.rings; i++) {
          const q = (el - 40 - i * 150) / 420;
          if (q <= 0 || q >= 1) continue;
          ctx.strokeStyle = rgba(look.blast[1], 0.7 * (1 - q));
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(c0.x, c0.y, base * (0.7 + 0.8 * q), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // The Breacher cuts: a star of four lines through the burst.
      if (look.star && kf < 1) {
        ctx.strokeStyle = rgba(look.blast[0], 0.9 * (1 - kf));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const len = base * (reduced ? 1.2 : 0.8 + 0.6 * kf);
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 8 + (i * Math.PI) / 4;
          ctx.moveTo(c0.x - Math.cos(a) * len, c0.y - Math.sin(a) * len);
          ctx.lineTo(c0.x + Math.cos(a) * len, c0.y + Math.sin(a) * len);
        }
        ctx.stroke();
      }
      // The Heavy Mortar throws soil out of its crater.
      if (look.debris && !reduced) {
        ctx.fillStyle = rgba(SOIL, 0.9 * (1 - k));
        for (let i = 0; i < look.debris; i++) {
          const a = Math.PI * (1.1 + 0.8 * jitter(f.x, f.y, i));
          const d = base * (0.5 + 0.9 * k * (0.6 + 0.6 * jitter(f.y, f.x, i)));
          const sz = 1.5 + jitter(f.x, i, f.y);
          ctx.fillRect(c0.x + Math.cos(a) * d, c0.y + Math.sin(a) * d + base * 0.8 * k * k, sz, sz);
        }
      }
      break;
    }
    case "dust": {
      const c0 = toScreen(cam, f.x, f.y);
      const r = Math.max(4, f.r * s) * (reduced ? 1 : 0.6 + 0.6 * k);
      const g = ctx.createRadialGradient(c0.x, c0.y, 0, c0.x, c0.y, r);
      g.addColorStop(0, `rgba(226, 196, 150, ${(0.85 * (1 - k)).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(150, 110, 70, ${(0.6 * (1 - k)).toFixed(3)})`);
      g.addColorStop(1, "rgba(90, 64, 40, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c0.x, c0.y, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "split": {
      // Where the Scatter shell opened into its fan: a small amber ring.
      const c0 = toScreen(cam, f.x, f.y);
      ctx.strokeStyle = `rgba(255, 194, 61, ${(0.9 * (1 - k)).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c0.x, c0.y, reduced ? 8 : 4 + 12 * k, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "bore": {
      // The Spike's tunnel glows for a moment along the path it bored, so the penetration reads.
      const a = toScreen(cam, f.x0, f.y0);
      const b = toScreen(cam, f.x1, f.y1);
      ctx.strokeStyle = f.look.trail;
      ctx.globalAlpha = 0.85 * (1 - k);
      ctx.shadowColor = f.look.trail;
      ctx.shadowBlur = 8;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(2, 2.4 * s);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      break;
    }
    case "collapse": {
      // Ground that lost its support crumbling: soil dust drifting down where it fell.
      for (let i = 0; i < 8; i++) {
        const x = f.x + (jitter(f.x, f.y, i) - 0.5) * f.r * 1.6;
        const y = f.y + (jitter(f.y, f.x, i) - 0.5) * f.r * 0.8 + (reduced ? 0 : f.r * 0.7 * k);
        const c0 = toScreen(cam, x, y);
        const r = Math.max(3, (f.r * 0.22 + jitter(i, f.x, f.y) * f.r * 0.18) * s);
        ctx.fillStyle = `rgba(176, 136, 92, ${(0.55 * (1 - k)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(c0.x, c0.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "hit": {
      // A ring round the tank that was hurt, once.
      const tank = tanks[f.id];
      const c0 = toScreen(cam, tank.x, tank.y - TANK_H / 2);
      ctx.strokeStyle = `rgba(255, 246, 224, ${(0.9 * (1 - k)).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c0.x, c0.y, (TANK_W * 0.6 * s + 6) * (reduced ? 1 : 1 + 0.5 * k), 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "flare": {
      // A tank destroyed: a flare in its colour, and the word.
      const tank = tanks[f.id];
      const color = t.players[f.id];
      const c0 = toScreen(cam, tank.x, tank.y - TANK_H / 2);
      const q = Math.min(1, el / 700);
      if (q < 1) {
        const r = reduced ? 26 : 10 + 34 * q;
        const g = ctx.createRadialGradient(c0.x, c0.y, 0, c0.x, c0.y, r);
        g.addColorStop(0, `rgba(255, 246, 224, ${(0.7 * (1 - q)).toFixed(3)})`);
        g.addColorStop(0.5, color);
        g.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.globalAlpha = 0.8 * (1 - q);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(c0.x, c0.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 1 - q;
        ctx.beginPath();
        ctx.arc(c0.x, c0.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = Math.min(1, 2.5 * (1 - k));
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      outlined(ctx, "DESTROYED", Math.min(vp.w - 40, Math.max(40, c0.x)), c0.y - 78, color, "800 12px Orbitron, 'Segoe UI', sans-serif");
      break;
    }
    case "note": {
      // Where a shot that hurt nobody ended: one word, briefly.
      const e = f.ending;
      const c0 = toScreen(cam, e.x, e.y);
      ctx.font = "700 11px Orbitron, 'Segoe UI', sans-serif";
      const text = e.label.toUpperCase();
      const tw = ctx.measureText(text).width;
      const x = Math.min(vp.w - 6 - tw / 2, Math.max(6 + tw / 2, c0.x));
      // Above the burst, unless a tank's name tag is there: then just below it, in the ground (the outline keeps it readable).
      const above = Math.max(18, c0.y - 18);
      const clash = tanks.some((tk) => {
        if (tk.health <= 0) return false;
        const ts = toScreen(cam, tk.x, tk.y);
        return Math.abs(ts.x - x) < tw / 2 + 28 && above > ts.y - 70 && above - 14 < ts.y + 6;
      });
      const y = Math.min(vp.h - 6, clash ? c0.y + 30 : above);
      ctx.globalAlpha = Math.min(1, 2.5 * (1 - k));
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      outlined(ctx, text, x, y, e.kind === "blocked" ? "#bfe9ff" : "#d8d2f0", "700 11px Orbitron, 'Segoe UI', sans-serif");
      break;
    }
  }
  ctx.restore();
}

export function Battlefield(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const layer = useRef<{ canvas: HTMLCanvasElement; img: ImageData; terrain: Terrain } | null>(null);
  const sky = useRef<{ canvas: HTMLCanvasElement; key: string } | null>(null);
  const tokens = useRef<Tokens | null>(null);
  const cam = useRef<Camera | null>(null);
  const size = useRef<Viewport & { dpr: number }>({ w: 0, h: 0, dpr: 1 });
  const focus = useRef(props.focusX);
  const needsDraw = useRef(true);
  const follow = useRef(false);
  const miniDrag = useRef(false);
  /** The drag under way: which pointer, where it was last, and the aim with fractions kept. */
  const drag = useRef<{ id: number; x: number; y: number; aim: DragAim } | null>(null);
  const tunnel = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  // Effects, driven by the events of the shot playing now.
  const seen = useRef<{ sim: ShotSim | null; count: number; shooter: PlayerId | null; gems: number; ended: boolean }>({ sim: null, count: 0, shooter: null, gems: 0, ended: false });
  /** A fading trail behind each projectile of the current shot (a Scatter fan has several). */
  const trail = useRef<Map<object, { look: WeaponLook; pts: { x: number; y: number }[] }>>(new Map());
  const fx = useRef<Fx[]>([]);
  const floaters = useRef<Floater[]>([]);
  const gemPops = useRef<GemPop[]>([]);
  /** Gems already popped, for the gem list they belong to. */
  const popped = useRef<{ gems: readonly Gem[] | undefined; sim: ShotSim | null; ids: Set<number> }>({ gems: undefined, sim: null, ids: new Set() });

  useEffect(() => {
    propsRef.current = props;
    needsDraw.current = true;
  });

  useEffect(() => {
    focus.current = props.focusX;
    needsDraw.current = true;
  }, [props.focusKey, props.focusX]);

  // Size tracking.
  useEffect(() => {
    const el = wrap.current!;
    // Layout size, not getBoundingClientRect: the cabinet's power-on
    // animation scales the screen, and that transform mustn't leak in.
    const ro = new ResizeObserver(() => {
      size.current = { w: el.clientWidth, h: el.clientHeight, dpr: Math.min(2, window.devicePixelRatio || 1) };
      const c = canvas.current!;
      c.width = Math.round(size.current.w * size.current.dpr);
      c.height = Math.round(size.current.h * size.current.dpr);
      cam.current = null; // snap, don't ease, after a resize
      needsDraw.current = true;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The draw loop: cheap when idle, since it only draws when something changed.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const p = propsRef.current;
      const c = canvas.current;
      const { w, h, dpr } = size.current;
      if (!c || w === 0 || h === 0) return;
      const vp = { w, h };
      const W = p.world.terrain.w;
      const H = p.world.terrain.h;
      tokens.current ??= readTokens(c);
      const t = tokens.current;

      // Pick up what the shot did since last frame: trail, flashes, damage numbers.
      const sim = p.getSim();
      if (sim !== seen.current.sim) {
        // Only a shot has projectiles from the start (a build or an edit settles ground, and has none).
        seen.current = { sim, count: 0, shooter: sim ? shooterOf(sim) : null, gems: 0, ended: false };
        trail.current = new Map();
      }
      if (sim) {
        for (const e of sim.events.slice(seen.current.count)) {
          if (e.kind === "explode" && e.radius > 0) {
            const look = lookOf(burstWeapon(sim, e).id);
            fx.current.push({ kind: "blast", x: e.x, y: e.y, r: e.radius, look, start: now, ms: FLASH_MS + look.rings * 180 });
          }
          if (e.kind === "mound") fx.current.push({ kind: "dust", x: e.x, y: e.y - 4, r: 18 + Math.min(14, Math.sqrt(e.cells) / 2), start: now, ms: 900 });
          if (e.kind === "split") fx.current.push({ kind: "split", x: e.x, y: e.y, start: now, ms: 420 });
          if (e.kind === "bore") fx.current.push({ kind: "bore", x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, look: lookOf(sim.weapon.id), start: now, ms: 900 });
          if (e.kind === "collapse") fx.current.push({ kind: "collapse", x: e.x, y: e.y, r: Math.min(40, Math.max(6, Math.sqrt(e.cells) * 1.2)), start: now, ms: 1100 });
          if (e.kind === "land" && e.distance >= 3) {
            const tank = p.world.tanks[e.id];
            fx.current.push({ kind: "dust", x: tank.x, y: tank.y, r: 8, start: now, ms: 600 });
          }
          if (e.kind === "damage") {
            floaters.current.push({ id: e.id, text: damageLabel(e).main, note: damageLabel(e).note, start: now, cause: e.cause });
            fx.current.push({ kind: "hit", id: e.id, start: now, ms: 450 });
          }
          if (e.kind === "destroyed") fx.current.push({ kind: "flare", id: e.id, start: now, ms: 1400 });
        }
        seen.current.count = sim.events.length;
        // A gem whose cell has just been blown away pops: it's being collected. Gems already gone when this shot
        // began never pop; ones taken by this shot still do, even if the match recorded them (the shot can end in
        // the very frame its blast lands) before this frame was drawn.
        const gems = p.world.gems;
        if (popped.current.gems !== gems || popped.current.sim !== sim) {
          popped.current = { gems, sim, ids: new Set((gems ?? []).filter((g) => g.taken !== null).map((g) => g.id)) };
        }
        for (const gem of gems ?? []) {
          if (gem.taken === "lost" || popped.current.ids.has(gem.id) || p.world.terrain.cells[gem.y * W + gem.x] !== AIR || sim?.crumbled?.has(gem.y * W + gem.x)) continue;
          popped.current.ids.add(gem.id);
          const near = gemPops.current.find((f) => now - f.start < POP_JOIN.ms && f.gems.some((o) => Math.hypot(o.x - gem.x, o.y - gem.y) < POP_JOIN.cells));
          if (near) {
            near.gems.push({ x: gem.x, y: gem.y, value: gem.value });
            near.total += gem.value;
          } else {
            gemPops.current.push({ gems: [{ x: gem.x, y: gem.y, value: gem.value }], total: gem.value, start: now, owner: seen.current.shooter });
          }
          seen.current.gems += gem.value;
        }
        // A shot over that hurt nobody: one word where it ended.
        if (sim.phase === "done" && !seen.current.ended) {
          seen.current.ended = true;
          const ending = seen.current.shooter !== null ? shotEnding(sim, seen.current.gems) : null;
          if (ending) fx.current.push({ kind: "note", ending, start: now, ms: 1500 });
        }
        if (sim.shells.length > 0) {
          let sum = 0;
          for (const sh of sim.shells) {
            let tr = trail.current.get(sh);
            if (!tr) trail.current.set(sh, (tr = { look: lookOf((sh.weapon ?? sim.weapon).id), pts: [] }));
            tr.pts.push({ x: sh.x, y: sh.y });
            if (tr.pts.length > Math.min(TRAIL, tr.look.length)) tr.pts.shift();
            sum += sh.x;
          }
          // The camera follows the middle of whatever is still flying.
          focus.current = sum / sim.shells.length;
        }
      }
      fx.current = fx.current.filter((f) => now - f.start < f.ms);
      floaters.current = floaters.current.filter((f) => now - f.start < FLOAT_MS);
      gemPops.current = gemPops.current.filter((f) => now - f.start < FLOAT_MS);
      const effects = fx.current.length > 0 || floaters.current.length > 0 || gemPops.current.length > 0;

      const wantsFollow = prefersFollow(vp, W, H);
      if (wantsFollow !== follow.current) {
        follow.current = wantsFollow;
        p.onFollowChange(wantsFollow);
      }
      const target = wantsFollow && !p.overview ? followCamera(vp, W, H, focus.current) : fitCamera(vp, W, H);
      const prev = cam.current;
      const snap = !prev || p.reducedMotion || miniDrag.current;
      const next = snap ? target : approach(prev, target, 1 - Math.exp(-dt * CAMERA_EASE));
      const moving = !prev || next.x !== prev.x || next.scale !== prev.scale;
      cam.current = next;

      // Terrain image: rebuilt for a new map, otherwise patched where it changed.
      const dirty = p.takeDirty();
      if (!layer.current || layer.current.terrain !== p.world.terrain) {
        const lc = document.createElement("canvas");
        lc.width = W;
        lc.height = H;
        const img = new ImageData(W, H);
        layer.current = { canvas: lc, img, terrain: p.world.terrain };
        paintTerrain(img, p.world.terrain, { x0: 0, y0: 0, x1: W, y1: H }, t.palette);
        lc.getContext("2d")!.putImageData(img, 0, 0);
        needsDraw.current = true;
      } else if (dirty) {
        const L = layer.current;
        const r = paintTerrain(L.img, p.world.terrain, dirty === "all" ? { x0: 0, y0: 0, x1: W, y1: H } : dirty, t.palette);
        L.canvas.getContext("2d")!.putImageData(L.img, 0, 0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        needsDraw.current = true;
      }

      if (!needsDraw.current && !moving && !p.animating && !effects) return;
      needsDraw.current = false;

      const ctx = c.getContext("2d")!;
      const skyKey = `${c.width}x${c.height}`;
      if (!sky.current || sky.current.key !== skyKey) {
        const sc = document.createElement("canvas");
        paintSky(sc, w, h, dpr);
        sky.current = { canvas: sc, key: skyKey };
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(sky.current.canvas, 0, 0);

      const s = next.scale;
      ctx.setTransform(dpr * s, 0, 0, dpr * s, -next.x * s * dpr, -next.y * s * dpr);
      ctx.imageSmoothingEnabled = s * dpr < 1.5;
      ctx.drawImage(layer.current.canvas, 0, 0);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [x0, x1] = visibleSpan(next, vp);

      // Revealed gems still in the ground.
      for (const gem of p.world.gems ?? []) {
        if (!gem.revealed || gem.taken !== null || gem.x < x0 - 8 || gem.x > x1 + 8) continue;
        if (p.world.terrain.cells[gem.y * W + gem.x] === AIR) continue; // going now
        const gp = toScreen(next, gem.x + 0.5, gem.y + 0.5);
        drawGem(ctx, gp.x, gp.y, gem.value, s);
      }

      // Deployment: the territory the player may set up and build in.
      if (p.zone) {
        const a = toScreen(next, p.zone.x0, 0).x;
        const b = toScreen(next, p.zone.x1 + 1, 0).x;
        ctx.save();
        ctx.fillStyle = "rgba(5, 3, 12, 0.5)";
        if (a > 0) ctx.fillRect(0, 0, a, h);
        if (b < w) ctx.fillRect(b, 0, w - b, h);
        ctx.strokeStyle = t.players[p.zone.player];
        ctx.globalAlpha = 0.8;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 5]);
        for (const x of [a, b]) {
          if (x <= 0 || x >= w) continue;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        ctx.restore();
      }

      // A fortification being placed.
      if (p.plan && p.active !== null) {
        ctx.save();
        ctx.setTransform(dpr * s, 0, 0, dpr * s, -next.x * s * dpr, -next.y * s * dpr);
        ctx.fillStyle = p.plan.ok ? t.players[p.active] : t.orange;
        for (const i of p.plan.cells) {
          const y = (i / W) | 0;
          const x = i - y * W;
          if (x < x0 - 2 || x > x1 + 2) continue;
          // Where it can't go: every other diagonal stripe left out, so it reads as "no" without relying on colour.
          if (!p.plan.ok && ((x + y) >> 2) % 2 === 0) continue;
          ctx.globalAlpha = 0.55;
          ctx.fillRect(x, y, 1, 1);
        }
        ctx.restore();
      }

      // The current player's last shot: where it came down, and (faintly) the guide they used.
      const aiming = p.active !== null && p.tool === null && !p.plan ? p.active : null;
      const lastShot = aiming !== null ? p.lastShot : null;
      if (aiming !== null && lastShot?.at) {
        const color = t.players[aiming];
        const at = toScreen(next, lastShot.at.x, lastShot.at.y);
        if (lastShot.off !== 0) {
          // It flew off the field: a marker on that edge of the field (or of the view, if nearer).
          const edge = toScreen(next, lastShot.off < 0 ? 0 : W, 0).x;
          const x = Math.min(w - 10, Math.max(10, edge - lastShot.off * 10));
          drawOffMarker(ctx, x, Math.min(h - 14, Math.max(14, at.y)), lastShot.off, color);
        } else if (at.x >= -8 && at.x <= w + 8) drawImpactMarker(ctx, at.x, at.y, color);
      }
      if (aiming !== null) {
        const tank = p.world.tanks[aiming];
        if (lastShot && (lastShot.aim.angle !== p.aim.angle || lastShot.aim.power !== p.aim.power)) {
          drawGuide(ctx, next, tank, lastShot.aim, t.players[aiming], 0.3);
        }
        // Aim guide: a dashed line out of the barrel, longer with more power. Not the path.
        const tip = drawGuide(ctx, next, tank, p.aim, t.players[aiming], 0.9);
        if (drag.current) drawReadout(ctx, tip.x, tip.y, p.aim, t.text, w, h);
      }

      for (const tank of p.world.tanks) {
        const color = t.players[tank.id];
        const sp = toScreen(next, tank.x, tank.y);
        if (tank.x < x0 - TANK_W / 2 || tank.x > x1 + TANK_W / 2) {
          drawPointer(ctx, vp, tank.x < x0 ? -1 : 1, sp.y - 10, (p.names ?? NAMES)[tank.id], color);
          continue;
        }
        const angle = tank.id === p.active ? p.aim.angle : p.aims[tank.id].angle;
        const top = drawTank(ctx, tank, next, color, angle);
        drawLabel(ctx, top.x, top.y, (p.names ?? NAMES)[tank.id], tank.health, color, t.text, tank.id === p.active);
      }

      // Each projectile and a short fading trail, in its weapon's own colour, width and length.
      ctx.lineCap = "round";
      for (const { look, pts } of trail.current.values()) {
        ctx.strokeStyle = look.trail;
        ctx.lineWidth = look.width;
        for (let i = 1; i < pts.length; i++) {
          const a = toScreen(next, pts[i - 1].x, pts[i - 1].y);
          const b = toScreen(next, pts[i].x, pts[i].y);
          ctx.globalAlpha = (i / pts.length) * 0.75;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      for (const shell of sim?.shells ?? []) {
        if (shell.bore) continue; // underground
        const look = lookOf((shell.weapon ?? sim!.weapon).id);
        const sp = toScreen(next, shell.x, shell.y);
        // Above the top of the view: a marker on the top edge, so it's never lost.
        if (sp.y < 0 && sp.x > -4 && sp.x < w + 4) {
          ctx.fillStyle = look.trail;
          ctx.beginPath();
          ctx.moveTo(sp.x, 3);
          ctx.lineTo(sp.x - 6, 12);
          ctx.lineTo(sp.x + 6, 12);
          ctx.closePath();
          ctx.fill();
        }
        drawHead(ctx, sp.x, sp.y, shell.vx, shell.vy, look, Math.max(1, s));
      }

      // Shot effects, oldest first: blasts, dust, tunnels, crumbling ground, hits, flares, endings.
      for (const f of fx.current) drawFx(ctx, f, now - f.start, next, vp, p.reducedMotion, p.world.tanks, t);

      // Collected gems rise from where each was; each group gets one "+total" just above its highest gem.
      for (const f of gemPops.current) {
        const k = (now - f.start) / FLOAT_MS;
        const rise = p.reducedMotion ? 0 : 26 * k;
        ctx.globalAlpha = Math.min(1, 2.2 * (1 - k));
        let right = -Infinity;
        let top = Infinity;
        let mid = 0;
        for (const gem of f.gems) {
          const gp = toScreen(next, gem.x + 0.5, gem.y + 0.5);
          drawGem(ctx, gp.x, gp.y - 10 - rise, gem.value, Math.max(1, s));
          right = Math.max(right, gp.x);
          top = Math.min(top, gp.y);
          mid += gp.x / f.gems.length;
        }
        // Who collected them, in words (their colour too, never alone).
        const label = f.owner !== null ? `+${f.total} ${(p.names ?? NAMES)[f.owner]}` : `+${f.total}`;
        const single = f.gems.length === 1;
        ctx.font = "800 13px Orbitron, 'Segoe UI', sans-serif";
        ctx.textAlign = single ? "left" : "center";
        ctx.textBaseline = "middle";
        const lx = single ? right + 8 : mid;
        const ly = single ? top - 10 - rise : top - 28 - rise;
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(8, 6, 18, 0.9)";
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = GEM_COLOURS.fill;
        ctx.fillText(label, lx, ly);
        if (f.owner !== null) {
          // An underline in the collector's colour.
          const tw = ctx.measureText(label).width;
          const ux = single ? lx : lx - tw / 2;
          ctx.fillStyle = t.players[f.owner];
          ctx.fillRect(ux, ly + 8, tw, 2);
        }
      }
      ctx.globalAlpha = 1;

      // Damage numbers rise from the tank that took them.
      const stack = [0, 0];
      for (const f of floaters.current) {
        const tank = p.world.tanks[f.id];
        const k = (now - f.start) / FLOAT_MS;
        const sp = toScreen(next, tank.x, tank.y - TANK_H);
        const rise = p.reducedMotion ? 0 : 22 * k;
        ctx.globalAlpha = Math.min(1, 2.2 * (1 - k));
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.lineJoin = "round";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(8, 6, 18, 0.92)";
        const y = sp.y - 40 - rise - stack[f.id] * 20;
        // The cause in words beside the number: "−30 Direct hit", "−6 Fall".
        ctx.font = "800 16px Orbitron, 'Segoe UI', sans-serif";
        const nw = ctx.measureText(f.text).width;
        ctx.font = "700 10px Orbitron, 'Segoe UI', sans-serif";
        const cw = f.note ? ctx.measureText(f.note.toUpperCase()).width + 5 : 0;
        const x0 = Math.min(w - 4 - (nw + cw) / 2, Math.max(4 + (nw + cw) / 2, sp.x)) - (nw + cw) / 2;
        ctx.textAlign = "left";
        ctx.font = "800 16px Orbitron, 'Segoe UI', sans-serif";
        ctx.strokeText(f.text, x0, y);
        ctx.fillStyle = f.cause === "fall" ? t.orange : "#fff6e0";
        ctx.fillText(f.text, x0, y);
        if (f.note) {
          ctx.font = "700 10px Orbitron, 'Segoe UI', sans-serif";
          ctx.lineWidth = 3;
          ctx.strokeText(f.note.toUpperCase(), x0 + nw + 5, y - 2);
          ctx.fillStyle = f.cause === "direct" ? "#fff6e0" : t.orange;
          ctx.fillText(f.note.toUpperCase(), x0 + nw + 5, y - 2);
        }
        stack[f.id]++;
      }
      ctx.globalAlpha = 1;

      const tun = tunnel.current;
      if (tun) {
        const a = toScreen(next, tun.x0, tun.y0);
        const b = toScreen(next, tun.x1, tun.y1);
        ctx.strokeStyle = t.text;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      drawMinimap(next, vp, W, H);
    };

    const drawMinimap = (view: Camera, vp: Viewport, W: number, H: number) => {
      const m = mini.current;
      const L = layer.current;
      const t = tokens.current;
      if (!m || !L || !t || m.clientWidth === 0) return;
      const dpr = size.current.dpr;
      const mw = Math.round(m.clientWidth * dpr);
      const mh = Math.round(m.clientHeight * dpr);
      if (m.width !== mw || m.height !== mh) {
        m.width = mw;
        m.height = mh;
      }
      const g = m.getContext("2d")!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = "#07050f";
      g.fillRect(0, 0, mw, mh);
      g.imageSmoothingEnabled = true;
      g.drawImage(L.canvas, 0, 0, W, H, 0, 0, mw, mh);
      const [a, b] = visibleSpan(view, vp);
      g.strokeStyle = t.text;
      g.lineWidth = 1.5 * dpr;
      g.strokeRect((Math.max(0, a) / W) * mw + dpr, dpr, ((Math.min(W, b) - Math.max(0, a)) / W) * mw - 2 * dpr, mh - 2 * dpr);
      const p = propsRef.current;
      // Revealed gems only, like the field.
      g.fillStyle = GEM_COLOURS.fill;
      for (const gem of p.world.gems ?? []) {
        if (!gem.revealed || gem.taken !== null) continue;
        const k = (1 + 0.5 * gem.value) * dpr;
        g.fillRect((gem.x / W) * mw - k / 2, (gem.y / H) * mh - k / 2, k, k);
      }
      for (const tank of p.world.tanks) {
        g.fillStyle = t.players[tank.id];
        g.beginPath();
        g.arc((tank.x / W) * mw, (Math.min(H, tank.y) / H) * mh - 3 * dpr, 4 * dpr, 0, Math.PI * 2);
        g.fill();
      }
      const last = p.active !== null && p.tool === null ? p.lastShot : null;
      if (p.active !== null && last?.at) {
        const mx = (Math.min(W, Math.max(0, last.at.x)) / W) * mw;
        const my = (Math.min(H, Math.max(0, last.at.y)) / H) * mh;
        const k = 3 * dpr;
        g.strokeStyle = t.players[p.active];
        g.lineWidth = 1.5 * dpr;
        g.beginPath();
        g.moveTo(mx - k, my - k);
        g.lineTo(mx + k, my + k);
        g.moveTo(mx + k, my - k);
        g.lineTo(mx - k, my + k);
        g.stroke();
      }
      for (const shell of p.getSim()?.shells ?? []) {
        g.fillStyle = t.orange;
        g.fillRect((shell.x / W) * mw - 2 * dpr, Math.max(0, (shell.y / H) * mh) - 2 * dpr, 4 * dpr, 4 * dpr);
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ---------- Field input: aiming, or the development tools ---------- */

  const worldPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const view = cam.current ?? fitCamera(size.current, props.world.terrain.w, props.world.terrain.h);
    return toWorld(view, e.clientX - box.left, e.clientY - box.top);
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (props.tool === null) {
      // One finger aims; a second one is ignored rather than fighting the first.
      if (props.active === null || drag.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, aim: { ...props.aim } };
      needsDraw.current = true;
      return;
    }
    if (props.active === null) return; // edits wait for the shot to finish
    const p = worldPoint(e);
    if (props.tool === "tunnel") {
      e.currentTarget.setPointerCapture(e.pointerId);
      tunnel.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      needsDraw.current = true;
    } else if (props.tool === "dirt" || props.tool === "rock" || props.tool === "steel") props.onTool({ kind: "dirt", x: p.x, y: p.y });
    else props.onTool({ kind: "blast", x: p.x, y: p.y });
  };

  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (d) {
      if (e.pointerId !== d.id) return;
      if (props.active === null) {
        drag.current = null;
        return;
      }
      d.aim = dragAim(d.aim, e.clientX - d.x, e.clientY - d.y);
      d.x = e.clientX;
      d.y = e.clientY;
      const next = roundAim(d.aim);
      if (next.angle !== props.aim.angle || next.power !== props.aim.power) props.onAim(next);
      return;
    }
    if (!tunnel.current) return;
    const p = worldPoint(e);
    tunnel.current = { ...tunnel.current, x1: p.x, y1: p.y };
    needsDraw.current = true;
  };

  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current && e.pointerId !== drag.current.id) return;
    drag.current = null;
    const t = tunnel.current;
    tunnel.current = null;
    needsDraw.current = true;
    if (t) props.onTool({ kind: "tunnel", ...t });
  };

  const onKey = (e: KeyboardEvent<HTMLCanvasElement>) => {
    // On the field itself, [ and ] look around (arrows aim; see the game's keys).
    if (e.key !== "[" && e.key !== "]") return;
    e.preventDefault();
    focus.current = Math.min(props.world.terrain.w, Math.max(0, focus.current + (e.key === "[" ? -90 : 90)));
    needsDraw.current = true;
    props.onPan();
  };

  /* ---------- Minimap: tap or drag to look around ---------- */

  const miniFocus = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    focus.current = ((e.clientX - box.left) / box.width) * props.world.terrain.w;
    needsDraw.current = true;
    props.onPan();
  };

  return (
    <div className="br-field">
      <div className="br-field__view" ref={wrap}>
        <canvas
          ref={canvas}
          className={`br-field__canvas${props.tool ? " br-field__canvas--edit" : ""}`}
          tabIndex={0}
          aria-label={
            import.meta.env.DEV && props.tool
              ? "Battlefield. Development tools are on: tap the ground to change it."
              : "Battlefield. Drag to aim: along the barrel for power, across it to turn. Arrow keys aim and set power, Space fires."
          }
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onKeyDown={onKey}
        />
        {props.overlay}
      </div>
      <div className="br-field__nav">
        {props.navStart}
        <canvas
          ref={mini}
          className="br-field__minimap"
          role="img"
          aria-label="Overview of the whole battlefield. Tap or drag to look around."
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            miniDrag.current = true;
            miniFocus(e);
          }}
          onPointerMove={(e) => miniDrag.current && miniFocus(e)}
          onPointerUp={() => (miniDrag.current = false)}
          onPointerCancel={() => (miniDrag.current = false)}
        />
        {props.navEnd}
      </div>
    </div>
  );
}
