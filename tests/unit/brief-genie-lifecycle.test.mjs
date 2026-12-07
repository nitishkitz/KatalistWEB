import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup } from "@testing-library/react";

let reduceMotion = false;
mock.module("@/hooks/use-motion-preference", {
  namedExports: { useMotionPreference: () => ({ reduceMotion }) },
});

/** Stand-in for the WebGL renderer: records every drawn progress value. */
const gl = { created: 0, uploads: 0, texture: false, draws: [] };
mock.module("@/features/catchup/brief-genie-gl", {
  namedExports: {
    createGenieRenderer: () => {
      gl.created += 1;
      return {
        canvas: document.createElement("canvas"),
        setTexture() {
          gl.uploads += 1;
          gl.texture = true;
          return true;
        },
        hasTexture: () => gl.texture,
        resize() {},
        draw(_rect, _anchor, progress) {
          gl.draws.push(progress);
        },
        dispose() {
          gl.texture = false;
        },
      };
    },
  },
});

/** Stand-in for html-to-image: instant, or held until the test releases it. */
const snap = { calls: 0, mode: "instant", release: null };
mock.module("@/features/catchup/brief-genie-snapshot", {
  namedExports: {
    panelSignature: (panel) => panel.textContent,
    prewarmSnapshotFonts: async () => "",
    snapshotPanel: () => {
      snap.calls += 1;
      if (snap.mode === "instant") return Promise.resolve(document.createElement("canvas"));
      return new Promise((resolve) => {
        snap.release = () => resolve(document.createElement("canvas"));
      });
    },
  },
});

const { useBriefGenie } = await import("@/features/catchup/use-brief-genie");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const frames = new Map();
let nextFrame = 0;
globalThis.requestAnimationFrame = (cb) => {
  frames.set(++nextFrame, cb);
  return nextFrame;
};
globalThis.cancelAnimationFrame = (id) => frames.delete(id);

const animations = [];
window.Element.prototype.animate = function animate(keyframes, options) {
  let finish;
  const a = {
    element: this,
    frames: keyframes,
    options,
    finished: new Promise((r) => {
      finish = r;
    }),
    finish: () => finish(),
    cancel() {},
  };
  animations.push(a);
  return a;
};
window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
  const r = this.hasAttribute("data-brief-anchor")
    ? { x: 900, y: 20, width: 292, height: 42 }
    : { x: 220, y: 100, width: 960, height: 500 };
  return { ...r, top: r.y, bottom: r.y + r.height, left: r.x, right: r.x + r.width };
};

let clock = 0;
mock.method(performance, "now", () => clock);
let capture;

/** Mirrors Radix: the panel only exists while the dialog is open. */
function Harness({ open, label = "Real window content" }) {
  const hook = useBriefGenie(open);
  capture = hook.capture;
  return open
    ? h("div", { ref: hook.panelRef, className: "morning-brief", "data-state": "open" }, h("h1", null, label))
    : null;
}

const panel = () => document.querySelector(".morning-brief");
const layer = () => document.querySelector(".brief-genie-layer");
const settle = () => act(async () => {});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function frame(time) {
  clock = time;
  await act(async () => {
    for (const [id, cb] of [...frames]) {
      frames.delete(id);
      cb(time);
    }
  });
}

/**
 * After a fresh picture the genie holds its invisible, fully-collapsed first
 * frame while the GPU finishes the upload. Steps through that hold.
 */
async function hold() {
  for (let i = 0; i < 6; i++) await frame(clock);
}

/** Lets an open genie finish, including the canvas fade over the live panel. */
async function finishOpen() {
  await hold();
  await frame(clock);
  await frame(clock + 1000);
  const fade = animations.at(-1);
  await act(async () => {
    fade.finish();
    await fade.finished;
  });
}

function setup() {
  clock = 0;
  reduceMotion = false;
  animations.length = 0;
  frames.clear();
  Object.assign(gl, { created: 0, uploads: 0, texture: false, draws: [] });
  Object.assign(snap, { calls: 0, mode: "instant", release: null });
  Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true });
  document.body.insertAdjacentHTML("beforeend", "<button data-brief-anchor></button>");
}

function reset() {
  cleanup();
  document.querySelector("[data-brief-anchor]")?.remove();
  document.querySelectorAll(".brief-fade-ghost,.brief-genie-layer").forEach((n) => n.remove());
}

test("first open takes a picture, then genies out of the capsule and reveals the live panel", async () => {
  setup();
  render(h(Harness, { open: true }));
  assert.equal(panel().getAttribute("data-brief-motion"), "pending");
  await settle();
  assert.equal(snap.calls, 1);
  assert.equal(gl.uploads, 1);
  assert.equal(gl.draws[0], 1, "starts fully inside the capsule");
  assert.ok(layer(), "WebGL layer is on screen");
  await hold();
  assert.ok(gl.draws.every((p) => p === 1), "nothing moves during the upload hold");
  await frame(0);
  await frame(260);
  const mid = gl.draws.at(-1);
  assert.ok(mid > 0 && mid < 1, `mid-flight progress ${mid}`);
  assert.equal(panel().getAttribute("data-brief-motion"), "pending");
  await frame(1000);
  assert.equal(gl.draws.at(-1), 0, "ends as the full window");
  assert.equal(panel().hasAttribute("data-brief-motion"), false, "live panel revealed");
  const fade = animations.at(-1);
  assert.equal(fade.element, layer());
  assert.equal(fade.options.duration, 90);
  await act(async () => {
    fade.finish();
    await fade.finished;
  });
  assert.equal(layer(), null);
  reset();
});

test("a slow picture falls back to scale-and-fade within the budget", async () => {
  setup();
  snap.mode = "held";
  render(h(Harness, { open: true }));
  await settle();
  assert.equal(panel().getAttribute("data-brief-motion"), "pending");
  await act(() => sleep(220));
  assert.equal(panel().hasAttribute("data-brief-motion"), false);
  const grow = animations.find((a) => a.element === panel() && a.frames.some((f) => "transform" in f));
  assert.ok(grow, "scale-and-fade played");
  assert.equal(grow.options.duration, 280);
  await act(async () => {
    snap.release();
  });
  assert.equal(gl.uploads, 1, "late picture is kept for the next close");
  assert.deepEqual(gl.draws, [], "no genie once the fallback has started");
  reset();
});

test("close with a matching picture genies back into the capsule", async () => {
  setup();
  const view = render(h(Harness, { open: true }));
  await settle();
  await finishOpen();
  gl.draws.length = 0;
  act(() => capture());
  view.rerender(h(Harness, { open: false }));
  assert.equal(gl.draws[0], 0, "starts as the full window");
  assert.ok(layer());
  await frame(clock);
  await frame(clock + 1000);
  assert.equal(gl.draws.at(-1), 1);
  assert.equal(layer(), null);
  assert.equal(document.querySelector(".brief-fade-ghost"), null);
  reset();
});

test("close with a stale picture never animates it and uses the static copy instead", async () => {
  setup();
  const view = render(h(Harness, { open: true }));
  await settle();
  await finishOpen();
  view.rerender(h(Harness, { open: true, label: "Content changed after the picture" }));
  gl.draws.length = 0;
  act(() => capture());
  view.rerender(h(Harness, { open: false }));
  assert.deepEqual(gl.draws, []);
  assert.ok(document.querySelector(".brief-fade-ghost"));
  const shrink = animations.at(-1);
  assert.deepEqual(shrink.frames.at(-1), { transform: "scale(0.9)", opacity: 0 });
  reset();
});

test("reopening unchanged content genies immediately without a new picture", async () => {
  setup();
  const view = render(h(Harness, { open: true }));
  await settle();
  await finishOpen();
  act(() => capture());
  view.rerender(h(Harness, { open: false }));
  await frame(clock);
  await frame(clock + 1000);
  gl.draws.length = 0;
  view.rerender(h(Harness, { open: true }));
  assert.equal(gl.draws[0], 1, "genie starts in the same commit as the open");
  assert.equal(snap.calls, 1);
  reset();
});

test("closing mid-open reverses from the current progress", async () => {
  setup();
  const view = render(h(Harness, { open: true }));
  await settle();
  await hold();
  await frame(0);
  await frame(200);
  const at = gl.draws.at(-1);
  act(() => capture());
  view.rerender(h(Harness, { open: false }));
  assert.equal(gl.draws.at(-1), at, "close resumes from where the open was");
  await frame(200);
  await frame(2000);
  assert.equal(gl.draws.at(-1), 1);
  assert.equal(layer(), null);
  reset();
});

test("reduced motion, mobile and absent anchors use a short fade, never the genie", async () => {
  for (const mode of ["reduced", "mobile", "anchor"]) {
    setup();
    if (mode === "reduced") reduceMotion = true;
    if (mode === "mobile") Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    if (mode === "anchor") document.querySelector("[data-brief-anchor]").remove();
    const view = render(h(Harness, { open: true }));
    await settle();
    // Desktop without a capsule may still prewarm WebGL while idle; it must never draw.
    if (mode !== "anchor") assert.equal(gl.created, 0, mode);
    assert.equal(gl.uploads, 0, mode);
    assert.deepEqual(gl.draws, [], mode);
    assert.equal(snap.calls, 0, mode);
    assert.equal(animations.length, 1, mode);
    assert.equal(animations[0].options.duration, 160, mode);
    act(() => capture());
    view.rerender(h(Harness, { open: false }));
    assert.ok(document.querySelector(".brief-fade-ghost"), mode);
    assert.equal(animations.filter((a) => a.frames.some((f) => "transform" in f)).length, 0, mode);
    reset();
  }
});

test("resize mid-genie drops the canvas and shows the live panel", async () => {
  setup();
  render(h(Harness, { open: true }));
  await settle();
  await frame(0);
  assert.ok(layer());
  window.dispatchEvent(new window.Event("resize"));
  assert.equal(layer(), null);
  assert.equal(panel().hasAttribute("data-brief-motion"), false);
  reset();
});
