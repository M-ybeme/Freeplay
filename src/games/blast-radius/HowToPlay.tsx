import { useEffect, useRef, type ReactNode } from "react";
import { shopItems } from "./armory";
import type { Rules } from "./rules";

/*
 * How to play (Phase 7b): a modal dialog of short sections, each a
 * disclosure, built from the match's own rules (weapon blurbs, prices,
 * holding limits, starting gems, the turn limit) so it can't drift from
 * them. A native <dialog> opened with showModal(): focus moves in, the
 * page behind is inert, Esc closes it, and focus goes back to whatever
 * opened it.
 */

interface Props {
  open: boolean;
  rules: Rules;
  onClose: () => void;
  /** Clears the remembered tips so they show again. */
  onResetTips: () => void;
  tipsReset: boolean;
}

function Section({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="br-help__section" open={open}>
      <summary>{title}</summary>
      <div className="br-help__body">{children}</div>
    </details>
  );
}

const gems = (n: number) => `${n} ${n === 1 ? "gem" : "gems"}`;

export function HowToPlay({ open, rules, onClose, onResetTips, tipsReset }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  // Esc, the close button or the backdrop: tell the game, and put focus back where it was.
  const closed = () => {
    onClose();
    const back = opener.current;
    opener.current = null;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  };

  const items = shopItems(rules);
  const forts = items.filter((i) => i.kind === "fort");
  const rounds = items.filter((i) => i.kind === "ammo");
  const limit = rules.turnLimit;
  const start = rules.deployment?.startGems ?? 0;

  return (
    <dialog
      ref={ref}
      className="br-help"
      aria-labelledby="br-help-title"
      onClose={closed}
      onClick={(e) => {
        // A click on the backdrop (outside the panel) closes it.
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="br-help__panel">
        <header className="br-help__head">
          <h2 id="br-help-title" className="br-help__title">
            How to play
          </h2>
          <button type="button" className="fp-btn fp-btn--secondary br-help__close" onClick={() => ref.current?.close()} aria-label="Close How to play">
            ✕
          </button>
        </header>
        <div className="br-help__scroll">
          <Section title="Winning" open>
            <p>Destroy the other tank. A blast damages a tank close to it; ground between the blast and the tank soaks up some of the damage.</p>
            {limit !== null && (
              <p>
                A match lasts at most {limit} turns ({limit / 2} each). If both tanks are still standing then, the one with more health wins; equal health is a draw.
              </p>
            )}
            <p>If one blast destroys both tanks, it's a draw.</p>
          </Section>

          {rules.deployment && (
            <Section title="Round 0: deployment">
              <p>
                Before the first shot, each player starts with {gems(start)} and sets up anywhere inside the dashed lines on their own side.
              </p>
              <ul>
                <li>Move your tank with the Tank ◀ ▶ buttons.</li>
                <li>Open the Shop to buy fortifications{rounds.length > 0 ? " and premium rounds" : ""}, and build fortifications.</li>
                <li>Undo takes back the last purchase or build. A bunker holds your tank in place until you undo it.</li>
                <li>Press Ready when you're done. Neither side sees what the other did until both are ready.</li>
              </ul>
              <p>Gems you don't spend are kept for later.</p>
            </Section>
          )}

          <Section title="Aiming and firing">
            <ul>
              <li>
                <strong>Angle</strong>: which way the barrel points, and how high.
              </li>
              <li>
                <strong>Power</strong>: how hard the shot leaves the barrel, 1 to 100.
              </li>
              <li>
                <strong>Wind</strong>: the panel at the top shows which way it blows and how strongly. It pushes every shot sideways, light ones more, and {rules.wind === "walk" ? "shifts a little" : "changes"} between turns.
              </li>
            </ul>
            <p>The dashed line from the barrel shows direction and power, not the path the shot will take. After a shot, a faint line keeps your last aim to adjust from, and the status line says where it went.</p>
            {rules.blast && <p>Soil cuts easily. Rock and reinforced ground resist blasts and give more cover. Ground left with nothing under it crumbles.</p>}
          </Section>

          {rules.arsenal.length > 1 && (
            <Section title="Basic weapons">
              <p>Always available, as many shots as you like.</p>
              <dl className="br-help__list">
                {rules.arsenal.map((w) => (
                  <div key={w.id}>
                    <dt>{w.name}</dt>
                    <dd>{w.blurb}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          {rounds.length > 0 && (
            <Section title="Premium weapons">
              <p>Bought with gems, one round at a time. Firing a round uses it up. Buy them in Round 0, or on your turn before you fire: a round you buy can be fired straight away.</p>
              <dl className="br-help__list">
                {rounds.map((r) => (
                  <div key={r.id}>
                    <dt>{r.name}</dt>
                    <dd>
                      {r.blurb} {gems(r.price)} a round; hold up to {r.hold}.
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          {rules.gems && (
            <Section title="Gems and mining">
              <ul>
                <li>Gems ◆ lie in the ground. Those near the surface show from the start; the rest appear when digging gets close.</li>
                <li>A shot collects every gem whose ground it blasts away, for whoever fired it, on either side of the field.</li>
                <li>A blast that stops short can uncover a gem without taking it: then either player can take it.</li>
                <li>Gems that fall with crumbling ground are lost.</li>
                <li>Both sides have the same deposits, mirrored, with one shared deposit in the middle.</li>
              </ul>
              <p>Mining is optional: gems only buy {forts.length > 0 ? "fortifications" : ""}{forts.length > 0 && rounds.length > 0 ? " and " : ""}{rounds.length > 0 ? "premium rounds" : ""}. You can win without collecting any.</p>
            </Section>
          )}

          {forts.length > 0 && (
            <Section title="Shop and fortifications">
              <p>Open the Shop on your turn{rules.deployment ? " or in Round 0" : ""}. Buying never ends your turn. Building a fortification uses your turn{rules.deployment ? " in battle, but not in Round 0" : ""}.</p>
              <p>Structures go up within reach of your tank; a bunker goes round it. Blasts cut them like any ground of their material.</p>
              <dl className="br-help__list">
                {forts.map((f) => (
                  <div key={f.id}>
                    <dt>{f.name}</dt>
                    <dd>
                      {f.blurb} {gems(f.price)}; hold up to {f.hold} unbuilt.
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          <Section title="One player or two">
            <p>
              <strong>One player</strong>: you play against the computer at the skill level you choose. {rules.deployment ? "In Round 0 you deploy first; the computer then deploys without seeing yours. " : ""}You fire first. While the computer takes its turn your controls are dimmed.
            </p>
            <p>
              <strong>Two players</strong>: share one device and take turns, Player 1 first.{rules.deployment ? " In Round 0 each deploys behind a cover screen while the other looks away." : ""}
            </p>
            <p>The match is saved as you play: leave or reload and it picks up where it was.</p>
          </Section>

          <Section title="Controls">
            <ul>
              <li>
                <strong>Touch or mouse</strong>: drag on the field to aim (along the barrel for power, across it to turn), or use the ◀ ▶ and − + buttons. Tap the small map to look around.
              </li>
              <li>
                <strong>Keyboard</strong>: arrow keys aim and set power (Shift for steps of 5); Space or Enter fires; W or 1–9 picks a weapon; B opens the Shop.
              </li>
              <li>
                <strong>In the Shop</strong>: 1–9 picks an item; ◀ ▶ arrows move where it goes; Space or Enter buys or builds it; B goes back. Tab reaches every button; Esc closes a list or this panel.
              </li>
              {rules.deployment && (
                <li>
                  <strong>Round 0 keys</strong>: arrows move your tank; Z undoes; Enter is Ready.
                </li>
              )}
            </ul>
          </Section>
        </div>
        <footer className="br-help__foot">
          <button type="button" className="fp-btn fp-btn--secondary" onClick={onResetTips} disabled={tipsReset}>
            {tipsReset ? "Tips will show again" : "Show tips again"}
          </button>
          <button type="button" className="fp-btn fp-btn--primary" onClick={() => ref.current?.close()}>
            Done
          </button>
        </footer>
      </div>
    </dialog>
  );
}
