import { describe, expect, it } from "vitest";
import { isSavedMatch, restore, type Match } from "./logic";

/*
 * Golden replays. Each fixture is a save as a past version of the game
 * wrote it; replaying it must land on exactly the same ground, tanks,
 * health, wind and turn as it did when the fingerprint was recorded.
 *
 * A failure here means a change to the rules altered history: an old
 * match would resume somewhere it never was. Don't update a fingerprint
 * to make it pass; put the change behind a new rules version instead
 * (see rules.ts).
 */

/** FNV-1a, 32-bit, over bytes. */
function fnv(bytes: Uint8Array | string): string {
  let h = 0x811c9dc5;
  const n = bytes.length;
  for (let i = 0; i < n; i++) {
    h ^= typeof bytes === "string" ? bytes.charCodeAt(i) : bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function fingerprint(m: Match) {
  // Gems (rules 4+) are only fingerprinted where there are any, so older fixtures keep their exact shape.
  const gems = m.gems.length ? { gems: fnv(JSON.stringify({ gems: m.gems, purse: m.purse })), purse: m.purse } : {};
  // Likewise the shop (rules 5+).
  const shop = m.rules.shop ? { spent: m.spent, stock: fnv(JSON.stringify(m.stock)) } : {};
  // Likewise premium ammunition (rules 7+).
  const ammo = m.rules.armory ? { ammo: m.ammo } : {};
  return {
    ...gems,
    ...shop,
    ...ammo,
    cells: fnv(m.terrain.cells),
    state: fnv(JSON.stringify({ tanks: m.tanks, turn: m.turn, turnNumber: m.turnNumber, wind: m.wind, aims: m.aims, lastShots: m.lastShots, winner: m.winner })),
    health: m.tanks.map((t) => t.health),
    turnNumber: m.turnNumber,
  };
}

function replay(json: string) {
  const saved: unknown = JSON.parse(json);
  expect(isSavedMatch(saved)).toBe(true);
  return fingerprint(restore(saved as Parameters<typeof restore>[0]));
}

const shots = (list: [number, number][]) => list.map(([angle, power]) => ({ kind: "shot", angle, power }));

/** Saves written by the classic rules (Phases 3 and 4: version 1). */
const CLASSIC_SAVES: Record<string, string> = {
  "phase 3, rolling": '{"version":1,"seed":31,"choice":"rolling","log":[{"kind":"shot","angle":50,"power":70},{"kind":"shot","angle":128,"power":66},{"kind":"shot","angle":48,"power":72}]}',
  "valley, with edits": JSON.stringify({
    version: 1,
    seed: 32,
    choice: "valley",
    log: [
      ...shots([[45, 55], [135, 55], [52, 74]]),
      { kind: "edit", edit: { kind: "crater", x: 300, y: 420, r: 40 } },
      { kind: "edit", edit: { kind: "tunnel", x0: 500, y0: 400, x1: 700, y1: 460, r: 8 } },
      { kind: "edit", edit: { kind: "dirt", x: 620, y: 300, r: 25 } },
      ...shots([[128, 70], [60, 80], [118, 62]]),
    ],
  }),
  "cliffs, long": JSON.stringify({ version: 1, seed: 7, choice: "cliffs", log: shots([[40, 60], [140, 62], [55, 75], [125, 77], [35, 90], [150, 40], [70, 66], [110, 81], [45, 100], [135, 15]]) }),
  "mountains": JSON.stringify({ version: 1, seed: 1234, choice: "mountains", log: shots([[60, 85], [120, 85], [65, 90], [115, 88], [58, 83], [122, 86]]) }),
  "badlands": JSON.stringify({ version: 1, seed: 99, choice: "badlands", log: shots([[30, 70], [150, 70], [45, 64], [135, 64]]) }),
  "flats, random preset": JSON.stringify({ version: 1, seed: 4242, choice: "random", log: shots([[45, 66], [135, 66], [47, 66], [133, 66], [49, 66]]) }),
};

describe("golden replays: classic rules (version 1 saves)", () => {
  it("phase 3, rolling", () => {
    expect(replay(CLASSIC_SAVES["phase 3, rolling"])).toMatchInlineSnapshot(`
      {
        "cells": "07165233",
        "health": [
          100,
          96,
        ],
        "state": "9faec306",
        "turnNumber": 3,
      }
    `);
  });
  it("valley, with edits", () => {
    expect(replay(CLASSIC_SAVES["valley, with edits"])).toMatchInlineSnapshot(`
      {
        "cells": "b634fadf",
        "health": [
          100,
          100,
        ],
        "state": "bb8ec8a7",
        "turnNumber": 6,
      }
    `);
  });
  it("cliffs, long", () => {
    expect(replay(CLASSIC_SAVES["cliffs, long"])).toMatchInlineSnapshot(`
      {
        "cells": "cb45214f",
        "health": [
          75,
          93,
        ],
        "state": "1bdafe4e",
        "turnNumber": 10,
      }
    `);
  });
  it("mountains", () => {
    expect(replay(CLASSIC_SAVES["mountains"])).toMatchInlineSnapshot(`
      {
        "cells": "8177549e",
        "health": [
          100,
          0,
        ],
        "state": "249bdd1e",
        "turnNumber": 2,
      }
    `);
  });
  it("badlands", () => {
    expect(replay(CLASSIC_SAVES["badlands"])).toMatchInlineSnapshot(`
      {
        "cells": "5b2e5df6",
        "health": [
          99,
          100,
        ],
        "state": "778a43b6",
        "turnNumber": 4,
      }
    `);
  });
  it("flats, random preset", () => {
    expect(replay(CLASSIC_SAVES["flats, random preset"])).toMatchInlineSnapshot(`
      {
        "cells": "8b25ee3e",
        "health": [
          100,
          100,
        ],
        "state": "069b5bcb",
        "turnNumber": 5,
      }
    `);
  });
});

/** Saves written by rules 2 (Phase 5a: materials, blast resistance and cover). */
const RULES_2_SAVES: Record<string, string> = {
  "mountains, rocky": JSON.stringify({ version: 2, rules: 2, seed: 1234, choice: "mountains", log: shots([[55, 70], [125, 70], [50, 75], [130, 75], [60, 80], [120, 80], [70, 72], [110, 72]]) }),
  "cliffs, with a steel wall": JSON.stringify({
    version: 2,
    rules: 2,
    seed: 808,
    choice: "cliffs",
    log: [
      ...shots([[50, 78], [128, 80]]),
      { kind: "edit", edit: { kind: "dirt", x: 640, y: 250, r: 12, material: 3 } },
      { kind: "edit", edit: { kind: "dirt", x: 400, y: 300, r: 20, material: 2 } },
      ...shots([[45, 85], [140, 70], [52, 80], [130, 76]]),
    ],
  }),
  "random preset": JSON.stringify({ version: 2, rules: 2, seed: 4242, choice: "random", log: shots([[45, 66], [135, 66], [47, 66], [133, 66], [49, 66], [131, 66]]) }),
};

describe("golden replays: rules 2 (version 2 saves)", () => {
  it("mountains, rocky", () => {
    expect(replay(RULES_2_SAVES["mountains, rocky"])).toMatchInlineSnapshot(`
      {
        "cells": "21cb703e",
        "health": [
          100,
          100,
        ],
        "state": "75336554",
        "turnNumber": 8,
      }
    `);
  });
  it("cliffs, with a steel wall", () => {
    expect(replay(RULES_2_SAVES["cliffs, with a steel wall"])).toMatchInlineSnapshot(`
      {
        "cells": "6945b9af",
        "health": [
          96,
          100,
        ],
        "state": "db9655de",
        "turnNumber": 6,
      }
    `);
  });
  it("random preset", () => {
    expect(replay(RULES_2_SAVES["random preset"])).toMatchInlineSnapshot(`
      {
        "cells": "55012ae2",
        "health": [
          100,
          100,
        ],
        "state": "67df0dda",
        "turnNumber": 6,
      }
    `);
  });
});

const armed = (list: [string, number, number][]) => list.map(([weapon, angle, power]) => ({ kind: "shot", angle, power, weapon }));

/** Saves written by rules 3 (Phase 5b: outcrops, the evolving wind, Mortar, Spike and Scatter). */
const RULES_3_SAVES: Record<string, string> = {
  "rolling, all three weapons": JSON.stringify({
    version: 2,
    rules: 3,
    seed: 31,
    choice: "rolling",
    log: armed([["mortar", 50, 70], ["spike", 140, 55], ["scatter", 52, 74], ["mortar", 128, 66], ["spike", 35, 62], ["scatter", 132, 70], ["mortar", 48, 72], ["spike", 145, 50]]),
  }),
  "cliffs, boring through steel": JSON.stringify({
    version: 2,
    rules: 3,
    seed: 808,
    choice: "cliffs",
    log: [
      ...armed([["spike", 30, 70], ["scatter", 130, 75]]),
      { kind: "edit", edit: { kind: "dirt", x: 640, y: 250, r: 12, material: 3 } },
      ...armed([["spike", 40, 80], ["mortar", 128, 78], ["scatter", 45, 85], ["spike", 150, 60]]),
    ],
  }),
  "mountains, long": JSON.stringify({
    version: 2,
    rules: 3,
    seed: 1234,
    choice: "mountains",
    log: armed([["mortar", 55, 70], ["mortar", 125, 70], ["scatter", 50, 75], ["spike", 130, 75], ["spike", 60, 80], ["scatter", 120, 80], ["mortar", 70, 72], ["mortar", 110, 72], ["scatter", 58, 83], ["spike", 122, 86], ["mortar", 62, 78], ["scatter", 118, 79]]),
  }),
};

describe("golden replays: rules 3 (version 2 saves)", () => {
  it("rolling, all three weapons", () => {
    expect(replay(RULES_3_SAVES["rolling, all three weapons"])).toMatchInlineSnapshot(`
      {
        "cells": "22fcac54",
        "health": [
          83,
          65,
        ],
        "state": "6765ae92",
        "turnNumber": 8,
      }
    `);
  });
  it("cliffs, boring through steel", () => {
    expect(replay(RULES_3_SAVES["cliffs, boring through steel"])).toMatchInlineSnapshot(`
      {
        "cells": "1b691e23",
        "health": [
          89,
          100,
        ],
        "state": "f44d3420",
        "turnNumber": 6,
      }
    `);
  });
  it("mountains, long", () => {
    expect(replay(RULES_3_SAVES["mountains, long"])).toMatchInlineSnapshot(`
      {
        "cells": "697b1a54",
        "health": [
          89,
          94,
        ],
        "state": "70d1e3c6",
        "turnNumber": 12,
      }
    `);
  });
});

/** Saves written by rules 4 (Phase 5c: gem deposits). */
const RULES_4_SAVES: Record<string, string> = {
  "flats, mining and fighting": JSON.stringify({
    version: 2,
    rules: 4,
    seed: 3,
    choice: "flats",
    log: armed([["scatter", 60, 50], ["mortar", 120, 52], ["spike", 75, 40], ["mortar", 130, 60], ["scatter", 45, 66], ["spike", 150, 55], ["mortar", 50, 70], ["scatter", 128, 70]]),
  }),
  "mountains, with an edit": JSON.stringify({
    version: 2,
    rules: 4,
    seed: 1234,
    choice: "mountains",
    log: [
      ...armed([["mortar", 55, 70], ["spike", 125, 70]]),
      { kind: "edit", edit: { kind: "crater", x: 600, y: 470, r: 25 } },
      ...armed([["scatter", 50, 75], ["mortar", 130, 75], ["spike", 60, 80], ["scatter", 120, 80]]),
    ],
  }),
};

describe("golden replays: rules 4 (version 2 saves)", () => {
  it("flats, mining and fighting", () => {
    expect(replay(RULES_4_SAVES["flats, mining and fighting"])).toMatchInlineSnapshot(`
      {
        "cells": "c09b566b",
        "gems": "22d50a78",
        "health": [
          100,
          78,
        ],
        "purse": [
          5,
          14,
        ],
        "state": "98a5a066",
        "turnNumber": 8,
      }
    `);
  });
  it("mountains, with an edit", () => {
    expect(replay(RULES_4_SAVES["mountains, with an edit"])).toMatchInlineSnapshot(`
      {
        "cells": "1022eea2",
        "gems": "b639a378",
        "health": [
          89,
          100,
        ],
        "purse": [
          2,
          2,
        ],
        "state": "e7de1845",
        "turnNumber": 6,
      }
    `);
  });
});

/** Saves written by rules 5 (Phase 5d: the shop, fortifications, and ground that crumbles with nothing under it). */
const RULES_5_SAVES: Record<string, string> = {
  "flats, a bunker and a wall under fire": JSON.stringify({
    version: 2,
    rules: 5,
    seed: 3,
    choice: "flats",
    log: [
      { kind: "grant", player: 0, amount: 12 },
      { kind: "buy", item: "bunker" },
      { kind: "build", item: "bunker", x: 0 },
      { kind: "grant", player: 1, amount: 6 },
      { kind: "buy", item: "wall" },
      { kind: "buy", item: "earthwork" },
      ...armed([["mortar", 120, 60]]),
      { kind: "buy", item: "wall" },
      ...armed([["spike", 60, 60], ["scatter", 125, 55], ["mortar", 50, 62], ["mortar", 118, 58]]),
    ],
  }),
};

describe("golden replays: rules 5 (version 2 saves)", () => {
  it("flats, a bunker and a wall under fire", () => {
    expect(replay(RULES_5_SAVES["flats, a bunker and a wall under fire"])).toMatchInlineSnapshot(`
      {
        "cells": "ad46c523",
        "gems": "6d0ed74c",
        "health": [
          94,
          100,
        ],
        "purse": [
          6,
          1,
        ],
        "spent": [
          12,
          6,
        ],
        "state": "fdc0c55a",
        "stock": "d12c9af2",
        "turnNumber": 6,
      }
    `);
  });
});

/** Saves written by rules 6 (Phase 5e: round 0, hidden deployment with starting gems). */
const RULES_6_SAVES: Record<string, string> = {
  "mountains, deployed and fought": JSON.stringify({
    version: 2,
    rules: 6,
    seed: 1234,
    choice: "mountains",
    log: [
      { kind: "deploy", player: 0, x: 130, actions: [{ kind: "buy", item: "bunker" }, { kind: "build", item: "bunker", x: 130 }] },
      { kind: "deploy", player: 1, x: 1050, actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: 1016 }, { kind: "buy", item: "earthwork" }] },
      ...armed([["mortar", 60, 62], ["spike", 120, 64], ["scatter", 55, 60], ["mortar", 118, 66]]),
    ],
  }),
};

describe("golden replays: rules 6 (version 2 saves)", () => {
  it("mountains, deployed and fought", () => {
    const m = replay(RULES_6_SAVES["mountains, deployed and fought"]);
    expect(m.turnNumber).toBe(4);
    expect(m).toMatchInlineSnapshot(`
      {
        "cells": "810ad309",
        "gems": "4e6ae54d",
        "health": [
          84,
          100,
        ],
        "purse": [
          1,
          3,
        ],
        "spent": [
          8,
          6,
        ],
        "state": "fa2d2ed7",
        "stock": "34519fda",
        "turnNumber": 4,
      }
    `);
  });
});

/** Saves written by rules 7 (Phase 5f-1: premium ammunition, the Heavy Mortar). */
const RULES_7_SAVES: Record<string, string> = {
  "rolling, heavy mortars bought in round 0 and mid-battle": JSON.stringify({
    version: 2,
    rules: 7,
    seed: 77,
    choice: "rolling",
    log: [
      { kind: "deploy", player: 0, x: 352, actions: [{ kind: "buy", item: "heavy-mortar" }, { kind: "buy", item: "heavy-mortar" }] },
      { kind: "deploy", player: 1, x: 1040, actions: [{ kind: "buy", item: "heavy-mortar" }, { kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: 1006 }] },
      ...armed([["heavy-mortar", 60, 70], ["mortar", 120, 64], ["heavy-mortar", 55, 72]]),
      { kind: "buy", item: "heavy-mortar" },
      ...armed([["heavy-mortar", 122, 70], ["spike", 58, 66], ["heavy-mortar", 118, 72]]),
    ],
  }),
};

describe("golden replays: rules 7 (version 2 saves)", () => {
  it("rolling, heavy mortars bought in round 0 and mid-battle", () => {
    const m = replay(RULES_7_SAVES["rolling, heavy mortars bought in round 0 and mid-battle"]);
    expect(m.turnNumber).toBe(6);
    expect(m).toMatchInlineSnapshot(`
      {
        "ammo": [
          {
            "heavy-mortar": 0,
          },
          {
            "heavy-mortar": 0,
          },
        ],
        "cells": "37be9c11",
        "gems": "4f2260c5",
        "health": [
          100,
          100,
        ],
        "purse": [
          8,
          12,
        ],
        "spent": [
          6,
          10,
        ],
        "state": "a168a6e4",
        "stock": "7017207d",
        "turnNumber": 6,
      }
    `);
  });
});

/** Saves written by rules 8 (Phase 5f-2: the Breacher). */
const RULES_8_SAVES: Record<string, string> = {
  "badlands, breachers against a wall": JSON.stringify({
    version: 2,
    rules: 8,
    seed: 4242,
    choice: "badlands",
    log: [
      { kind: "deploy", player: 0, x: 202, actions: [{ kind: "buy", item: "breacher" }] },
      { kind: "deploy", player: 1, x: 974, actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: 940 }] },
      ...armed([["breacher", 40, 80], ["mortar", 140, 70]]),
      { kind: "grant", player: 0, amount: 4 },
      { kind: "buy", item: "breacher" },
      { kind: "buy", item: "heavy-mortar" },
      ...armed([["breacher", 38, 82], ["spike", 138, 75], ["heavy-mortar", 50, 95], ["scatter", 130, 60]]),
    ],
  }),
};

describe("golden replays: rules 8 (version 2 saves)", () => {
  it("badlands, breachers against a wall", () => {
    const m = replay(RULES_8_SAVES["badlands, breachers against a wall"]);
    expect(m.turnNumber).toBe(6);
    expect(m).toMatchInlineSnapshot(`
      {
        "ammo": [
          {
            "breacher": 0,
            "heavy-mortar": 0,
          },
          {},
        ],
        "cells": "9342a359",
        "gems": "b98026c8",
        "health": [
          100,
          100,
        ],
        "purse": [
          1,
          9,
        ],
        "spent": [
          11,
          4,
        ],
        "state": "cd57f9c6",
        "stock": "7017207d",
        "turnNumber": 6,
      }
    `);
  });
});

/** Saves written by rules 9 (Phase 5f-3: the Dirt Bomb). */
const RULES_9_SAVES: Record<string, string> = {
  "rolling, dirt bombs against a bunker": JSON.stringify({
    version: 2,
    rules: 9,
    seed: 909,
    choice: "rolling",
    log: [
      { kind: "deploy", player: 0, x: 140, actions: [{ kind: "buy", item: "dirt-bomb" }, { kind: "buy", item: "dirt-bomb" }] },
      { kind: "deploy", player: 1, x: 1060, actions: [{ kind: "buy", item: "bunker" }, { kind: "build", item: "bunker", x: 1060 }] },
      ...armed([["dirt-bomb", 42, 82], ["mortar", 140, 70], ["dirt-bomb", 60, 60], ["spike", 138, 76], ["mortar", 41, 84], ["scatter", 135, 66]]),
    ],
  }),
};

describe("golden replays: rules 9 (version 2 saves)", () => {
  it("rolling, dirt bombs against a bunker", () => {
    const m = replay(RULES_9_SAVES["rolling, dirt bombs against a bunker"]);
    expect(m.turnNumber).toBe(6);
    expect(m).toMatchInlineSnapshot(`
      {
        "ammo": [
          {
            "dirt-bomb": 0,
          },
          {},
        ],
        "cells": "9cba4d05",
        "gems": "d020c34b",
        "health": [
          100,
          100,
        ],
        "purse": [
          4,
          2,
        ],
        "spent": [
          4,
          8,
        ],
        "state": "1680d312",
        "stock": "7017207d",
        "turnNumber": 6,
      }
    `);
  });
});
