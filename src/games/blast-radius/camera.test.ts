import { describe, expect, it } from "vitest";
import { approach, fitCamera, followCamera, prefersFollow, toScreen, toWorld, visibleSpan } from "./camera";

const W = 1200;
const H = 600;

describe("camera", () => {
  it("fits the whole field on a desktop-shaped view", () => {
    const vp = { w: 1000, h: 500 };
    const cam = fitCamera(vp, W, H);
    expect(cam.scale).toBeCloseTo(1000 / 1200);
    expect(visibleSpan(cam, vp)[0]).toBeCloseTo(0);
    expect(visibleSpan(cam, vp)[1]).toBeCloseTo(W);
    expect(prefersFollow(vp, W, H)).toBe(false);
  });

  it("follows on an upright phone and keeps the full height in view", () => {
    const vp = { w: 343, h: 380 };
    expect(prefersFollow(vp, W, H)).toBe(true);
    const cam = followCamera(vp, W, H, 600);
    expect(cam.scale).toBeCloseTo(380 / 600);
    expect(cam.y).toBeCloseTo(0);
    const [a, b] = visibleSpan(cam, vp);
    expect((a + b) / 2).toBeCloseTo(600);
  });

  it("doesn't follow on a sideways phone, where the whole field fits", () => {
    expect(prefersFollow({ w: 780, h: 300 }, W, H)).toBe(false);
  });

  it("stops at the field's edges instead of showing past them", () => {
    const vp = { w: 343, h: 380 };
    expect(visibleSpan(followCamera(vp, W, H, 0), vp)[0]).toBe(0);
    expect(visibleSpan(followCamera(vp, W, H, W), vp)[1]).toBeCloseTo(W);
  });

  it("converts between screen and world both ways", () => {
    const cam = followCamera({ w: 343, h: 380 }, W, H, 900);
    const w = toWorld(cam, 120, 200);
    const s = toScreen(cam, w.x, w.y);
    expect(s.x).toBeCloseTo(120);
    expect(s.y).toBeCloseTo(200);
  });

  it("eases to its target and then stops exactly on it", () => {
    const vp = { w: 343, h: 380 };
    const to = followCamera(vp, W, H, 1000);
    let cam = followCamera(vp, W, H, 200);
    for (let i = 0; i < 200; i++) cam = approach(cam, to, 0.15);
    expect(cam).toEqual(to);
  });
});
