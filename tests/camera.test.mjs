import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { runnerImport } from "vite";

const { module: { CameraRig } } = await runnerImport("./src/camera.ts", { configFile: false });

// Drive the rig's pointer listeners without a GPU or a browser test dependency.
function setup() {
  const win = new EventTarget(), canvas = new EventTarget(), taps = [];
  canvas.setPointerCapture = () => {};
  globalThis.addEventListener = win.addEventListener.bind(win);
  const rig = new CameraRig(new PerspectiveCamera(), canvas, () => 0);
  delete globalThis.addEventListener;
  rig.set(new Vector3(), 1000, 0, 30, true);
  rig.onTap = (x, y) => taps.push([x, y]);
  const send = (type, id, x, y = 0, button = 0) => canvas.dispatchEvent(Object.assign(new Event(type), {
    pointerId: id, clientX: x, clientY: y, button, isPrimary: id === 1,
  }));
  return { rig, taps, send, win };
}

test("two fingers pan and pinch together, including a release between frames", () => {
  const { rig, send, taps } = setup();
  send("pointerdown", 1, 50); send("pointerdown", 2, 150);
  send("pointermove", 1, 80, 10); send("pointermove", 2, 180, 10);
  rig.update(1 / 60);
  assert.deepEqual(rig.target.toArray(), [-48, 0, -16]);
  assert.equal(rig.dist, 1000);
  send("pointermove", 2, 230, 10); send("pointermove", 1, 30, 10);
  send("pointerup", 2, 230, 10);
  rig.update(1 / 60);
  assert.equal(rig.dist, 500);
  assert.deepEqual(rig.target.toArray(), [-48, 0, -16]);
  send("pointermove", 1, 40, 10); send("pointerup", 1, 40, 10);
  assert.equal(rig.yaw, 0.05);
  assert.deepEqual(taps, []);
});

test("a replacement finger starts from its current position, even after cancellation", () => {
  const { rig, send } = setup();
  send("pointerdown", 1, 20); send("pointerdown", 2, 120);
  send("pointerdown", 3, 230); send("pointermove", 3, 270);
  send("pointercancel", 1, 0);
  send("pointermove", 2, 130); send("pointermove", 3, 280);
  rig.update(1 / 60);
  assert.equal(rig.yaw, 0);
  assert.equal(rig.dist, 1000);
  assert.equal(rig.target.x, -16);
});

test("only a fresh primary tap places a target", () => {
  const { send, taps, win } = setup();
  send("pointerdown", 1, 10); send("pointermove", 1, 60); send("pointerup", 1, 10);
  send("pointerdown", 1, 10); send("pointerdown", 2, 100);
  send("pointermove", 1, 40); send("pointerup", 2, 100); send("pointerup", 1, 40);
  send("pointerdown", 1, 10, 0, 2); send("pointerup", 1, 10, 0, 2);
  for (const reason of ["pointercancel", "lostpointercapture", "blur"]) {
    send("pointerdown", 1, 20);
    if (reason === "blur") win.dispatchEvent(new Event(reason)); else send(reason, 1, 20);
    send("pointerup", 1, 20);
  }
  send("pointerdown", 1, 20); win.dispatchEvent(new Event("pointerdown")); send("pointerup", 1, 20);
  send("pointerdown", 1, 15); send("pointerup", 1, 17);
  assert.deepEqual(taps, [[17, 0]]);
});

test("coincident touches do not snap to either zoom limit", () => {
  const { rig, send } = setup();
  send("pointerdown", 1, 50); send("pointerdown", 2, 150);
  send("pointermove", 1, 100); send("pointermove", 2, 100);
  rig.update(1 / 60);
  assert.equal(rig.dist, 1000);
  send("pointermove", 1, 60); send("pointermove", 2, 140);
  rig.update(1 / 60);
  assert.equal(rig.dist, 1000);
});
