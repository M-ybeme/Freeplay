import { describe, expect, it } from "vitest";
import { GUIDE_PER_POWER, MIN_TURN_RADIUS, dragAim, guideLength, roundAim, type DragAim } from "./aiming";

/** Drags in many small moves, the way pointer events arrive. */
function drag(aim: DragAim, dx: number, dy: number, steps = 40): DragAim {
  let a = aim;
  for (let i = 0; i < steps; i++) a = dragAim(a, dx / steps, dy / steps);
  return a;
}

describe("dragging the aim guide", () => {
  it("changes nothing without movement (a tap)", () => {
    expect(dragAim({ angle: 45, power: 55 }, 0, 0)).toEqual({ angle: 45, power: 55 });
  });

  it("adds power when pulled outward along the barrel, and takes it away pushed back", () => {
    // Barrel pointing straight up: outward is up the screen.
    const up = drag({ angle: 90, power: 50 }, 0, -10 * GUIDE_PER_POWER);
    expect(roundAim(up)).toEqual({ angle: 90, power: 60 });
    const down = drag({ angle: 90, power: 50 }, 0, 10 * GUIDE_PER_POWER);
    expect(roundAim(down)).toEqual({ angle: 90, power: 40 });
    // Pointing right: outward is to the right.
    expect(roundAim(drag({ angle: 0, power: 50 }, 13, 0)).power).toBe(60);
  });

  it("turns the barrel when dragged across it: the guide's end follows the finger", () => {
    // Barrel up: dragging right tips it towards the right (a smaller angle).
    expect(drag({ angle: 90, power: 50 }, 20, 0).angle).toBeLessThan(90);
    expect(drag({ angle: 90, power: 50 }, -20, 0).angle).toBeGreaterThan(90);
    // Barrel pointing right: dragging up raises it.
    expect(drag({ angle: 10, power: 50 }, 0, -20).angle).toBeGreaterThan(10);
  });

  it("turns at a steady, fine rate however short the guide is", () => {
    const perDegree = (MIN_TURN_RADIUS * Math.PI) / 180;
    const weak = drag({ angle: 90, power: 1 }, perDegree * 10, 0);
    expect(roundAim(weak).angle).toBe(80);
    // (A straight sideways drag drifts slightly outward as the barrel turns.)
    expect(weak.power).toBeLessThan(3);
    // A long guide turns no faster than the finger moves its end.
    const strong = drag({ angle: 90, power: 100 }, ((guideLength(100) * Math.PI) / 180) * 10, 0);
    expect(Math.round(strong.angle)).toBe(80);
    expect(perDegree).toBeGreaterThan(1.5); // at least ~2px of movement per degree
  });

  it("stays in range, and responds at once when the drag reverses", () => {
    const pinned = drag({ angle: 170, power: 95 }, -400, -400);
    expect(pinned.angle).toBeLessThanOrEqual(180);
    expect(pinned.power).toBeLessThanOrEqual(100);
    const floor = drag({ angle: 90, power: 5 }, 0, 400);
    expect(floor.power).toBe(1);
    // Straight back up from the floor: power returns immediately, with no dead zone.
    expect(roundAim(drag(floor, 0, -10 * GUIDE_PER_POWER)).power).toBe(11);
  });

  it("gives the same aim whether a drag arrives in a few events or many", () => {
    const few = drag({ angle: 60, power: 40 }, 30, -25, 4);
    const many = drag({ angle: 60, power: 40 }, 30, -25, 200);
    expect(Math.abs(few.angle - many.angle)).toBeLessThan(1);
    expect(Math.abs(few.power - many.power)).toBeLessThan(1);
  });
});
