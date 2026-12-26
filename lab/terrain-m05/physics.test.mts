/* 본편 규칙과 출하된 WASM의 대조군. 지형을 그리거나 index.html을 다시 만들지 않는다. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Core from '../../wasm-core.js';
import F from '../../src/field-rules.ts';
import D from '../../src/dig-rules.ts';
import Rain, { type Foe } from '../../src/rain-rules.ts';

const wasm = new WebAssembly.Module(readFileSync(new URL('../../house.wasm', import.meta.url)));
const fresh = () => Core.makeFacade(new WebAssembly.Instance(wasm).exports);
const { r, h, step } = F.BODY;
const near = (a: number, b: number, e = 1e-8) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b} (±${e})`);

// 촘촘한 메시의 삼각형에서 직접 읽는다. digDraw 버퍼는 다음 코어 호출까지만 유효하다.
function drawn(w, x: number, z: number) {
  const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
  const p = w.digDraw(cx, cz);
  if (!p) return 0;
  const u = (x - 8 * cx) * 4, v = (z - 8 * cz) * 4;
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const k = (j + 1) * 35 + i + 1;
  return a + b <= 1
    ? (1 - a - b) * p[k] + a * p[k + 1] + b * p[k + 35]
    : (a + b - 1) * p[k + 36] + (1 - a) * p[k + 35] + (1 - b) * p[k + 1];
}

function bank() {
  const w = fresh();
  // 실제 주문 한 번의 모양과 구분한 충돌 시험용 단면. 8 m 묶음 경계에 마루가 온다.
  for (let i = 0; i < 2; i++) w.dig({
    ax: -18, az: 360, bx: -10, bz: 360, r: 4, deep: -1, most: 1.25,
    kind: D.KIND.dirt, rim: 0, soot: 0, sootR: 0, worn: 0, wornR: 0,
  }, []);
  assert.equal(w.digHeight(-14, 360), 1.25);
  assert.equal(w.digHeight(-14, 355), 0);
  assert.ok(w.digSteepest() <= 32);
  return w;
}

test('W1 · 오르내리기와 사선 왕복 중 walk 바닥, 높이 표본, 그릴 삼각형이 일치한다', () => {
  const w = bank();
  for (const hz of [30, 60, 120]) for (const sign of [1, -1]) {
    let x = -16 - sign, z = 360 - 5 * sign, y = 0, peak = 0;
    for (let i = 0; i < 2 * hz; i++) {
      const [nx, ny, nz, floor, bump] = w.walk(x, y, z, sign / hz, -0.005, 5 * sign / hz, r, h, step);
      assert.equal(bump, 0);
      near(floor, drawn(w, nx, nz));
      near(floor, w.digHeight(nx, nz));
      assert.ok(ny >= floor - 1e-8 && ny - floor < 0.36 && ny - y < step, `${hz} Hz, z=${nz}`);
      // FieldView.move가 지상에서 작은 내리막을 따라붙이는 조건을 위에서 확인했다.
      x = nx; y = floor; z = nz; peak = Math.max(peak, y);
    }
    near(peak, 1.25); near(y, 0); near(x, -16 + sign); near(z, 360 + 5 * sign);
  }
});

test('W2 · 평지와 둔덕에서 같은 턱을 넘고, 높은 벽은 빠른 한 걸음에도 뚫지 않는다', () => {
  assert.equal(step, 0.45);
  for (const w of [fresh(), bank()]) {
    const ground = w.digHeight(-14, 360);
    for (const rise of [0.44, 0.45, 0.46, 2.4]) {
      w.setWalls([[-14.25, ground, 359, -13.75, ground + rise, 361]]);
      const [x, y, , floor, bump] = w.walk(-16, ground, 360, 2.2, -0.001, 0, r, h, step);
      if (rise <= step) {
        assert.equal(bump, 0); near(x, -13.8); near(y, ground + rise);
      } else {
        assert.equal(bump, 1); near(x, -14.25 - r); near(y, ground);
        const [end, , , , hit] = w.walk(-16, ground, 360, 5, 0, 0, r, h, step);
        assert.equal(hit, 1); near(end, x);
      }
      near(floor, y);
    }
  }
});

test('W3 · 흙마루 양 끝이 모두 빈 탄도에서 첫 접점과 빗나감, 파기 해제를 구분한다', () => {
  const w = bank(), high = (x, z) => w.digHeight(x, z);
  const sweep = (y) => D.land(high, -14, y, 355, -14, y, 365, 0.1);
  const t = sweep(1);
  assert.ok(t > 0 && t < 0.5); near(high(-14, 355 + t * 10), 0.9, 0.01);
  assert.equal(sweep(1.36), -1);
  w.clearDig(); assert.equal(w.digCount(), 0); assert.equal(sweep(1), -1);
  near(w.walk(-14, 0, 360, 0, 0, 0, r, h, step)[3], 0);
});

test('G1 · 평지 틈의 0.4 m 경계, 너비, 대기, 재진입, 늦은 착지와 소멸', () => {
  const horn = (id: number, y = 0, z = 0): Foe =>
    ({ id, kind: 'horn', r: F.KINDS.horn.radius, x: 0, y, z, act: 'idle', face: 0, t: 0, run: 0 });
  const edge = (Rain.T.gap.w + F.KINDS.horn.radius) / 2;
  const foes = [horn(1, 0.4), horn(2, 0.401), horn(3, 0, edge), horn(4, 0, edge + 0.001), horn(5)];
  foes[4].dead = true;
  const damage: number[][] = [], traps: number[][] = [];
  const rain = Rain.createRain(fresh(), {
    foes: () => foes, hurt: (f, d) => damage.push([f.id, d]), trap: (f, s) => traps.push([f.id, s]),
    daze() {}, bend() {}, burnHero() {}, loose: () => [], raise: () => null,
  });
  const advance = (n: number) => { while (n--) rain.step(1 / 64, { x: 0, z: -5 }); };
  assert.equal(rain.openGap(-2, 0, 2, 0), true);
  advance(15); assert.deepEqual(damage, []); assert.deepEqual(traps, []);
  advance(1); assert.deepEqual(damage, [[1, 20], [3, 20]]); assert.deepEqual(traps, [[1, 2.4], [3, 2.4]]);
  foes[0].z = 2; advance(16); foes[0].z = 0; advance(192);
  foes[1].y = 0; advance(1); // 225/64초. 남은 시간에 맞춰 짧게 가둔다.
  assert.deepEqual(traps[2], [2, 4 - 225 / 64 + 0.4]);
  advance(32); assert.equal(rain.gaps.length, 0);
  foes.push(horn(6)); advance(2);
  assert.deepEqual(damage, [[1, 20], [3, 20], [2, 20]]); assert.equal(traps.length, 3);
});

test('W4 · 경사 위 쌓은 흙을 지워도 본디 높이는 남고, 지도 해제 후에는 0이다', () => {
  const w = bank(), hash = w.digHash();
  const grid = [];
  for (let x = -18; x <= -10; x += 2) for (let z = 354; z <= 366; z += 2) grid.push(x, z, 35 + (z - 360) / 4);
  w.setGround(grid);
  near(w.groundHeight(-14, 360), 36.25);
  near(w.digHeight(-14, 360), 1.25);
  assert.equal(w.digHash(), hash);
  near(w.walk(-14, 36.25, 360, 0, 0, 0, r, h, step)[3], 36.25);
  w.clearDig(); near(w.groundHeight(-14, 360), 35);
  const origin = { x: -14, y: 35, z: 356 };
  const range = dy => D.meet(w.groundHeight, origin, { x: 0, y: dy, z: 1 }, 0, 10, true);
  near(range(0), 4, .005); near(range(.125), 8, .005); near(range(.5), 10);
  w.setGround([]); near(w.groundHeight(-14, 360), 0);
});

test('G3 · 본디 지면과 쌓은 흙의 합 위에서 틈의 0.4 m 경계와 착지를 판정한다', () => {
  const w = bank(); w.setGround([-14, 360, 4]);
  const foes: Foe[] = [5.65, 5.651].map((y, id) =>
    ({ id, y, x: -14, z: 360, kind: 'horn', r: F.KINDS.horn.radius, act: 'idle', face: 0, t: 0, run: 0 }));
  const hit: number[] = [];
  const rain = Rain.createRain(w, {
    foes: () => foes, hurt: f => hit.push(f.id), trap() {}, daze() {}, bend() {}, burnHero() {},
    loose: () => [], raise: () => null,
  });
  assert.ok(rain.openGap(-16, 360, -12, 360));
  const step = () => rain.step(1 / 64, { x: -14, z: 355 });
  for (let i = 0; i < 16; i++) step();
  assert.deepEqual(hit, [0]);
  foes[1].y = w.groundHeight(-14, 360); step();
  assert.deepEqual(hit, [0, 1]);
});
