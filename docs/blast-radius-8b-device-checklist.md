# Blast Radius — manual device checklist (Phase 8b)

For you to run on the **Galaxy Z Fold 8** and the **desktop PC**. Nothing here has been run on a
physical device yet. Results count only once you report them.

Use the production build, not the dev server. How to run it on the Fold and the PC (Wi-Fi, or USB
port forwarding for install and offline) is in `docs/blast-radius-v1.0-release.md`, "Running the
release candidate". Before you start, make sure the
build you test includes the Phase 8b commit (its save fix: CHANGELOG entry "Blast Radius: gameplay
and device verification (Phase 8b)"). If the installed app is older, reload once online so the
service worker updates it.

## How to record a problem
For anything that fails or feels wrong, note:
1. **Where:** device; Fold closed or open; portrait or landscape; browser tab or installed app; Chrome version
   (Settings → About Chrome).
2. **What you did**, step by step, from the last screen that looked right.
3. **What you expected**, and **what happened**.
4. **A screenshot or screen recording** (Fold: swipe down → Screen recorder). For anything about
   speed, a recording is worth more than a description.
5. **The match:** before you close the page, copy the saved match if you can (desktop: F12 →
   Application → Local storage → `freeplay:blast-radius:match`). It replays the match exactly.
6. **How often:** every time, sometimes (how many tries), or once.

Severity, as in the reports: **Blocker** (can't finish a match, or the app breaks), **Major** (a
player can't do or can't learn something), **Minor** (harder than it should be), **Cosmetic**.

## A. Fold 8 — cover screen (closed)

| # | Check | Pass when |
| --- | --- | --- |
| A1 | Open Blast Radius in **portrait**. | The whole battlefield, HUD and controls fit; nothing overlaps; no sideways scrolling. |
| A2 | **Touch aiming:** drag on the field along the barrel, then across it. | Along changes power, across turns the barrel; the dashed line follows your finger without lag you notice. |
| A3 | Tap **◀ ▶** and **− +**; then **hold** each one. | One tap = one step; holding repeats smoothly and stops when you let go. Every button is easy to hit with a thumb (no misses on a neighbour). |
| A4 | Rotate to **landscape** mid-turn. | Layout rearranges; aim, power and weapon are unchanged; still nothing overlaps. Rotate back: same. |
| A5 | **Weapon picker:** open it, scroll if needed, pick a premium weapon you hold, then one you don't. | Opens and closes cleanly; the one you don't hold says why and can't be chosen. |
| A6 | **Help (?)**: open, expand two sections, scroll, close with ✕ and by tapping outside. | Readable without zooming; closes both ways; the game behind didn't change. |

## B. Fold 8 — main screen (open)

| # | Check | Pass when |
| --- | --- | --- |
| B1 | Repeat A1–A4 in **portrait** and **landscape** with the Fold open. | Same as above. Pay attention to the middle widths (around 690–830 px): 7f fixed controls overlapping there. |
| B2 | **Fold or unfold during a turn** (both directions). | The match carries on where it was; nothing lost or doubled; layout fits the new screen. |
| B3 | **Fold or unfold while a shot is flying.** | The shot finishes or is already done when the screen settles; the turn passes once. |

## C. Deployment and shopping (either screen)

| # | Check | Pass when |
| --- | --- | --- |
| C1 | New **1-player** match. In Round 0, move the tank with Tank ◀ ▶. | Tank moves within the dashed lines only. |
| C2 | Open the **Shop**; buy a Heavy Mortar, a wall and build it; press **Undo** once. | Gems go down by the price; Undo takes back the last step and refunds it. |
| C3 | Try to buy something you can't afford, and a third Heavy Mortar. | Refused, with a reason on screen; gems unchanged. |
| C4 | Press **Ready**. | "The computer is deploying…", then the reveal shows both sides. |
| C5 | In battle, open the Shop on your turn and buy a round, then fire it. | Buying doesn't end the turn; the round shows as held, can be picked, and is used up when fired. |

## D. A complete match against the computer

| # | Check | Pass when |
| --- | --- | --- |
| D1 | Play one whole match at **level 3** and one at **level 8**, to the end. | Each ends in Victory, Defeat or Draw; the result panel shows; nothing gets stuck. |
| D2 | Use each **basic weapon** (Mortar, Spike, Scatter) and at least one **premium** round. | Each fires; premium count goes down by one. |
| D3 | Blast ground from under a tank, or bring down a cliff edge. | Falling tanks land and take fall damage; loose ground crumbles; play continues. |
| D4 | After the match: **Rematch**, then switch **1 player ↔ 2 players**. | Confirmation where a match is under way; a clean new match each time. |
| D5 | Play a few turns of **2 players** (pass the phone). | Round 0 shows a cover screen between players; turns alternate. |

## E. Saving, leaving and coming back

| # | Check | Pass when |
| --- | --- | --- |
| E1 | Mid-match, **pull down to reload** (or close the tab and reopen). | Same match, same turn, same gems, same rounds. |
| E2 | Reload **while your shot is in the air**. | The shot has landed and the turn has passed (it is *not* taken back). |
| E3 | Reload **while the computer is thinking**. | It thinks again and takes exactly one turn. |
| E4 | Reload during the **pause right after the winning shot**. | Result shows; the win counts **once** (check the record under the level selector). |
| E5 | **Installed app:** switch to another app for a minute during your turn, then come back. Then during the computer's turn. | The match is where you left it; the computer finishes its turn once; no frozen screen. |
| E6 | Turn the screen off for a minute mid-match, then back on. | As E5. |
| E7 | In Round 0, move the tank and buy something, then reload **before** pressing Ready. | Known Minor issue: the draft is lost and a new battlefield starts (solo). Report only if it does something else, such as losing a match already in battle. |

## F. Performance

| # | Check | Pass when |
| --- | --- | --- |
| F1 | Fire a **Heavy Mortar** into a hill, and Scatter across rough ground. | Flight is smooth. A brief hitch at the moment of impact is the known issue (accepted for v1.0 unless it's bad). **Fail** if it freezes noticeably (about half a second or more), or touches are lost. |
| F2 | Bring down a large **cliff or overhang** (Cliffs or Mountains). | Same as F1. |
| F3 | Play 10+ turns in a row. | No growing slowness, heat warnings or drained battery beyond normal play. |

If F1 or F2 fail, please record the screen (a recording shows the hitch length), and note the weapon,
terrain and whether battery saver was on.

## G. Desktop PC (Chrome or Edge, 1440×900 or larger)

| # | Check | Pass when |
| --- | --- | --- |
| G1 | Play a full match by **mouse** (drag to aim). | As D1. |
| G2 | Play a few turns by **keyboard only**: arrows aim (Shift = 5), Space fires, 1–6 or W pick a weapon, B opens the Shop, 1–9 picks there, Enter buys/builds, Esc closes lists, Tab reaches everything. | Every action works; focus ring always visible. |
| G3 | Resize the window from wide to narrow (about 600 px). | Layout adapts; nothing overlaps. |
| G4 | Reload checks E1–E4. | As above. |

## H. Screen reader (desktop; not run by me: NVDA isn't installed here)

Use **Narrator** (Win + Ctrl + Enter) or **NVDA** if you have it. Play one match by keyboard and
listen for:

| # | Check | Pass when you hear |
| --- | --- | --- |
| H1 | Turn changes | "Your turn" / "The computer is thinking…" / "Player 2 to fire" at each change. |
| H2 | Health and gems | Moving through the top panel reads "100 health", "8 gems, 1 Heavy Mortar round". |
| H3 | Wind | "Wind 3 of 10, blowing left" (or "calm"). |
| H4 | Aiming | After you stop pressing arrows: "Angle 34 degrees, right; power 100", once, not a flood. |
| H5 | Buying | "You buy a wall for 4; 17 gems left." |
| H6 | Shot results | Hits, misses, gems collected, said once per shot. |
| H7 | The end | "You win!" / "The computer wins!" / draw; focus lands on "Rematch on a new battlefield". |

Fail if something is silent, read twice, cut off before it finishes, or read while the computer is
just moving its barrel.

## I. Not Blast Radius: shared Freeplay

| # | Check | Note |
| --- | --- | --- |
| I1 | Home screen "Insert coin" and the game cards' attract text **blink forever**. | Known shared accessibility issue (WCAG 2.2.2), recorded separately from Blast Radius. Just confirm whether it bothers you on the devices. |
