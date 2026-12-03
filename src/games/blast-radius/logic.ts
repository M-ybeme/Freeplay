import { ammoIn, itemIn, shopItems, type AmmoId, type AmmoStock, type ShopId } from "./armory";
import { applyOrders, campBuy, campBuyProblem, copyCamp, isDeployOrders, type Camp, type DeployOrders } from "./deploy";
import { applyBuild, planBuild, type BuildPlan, type FortId } from "./fortify";
import { addGems, settleGems, type Gem, type Mining } from "./gems";
import { deriveSeed, makeRng } from "./rng";
import { DAMAGE_CAUSES, MAX_WIND, runShot, startSettle, startShot, type Aim, type ShotSim } from "./shot";
import { CLASSIC_RULES, CURRENT_RULES, fortIn, isRulesId, rulesFor, weaponIn, type Rules, type RulesId } from "./rules";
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

/**
 * What happened, in order. A shot (`weapon` is the weapon's id, given
 * whenever the rules offer a choice) or a build is a turn's action and
 * passes the turn; a purchase doesn't (rules 5+: fortifications, and from
 * rules 7 rounds of premium ammunition too). An edit or a grant comes
 * from the development tools and never passes the turn: a grant gives a
 * player gems, for trying the shop without mining first.
 */
export type LogEntry =
  | { kind: "shot"; angle: number; power: number; weapon?: string }
  | { kind: "edit"; edit: TerrainEdit }
  | { kind: "buy"; item: ShopId }
  | { kind: "build"; item: FortId; x: number }
  | { kind: "grant"; player: PlayerId; amount: number }
  | ({ kind: "deploy"; player: PlayerId } & DeployOrders);

/**
 * How a match is set up beyond its rules (rules 6+): starting gems, for
 * now. Saved with the match; a later Training or Custom Duel mode can set
 * more here without new rules. Anything left out takes the rules' default.
 */
export interface MatchSetup {
  startGems?: number;
}

/** How many of each fortification a player holds, bought but not yet built. */
export type Stock = Record<FortId, number>;

const emptyStock = (): Stock => ({ earthwork: 0, wall: 0, bunker: 0 });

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
  /**
   * Rules with a choice of weapons (3+) also note the weapon, the wind it
   * flew in, where every part of it burst (a Scatter fan has several) and
   * where a Scatter shell split. `at` is then the middle fragment's burst,
   * the one that followed the shell's own path.
   */
  weapon?: string;
  wind?: number;
  bursts?: { x: number; y: number }[];
  split?: { x: number; y: number };
  /** Rules with gems (4+): the value of the gems the shot collected, and how many it uncovered. */
  mined?: number;
  found?: number;
}

/** The computer opponent of a solo match: always Player 2, at a level 1-10. */
export interface Opponent {
  player: 1;
  level: number;
}

export function isOpponent(v: unknown): v is Opponent {
  const o = v as Opponent;
  return !!o && typeof o === "object" && o.player === 1 && Number.isInteger(o.level) && o.level >= 1 && o.level <= 10;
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
  /** Each player's chosen weapon (an id from the rules' arsenal); kept between turns like the aim. */
  weapons: [string, string];
  /** Each player's last shot, for feedback on their next turn. */
  lastShots: [LastShot | null, LastShot | null];
  /** The gems in the ground (empty under rules without them; see gems.ts). */
  gems: Gem[];
  /**
   * The gems each player has to spend. Always: purse + spent = collected
   * (see gems.ts gemLedger) + granted.
   */
  purse: [number, number];
  /** Gems each player has spent in the shop (rules 5+). */
  spent: [number, number];
  /** Gems each player was given by the development tools. */
  granted: [number, number];
  /** Gems each player started with (rules 6+). Always: purse + spent = collected + granted + allowance. */
  allowance: [number, number];
  /** How the match was set up (rules 6+). */
  setup: MatchSetup;
  /**
   * Round 0 (rules 6+) while it lasts: each player's committed orders, kept
   * apart until both are in; null once the battle has begun (or under rules
   * without deployment).
   */
  deploy: { orders: [DeployOrders | null, DeployOrders | null] } | null;
  /** Fortifications each player has bought and not yet built (rules 5+). */
  stock: [Stock, Stock];
  /** Rounds of premium ammunition each player has bought and not yet fired (rules 7+; public once round 0 is over). */
  ammo: [AmmoStock, AmmoStock];
  winner: Winner;
  log: LogEntry[];
  /** Solo play (Phase 6c): which player the computer controls, and at what level. Absent in a 2-player match. Replay never reads it. */
  opponent?: Opponent;
}

/** Classic wind (rules 1-2), fresh every turn: calm sometimes, mostly light, now and then strong. Same seed and turn, same wind. */
export function windFor(seed: number, turnNumber: number): number {
  const rng = makeRng(deriveSeed(seed, 5000 + turnNumber));
  if (rng() < 0.15) return 0;
  const strength = Math.max(1, Math.round(MAX_WIND * rng() ** 1.5));
  return rng() < 0.5 ? -strength : strength;
}

/*
 * The evolving wind (rules 3+): it starts light and each turn moves at
 * most two points from where it was, usually by one or not at all, and
 * leans back towards calm the stronger it gets. So the wind for your next
 * shot is near the wind for this one, but not the same: two turns on it
 * has usually moved 0-2 points. Same seed, same winds.
 */

/** The wind at the start of a match under the evolving wind. */
export function firstWind(seed: number): number {
  const rng = makeRng(deriveSeed(seed, 6000));
  return Math.round((rng() * 2 - 1) * 4);
}

/** The wind for turn `turnNumber` (1+) given the turn before's. */
export function nextWind(seed: number, turnNumber: number, prev: number): number {
  const rng = makeRng(deriveSeed(seed, 6000 + turnNumber));
  const r = rng();
  const size = r < 0.38 ? 0 : r < 0.86 ? 1 : 2;
  if (size === 0) return prev;
  // Leaning back towards calm: at full strength only 1 in 6 steps go further.
  const up = rng() < 0.5 - (prev / MAX_WIND) * 0.34;
  return Math.max(-MAX_WIND, Math.min(MAX_WIND, prev + (up ? size : -size)));
}

/** The evolving wind for any turn, worked out from the start. */
export function windWalk(seed: number, turnNumber: number): number {
  let w = firstWind(seed);
  for (let n = 1; n <= turnNumber; n++) w = nextWind(seed, n, w);
  return w;
}

export function newMatch(seed: number, choice: PresetChoice = "random", rules: Rules = CURRENT_RULES, setup: MatchSetup = {}): Match {
  const b = generateBattlefield(seed, choice, undefined, undefined, { rock: rules.rock, outcrops: rules.outcrops, settle: rules.collapse });
  const gems = rules.gems ? addGems(b) : [];
  const start = rules.deployment ? Math.max(0, Math.floor(setup.startGems ?? rules.deployment.startGems)) : 0;
  return {
    rules,
    seed,
    choice,
    preset: b.preset,
    terrain: b.terrain,
    tanks: b.spawns.map((x, i) => placeTank(b.terrain, i as PlayerId, x)),
    turn: 0,
    turnNumber: 0,
    wind: rules.wind === "walk" ? firstWind(seed) : windFor(seed, 0),
    aims: [{ ...DEFAULT_AIMS[0] }, { ...DEFAULT_AIMS[1] }],
    weapons: [rules.arsenal[0].id, rules.arsenal[0].id],
    lastShots: [null, null],
    gems,
    purse: [start, start],
    spent: [0, 0],
    granted: [0, 0],
    allowance: [start, start],
    setup: rules.deployment ? { ...setup } : {},
    deploy: rules.deployment ? { orders: [null, null] } : null,
    stock: [emptyStock(), emptyStock()],
    ammo: [{}, {}],
    winner: null,
    log: [],
  };
}

/** Turns left before the turn limit ends the match (null with no limit). */
export function turnsLeft(match: Match): number | null {
  return match.rules.turnLimit === null ? null : Math.max(0, match.rules.turnLimit - match.turnNumber);
}

/** Whether a finished match ended on the turn limit rather than with a tank destroyed. */
export function endedOnTime(match: Match): boolean {
  return match.winner !== null && match.tanks.every((t) => t.health > 0);
}

export function winnerOf(tanks: readonly Tank[]): Winner {
  const alive = tanks.filter((t) => t.health > 0);
  if (alive.length === tanks.length) return null;
  return alive.length === 1 ? alive[0].id : "draw";
}

export function clampAim(aim: Aim): Aim {
  return { angle: Math.max(0, Math.min(180, Math.round(aim.angle))), power: Math.max(1, Math.min(100, Math.round(aim.power))) };
}

/** Why the current player can't fire weapon `id`, or null: the rules must have it, and a premium weapon needs a round held (rules 7+). */
export function weaponProblem(match: Match, id: string, player: PlayerId = match.turn): string | null {
  const w = weaponIn(match.rules, id);
  if (!w) return "There's no such weapon in this match.";
  if (ammoIn(match.rules, id) && (match.ammo[player][id as AmmoId] ?? 0) < 1) return `You have no ${w.name} rounds: buy one first.`;
  return null;
}

/** Chooses the current player's weapon (ignored if the rules don't have it, or it's premium and they hold none). */
export function chooseWeapon(match: Match, id: string): void {
  if (weaponProblem(match, id) === null) match.weapons[match.turn] = id;
}

/**
 * The current player fires their chosen weapon (or `weapon`, if given and
 * in the rules). The shot plays out on the match's own ground and tanks.
 */
export function fire(match: Match, aim: Aim, weapon?: string): ShotSim {
  const a = clampAim(aim);
  const p = match.turn;
  match.aims[p] = a;
  if (weapon !== undefined) chooseWeapon(match, weapon);
  // The chosen weapon can always be fired (chooseWeapon and the line below see to it), so a shot is never refused.
  if (weaponProblem(match, match.weapons[p]) !== null) match.weapons[p] = match.rules.arsenal[0].id;
  const w = weaponIn(match.rules, match.weapons[p]) ?? match.rules.arsenal[0];
  // Logs of rules without a choice stay exactly as they were written.
  match.log.push(match.rules.arsenal.length > 1 ? { kind: "shot", angle: a.angle, power: a.power, weapon: w.id } : { kind: "shot", angle: a.angle, power: a.power });
  // A premium round is used up; with the last gone, back to the first basic weapon.
  const ammo = ammoIn(match.rules, w.id);
  if (ammo) {
    match.ammo[p][ammo.id] = (match.ammo[p][ammo.id] ?? 0) - 1;
    if (match.ammo[p][ammo.id] === 0) match.weapons[p] = match.rules.arsenal[0].id;
  }
  return startShot(match.terrain, match.tanks, p, a, match.wind, w, match.rules);
}

/** Where a finished shot came down, for the shooter's next turn. `detail` adds what rules 3+ note (see LastShot). */
export function lastShotOf(sim: ShotSim, aim: Aim, detail = false): LastShot {
  const base = ((): LastShot => {
    const bursts = sim.events.filter((e) => e.kind === "explode");
    if (detail && sim.weapon.split) {
      // The middle of the fan followed the shell's own path.
      const mid = (sim.weapon.split.count - 1) / 2;
      const centre = bursts.find((e) => e.frag === mid);
      if (centre) return { aim: { ...aim }, at: { x: centre.x, y: centre.y }, off: 0 };
    }
    const explode = bursts[0];
    if (explode) return { aim: { ...aim }, at: { x: explode.x, y: explode.y }, off: 0 };
    const leave = sim.events.find((e) => e.kind === "leave");
    if (leave) return { aim: { ...aim }, at: { x: leave.x, y: leave.y }, off: leave.x < sim.terrain.w / 2 ? -1 : 1 };
    return { aim: { ...aim }, at: null, off: 0 };
  })();
  if (!detail) return base;
  const out: LastShot = { ...base, weapon: sim.weapon.id, wind: sim.wind, bursts: sim.events.flatMap((e) => (e.kind === "explode" ? [{ x: e.x, y: e.y }] : [])) };
  const split = sim.events.find((e) => e.kind === "split");
  if (split) out.split = { x: split.x, y: split.y };
  return out;
}

/**
 * After a shot has finished: collect and reveal gems (rules 4+), note what
 * it did, then decide the match, or pass the turn and change the wind.
 * Returns what the shot did to the gems, or null under rules without them.
 */
export function finishTurn(match: Match, sim: ShotSim): Mining | null {
  const last = lastShotOf(sim, match.aims[match.turn], match.rules.arsenal.length > 1);
  let mining: Mining | null = null;
  if (match.rules.gems) {
    mining = settleGems(match.gems, match.terrain, match.turn, sim.crumbled);
    match.purse[match.turn] += mining.value;
    last.mined = mining.value;
    last.found = mining.revealed.length;
  }
  match.lastShots[match.turn] = last;
  decideOrPass(match);
  return mining;
}

/** Decides the match, or passes the turn and changes the wind. */
function decideOrPass(match: Match): void {
  match.winner = winnerOf(match.tanks);
  if (match.winner !== null) return;
  match.turn = match.turn === 0 ? 1 : 0;
  match.turnNumber += 1;
  const limit = match.rules.turnLimit;
  if (limit !== null && match.turnNumber >= limit) {
    const [a, b] = match.tanks.map((t) => t.health);
    match.winner = a === b ? "draw" : a > b ? 0 : 1;
    return;
  }
  match.wind = match.rules.wind === "walk" ? nextWind(match.seed, match.turnNumber, match.wind) : windFor(match.seed, match.turnNumber);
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

/** After an edit has settled: an edit can drop a tank to its death, but never passes the turn. Gems it destroys are lost to both players. */
export function finishEdit(match: Match): void {
  if (match.rules.gems) settleGems(match.gems, match.terrain, "lost");
  match.winner = winnerOf(match.tanks);
}

/* ---------- The shop and building (rules 5+) ---------- */

/** "a wall", "an earthwork". */
const an = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;

/**
 * Why `player` can't buy `item` now, or null if they can: a fortification,
 * or (rules 7+) a round of premium ammunition. Buying doesn't use the
 * turn's action; only the gems and what they hold matter.
 */
export function buyProblem(match: Match, item: ShopId, player: PlayerId = match.turn): string | null {
  const items = shopItems(match.rules);
  if (!itemIn(items, item)) return "There's no shop in this match.";
  if (match.winner !== null) return "The match is over.";
  if (match.deploy) return "Deployment isn't over yet.";
  return campBuyProblem(match, items, player, item);
}

/** The current player buys `item`, if they can. Doesn't pass the turn. Returns whether they did. */
export function buy(match: Match, item: ShopId): boolean {
  if (buyProblem(match, item) !== null) return false;
  campBuy(match, shopItems(match.rules), match.turn, item);
  match.log.push({ kind: "buy", item });
  return true;
}

/** Where `player` would build `item` with its middle at column x, and whether they can: they must hold one, and the ground must allow it. */
export function buildPlanFor(match: Match, item: FortId, x: number, player: PlayerId = match.turn): BuildPlan {
  const plan = planBuild(match.terrain, match.tanks, player, item, x);
  const f = fortIn(match.rules, item);
  if (!f) return { ...plan, ok: false, reason: "There's no shop in this match." };
  if (match.winner !== null) return { ...plan, ok: false, reason: "The match is over." };
  if (match.deploy) return { ...plan, ok: false, reason: "Deployment isn't over yet." };
  if (match.stock[player][item] < 1) return { ...plan, ok: false, reason: `Buy ${an(f.name)} first.` };
  return plan;
}

/**
 * The current player builds `item` there: their action for the turn. Returns
 * the settling it starts (nothing falls: building only fills open air), or
 * null if it can't be built. Call finishBuild when it has settled.
 */
export function build(match: Match, item: FortId, x: number): ShotSim | null {
  const plan = buildPlanFor(match, item, x);
  if (!plan.ok) return null;
  const changed = applyBuild(match.terrain, plan);
  match.stock[match.turn][item] -= 1;
  match.log.push({ kind: "build", item, x: Math.round(x) });
  const sim = startSettle(match.terrain, match.tanks, match.rules);
  sim.dirty = changed;
  return sim;
}

/** After a build: like a shot, it ends the turn. */
export function finishBuild(match: Match): void {
  decideOrPass(match);
}

/** Development: gives a player gems (logged, so replays agree). */
export function grant(match: Match, player: PlayerId, amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) return;
  match.purse[player] += amount;
  match.granted[player] += amount;
  match.log.push({ kind: "grant", player, amount });
}

/* ---------- Round 0: deployment (rules 6+) ---------- */

/** Who deploys next, or null once deployment is over (or the rules have none). */
export function deployer(match: Match): PlayerId | null {
  if (!match.deploy) return null;
  return match.deploy.orders[0] === null ? 0 : 1;
}

/**
 * `player`'s orders carried out on a private copy of the match as it
 * stands (the other player's orders, committed or not, are never in it).
 * For drafting: what the player sees while deciding, and whether the
 * orders can all be done.
 */
export function draftDeployment(match: Match, player: PlayerId, orders: DeployOrders): { camp: Camp; problem: { at: number; reason: string } | null } {
  const camp = copyCamp(match, !orders.actions.some((a) => a.kind === "build"));
  const problem = match.rules.deployment && match.rules.shop ? applyOrders(camp, match.rules.deployment, shopItems(match.rules), player, orders) : { at: -1, reason: "There's no deployment in this match." };
  return { camp, problem };
}

/**
 * The deploying player commits their orders. Nothing changes on the field
 * until both have: then Player 1's orders and Player 2's are carried out
 * together and the battle begins with Player 1 to fire. Returns why not,
 * or null if committed.
 */
export function commitDeployment(match: Match, orders: DeployOrders): string | null {
  const player = deployer(match);
  if (player === null || !match.deploy) return "Deployment is over.";
  const { problem } = draftDeployment(match, player, orders);
  if (problem) return problem.reason;
  const copy: DeployOrders = { x: orders.x, actions: orders.actions.map((a) => ({ ...a })) };
  match.deploy.orders[player] = copy;
  match.log.push({ kind: "deploy", player, ...copy });
  if (player === 0) {
    match.turn = 1;
    return null;
  }
  // Both in: the reveal. Territories don't overlap, so each player's orders do on the shared field just what they did on their own copy.
  const [a, b] = match.deploy.orders as [DeployOrders, DeployOrders];
  applyOrders(match, match.rules.deployment!, shopItems(match.rules), 0, a);
  applyOrders(match, match.rules.deployment!, shopItems(match.rules), 1, b);
  match.deploy = null;
  match.turn = 0;
  return null;
}

/* ---------- Telling the players what happened ---------- */

const gemWord = (n: number) => (n === 1 ? "gem" : "gems");

/**
 * Who the players are, in words (Phase 7a). Two people sharing a screen are
 * "Player 1" and "Player 2"; in a solo match the person is "you" and the
 * other tank is the computer, with the verbs to match ("you fire", "the
 * computer fires").
 */
export interface Voice {
  /** Each seat as the subject of a sentence: "Player 1", "You", "The computer". */
  subject: readonly [string, string];
  /** Each seat on its own, as a label or after a colon: "Player 1", "You", "Computer". */
  label: readonly [string, string];
  /** Each seat in two or three letters, where space is short: "P1", "You", "CPU". */
  short: readonly [string, string];
  /** The person's seat in a solo match (verbs take "you" forms), or null with two players. */
  you: PlayerId | null;
}

export const SEATS: Voice = Object.freeze({ subject: NAMES, label: NAMES, short: ["P1", "P2"] as const, you: null });

/** How a match speaks of its players: seats with two people, "you" and the computer in a solo match. */
export function voiceOf(m: Pick<Match, "opponent">): Voice {
  if (!m.opponent) return SEATS;
  const cpu = m.opponent.player;
  const pick = <T,>(you: T, it: T): [T, T] => (cpu === 1 ? [you, it] : [it, you]);
  return { subject: pick("You", "The computer"), label: pick("You", "Computer"), short: pick("You", "CPU"), you: cpu === 1 ? 0 : 1 };
}

/** "You fire" / "Player 1 fires": the subject with its verb, the plain form for "you". */
export function says(v: Voice, id: PlayerId, verb: string, youVerb: string): string {
  return `${v.subject[id]} ${v.you === id ? youVerb : verb}`;
}

/** What a shot did to the gems, in a sentence (empty if nothing). */
export function describeMining(m: Mining | null, shooter: PlayerId, v: Voice = SEATS): string {
  if (!m) return "";
  const out: string[] = [];
  if (m.value > 0) out.push(`${says(v, shooter, "collects", "collect")} ${m.value} ${gemWord(m.value)}.`);
  if (m.revealed.length > 0) out.push(m.revealed.length === 1 ? "A gem is uncovered." : `${m.revealed.length} gems are uncovered.`);
  if (m.lost.length > 0) out.push(m.lost.length === 1 ? "A gem falls away with the ground." : `${m.lost.length} gems fall away with the ground.`);
  return out.join(" ");
}

function list(parts: string[]): string {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** One or two sentences on what a finished shot did. */
export function describeShot(sim: ShotSim, shooter: PlayerId | null, v: Voice = SEATS): string {
  const out: string[] = [];
  const who = (id: PlayerId) => (id === shooter ? `${v.label[id]} (self)` : v.label[id]);
  const left = sim.events.filter((e) => e.kind === "leave").length;
  const fragments = sim.events.some((e) => e.kind === "split");
  if (left > 0 && fragments) out.push(left === 1 ? "A fragment flew off the field." : `${left} fragments flew off the field.`);
  else if (left > 0) out.push("The shell flew off the field.");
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
  const mound = sim.events.find((e) => e.kind === "mound");
  if (mound) out.push(mound.cells > 0 ? "The Dirt Bomb raised a mound of soil." : "The soil found nowhere to settle.");
  else if (explode && hits.length === 0) out.push(shooter === null ? "No damage." : "Missed.");
  if (hits.length) out.push(`${hits.join(". ")}.`);
  if (sim.events.some((e) => e.kind === "collapse")) out.push("Ground with nothing under it crumbles away.");
  const destroyed = sim.events.filter((e) => e.kind === "destroyed").map((e) => (e as { id: PlayerId }).id);
  // "Your tank" reads as a headline where "You destroyed!" wouldn't.
  if (destroyed.length) out.push(`${list(destroyed.map((id) => (v.you === id ? "Your tank" : v.label[id])))} destroyed!`);
  return out.join(" ");
}

/* ---------- Saving ---------- */

/**
 * Version 1 (Phases 3-4) has no rules field: it's always the classic
 * rules, and a classic match keeps being saved that way. Version 2 says
 * which rules it's played with.
 */
export type SavedMatch =
  | { version: 1; seed: number; choice: PresetChoice; log: LogEntry[] }
  | { version: 2; rules: RulesId; seed: number; choice: PresetChoice; log: LogEntry[]; setup?: MatchSetup; opponent?: Opponent };

export function saveOf(match: Match): SavedMatch {
  const base = { seed: match.seed, choice: match.choice, log: match.log.slice() };
  if (match.rules.id === 1) return { version: 1, ...base };
  // The setup only appears where it says something, so saves of earlier rules keep their exact shape.
  // So does the opponent: it is written only for solo matches.
  const saved: SavedMatch = Object.keys(match.setup).length ? { version: 2, rules: match.rules.id, ...base, setup: { ...match.setup } } : { version: 2, rules: match.rules.id, ...base };
  return match.opponent ? { ...saved, opponent: { ...match.opponent } } : saved;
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
  if (!s || !(s.version === 1 || (s.version === 2 && isRulesId(s.rules)))) return false;
  const rules = rulesOf(s);
  if (s.version === 2 && s.opponent !== undefined && !isOpponent(s.opponent)) return false;
  if (s.version === 2 && s.setup !== undefined) {
    const st = s.setup;
    if (!rules.deployment || typeof st !== "object" || st === null) return false;
    if (st.startGems !== undefined && !(Number.isInteger(st.startGems) && st.startGems >= 0 && st.startGems <= 999)) return false;
  }
  // Under rules with deployment, the log opens with Player 1's orders then Player 2's, and has none after.
  if (Array.isArray(s.log)) {
    const deploys = s.log.map((e, i) => (e?.kind === "deploy" ? i : -1)).filter((i) => i >= 0);
    if (!rules.deployment && deploys.length) return false;
    if (rules.deployment && !deploys.every((i, k) => i === k && (s.log[i] as { player: unknown }).player === k)) return false;
    if (rules.deployment && s.log.length > deploys.length && deploys.length < 2) return false;
  }
  const shotOk = (e: { angle: unknown; power: unknown; weapon?: unknown }) =>
    Number.isFinite(e.angle) && Number.isFinite(e.power) && (e.weapon === undefined || (typeof e.weapon === "string" && weaponIn(rules, e.weapon) !== undefined));
  return (
    Number.isInteger(s.seed) &&
    (s.choice === "random" || (PRESETS as readonly string[]).includes(s.choice)) &&
    Array.isArray(s.log) &&
    s.log.every((e) => {
      if (e?.kind === "shot") return shotOk(e);
      if (e?.kind === "edit") return isEdit(e.edit);
      if (e?.kind === "buy") return itemIn(shopItems(rules), e.item) !== undefined;
      if (e?.kind === "build") return fortIn(rules, e.item) !== undefined && Number.isFinite(e.x);
      if (e?.kind === "grant") return (e.player === 0 || e.player === 1) && Number.isInteger(e.amount) && e.amount > 0;
      if (e?.kind === "deploy") return isDeployOrders(e) && e.actions.every((a) => (a.kind === "buy" ? itemIn(shopItems(rules), a.item) : fortIn(rules, a.item)) !== undefined);
      return false;
    })
  );
}

/** A save that is well-formed but couldn't have been played: a purchase that wasn't possible, a round fired that was never bought. */
export class InvalidSaveError extends Error {
  /** The log entry that couldn't have happened. */
  readonly at: number;
  constructor(at: number, reason: string) {
    super(`Save entry ${at}: ${reason}`);
    this.name = "InvalidSaveError";
    this.at = at;
  }
}

/**
 * Rebuilds a match by replaying its log; the physics is deterministic, so it
 * ends exactly where it was.
 *
 * From rules 7 (ammunition) every entry must be one the game could have
 * made: if one couldn't be carried out (a deployment the camp refuses, a
 * purchase not allowed, a build without the fortification, a premium round
 * fired that was never bought, anything after the match ended) the whole
 * save is rejected with an InvalidSaveError rather than restored part-way.
 * Saves of rules 1-6 replay exactly as they always have: an entry that can't
 * be carried out is skipped, or (a shot, or anything once the match is over
 * or before deployment is done) ends the replay there.
 */
export function restore(saved: SavedMatch): Match {
  const match = newMatch(saved.seed, saved.choice, rulesOf(saved), saved.version === 2 ? (saved.setup ?? {}) : {});
  if (saved.version === 2 && saved.opponent) match.opponent = { ...saved.opponent };
  const strict = match.rules.armory !== null;
  for (let i = 0; i < saved.log.length; i++) {
    const entry = saved.log[i];
    // Stops the replay (rules 1-6) or rejects the save (rules 7+); returns whether to stop.
    const refuse = (reason: string, stop: boolean): boolean => {
      if (strict) throw new InvalidSaveError(i, reason);
      return stop;
    };
    if (match.winner !== null) {
      refuse("the match was already over", true);
      break;
    }
    if (match.deploy && entry.kind !== "deploy") {
      refuse("deployment wasn't over", true);
      break;
    }
    if (entry.kind === "deploy") {
      const why = commitDeployment(match, { x: entry.x, actions: entry.actions });
      if (why) refuse(why, false);
    } else if (entry.kind === "shot") {
      if (entry.weapon !== undefined) {
        const why = weaponProblem(match, entry.weapon);
        if (why && refuse(why, true)) break;
      }
      const sim = runShot(fire(match, { angle: entry.angle, power: entry.power }, entry.weapon));
      finishTurn(match, sim);
    } else if (entry.kind === "buy") {
      const why = buyProblem(match, entry.item);
      if (why) refuse(why, false);
      else buy(match, entry.item);
    } else if (entry.kind === "build") {
      const sim = build(match, entry.item, entry.x);
      if (sim) {
        runShot(sim);
        finishBuild(match);
      } else refuse(buildPlanFor(match, entry.item, entry.x).reason || "it couldn't be built", false);
    } else if (entry.kind === "grant") {
      grant(match, entry.player, entry.amount);
    } else {
      const sim = applyEdit(match, entry.edit);
      if (sim) runShot(sim);
      finishEdit(match);
    }
  }
  return match;
}
