'use strict';
// True Rust WASM vs JS fallback differential test. Requires the compiled ../house.wasm.
// Plain node, no dependencies. Exits non-zero on any mismatch.
const fs = require('node:fs');
const path = require('node:path');
const { createEngine } = require('../fallback.js');
const { makeFacade, EXPECTED } = require('../wasm-core.js');

const TOL = 1e-6;
const DT = 1 / 60;
const SEED = 20261128;
const file = path.join(__dirname, '../house.wasm');
const NFIELDS = 17;

function fail(msg) {
  console.error('FAIL: ' + msg);
  process.exit(1);
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function compare(wa, js, stage) {
  if (wa.blockCount() !== js.blockCount()) fail(`${stage}: block count rust=${wa.blockCount()} js=${js.blockCount()}`);
  let worst = 0;
  for (let i = 0; i < js.blockCount(); i++) {
    for (let f = 0; f < NFIELDS; f++) {
      const w = wa.blockGet(i, f), j = js.blockGet(i, f);
      if (!Number.isFinite(w) || !Number.isFinite(j)) fail(`${stage}: non-finite block ${i} field ${f} rust=${w} js=${j}`);
      const d = Math.abs(w - j);
      if (d > worst) worst = d;
      if (d > TOL) fail(`${stage}: block ${i} field ${f} rust=${w} js=${j} diff=${d}`);
    }
  }
  return worst;
}

// One scenario: fixed layout, fixed scripted spell sequence, N steps.
async function scenario(wa, js, name, kind, steps, script) {
  wa.layout(kind);
  js.layout(kind);
  let worst = compare(wa, js, name + ':init');
  const start = [];
  for (let i = 0; i < js.blockCount(); i++) {
    start.push([wa.blockGet(i, 0), wa.blockGet(i, 1), wa.blockGet(i, 2)]);
  }
  const rand = lcg(SEED + kind);
  let moved = 0;
  let rotated = 0;
  for (let step = 0; step < steps; step++) {
    for (const ev of script) {
      if (ev.at !== step) continue;
      if (ev.type === 'explode') {
        wa.explode(ev.cx, ev.cy, ev.cz, ev.radius, ev.power);
        js.explode(ev.cx, ev.cy, ev.cz, ev.radius, ev.power);
      } else if (ev.type === 'knockback') {
        wa.knockback(ev.dx, ev.dy, ev.dz, ev.power);
        js.knockback(ev.dx, ev.dy, ev.dz, ev.power);
      } else if (ev.type === 'erupt') {
        wa.erupt(ev.cx, ev.cz, ev.radius, ev.power);
        js.erupt(ev.cx, ev.cz, ev.radius, ev.power);
      } else if (ev.type === 'impulse') {
        const i = Math.floor(rand() * js.blockCount());
        const vx = (rand() - 0.5) * 8, vy = 2 + rand() * 5, vz = (rand() - 0.5) * 8;
        wa.impulse(i, vx, vy, vz);
        js.impulse(i, vx, vy, vz);
      }
    }
    wa.step(DT);
    js.step(DT);
    worst = Math.max(worst, compare(wa, js, name + ':step ' + step));
    if (step === steps - 1) {
      for (let i = 0; i < js.blockCount(); i++) {
        const dx = wa.blockGet(i, 0) - start[i][0];
        const dy = wa.blockGet(i, 1) - start[i][1];
        const dz = wa.blockGet(i, 2) - start[i][2];
        if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05 || Math.abs(dz) > 0.05) moved++;
        if (Math.abs(wa.blockGet(i, 6) - 1) > 0.001) rotated++;
      }
    }
  }
  wa.reset();
  js.reset();
  worst = Math.max(worst, compare(wa, js, name + ':reset'));
  console.log(`PASS ${name}: ${steps} steps, ${js.blockCount()} blocks x ${NFIELDS} fields, max |rust-js| = ${worst}`);
  return { worst, moved, rotated };
}

(async () => {
  if (!fs.existsSync(file)) fail('house.wasm missing. Run ./build.sh first.');
  const bytes = fs.readFileSync(file);
  if (bytes.toString('hex', 0, 4) !== '0061736d') fail('house.wasm has no WASM header');
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const wa = makeFacade(instance.exports);
  const js = createEngine();
  if (wa.mode !== 'RUST_WASM' || js.mode !== 'JS_FALLBACK') fail('engine mode labels are wrong');
  if (wa.abiVersion() !== 2 || js.abiVersion() !== 2) fail('abi version');

  let rejected = 0;
  try { makeFacade({ ...instance.exports, tw_abi_version: () => 99 }); } catch { rejected++; }
  try { makeFacade({ ...instance.exports, tw_step: undefined }); } catch { rejected++; }
  if (rejected !== 2) fail('facade accepted an invalid module');
  // Fresh engines self-initialise to the house layout (110 blocks), so index 99
  // is a real block. Out of range means past 110, or an unknown field.
  if (wa.blockGet(99999, 0) !== 0 || wa.blockGet(0, 99) !== 0
    || js.blockGet(99999, 0) !== 0 || js.blockGet(0, 99) !== 0) fail('out-of-range get must return 0');

  // A: house (110 blocks) under a full spell sequence — the phase-1 scope.
  const a = await scenario(wa, js, 'house', 1, 300, [
    { at: 60, type: 'explode', cx: 0, cy: 1, cz: 0, radius: 4, power: 8 },
    { at: 120, type: 'knockback', dx: 1, dy: 0.2, dz: 0.3, power: 5 },
    { at: 180, type: 'erupt', cx: 4.5, cz: -0.5, radius: 3, power: 7 },
    { at: 240, type: 'impulse' },
  ]);
  if (a.moved < 10) fail('house scenario moved too few blocks (test would be vacuous)');
  if (a.rotated < 3) fail('house scenario rotated too few blocks (rotation untested)');

  // B: pilot tower (12 blocks), regression baseline.
  const b = await scenario(wa, js, 'tower', 0, 120, [
    { at: 60, type: 'impulse' },
  ]);
  if (b.moved < 1) fail('tower scenario moved nothing');

  // C: game-scale field (441 blocks) — parity at the real block count.
  const c = await scenario(wa, js, 'field441', 2, 60, [
    { at: 30, type: 'explode', cx: 0, cy: 1, cz: 0, radius: 6, power: 9 },
  ]);
  if (c.moved < 10) fail('field scenario moved too few blocks');

  // Node step timing only (NOT browser frame time — the demo page measures that).
  function timeSteps(engine, steps) {
    engine.layout(2);
    engine.explode(0, 1, 0, 6, 9);
    const t0 = process.hrtime.bigint();
    for (let s = 0; s < steps; s++) engine.step(DT);
    const t1 = process.hrtime.bigint();
    return Number(t1 - t0) / 1e6 / steps;
  }
  const waMs = timeSteps(wa, 300);
  const jsMs = timeSteps(js, 300);
  console.log(`TIMING (node, 441 blocks, 300 steps): rust ${waMs.toFixed(4)} ms/step, js ${jsMs.toFixed(4)} ms/step`);

  console.log(`PASS: all scenarios, wasm ${bytes.length} bytes, exports ${EXPECTED.length}/${EXPECTED.length}`);
})().catch((e) => fail(e && e.stack ? e.stack : String(e)));
