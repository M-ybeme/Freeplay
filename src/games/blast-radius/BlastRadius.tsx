import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmPrompt } from "../../components/ConfirmPrompt/ConfirmPrompt";
import { Battlefield, type Tool, type ToolAction } from "./Battlefield";
import { NAMES, type PresetChoice, type TerrainEdit } from "./logic";
import { MAX_WIND } from "./shot";
import { PRESETS, PRESET_INFO } from "./terrain";
import { useBlastRadius } from "./useBlastRadius";
import "./BlastRadius.css";

/*
 * Phase 3 screen: two players on one device. Each turn: aim (drag on the
 * field, or the buttons and keys), set the power, Fire. The development
 * tools from Phase 2 are still here in development builds, behind a
 * switch, and never appear in a production build.
 */

const DEV = import.meta.env.DEV;

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: "small", label: "Small", hint: "Tap the ground to blast a small crater." },
  { id: "medium", label: "Medium", hint: "Tap the ground to blast a crater." },
  { id: "large", label: "Large", hint: "Tap the ground to blast a large crater." },
  { id: "tunnel", label: "Tunnel", hint: "Drag through the ground to cut a tunnel." },
  { id: "dirt", label: "Add dirt", hint: "Tap to drop a mound of new ground." },
];
const RADII = { small: 16, medium: 30, large: 55, tunnel: 9, dirt: 28 } as const;

/** Elevation above the horizon and which way the barrel points. */
function angleText(angle: number): string {
  if (angle === 90) return "90° ▲";
  return angle < 90 ? `${angle}° ▶` : `◀ ${180 - angle}°`;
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
  const active = aiming ? m.turn : null;

  // The view follows the turn; "View P1/P2" overrides it until the next turn.
  const manual = look && look.after === g.focus.key ? look : null;
  const focusTarget = manual ? manual.target : g.focus.target;
  const lookAt = (target: number) => {
    setOverview(false);
    setLook((l) => ({ target, n: (l?.n ?? 0) + 1, after: g.focus.key }));
  };

  // Keys: arrows aim and set power (Shift for steps of 5), Space or Enter fires.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (g.phase !== "aim" || g.pendingNew !== null || e.altKey || e.ctrlKey || e.metaKey) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, select, textarea, [role=alertdialog]")) return;
      const step = e.shiftKey ? 5 : 1;
      if (e.key === "ArrowLeft") g.nudge(step, 0);
      else if (e.key === "ArrowRight") g.nudge(-step, 0);
      else if (e.key === "ArrowUp") g.nudge(0, step);
      else if (e.key === "ArrowDown") g.nudge(0, -step);
      else if (e.key === " " || e.key === "Enter") {
        if (el.closest("button, a")) return;
        g.fire();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [g]);

  const onTool = (a: ToolAction) => {
    const r = RADII[tool];
    const e: TerrainEdit = a.kind === "blast" ? { kind: "crater", x: a.x, y: a.y, r } : a.kind === "dirt" ? { kind: "dirt", x: a.x, y: a.y, r } : { ...a, kind: "tunnel", r };
    g.edit(e);
  };

  const winnerClass = m.winner === 0 ? " br-over--p1" : m.winner === 1 ? " br-over--p2" : "";

  return (
    <div className={`br${follow ? " br--follow" : ""}`}>
      <div className="br__hud">
        {m.tanks.map((t) => (
          <div
            key={t.id}
            className={`fp-hud-tile br-player br-player--p${t.id + 1}${m.turn === t.id && g.phase !== "over" ? " br-player--turn" : ""}${t.health <= 0 ? " br-player--out" : ""}`}
          >
            <span className="fp-hud-label">
              {NAMES[t.id]}
              {m.turn === t.id && g.phase !== "over" && <span className="br-player__turn"> · turn</span>}
            </span>
            <span className="br-player__health">
              <span className="br-player__bar" aria-hidden="true">
                <span style={{ width: `${t.health}%` }} />
              </span>
              <span className="br-player__hp" aria-label={`${t.health} health`}>
                {t.health}
              </span>
            </span>
          </div>
        ))}
        <div className="fp-hud-tile br-wind" aria-label={windLabel(m.wind)}>
          <span className="fp-hud-label">Wind</span>
          <span className="br-wind__value" aria-hidden="true">
            {windText(m.wind)}
          </span>
        </div>
      </div>

      <Battlefield
        world={m}
        version={g.version}
        takeDirty={g.takeDirty}
        getSim={g.getSim}
        aims={m.aims}
        active={active}
        aim={g.aim}
        onAim={(angle) => g.setAim({ angle, power: g.aim.power })}
        focusX={m.tanks[focusTarget].x}
        focusKey={`${g.focus.key}:${manual?.n ?? 0}`}
        overview={overview}
        animating={g.phase === "shot"}
        reducedMotion={g.reducedMotion}
        onFollowChange={setFollow}
        onPan={() => setOverview(false)}
        tool={DEV && devTools ? tool : null}
        onTool={onTool}
      />

      {follow && (
        <div className="br__look">
          <button type="button" className="fp-btn fp-btn--secondary fp-btn--compact" onClick={() => lookAt(0)}>
            View P1
          </button>
          <button type="button" className="fp-btn fp-btn--secondary fp-btn--compact" aria-pressed={overview} onClick={() => setOverview((o) => !o)}>
            {overview ? "Zoom in" : "Whole field"}
          </button>
          <button type="button" className="fp-btn fp-btn--secondary fp-btn--compact" onClick={() => lookAt(1)}>
            View P2
          </button>
        </div>
      )}

      {g.phase === "over" ? (
        <div className={`br-over fp-enter${winnerClass}`}>
          <p className="br-over__title">{m.winner === "draw" ? "Draw" : `${NAMES[m.winner as 0 | 1]} wins`}</p>
          <p className="fp-result-detail">
            {m.winner === "draw" ? "Both tanks destroyed by the same blast." : `${NAMES[m.winner as 0 | 1]} is the last tank standing after ${m.turnNumber + 1} shots.`}
          </p>
          <button type="button" className="fp-btn fp-btn--primary" onClick={() => g.requestNewMatch()}>
            Rematch on a new battlefield
          </button>
        </div>
      ) : (
        <div className={`br-controls br-controls--p${m.turn + 1}`} role="group" aria-label={`${NAMES[m.turn]}: aim and fire`}>
          <div className="br-ctl">
            <span className="fp-hud-label">Angle</span>
            <div className="br-ctl__row">
              <HoldButton label="Turn barrel left" disabled={!aiming} onStep={() => g.nudge(1, 0)}>
                ◀
              </HoldButton>
              <output className="br-ctl__value" aria-live="off">
                {angleText(g.aim.angle)}
              </output>
              <HoldButton label="Turn barrel right" disabled={!aiming} onStep={() => g.nudge(-1, 0)}>
                ▶
              </HoldButton>
            </div>
          </div>
          <div className="br-ctl br-ctl--power">
            <label className="fp-hud-label" htmlFor="br-power">
              Power
            </label>
            <div className="br-ctl__row">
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
              <output className="br-ctl__value br-ctl__value--power" htmlFor="br-power">
                {g.aim.power}
              </output>
              <HoldButton label="More power" disabled={!aiming} onStep={() => g.nudge(0, 1)}>
                +
              </HoldButton>
            </div>
          </div>
          <button type="button" className="fp-btn fp-btn--primary br-fire" disabled={!aiming || (DEV && devTools)} onClick={g.fire}>
            Fire
          </button>
        </div>
      )}

      <p className="br__status" role="status">
        {g.message}
      </p>

      <div className="br-settings">
        <div className="fp-seg" role="group" aria-label="Battlefield for a new match">
          {(["random", ...PRESETS] as PresetChoice[]).map((p) => (
            <button key={p} type="button" className="fp-seg__btn" aria-pressed={g.choice === p} onClick={() => g.requestNewMatch(p)}>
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
          </div>
        )}
        <p className="br-settings__map">
          {PRESET_INFO[m.preset].name} · {PRESET_INFO[m.preset].blurb}
        </p>
      </div>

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
            </>
          )}
        </section>
      )}
    </div>
  );
}
