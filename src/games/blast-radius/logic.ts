import { deriveSeed, makeRng } from "./rng";
import { DAMAGE_CAUSES, MAX_WIND, runShot, startSettle, startShot, type Aim, type ShotSim } from "./shot";
import { CLASSIC_RULES, CURRENT_RULES, isRulesId, rulesFor, type Rules, type RulesId } from "./rules";
import { placeTank, type PlayerId, type Tank } from "./tanks";
import { PRESETS, REINFORCED, ROCK, SOIL, addCircle, carveCapsule, carveCircle, generateBattlefield, type Preset, type Rect, type Terrain } from "./terrain";

/*
 * A match: two players take turns firing until one (or neither) is left.
 * Everything that happens in a match follows from its seed and the list
 * of what each player did, so a saved match is just those, replayed.
 */

export type PresetChoice = Preset | "random";
export type Winner = PlayerId | "draw" | null;

export const NAMES = ["Player 1", "Player 2"] as const;

/** Each player starts aimed up and towards the other side. */
export const DEFAULT_AIMS: readonly [Aim, Aim] = [
  { angle: 45, power: 55 },
  { angle: 135, power: 55 },
];

/** Changes to the ground made with the development tools. */
export type TerrainEdit =
  | { kind: "crater"; x: number; y: number; r: number }
  | { kind: "tunnel"; x0: number; y0: number; x1: number; y1: number; r: number }
  /** Adds ground: soil unless `material` says rock or reinforced. */
  | { kind: "dirt"; x: number; y: number; r: number; material?: number };

/** Materials the development tools can add. */
export const EDIT_MATERIALS: readonly number[] = [SOIL, ROCK, REINFORCED];

export type LogEntry = { kind: "shot"; angle: number; power: number } | { kind: "edit"; edit: TerrainEdit };

/**
 * What a player's last shot did, shown on their next turn so a miss tells
 * them something: the aim they used and where the shell came down (or
 * which side it left the field by). Not where it would land now: the wind
 * and the ground will have changed.
 */
export interface LastShot {
  aim: Aim;
  /** Where it exploded, or where it was last seen if it flew off the field; null if it never came down. */
  at: { x: number; y: number } | null;
  /** Which side it left the field by: -1 left, 1 right, 0 it didn't. */
  off: -1 | 0 | 1;
}

export interface Match {
  /** The rules this match is played with; fixed for its whole life (see rules.ts). */
  rules: Rules;
  seed: number;
  choice: PresetChoice;
  preset: Preset;
  terrain: Terrain;
  tanks: Tank[];
  turn: PlayerId;
  /** How many turns have been taken. */
  turnNumber: number;
  /** -MAX_WIND to MAX_WIND; negative blows left. */
  wind: number;
  /** Each player's last aim, so their next turn starts from it. */
  aims: [Aim, Aim];
  /** Each player's last shot, for feedback on their next turn. */
  lastShots: [LastShot | null, LastShot | null];
  winner: Winner;
  log: LogEntry[];
}

/** Wind for a turn: calm sometimes, mostly light, now and then strong. Same seed and turn, same wind. */
export function windFor(seed: number, turnNumber: number): number {
  const rng = makeRng(deriveSeed(seed, 5000 + turnNumber));
  if (rng() < 0.15) return 0;
  const strength = Math.max(1, Math.round(MAX_WIND * rng() ** 1.5));
  return rng() < 0.5 ? -strength : strength;
}

export function newMatch(seed: number, choice: PresetChoice = "random", rules: Rules = CURRENT_RULES): Match {
  const b = generateBattlefield(seed, choice, undefined, undefined, { rock: rules.rock });
  return {
    rules,
    seed,
    choice,
    preset: b.preset,
    terrain: b.terrain,
    tanks: b.spawns.map((x, i) => placeTank(b.terrain, i as PlayerId, x)),
    turn: 0,
    turnNumber: 0,
    wind: windFor(seed, 0),
    aims: [{ ...DEFAULT_AIMS[0] }, { ...DEFAULT_AIMS[1] }],
    lastShots: [null, null],
    winner: null,
    log: [],
  };
}

export function winnerOf(tanks: readonly Tank[]): Winner {
  const alive = tanks.filter((t) => t.health > 0);
  if (alive.length === tanks.length) return null;
  return alive.length === 1 ? alive[0].id : "draw";
}

export function clampAim(aim: Aim): Aim {
  return { angle: Math.max(0, Math.min(180, Math.round(aim.angle))), power: Math.max(1, Math.min(100, Math.round(aim.power))) };
}

/** The current player fires. The shot plays out on the match's own ground and tanks. */
export function fire(match: Match, aim: Aim): ShotSim {
  const a = clampAim(aim);
  match.aims[match.turn] = a;
  match.log.push({ kind: "shot", angle: a.angle, power: a.power });
  return startShot(match.terrain, match.tanks, match.turn, a, match.wind, undefined, match.rules);
}

/** Where a finished shot came down, for the shooter's next turn. */
export function lastShotOf(sim: ShotSim, aim: Aim): LastShot {
  const explode = sim.events.find((e) => e.kind === "explode");
  if (explode) return { aim: { ...aim }, at: { x: explode.x, y: explode.y }, off: 0 };
  const leave = sim.events.find((e) => e.kind === "leave");
  if (leave) return { aim: { ...aim }, at: { x: leave.x, y: leave.y }, off: leave.x < sim.terrain.w / 2 ? -1 : 1 };
  return { aim: { ...aim }, at: null, off: 0 };
}

/** After a shot has finished: note what it did, then decide the match, or pass the turn and change the wind. */
export function finishTurn(match: Match, sim: ShotSim): void {
  match.lastShots[match.turn] = lastShotOf(sim, match.aims[match.turn]);
  match.winner = winnerOf(match.tanks);
  if (match.winner !== null) return;
  match.turn = match.turn === 0 ? 1 : 0;
  match.turnNumber += 1;
  match.wind = windFor(match.seed, match.turnNumber);
}

/** Applies a development edit and returns the settling it causes, or null if nothing changed. */
export function applyEdit(match: Match, edit: TerrainEdit): ShotSim | null {
  const t = match.terrain;
  let changed: Rect | null;
  if (edit.kind === "crater") changed = carveCircle(t, edit.x, edit.y, edit.r);
  else if (edit.kind === "dirt") changed = addCircle(t, edit.x, edit.y, edit.r, edit.material ?? SOIL);
  else changed = carveCapsule(t, edit.x0, edit.y0, edit.x1, edit.y1, edit.r);
  if (!changed) return null;
  match.log.push({ kind: "edit", edit });
  const sim = startSettle(t, match.tanks, match.rules);
  sim.dirty = changed;
  return sim;
}

/** After an edit has settled: an edit can drop a tank to its death, but never passes the turn. */
export function finishEdit(match: Match): void {
  match.winner = winnerOf(match.tanks);
}

/* ---------- Telling the players what happened ---------- */

function list(parts: string[]): string {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** One or two sentences on what a finished shot did. */
export function describeShot(sim: ShotSim, shooter: PlayerId | null): string {
  const out: string[] = [];
  const who = (id: PlayerId) => (id === shooter ? `${NAMES[id]} (self)` : NAMES[id]);
  if (sim.events.some((e) => e.kind === "leave")) out.push("The shell flew off the field.");
  else if (sim.events.some((e) => e.kind === "fizzle")) out.push("The shell never came down.");
  const explode = sim.events.find((e) => e.kind === "explode");
  const totals = sim.tanks.map(() => Object.fromEntries(DAMAGE_CAUSES.map((c) => [c, 0])) as Record<(typeof DAMAGE_CAUSES)[number], number>);
  for (const e of sim.events) if (e.kind === "damage") totals[e.id][e.cause] += e.amount;
  const hits: string[] = [];
  for (const t of sim.tanks) {
    const d = totals[t.id];
    const parts: string[] = [];
    if (d.direct) parts.push(`direct hit, ${d.direct}`);
    if (d.blast) parts.push(`${d.blast} from the blast`);
    if (d.fall) parts.push(`${d.fall} from the fall`);
    if (parts.length) hits.push(`${who(t.id)}: ${parts.join(", ")}`);
  }
  if (explode && hits.length === 0) out.push(shooter === null ? "No damage." : "Missed.");
  if (hits.length) out.push(`${hits.join(". ")}.`);
  const destroyed = sim.events.filter((e) => e.kind === "destroyed").map((e) => NAMES[(e as { id: PlayerId }).id]);
  if (destroyed.length) out.push(`${list(destroyed)} destroyed!`);
  return out.join(" ");
}

/* ---------- Saving ---------- */

/**
 * Version 1 (Phases 3-4) has no rules field: it's always the classic
 * rules, and a classic match keeps being saved that way. Version 2 says
 * which rules it's played with.
 */
export type SavedMatch = { version: 1; seed: number; choice: PresetChoice; log: LogEntry[] } | { version: 2; rules: RulesId; seed: number; choice: PresetChoice; log: LogEntry[] };

export function saveOf(match: Match): SavedMatch {
  const base = { seed: match.seed, choice: match.choice, log: match.log.slice() };
  return match.rules.id === 1 ? { version: 1, ...base } : { version: 2, rules: match.rules.id, ...base };
}

export function rulesOf(saved: SavedMatch): Rules {
  return saved.version === 1 ? CLASSIC_RULES : rulesFor(saved.rules);
}

function isEdit(e: unknown): e is TerrainEdit {
  const v = e as TerrainEdit;
  if (!v || typeof v !== "object" || typeof v.r !== "number") return false;
  if (v.kind === "tunnel") return [v.x0, v.y0, v.x1, v.y1].every(Number.isFinite);
  if (v.kind === "dirt" && v.material !== undefined && !EDIT_MATERIALS.includes(v.material)) return false;
  return (v.kind === "crater" || v.kind === "dirt") && Number.isFinite(v.x) && Number.isFinite(v.y);
}

export function isSavedMatch(v: unknown): v is SavedMatch {
  const s = v as SavedMatch;
  return (
    !!s &&
    (s.version === 1 || (s.version === 2 && isRulesId(s.rules))) &&
    Number.isInteger(s.seed) &&
    (s.choice === "random" || (PRESETS as readonly string[]).includes(s.choice)) &&
    Array.isArray(s.log) &&
    s.log.every((e) => (e?.kind === "shot" ? Number.isFinite(e.angle) && Number.isFinite(e.power) : e?.kind === "edit" && isEdit(e.edit)))
  );
}

/** Rebuilds a match by replaying its log; the physics is deterministic, so it ends exactly where it was. */
export function restore(saved: SavedMatch): Match {
  const match = newMatch(saved.seed, saved.choice, rulesOf(saved));
  for (const entry of saved.log) {
    if (match.winner !== null) break;
    if (entry.kind === "shot") {
      const sim = runShot(fire(match, { angle: entry.angle, power: entry.power }));
      finishTurn(match, sim);
    } else {
      const sim = applyEdit(match, entry.edit);
      if (sim) runShot(sim);
      finishEdit(match);
    }
  }
  return match;
}
