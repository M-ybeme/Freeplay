# Blast Radius — Phase 7f accessibility findings

Scope: touch, mouse, keyboard and assistive technology, without changing gameplay, the HUD, the
weapon picker or the shop beyond what a real problem required. Checked on 13 viewports: 320×568,
375×812, 390×844, Fold cover 344×882 / 882×344, Fold open 690×830 / 830×690, 568×320, 640×360,
812×375, 768×1024, 1024×768 and 1440×900.

Severity: **Major** = a player can't do or can't learn something; **Minor** = harder than it
should be; **Cosmetic** = polish.

## Fixed

| # | Severity | Issue | Fix |
| --- | --- | --- | --- |
| 1 | Major | **Controls overlapped** between the phone and wide layouts (Fold open 690×830, tablet 768×1024). The angle group was wider than its grid column, so the power "−" button sat on top of "turn barrel right". Its usable area was 9×0 px at 690 wide and 21×9 px at 768. The power slider shrank to 0 px and 42 px. | The grid columns are never narrower than their buttons. From 621 to 820 px wide, the weapon button uses its narrow form, Fire is a little narrower, and the slider is removed, as on phones. Power is set with − / + (hold to repeat) or by dragging on the field. Every control is now 44×44 or larger and nothing overlaps. |
| 2 | Major | **Gem counts weren't spoken.** The number was `aria-hidden` and the label sat on a plain `<span>`, which screen readers ignore. | The HUD now has screen-reader-only text: "8 gems, 1 Heavy Mortar round". |
| 3 | Major | **Wind wasn't spoken**, for the same reason: only "Wind" was read. | Now reads "Wind 3 of 10, blowing left" (or "Wind: calm"). |
| 4 | Major | **Aim readouts flooded screen readers.** The angle and power `<output>`s are live regions: one second of dragging produced 27 announcements, and the computer's aim was read out too. | Both readouts are silent. The aim is announced once, 0.7 s after it stops changing, and only on your own turn: "Angle 34 degrees, right; power 100". |
| 5 | Minor | **Focus was lost at match end.** The result panel replaces the controls, so focus on Fire dropped to the page. | Focus moves to "Rematch on a new battlefield" without scrolling the page (7e already keeps it in view). |
| 6 | Minor | **Low contrast:** an unavailable weapon's reason ("None held: buy one in the Shop") was 3.6:1 and its limits line 3.0:1. A destroyed player's name was 2.7:1. | Unavailable rows now show a dashed border and a dimmed icon, with text at full contrast. A destroyed tank's tile dims only its bar and gems. |
| 7 | Minor | **Spoken names didn't contain the visible words** on the P1/P2 view buttons, the shop item and the weapon button. This breaks voice control ("click Mortar"). | The visible words now start each name. Extra detail follows as screen-reader-only text. |
| 8 | Minor | **Help didn't list the Shop's keys.** | Added a line: 1–9 picks, ◀ ▶ move, Space/Enter buys or builds, B goes back; Tab reaches every button; Esc closes. |
| 9 | Cosmetic | Health was read as a bare number. | Now reads "100 health". |

## Verified, no change needed
- **Keyboard-only match**, from settings to Rematch, at 1440×900, 1024×768 and 812×375 (26 checks each):
  - 1 or 2 players, confirming the new match, and the computer's level (arrow keys);
  - Round 0: moving the tank, B for the Shop, 1–9 to pick, Enter to buy, Ready;
  - aiming with the arrows (Shift for 5), and all six weapons with 1–6 or W;
  - weapon and shop lists: open with Enter, Esc closes, focus returns to the button that opened them;
  - Help: focus moves in, Esc closes, focus returns to "?";
  - Space to fire, and Rematch.
- **Every Tab stop shows a focus ring.**
- **Shortcuts do nothing** while a list or Help is open, or while the computer is playing (arrows, Space and W tested).
- **The status line is the running commentary:** whose turn it is, "The computer is thinking…", what each shot did (hits, direct hits, misses, off the field), gems collected, and the result ("You win!", "The computer wins!", a draw). The result panel repeats it as text. Unavailable actions say why, in the status line or the list row's note.
- **axe-core 4.14 (WCAG 2.2 A/AA plus best practice):** after the fixes, clean in all 7 states on 375×812, 768×1024, 812×375 and 1440×900. The states: deployment, deployment Shop, shop list, battle, weapon list, Help, Defeat. That covers colour contrast for everything that isn't drawn on the canvas.
- **Measured contrast**, including disabled controls (which axe skips): nothing below 4.5:1 in Blast Radius after fix 6. Canvas text (damage numbers, notes, gem labels) has a dark outline.
- **Reduced motion:** with it on, no CSS animation or transition runs longer than 5 ms anywhere in a match (dialogs, Shop, result panel, gem gain, title). The camera snaps instead of panning, and 7d's battlefield effects hold still and fade. The shell itself is still in flight, since it is the game. With it off, the only animations are the intended one-shot ones.
- **Battlefield unchanged:** identical pixel size on all 13 viewports before and after, with no horizontal overflow.
- **Regression checks pass:** full suite (932), type-check, lint (only the old `index.tsx` warning), build, the 7e layout and play checks, and the 7c picker checks.

## Remaining

| Severity | Issue | Recommendation |
| --- | --- | --- |
| Minor | **No real screen reader was run.** Checks used the accessibility tree, axe, and recordings of every live-region change through real turns. | Spot-check with NVDA or Narrator in Phase 8b (listed there). |
| Minor | **Touch was tested in Chromium's touch emulation**, not on physical phones, Folds or tablets. | Phase 8b's play-through on a real device. |
| Minor | **The shared shell's "Free play" credit blinks forever** (every game, not just Blast Radius). Reduced motion stops it, but WCAG 2.2.2 asks for a way to stop it on the page. | A small shell fix: stop after a few cycles. Outside 7f's scope. |
| Minor | **Both live regions are polite.** The plan suggested assertive for turn changes and the result, but an assertive message would cut off the shot report spoken just before it. The status line always ends with the turn or the result. | Keep as is. |
| Minor | **The weapon choice resets on reload.** | Accepted for v1.0 (unchanged). |
| Cosmetic | **The battlefield has no text equivalent** beyond the HUD, status and help (terrain shape, exact positions). | By design: describing the terrain isn't useful. |
| — | **Frame spikes** at 6× CPU throttle. | Phase 8 (8b2). |
| — | **The development-tools button** is in the Tab order in dev builds. | Phase 8b removes dev UI from the bundle. |

## Tools
Throwaway Playwright scripts, kept out of the repo:
- `br7f-targets`: box and real hit area of every control (expanded hit areas count), per state and viewport;
- `br7f-keys`: keyboard-only match;
- `br7f-axe`: axe-core, installed outside the project;
- `br7f-live`: records every live-region change;
- `br7f-contrast`: computed contrast, including disabled controls;
- `br7f-motion`: running animations, with and without reduced motion;
- `fieldsize`: battlefield size, before and after.
