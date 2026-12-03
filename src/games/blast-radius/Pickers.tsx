import { useEffect, useRef, type ReactNode } from "react";

/*
 * The weapon picker and the shop list (Phase 7c): one sheet for both, so
 * they read as parts of the same interface. A native modal <dialog>: focus
 * moves to the selected row, Esc or the backdrop closes it, focus goes back
 * to the button that opened it. Choosing a row only selects (inspects) it:
 * nothing is fired or bought from here. Rows a player can't use stay
 * focusable (aria-disabled) so they can still be read.
 */

export interface PickRow {
  id: string;
  icon: ReactNode;
  name: string;
  /** Right-hand figure: "∞", "×2", a price. */
  badge: ReactNode;
  /** What it's for (the rules data's blurb). */
  blurb: string;
  /** Limits and holdings, one line. */
  meta: string;
  /** Why it can't be chosen or bought right now, or null. */
  note: string | null;
  selected: boolean;
  /** Can't be selected at all (a premium weapon with no rounds). */
  unavailable: boolean;
}

export interface PickGroup {
  label: string;
  /** One line under the group's heading: what using these does to the turn. */
  rule: string;
  rows: PickRow[];
}

interface Props {
  open: boolean;
  title: string;
  /** A line under the title, e.g. "8 gems to spend". */
  sub?: string;
  groups: PickGroup[];
  onPick: (id: string) => void;
  onClose: () => void;
}

export function PickerSheet({ open, title, sub, groups, onPick, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
      // Start on the selected row, scrolled fully into view.
      const sel = d.querySelector<HTMLElement>(".br-pick__row[aria-pressed=true]") ?? d.querySelector<HTMLElement>(".br-pick__row");
      sel?.focus();
      sel?.scrollIntoView({ block: "nearest" });
    } else if (!open && d.open) d.close();
  }, [open]);

  const closed = () => {
    onClose();
    const back = opener.current;
    opener.current = null;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  };

  const id = `br-pick-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <dialog
      ref={ref}
      className="br-help br-pick"
      aria-labelledby={id}
      onClose={closed}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="br-help__panel">
        <header className="br-help__head">
          <div>
            <h2 id={id} className="br-help__title">
              {title}
            </h2>
            {sub && <p className="br-pick__sub">{sub}</p>}
          </div>
          <button type="button" className="fp-btn fp-btn--secondary br-help__close" onClick={() => ref.current?.close()} aria-label={`Close ${title}`}>
            ✕
          </button>
        </header>
        <div className="br-help__scroll br-pick__scroll">
          {groups.map((g) => (
            <section key={g.label} className="br-pick__group" aria-label={g.label}>
              <h3 className="br-pick__label">{g.label}</h3>
              <p className="br-pick__rule">{g.rule}</p>
              <ul className="br-pick__list">
                {g.rows.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="br-pick__row"
                      aria-pressed={r.selected}
                      aria-disabled={r.unavailable || undefined}
                      onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
                      onClick={() => {
                        if (r.unavailable) return;
                        onPick(r.id);
                        ref.current?.close();
                      }}
                    >
                      <span className="br-pick__icon" aria-hidden="true">
                        {r.icon}
                      </span>
                      <span className="br-pick__text">
                        <span className="br-pick__head">
                          <span className="br-pick__name">{r.name}</span>
                          {r.selected && <span className="br-pick__chosen">Selected</span>}
                          <span className="br-pick__badge">{r.badge}</span>
                        </span>
                        <span className="br-pick__blurb">{r.blurb}</span>
                        <span className="br-pick__meta">{r.meta}</span>
                        {r.note && <span className="br-pick__note">{r.note}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
