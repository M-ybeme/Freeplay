import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmPrompt } from "../../components/ConfirmPrompt/ConfirmPrompt";
import { useGameStorage } from "../../hooks/useGameStorage";
import { HowToPlay } from "./HowToPlay";
import { PickerSheet, type PickGroup } from "./Pickers";
import { shopGroups, weaponGroups, type GroupData } from "./pickRows";
import { Battlefield, type Tool, type ToolAction } from "./Battlefield";
import { ammoIn, itemIn, type AmmoId, type AmmoStock, type ShopId, type ShopItem } from "./armory";
import type { FortId } from "./fortify";
import { heldIn, territory } from "./deploy";
import { weaponIn } from "./rules";
import type { PlayerId } from "./tanks";
import { NAMES, endedOnTime, turnsLeft, voiceOf, type PresetChoice, type TerrainEdit } from "./logic";
import { MAX_WIND } from "./shot";
import { PRESETS, PRESET_INFO, REINFORCED, ROCK, SOIL } from "./terrain";
import { LEVEL_NAME, useBlastRadius } from "./useBlastRadius";
import type { Level } from "./ai";
import "./BlastRadius.css";

/*
 * Two players on one device, or one against the computer (Player 2). Each turn: aim (drag on the field, or the
 * buttons and keys), then Fire. The play area (players, field, controls,
 * status) is sized to the screen so nothing scrolls while playing; the
 * new-match settings sit below it. The development tools from Phase 2
 * are still here in development builds, behind a switch, and never
 * appear in a production build.
 */

const DEV = import.meta.env.DEV;

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: "small", label: "Small", hint: "Tap the ground to blast a small crater." },
  { id: "medium", label: "Medium", hint: "Tap the ground to blast a crater." },
  { id: "large", label: "Large", hint: "Tap the ground to blast a large crater." },
  { id: "tunnel", label: "Tunnel", hint: "Drag through the ground to cut a tunnel." },
  { id: "dirt", label: "Add dirt", hint: "Tap to drop a mound of new ground." },
  { id: "rock", label: "Add rock", hint: "Tap to drop a lump of rock." },
  { id: "steel", label: "Add steel", hint: "Tap to drop a block of reinforced ground." },
];
const RADII = { small: 16, medium: 30, large: 55, tunnel: 9, dirt: 28, rock: 20, steel: 12 } as const;
const ADDS = { dirt: SOIL, rock: ROCK, steel: REINFORCED } as const;
const SHORT = ["P1", "P2"] as const;

/** The first-match tips, remembered once dismissed or done. */
type TipId = "deploy" | "aim" | "gems" | "shop";

/** Elevation above the horizon and which way the barrel points. */
function angleText(angle: number): string {
  if (angle === 90) return "90° ▲";
  return angle < 90 ? `${angle}° ▶` : `◀ ${180 - angle}°`;
}

/** The aim in words, for screen readers: "Angle 45 degrees, right; power 55". */
function aimWords(aim: { angle: number; power: number }): string {
  const dir = aim.angle === 90 ? "straight up" : aim.angle < 90 ? "right" : "left";
  return `Angle ${aim.angle <= 90 ? aim.angle : 180 - aim.angle} degrees, ${dir}; power ${aim.power}`;
}

function windText(wind: number): string {
  if (wind === 0) return "Calm";
  return wind > 0 ? `${wind} ▶` : `◀ ${-wind}`;
}

function windLabel(wind: number): string {
  if (wind === 0) return "Wind: calm";
  return `Wind ${Math.abs(wind)} of ${MAX_WIND}, blowing ${wind > 0 ? "right" : "left"}`;
}

/** A button that steps once on a tap or key press and keeps stepping while held. */
function HoldButton({ label, onStep, disabled, children }: { label: string; onStep: () => void; disabled: boolean; children: ReactNode }) {
  const step = useRef(onStep);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    step.current = onStep;
  });
  const stop = () => {
    timers.current.forEach((t) => (window.clearTimeout(t), window.clearInterval(t)));
    timers.current = [];
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      className="fp-btn fp-btn--secondary br-nudge"
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        step.current();
        stop();
        timers.current.push(window.setTimeout(() => timers.current.push(window.setInterval(() => step.current(), 55)), 380));
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onClick={(e) => {
        // Keyboard activation (pointer presses already stepped on pointerdown).
        if (e.detail === 0) step.current();
      }}
    >
      {children}
    </button>
  );
}

/** A small picture of each weapon, so the button reads at a glance as well as by name. */
function WeaponIcon({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false" className="br-weapon__icon">
      {id === "spike" ? (
        <path d="M2 14L15 5l3-1-1 3-9 13z M5 13l2 2" fill="currentColor" />
      ) : id === "scatter" ? (
        <g fill="currentColor">
          <circle cx="10" cy="5" r="2.2" />
          <circle cx="4" cy="11" r="2" />
          <circle cx="16" cy="11" r="2" />
          <circle cx="7" cy="16" r="2" />
          <circle cx="13" cy="16" r="2" />
        </g>
      ) : id === "breacher" ? (
        <g fill="currentColor">
          <path d="M10 1 15 7v10H5V7Z" />
          <rect x="3.5" y="11" width="13" height="2.2" fill="var(--br-icon-cut, #000)" opacity="0.45" />
        </g>
      ) : id === "dirt-bomb" ? (
        <g fill="currentColor">
          <path d="M1 18c2-6 5-9 9-9s7 3 9 9Z" />
          <circle cx="10" cy="4.5" r="3" />
        </g>
      ) : id === "heavy-mortar" ? (
        <g fill="currentColor">
          <circle cx="10" cy="11" r="8.5" />
          <rect x="1" y="9.5" width="18" height="3" fill="var(--br-icon-cut, #000)" opacity="0.45" />
        </g>
      ) : (
        <circle cx="10" cy="11" r="6.5" fill="currentColor" />
      )}
    </svg>
  );
}

/** A gem, as drawn on the field. */
function GemIcon() {
  return (
    <svg viewBox="0 0 12 16" width="9" height="12" aria-hidden="true" focusable="false" className="br-player__gem">
      <path d="M6 1 11 8 6 15 1 8Z" />
    </svg>
  );
}

/** Each fortification's outline: a bank, a slab, an arch with its port. */
function FortIcon({ id }: { id: FortId | "build" }) {
  return (
    <svg viewBox="0 0 24 18" width="24" height="18" aria-hidden="true" focusable="false" className="br-fort__icon">
      {id === "earthwork" ? (
        <path d="M1 17C5 17 6 7 12 7s7 10 11 10Z" fill="currentColor" />
      ) : id === "wall" ? (
        <path d="M9 2h6v15H9z" fill="currentColor" />
      ) : id === "bunker" ? (
        <path d="M2 17V11A10 9 0 0 1 12 2v4a6 5 0 0 0-6 5v6Z M22 17h-4v-6a6 5 0 0 0-1-3l3-2a10 9 0 0 1 2 5Z" fill="currentColor" />
      ) : (
        <path d="M1 17h22M3 17v-5h6v5M10 17V9h6v8M17 17v-6h5v6M4 9l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="2" />
      )}
    </svg>
  );
}

/** How far the placement is from the tank, and which way. */
function spotText(offset: number): string {
  if (offset === 0) return "On tank";
  return offset > 0 ? `${offset} ▶` : `◀ ${-offset}`;
}

/**
 * The shop: choosing, buying and placing a fortification during the battle
 * (rules 5+) and during deployment (rules 6+), and from rules 7 buying
 * premium ammunition too. For a fortification one button buys the chosen
 * one if none is held, otherwise builds it; ammunition is only bought.
 */
function FortPanel(p: {
  player: PlayerId;
  label: string;
  shop: readonly ShopItem[];
  stock: Record<FortId, number>;
  ammo: AmmoStock;
  fort: ShopItem;
  disabled: boolean;
  /** Opens the shop list to choose another item. */
  onOpen: () => void;
  /** Where it would go, in words. */
  place: string;
  onPlace: (dx: number) => void;
  canAct: boolean;
  onAct: () => void;
  /** The switch back to the other mode. */
  mode: ReactNode;
}) {
  const holds = { stock: [p.stock, p.stock] as [Record<FortId, number>, Record<FortId, number>], ammo: [p.ammo, p.ammo] as [AmmoStock, AmmoStock] };
  const held = heldIn(holds, 0, p.fort);
  const isAmmo = p.fort.kind === "ammo";
  return (
    <div className={`br-controls br-controls--p${p.player + 1} br-controls--build`} role="group" aria-label={p.label}>
      <div className="br-forts">
        <button
          type="button"
          className="fp-btn fp-btn--secondary br-item"
          disabled={p.disabled}
          aria-haspopup="dialog"
          onClick={p.onOpen}
        >
          {isAmmo ? <WeaponIcon id={p.fort.id} /> : <FortIcon id={p.fort.id as FortId} />}
          <span className="br-ctl__value br-item__value">
            <span className="br-ctl__cap">{isAmmo ? "Round" : "Structure"}</span>
            <span className="br-weapon__name">{p.fort.name}</span>
          </span>
          <span className="br-item__price" aria-hidden="true">
            <GemIcon />
            {p.fort.price}
          </span>
          {held > 0 && (
            <span className="br-weapon__rounds" aria-hidden="true">
              ×{held}
            </span>
          )}
          <span className="br-item__more" aria-hidden="true">
            ▾
          </span>
          {/* 7f: the visible words name it; the rest is said after them. */}
          <span className="br-sr">{`, ${p.fort.price} gems${held ? `, holding ${held}` : ""}. ${p.fort.blurb} Press to choose another item (1 to ${p.shop.length}).`}</span>
        </button>
      </div>
      {p.mode}
      <div className="br-ctl br-ctl--place">
        <HoldButton label="Move it left" disabled={p.disabled || p.fort.id === "bunker" || isAmmo} onStep={() => p.onPlace(-2)}>
          ◀
        </HoldButton>
        <span className="br-ctl__value">
          <span className="br-ctl__cap" id="br-place-cap">
            {p.fort.name}
          </span>
          <output aria-labelledby="br-place-cap">{isAmmo ? `${held} of ${p.fort.hold}` : p.place}</output>
        </span>
        <HoldButton label="Move it right" disabled={p.disabled || p.fort.id === "bunker" || isAmmo} onStep={() => p.onPlace(2)}>
          ▶
        </HoldButton>
      </div>
      <button type="button" className={`fp-btn ${held === 0 || isAmmo ? "fp-btn--secondary br-buy" : "fp-btn--primary br-fire"} br-act`} disabled={p.disabled || !p.canAct} onClick={p.onAct}>
        {held === 0 || isAmmo ? (
          <>
            Buy <GemIcon />
            {p.fort.price}
          </>
        ) : (
          "Build"
        )}
      </button>
    </div>
  );
}

/** A tank, for the switch back to placing it during deployment. */
function TankIcon() {
  return (
    <svg viewBox="0 0 24 18" width="24" height="18" aria-hidden="true" focusable="false" className="br-fort__icon">
      <path d="M3 16h18l-2-5H5Z M8 11a4 4 0 0 1 8 0Z M14 9l7-4" fill="currentColor" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Four corners: "show the whole field". */
function WholeFieldIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function BlastRadius() {
  const g = useBlastRadius();
  const m = g.match;
  const [follow, setFollow] = useState(false);
  const [overview, setOverview] = useState(false);
  const [look, setLook] = useState<{ target: number; n: number; after: number } | null>(null);
  const [devTools, setDevTools] = useState(false);
  const [tool, setTool] = useState<Tool>("medium");
  const [seedText, setSeedText] = useState("");
  const aiming = g.phase === "aim";
  const [helpOpen, setHelpOpen] = useState(false);
  const [tipsDone, setTipsDone] = useGameStorage<TipId[]>("blast-radius", "tips", []);
  const [tipsReset, setTipsReset] = useState(false);
  const [picker, setPicker] = useState<"weapon" | "shop" | null>(null);
  const active = aiming ? m.turn : null;

  // Gems gained (a collected gem, a mine's payout): that player's count flashes once (Phase 7d).
  // (Adjusted while rendering, React's pattern for state that follows a prop, so no effect re-renders.)
  const [p0, p1] = m.purse;
  const [gemSeen, setGemSeen] = useState<{ p: [number, number]; n: [number, number] }>({ p: [p0, p1], n: [0, 0] });
  if (gemSeen.p[0] !== p0 || gemSeen.p[1] !== p1) {
    setGemSeen({ p: [p0, p1], n: [gemSeen.n[0] + (p0 > gemSeen.p[0] ? 1 : 0), gemSeen.n[1] + (p1 > gemSeen.p[1] ? 1 : 0)] });
  }
  const gemGain = gemSeen.n;

  // Phase 7f: the angle and power readouts are silent (dragging on the field changes them every frame);
  // instead the aim is said once, when it has stopped changing for a moment, and only on your own turn.
  const aimSaid = aiming && !(g.opponent && m.turn === g.opponent.player) ? aimWords(g.aim) : "";
  const [settledAim, setSettledAim] = useState("");
  useEffect(() => {
    if (!aimSaid) return;
    const id = window.setTimeout(() => setSettledAim(aimSaid), 700);
    return () => window.clearTimeout(id);
  }, [aimSaid]);

  // Phase 7f: the result panel replaces the controls, so focus on Fire would fall to the page. Put it on Rematch.
  const rematch = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (g.phase !== "over") return;
    const a = document.activeElement;
    if (!a || a === document.body || a.closest(".br-controls, .br-field")) rematch.current?.focus({ preventScroll: true }); // 7e keeps it in view
  }, [g.phase]);

  // The view follows the turn; "P1"/"P2" override it until the next turn.
  const manual = look && look.after === g.focus.key ? look : null;
  const focusTarget = manual ? manual.target : g.focus.target;
  const lookAt = (target: number) => {
    setOverview(false);
    setLook((l) => ({ target, n: (l?.n ?? 0) + 1, after: g.focus.key }));
  };

  // The weapons to choose from: the basic ones, then (rules 7+) each premium weapon the current player holds rounds of.
  const ammoOf = (p: PlayerId, id: string) => m.ammo[p][id as AmmoId] ?? 0;
  const arsenal = [...m.rules.arsenal, ...(m.rules.armory ?? []).filter((a) => ammoOf(m.turn, a.id) > 0).map((a) => a.weapon)];
  const weapon = arsenal.find((w) => w.id === g.weapon) ?? weaponIn(m.rules, g.weapon) ?? arsenal[0];
  const rounds = ammoIn(m.rules, weapon.id) ? ammoOf(m.turn, weapon.id) : null;
  const nextWeapon = () => g.setWeapon(arsenal[(arsenal.indexOf(weapon) + 1) % arsenal.length].id);

  // The shop (rules 5+; ammunition too from rules 7).
  const shop = m.rules.shop ? g.items : null;
  const shopCap = m.rules.armory ? "Shop" : "Build";
  const building = shop !== null && g.mode === "build" && g.phase !== "over";
  const fort = shop ? (itemIn(shop, g.item) ?? null) : null;
  const held = fort ? heldIn(m, m.turn, fort) : 0;
  const problem = fort ? g.buyProblem(fort.id) : null;
  // In build mode the status line says what the main button would do, or why it can't.
  const buildHint = !building || !fort || !aiming
    ? null
    : fort.kind === "ammo"
      ? (problem ?? `${fort.blurb} Buying won't end your turn.`)
      : held === 0
        ? (problem ?? `${fort.blurb} Buying won't end your turn.`)
        : g.plan && !g.plan.ok
          ? g.plan.reason
          : `Holding ${held} ${fort.name.toLowerCase()}${held === 1 ? "" : "s"}. Build it ${fort.id === "bunker" ? "round your tank" : "here"}? Building uses your turn.`;
  const primary = () => (held === 0 || fort?.kind === "ammo" ? fort && g.buy(fort.id) : g.build());

  // Round 0 (rules 6+): the deploying player works on a private copy of the field, shown only to them.
  const dep = g.deploy;
  const deploying = dep.player;
  const drafting = deploying !== null && !dep.curtain && dep.camp !== null;
  const camp = drafting ? dep.camp! : null;
  const depFort = deploying !== null && shop ? (itemIn(shop, g.item) ?? null) : null;
  const depHeld = camp && depFort ? heldIn(camp, deploying!, depFort) : 0;
  const depBuyProblem = drafting && depFort ? dep.buyProblem(depFort.id) : null;
  const depPrimary = () => (depHeld === 0 || depFort?.kind === "ammo" ? depFort && dep.buy(depFort.id) : dep.build());
  const spawnOffset = camp ? Math.round(dep.draft.x - m.tanks[deploying!].x) : 0;
  const deployHint = !drafting
    ? null
    : dep.mode === "build" && depFort
      ? depHeld === 0 || depFort.kind === "ammo"
        ? (depBuyProblem ?? `${depFort.blurb} ${camp!.purse[deploying!]} gems left.`)
        : dep.plan && !dep.plan.ok
          ? dep.plan.reason
          : `Holding ${depHeld} ${depFort.name.toLowerCase()}${depHeld === 1 ? "" : "s"}. Build it ${depFort.id === "bunker" ? "round your tank" : "here"}?`
      : (dep.problem ?? g.message);
  const world = camp ? { terrain: camp.terrain, tanks: camp.tanks, gems: m.gems } : m;
  const zone = drafting && m.rules.deployment ? (([x0, x1]) => ({ x0, x1, player: deploying! }))(territory(m.rules.deployment, m.terrain.w, deploying!)) : null;

  // Keys: arrows aim and set power (Shift for steps of 5), Space or Enter fires, W or 1-3 choose the weapon.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (g.pendingNew !== null || e.altKey || e.ctrlKey || e.metaKey) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, select, textarea, [role=alertdialog], dialog")) return;
      const step = e.shiftKey ? 5 : 1;
      if (g.phase === "deploy") {
        // Deployment: arrows move the tank (or the fortification), B switches, 1-3 choose, Space/Enter buys or builds, Enter (placing the tank) is Ready, Z undoes.
        if (!drafting) return;
        const placing = dep.mode === "build";
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          const dx = (e.key === "ArrowLeft" ? -2 : 2) * step;
          if (placing) g.nudgeSpot(dx);
          else dep.moveTank(dx);
        } else if (e.key === "b" || e.key === "B") dep.setMode(placing ? "tank" : "build");
        else if (placing && shop && /^[1-9]$/.test(e.key) && Number(e.key) <= shop.length) dep.chooseItem(shop[Number(e.key) - 1].id);
        else if (placing && (e.key === " " || e.key === "Enter")) {
          if (el.closest("button, a")) return;
          depPrimary();
        } else if (!placing && e.key === "Enter") {
          if (el.closest("button, a")) return;
          dep.ready();
        } else if (e.key === "z" || e.key === "Z") dep.undo();
        else return;
        e.preventDefault();
        return;
      }
      if (g.phase !== "aim") return;
      if (building && (e.key === "ArrowLeft" || e.key === "ArrowRight")) g.nudgeSpot((e.key === "ArrowLeft" ? -2 : 2) * step);
      else if (shop && (e.key === "b" || e.key === "B")) g.setMode(building ? "fire" : "build");
      else if (building && shop && /^[1-9]$/.test(e.key) && Number(e.key) <= shop.length) g.chooseItem(shop[Number(e.key) - 1].id);
      else if (building && (e.key === " " || e.key === "Enter")) {
        if (el.closest("button, a")) return;
        primary();
      } else if (building) return;
      else if (e.key === "ArrowLeft") g.nudge(step, 0);
      else if (e.key === "ArrowRight") g.nudge(-step, 0);
      else if (e.key === "ArrowUp") g.nudge(0, step);
      else if (e.key === "ArrowDown") g.nudge(0, -step);
      else if ((e.key === "w" || e.key === "W") && arsenal.length > 1) nextWeapon();
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= arsenal.length && arsenal.length > 1) g.setWeapon(arsenal[Number(e.key) - 1].id);
      else if (e.key === " " || e.key === "Enter") {
        if (el.closest("button, a")) return;
        g.fire();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onTool = (a: ToolAction) => {
    const r = RADII[tool];
    const e: TerrainEdit = a.kind === "blast" ? { kind: "crater", x: a.x, y: a.y, r } : a.kind === "dirt" ? { kind: "dirt", x: a.x, y: a.y, r, ...(tool === "rock" || tool === "steel" ? { material: ADDS[tool] } : {}) } : { ...a, kind: "tunnel", r };
    g.edit(e);
  };

  // First-match tips (Phase 7b): one at a time, only while a person is deploying or aiming (never during a shot
  // or the computer's turn), each shown until dismissed or until its moment passes, remembered per device.
  const v = voiceOf(m);
  const yours = aiming && (v.you === null || m.turn === v.you);
  const tipDone = (id: TipId) => tipsDone.includes(id);
  const tipNow: TipId | null =
    drafting && dep.mode === "tank" && !tipDone("deploy")
      ? "deploy"
      : ((drafting && dep.mode === "build") || (yours && building)) && !tipDone("shop")
        ? "shop"
        : yours && !building && !tipDone("aim")
          ? "aim"
          : yours && !building && m.rules.gems && m.turnNumber >= 2 && m.gems.some((gem) => gem.revealed && gem.taken === null) && !tipDone("gems")
            ? "gems"
            : null;
  const tip = helpOpen || picker ? null : tipNow;
  const finishTip = (id: TipId) => {
    if (!tipsDone.includes(id)) setTipsDone([...tipsDone, id]);
  };
  // A tip that was on screen and whose moment has passed (the player moved on) counts as done.
  const shownTip = useRef<TipId | null>(null);
  useEffect(() => {
    const was = shownTip.current;
    if (was && was !== tipNow) finishTip(was);
    shownTip.current = tipNow;
  });
  const tipText =
    tip === "deploy"
      ? "Round 0: move your tank inside the dashed lines with ◀ ▶, spend gems in the Shop, then press Ready."
      : tip === "shop"
        ? drafting
          ? "In Round 0, buying and building don't use a turn. Undo takes back the last one."
          : "Buying doesn't end your turn; building does. A round you buy can be fired right away."
        : tip === "aim"
          ? "Drag on the field or use Angle and Power. The dashed line is the barrel, not the path; wind pushes shots."
          : tip === "gems"
            ? "◆ Gems: blast away the ground a gem sits in to collect it. Optional: they pay for the Shop."
            : "";
  const overlay = (
    <>
      <div className="br-tip-live" aria-live="polite">
        {tip && (
          <div className="br-tip fp-enter" role="note" aria-label="Tip">
            <p className="br-tip__text">{tipText}</p>
            <button type="button" className="fp-btn fp-btn--secondary br-tip__close" aria-label="Dismiss tip" onClick={() => finishTip(tip)}>
              ✕
            </button>
          </div>
        )}
      </div>
      <button type="button" className="fp-btn fp-btn--secondary br-help-btn" aria-label="How to play" aria-haspopup="dialog" onClick={() => setHelpOpen(true)}>
        ?
      </button>
    </>
  );

  // Phase 7c: the weapon picker and the shop list, one sheet, built from the rules data (pickRows.ts).
  const withIcons = (groups: GroupData[]): PickGroup[] =>
    groups.map((gr) => ({
      ...gr,
      rows: gr.rows.map((r) => ({
        ...r,
        icon: r.kind === "fort" ? <FortIcon id={r.id as FortId} /> : <WeaponIcon id={r.id} />,
        badge: r.kind === "weapon" ? r.badge : (
          <>
            <GemIcon />
            {r.badge}
          </>
        ),
      })),
    }));
  const shopFor = drafting ? deploying! : m.turn;
  const holdings = drafting && camp ? camp : m;
  const pickerSheet =
    picker === "weapon" ? (
      <PickerSheet
        open
        title="Weapons"
        sub={`${v.you === null ? NAMES[m.turn] : "Your"}${v.you === null ? "'s" : ""} weapons. Choosing one doesn't fire it.`}
        groups={withIcons(weaponGroups(m.rules, m, m.turn, weapon.id))}
        onPick={(id) => g.setWeapon(id)}
        onClose={() => setPicker(null)}
      />
    ) : picker === "shop" && shop ? (
      <PickerSheet
        open
        title="Shop"
        sub={`${holdings.purse[shopFor]} ${holdings.purse[shopFor] === 1 ? "gem" : "gems"} to spend. Choosing an item doesn't buy it.`}
        groups={withIcons(shopGroups(m.rules, holdings, shopFor, (drafting ? depFort?.id : fort?.id) ?? "", drafting))}
        onPick={(id) => (drafting ? dep.chooseItem(id as ShopId) : g.chooseItem(id as ShopId))}
        onClose={() => setPicker(null)}
      />
    ) : null;

  const winnerClass = m.winner === 0 ? " br-over--p1" : m.winner === 1 ? " br-over--p2" : "";
  // Solo matches speak of "you" and the computer; two-player matches of Player 1 and Player 2.
  const cpu = g.opponent?.player ?? null;
  const longName = (id: PlayerId) => (id === cpu ? `Computer (Level ${g.opponent!.level} · ${LEVEL_NAME(g.opponent!.level)})` : v.label[id]);
  const lookButton = (id: 0 | 1) => (
    <button type="button" className={`fp-btn fp-btn--secondary br-look br-look--p${id + 1}`} aria-label={`${v.you === null ? SHORT[id] : v.short[id]}: view ${v.you === null ? NAMES[id] : id === v.you ? "your tank" : "the computer's tank"}`} onClick={() => lookAt(id)}>
      {v.you === null ? SHORT[id] : v.short[id]}
    </button>
  );
  // Where the match stands, in a word or two: the phase strip above the controls.
  const theirs = cpu !== null && m.turn === cpu;
  const left = turnsLeft(m);
  const stage =
    g.phase === "deploy"
        ? deploying === null && cpu !== null ? "Round 0 · Computer is deploying" : "Round 0 · Deployment"
        : g.phase === "shot"
          ? "Shot in flight"
          : g.phase === "think"
            ? "Computer is thinking"
            : v.you === m.turn
              ? "Your turn"
              : theirs
                ? "Computer's turn"
                : `${NAMES[m.turn]}'s turn`;
  const stageOwner = g.phase === "deploy" ? null : m.turn;
  const turnsNote = left !== null && g.phase !== "deploy" ? `${left} ${left === 1 ? "turn" : "turns"} left` : "";
  // While it isn't a person's turn, Fire says why instead.
  const fireCap = aiming ? "Fire" : g.phase === "shot" ? "Firing…" : theirs ? "Computer's turn" : "Fire";
  // Shots a player fired: battle turns alternate from Player 1, and a shot or a build ends one.
  const shots = (id: PlayerId) => {
    let turn = 0;
    let n = 0;
    for (const e of m.log) {
      if (e.kind !== "shot" && e.kind !== "build") continue;
      if (e.kind === "shot" && turn === id) n++;
      turn = 1 - turn;
    }
    return n;
  };

  return (
    <div className={`br${follow ? " br--follow" : ""}`}>
      <div className="br__play">
        <div className="br__hud">
          {m.tanks.map((t) => {
            const turn = m.turn === t.id && g.phase !== "over";
            return (
              <div key={t.id} className={`fp-hud-tile br-player br-player--p${t.id + 1}${turn ? " br-player--turn" : ""}${t.health <= 0 ? " br-player--out" : ""}`}>
                <span className="fp-hud-label br-player__name">
                  <span className="br-player__long">{longName(t.id)}</span>
                  <span className="br-player__short" aria-hidden="true">
                    {v.you === null ? SHORT[t.id] : v.short[t.id]}
                  </span>
                  {turn && <span className="br-player__turn"> · turn</span>}
                </span>
                <span className="br-player__health">
                  <span className="br-player__bar" aria-hidden="true">
                    <span style={{ width: `${t.health}%` }} />
                  </span>
                  <span className="br-player__hp">
                    {t.health}
                    <span className="br-sr"> health</span>
                  </span>
                </span>
                {m.rules.gems && (() => {
                  // While drafting, the deploying player sees what their draft leaves them.
                  const mine = camp && t.id === deploying ? camp : m;
                  const n = mine.purse[t.id];
                  const rounds = (m.rules.armory ?? []).map((a) => ({ id: a.id, name: a.weapon.name, n: mine.ammo[t.id][a.id] ?? 0 })).filter((r) => r.n > 0);
                  return (
                    <span key={gemGain[t.id]} className={`br-player__gems${gemGain[t.id] > 0 ? " br-player__gems--gain" : ""}`}>
                      {/* Phase 7f: real text, since an aria-label on a plain span isn't read. */}
                      <span className="br-sr">{`${n} ${n === 1 ? "gem" : "gems"}${rounds.map((r) => `, ${r.n} ${r.name} ${r.n === 1 ? "round" : "rounds"}`).join("")}`}</span>
                      <GemIcon />
                      <span aria-hidden="true">{n}</span>
                      {rounds.map((r) => (
                        <span key={r.id} className="br-player__ammo" aria-hidden="true" title={`${r.name}: ${r.n}`}>
                          <WeaponIcon id={r.id} />
                          {r.n}
                        </span>
                      ))}
                    </span>
                  );
                })()}
              </div>
            );
          })}
          <div className="fp-hud-tile br-wind">
            <span className="br-sr">{windLabel(m.wind)}</span>
            <span className="fp-hud-label" aria-hidden="true">
              Wind
            </span>
            <span className="br-wind__value" aria-hidden="true">
              {windText(m.wind)}
            </span>
          </div>
        </div>

        <Battlefield
          world={world}
          version={g.version}
          takeDirty={g.takeDirty}
          getSim={g.getSim}
          aims={g.phase === "think" ? (m.turn === 0 ? [g.aim, m.aims[1]] : [m.aims[0], g.aim]) : m.aims}
          active={drafting ? (dep.mode === "build" ? deploying : null) : active}
          aim={g.aim}
          onAim={g.setAim}
          lastShot={drafting ? null : m.lastShots[m.turn]}
          focusX={world.tanks[focusTarget].x}
          focusKey={`${g.focus.key}:${manual?.n ?? 0}${drafting && dep.mode === "tank" ? `:${dep.draft.x}` : ""}`}
          overview={overview}
          animating={g.phase === "shot"}
          reducedMotion={g.reducedMotion}
          onFollowChange={setFollow}
          onPan={() => setOverview(false)}
          tool={DEV && devTools ? tool : null}
          onTool={onTool}
          plan={drafting ? dep.plan : building && aiming ? g.plan : null}
          zone={zone}
          names={v.short}
          overlay={overlay}
          navStart={lookButton(0)}
          navEnd={
            <>
              {lookButton(1)}
              <button type="button" className="fp-btn fp-btn--secondary br-look" aria-label="Whole field" aria-pressed={overview} onClick={() => setOverview((o) => !o)}>
                <WholeFieldIcon />
              </button>
            </>
          }
        />

        <div className="br__side">
          {g.phase !== "over" && (
            <p className={`br-phase${stageOwner === null ? "" : ` br-phase--p${stageOwner + 1}`}`}>
              <span>{stage}</span>
              {turnsNote && <span className="br-phase__turns">{turnsNote}</span>}
            </p>
          )}
          {deploying !== null && dep.curtain ? (
            <div className={`br-over br-curtain fp-enter br-over--p${deploying + 1}`} role="group" aria-label="Round 0: deployment">
              <p className="br-over__title">Round 0 · {NAMES[deploying]} deploys</p>
              <p className="fp-result-detail">
                {NAMES[1 - deploying]}, look away: what {NAMES[deploying]} does stays hidden until you've both deployed.
              </p>
              <button type="button" className="fp-btn fp-btn--primary" onClick={dep.begin}>
                I'm {NAMES[deploying]}: deploy
              </button>
            </div>
          ) : drafting && dep.mode === "build" && depFort ? (
            <FortPanel
              player={deploying!}
              label={`${NAMES[deploying!]}: buy and build before the battle`}
              shop={shop!}
              stock={camp!.stock[deploying!]}
              ammo={camp!.ammo[deploying!]}
              fort={depFort}
              disabled={false}
              onOpen={() => setPicker("shop")}
              place={depFort.id === "bunker" ? "On tank" : spotText(Math.round(g.spot - camp!.tanks[deploying!].x))}
              onPlace={(dx) => g.nudgeSpot(dx)}
              canAct={depHeld === 0 || depFort.kind === "ammo" ? depBuyProblem === null : !!dep.plan?.ok}
              onAct={depPrimary}
              mode={
                <button type="button" className="fp-btn fp-btn--secondary br-mode" aria-pressed="true" onClick={() => dep.setMode("tank")} aria-label="Back to placing your tank and getting ready (B)">
                  <TankIcon />
                  <span className="br-ctl__cap">Tank</span>
                </button>
              }
            />
          ) : drafting ? (
            <div className={`br-controls br-controls--p${deploying! + 1} br-controls--build br-controls--deploy`} role="group" aria-label={`${NAMES[deploying!]}: deploy`}>
              <button type="button" className="fp-btn fp-btn--secondary br-mode" aria-pressed="false" onClick={() => dep.setMode("build")} aria-label={m.rules.armory ? "Shop: buy fortifications and ammunition (B)" : "Buy and build fortifications (B)"}>
                <FortIcon id="build" />
                <span className="br-ctl__cap">{shopCap}</span>
              </button>
              <button type="button" className="fp-btn fp-btn--secondary br-undo" disabled={dep.draft.actions.length === 0} onClick={dep.undo} aria-label="Undo the last purchase or build (Z)">
                Undo
              </button>
              <div className="br-ctl br-ctl--place">
                <HoldButton label="Move your tank left" disabled={!dep.canMove} onStep={() => dep.moveTank(-2)}>
                  ◀
                </HoldButton>
                <span className="br-ctl__value">
                  <span className="br-ctl__cap" id="br-tank-cap">
                    Tank
                  </span>
                  <output aria-labelledby="br-tank-cap">{!dep.canMove ? "In bunker" : spawnOffset === 0 ? "At spawn" : spotText(spawnOffset)}</output>
                </span>
                <HoldButton label="Move your tank right" disabled={!dep.canMove} onStep={() => dep.moveTank(2)}>
                  ▶
                </HoldButton>
              </div>
              <button type="button" className="fp-btn fp-btn--primary br-fire br-act" disabled={dep.problem !== null} onClick={dep.ready}>
                Ready
              </button>
            </div>
          ) : g.phase === "over" && v.you !== null ? (
            <div className={`br-over fp-enter${winnerClass}`}>
              <p className="br-over__title br-over__title--end">{m.winner === "draw" ? "Draw" : m.winner === v.you ? "Victory" : "Defeat"}</p>
              <p className="fp-result-detail">
                {endedOnTime(m)
                  ? m.winner === "draw"
                    ? `Out of turns, level at ${m.tanks[0].health} health.`
                    : `Out of turns: ${m.winner === v.you ? "you're" : "the computer is"} ahead on health.`
                  : m.winner === "draw"
                    ? "Both tanks destroyed by the same blast."
                    : m.winner === v.you
                      ? "The computer's tank is destroyed."
                      : "Your tank is destroyed."}
              </p>
              <dl className="br-over__stats">
                <div>
                  <dt>Level</dt>
                  <dd>
                    {g.opponent!.level} · {LEVEL_NAME(g.opponent!.level)}
                  </dd>
                </div>
                <div>
                  <dt>Your shots</dt>
                  <dd>{shots(v.you)}</dd>
                </div>
                <div>
                  <dt>Health</dt>
                  <dd>
                    You {Math.max(0, m.tanks[v.you].health)} · CPU {Math.max(0, m.tanks[1 - v.you].health)}
                  </dd>
                </div>
              </dl>
              <button ref={rematch} type="button" className="fp-btn fp-btn--primary" onClick={() => g.requestNewMatch()}>
                Rematch on a new battlefield
              </button>
            </div>
          ) : g.phase === "over" ? (
            <div className={`br-over fp-enter${winnerClass}`}>
              <p className="br-over__title br-over__title--end">{m.winner === "draw" ? "Draw" : `${NAMES[m.winner as 0 | 1]} wins`}</p>
              <p className="fp-result-detail">
                {endedOnTime(m)
                  ? m.winner === "draw"
                    ? `Out of turns after ${m.turnNumber}, level at ${m.tanks[0].health} health.`
                    : `Out of turns after ${m.turnNumber}, ahead on health ${Math.max(m.tanks[0].health, m.tanks[1].health)} to ${Math.min(m.tanks[0].health, m.tanks[1].health)}.`
                  : m.winner === "draw"
                    ? "Both tanks destroyed by the same blast."
                    : `${NAMES[m.winner as 0 | 1]} is the last tank standing after ${m.turnNumber + 1} shots.`}
              </p>
              <button ref={rematch} type="button" className="fp-btn fp-btn--primary" onClick={() => g.requestNewMatch()}>
                Rematch on a new battlefield
              </button>
            </div>
          ) : building && fort ? (
            <FortPanel
              player={m.turn}
              label={`${v.you === m.turn ? "You" : NAMES[m.turn]}: buy and build`}
              shop={shop!}
              stock={m.stock[m.turn]}
              ammo={m.ammo[m.turn]}
              fort={fort}
              disabled={!aiming}
              onOpen={() => setPicker("shop")}
              place={fort.id === "bunker" ? "On tank" : spotText(Math.round(g.spot - m.tanks[m.turn].x))}
              onPlace={(dx) => g.nudgeSpot(dx)}
              canAct={held === 0 || fort.kind === "ammo" ? problem === null : !!g.plan?.ok}
              onAct={primary}
              mode={
                <button type="button" className="fp-btn fp-btn--secondary br-mode" aria-pressed="true" disabled={!aiming} onClick={() => g.setMode("fire")} aria-label="Back to firing (B)">
                  <WeaponIcon id={weapon.id} />
                  <span className="br-ctl__cap">Fire</span>
                </button>
              }
            />
          ) : (
            <div className={`br-controls br-controls--p${m.turn + 1}${arsenal.length > 1 ? " br-controls--arsenal" : ""}${shop ? " br-controls--shop" : ""}${aiming ? "" : " br-controls--idle"}`} role="group" aria-label={`${v.you === null ? NAMES[m.turn] : theirs ? "The computer" : "You"}: aim and fire`}>
              {shop && (
                <button type="button" className="fp-btn fp-btn--secondary br-mode" aria-pressed="false" disabled={!aiming} onClick={() => g.setMode("build")} aria-label={m.rules.armory ? "Shop: buy fortifications and ammunition (B)" : "Buy and build fortifications (B)"}>
                  <FortIcon id="build" />
                  <span className="br-ctl__cap">{shopCap}</span>
                </button>
              )}
              {arsenal.length > 1 && (
                <button
                  type="button"
                  className="fp-btn fp-btn--secondary br-weapon"
                  disabled={!aiming}
                  aria-haspopup="dialog"
                  onClick={() => setPicker("weapon")}
                >
                  <WeaponIcon id={weapon.id} />
                  <span className="br-ctl__value br-weapon__value">
                    <span className="br-ctl__cap">Weapon</span>
                    <span className="br-weapon__name">{weapon.name}</span>
                  </span>
                  <span className="br-weapon__rounds" aria-hidden="true">
                    {rounds !== null ? `×${rounds}` : "∞"}
                  </span>
                  <span className="br-item__more" aria-hidden="true">
                    ▾
                  </span>
                  {/* 7f: the visible words name it; the rest is said after them. */}
                  <span className="br-sr">{`, ${rounds !== null ? `${rounds} ${rounds === 1 ? "round" : "rounds"} left` : "unlimited"}. ${weapon.blurb} Press to choose a weapon (W cycles, 1 to ${arsenal.length} picks).`}</span>
                </button>
              )}
              <div className="br-ctl br-ctl--angle">
                <HoldButton label="Turn barrel left" disabled={!aiming} onStep={() => g.nudge(1, 0)}>
                  ◀
                </HoldButton>
                <span className="br-ctl__value">
                  <span className="br-ctl__cap" id="br-angle-cap">
                    Angle
                  </span>
                  <output aria-labelledby="br-angle-cap" aria-live="off">
                    {angleText(g.aim.angle)}
                  </output>
                </span>
                <HoldButton label="Turn barrel right" disabled={!aiming} onStep={() => g.nudge(-1, 0)}>
                  ▶
                </HoldButton>
              </div>
              <div className="br-ctl br-ctl--power">
                <HoldButton label="Less power" disabled={!aiming} onStep={() => g.nudge(0, -1)}>
                  −
                </HoldButton>
                <input
                  id="br-power"
                  className="br-power"
                  type="range"
                  min={1}
                  max={100}
                  value={g.aim.power}
                  disabled={!aiming}
                  onChange={(e) => g.setAim({ angle: g.aim.angle, power: Number(e.target.value) })}
                />
                <span className="br-ctl__value br-ctl__value--power">
                  <label className="br-ctl__cap" htmlFor="br-power">
                    Power
                  </label>
                  <output htmlFor="br-power" aria-live="off">
                    {g.aim.power}
                  </output>
                </span>
                <HoldButton label="More power" disabled={!aiming} onStep={() => g.nudge(0, 1)}>
                  +
                </HoldButton>
              </div>
              <button type="button" className="fp-btn fp-btn--primary br-fire" disabled={!aiming || (DEV && devTools)} onClick={g.fire}>
                <span className="br-fire__cap">{fireCap}</span>
              </button>
            </div>
          )}
        </div>

        <p className="br-sr" aria-live="polite">
          {settledAim}
        </p>
        <p className="br__status" role="status">
          {deployHint ?? buildHint ?? g.message}
        </p>
      </div>

      <div className="br-settings">
        <div className="fp-seg" role="group" aria-label="Players for a new match">
          {([true, false] as const).map((solo) => (
            <button key={String(solo)} type="button" className="fp-seg__btn" aria-pressed={(g.players === "solo") === solo} onClick={() => g.requestNewMatch({ solo })}>
              {solo ? "1 player" : "2 players"}
            </button>
          ))}
        </div>
        {g.players === "solo" && (
          <label className="br-level">
            <span className="br-level__head">
              <span className="fp-label">Computer skill</span>
              <span className="br-level__value">
                {g.level} · {LEVEL_NAME(g.level)}
              </span>
            </span>
            <input type="range" min={1} max={10} step={1} value={g.level} aria-valuetext={`${g.level}, ${LEVEL_NAME(g.level)}`} onChange={(e) => g.setLevel(Number(e.target.value) as Level)} />
            <span className="br-level__ends" aria-hidden="true">
              <span>{LEVEL_NAME(1)}</span>
              <span>{LEVEL_NAME(10)}</span>
            </span>
          </label>
        )}
        <div className="fp-seg" role="group" aria-label="Battlefield for a new match">
          {(["random", ...PRESETS] as PresetChoice[]).map((p) => (
            <button key={p} type="button" className="fp-seg__btn" aria-pressed={g.choice === p} onClick={() => g.requestNewMatch({ preset: p })}>
              {p === "random" ? "Random" : PRESET_INFO[p].name}
            </button>
          ))}
        </div>
        {g.pendingNew !== null ? (
          <ConfirmPrompt message="Start a new match? This one will be lost." confirmLabel="New match" onConfirm={g.confirmNewMatch} onCancel={g.cancelNewMatch} />
        ) : (
          <div className="fp-controls">
            <button type="button" className="fp-btn fp-btn--secondary" onClick={() => g.requestNewMatch()}>
              New match
            </button>
            <button type="button" className="fp-btn fp-btn--secondary" aria-haspopup="dialog" onClick={() => setHelpOpen(true)}>
              How to play
            </button>
          </div>
        )}
        <p className="br-settings__map">
          {PRESET_INFO[m.preset].name} · {PRESET_INFO[m.preset].blurb}
        </p>
        {g.opponent && (
          <p className="br-settings__map">
            This match: you against the computer at level {g.opponent.level} · {LEVEL_NAME(g.opponent.level)}.{g.players === "solo" && g.level !== g.opponent.level ? ` Level ${g.level} from the next match.` : ""}
          </p>
        )}
        {g.players === "solo" && (
          <p className="br-settings__map">
            Record at level {g.level}: {g.record.wins} won · {g.record.losses} lost · {g.record.draws} drawn
          </p>
        )}
      </div>

      {pickerSheet}

      <HowToPlay
        open={helpOpen}
        rules={m.rules}
        onClose={() => {
          setHelpOpen(false);
          setTipsReset(false);
        }}
        onResetTips={() => {
          shownTip.current = null; // the tip on screen before isn't "done" because of the reset
          setTipsDone([]);
          setTipsReset(true);
        }}
        tipsReset={tipsReset}
      />

      {DEV && (
        <section className="br-debug" aria-labelledby="br-debug-title">
          <button type="button" className="fp-toggle" aria-pressed={devTools} onClick={() => setDevTools((d) => !d)}>
            <span className="fp-toggle__box" aria-hidden="true" />
            <span id="br-debug-title">Development tools (dev builds only)</span>
          </button>
          {devTools && (
            <>
              <p className="br-debug__hint">{TOOLS.find((t) => t.id === tool)!.hint} Firing is off while these are on.</p>
              <div className="fp-seg" role="group" aria-label="Development tool">
                {TOOLS.map((t) => (
                  <button key={t.id} type="button" className="fp-seg__btn" aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
              <form
                className="br-debug__seed"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(seedText);
                  if (Number.isFinite(n) && seedText) g.loadSeed(n);
                }}
              >
                <label>
                  <span>
                    Seed <output>{m.seed}</output>
                  </span>
                  <input inputMode="numeric" placeholder="Seed" value={seedText} onChange={(e) => setSeedText(e.target.value.replace(/[^0-9]/g, ""))} />
                </label>
                <button type="submit" className="fp-btn fp-btn--secondary fp-btn--compact" disabled={!seedText}>
                  Load
                </button>
              </form>
              {shop && (
                <div className="fp-controls">
                  <button type="button" className="fp-btn fp-btn--secondary fp-btn--compact" disabled={!aiming} onClick={() => g.grantGems(10)}>
                    Give {NAMES[m.turn]} 10 gems
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
