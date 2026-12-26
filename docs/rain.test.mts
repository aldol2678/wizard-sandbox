/* 비와 무너짐의 규칙(src/rain-rules.ts) 단위 시험. 게임이 쓰는 house.wasm과 함께 돈다. 브라우저 없이: node docs/rain.test.mts */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import R, { type Foe, type Io, type Look, type Post } from '../src/rain-rules.ts';
import Core from '../wasm-core.js';
const { T } = R, DT = 1 / 60, DEG = Math.PI / 180, bytes = fs.readFileSync(path.join(import.meta.dirname, '../house.wasm'));
let n = 0; const test = (name: string, f: () => void) => { f(); n++; console.log('확인  ' + name); };
const rng = (s: number) => () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

type Spec = [x: number, z: number, parts: number, half?: number];
/** 기둥을 세운 들판 하나. 솔버와 규칙을 게임과 같은 차례로 돌린다 */
function world(specs: Spec[], seed = 1) {
  const core = Core.makeFacade(new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports), rnd = rng(seed), foes: Foe[] = [], hurts: any[] = [], traps: any[] = [], bends: any[] = [], hero: any[] = []; core.setDurability(true); core.clearPieces(); let count = 0, lastTag = 0;
  const TOUGH = 60, HY = 0.6, piece = (x, y, z, h, state = 0) => { core.setPiece(count, [x, y, z, 0, 0, 0, 1, h, HY, h, 1.4, 1, 1, 1, x, y, z, 0, 0, 0, 1, 0, 0, 0, state, 0, 0]); core.setTough(count, TOUGH, 1); return count++; };
  const stack = (x, z, k, half = 0.6): Post => ({ tag: ++lastTag, parts: Array.from({ length: k }, (_, i) => piece(x, HY + i * HY * 2, z, half)), tough: Array(k).fill(TOUGH), x, z, foot: 0, h: k * HY * 2, w: half, round: true });
  const io: Io = {
    foes: () => foes, hurt: (f, damage, cause, kx, ky, kz) => { hurts.push({ f, damage, cause, kx, ky, kz }); }, daze() {}, bend: (f, face) => { bends.push(face); f.face = face; }, trap: (f, s) => { traps.push([f, s]); }, burnHero: (d) => { hero.push(d); },
    loose: () => [], raise: (x, z) => ({ ...stack(x, z, 3), raised: true }),
  };
  const posts = specs.map(([x, z, k, h]) => stack(x, z, k, h)); core.setSupports(Array.from({ length: count }, () => [])); const rain = R.createRain(core, io, { random: rnd }); rain.put(posts);
  const me = { x: 0, z: -8 }, events: any[] = [];
  const w = { core, rain, foes, hurts, traps, bends, hero, me, events, posts, at: (i: number) => rain.pillars.find(p => p.tag === posts[i].tag && !p.raised), seen: (t: string) => events.filter(e => e.type === t).length,
    go(sec: number, dt = DT, each?: (t: number) => void) { for (let t = 0; t < sec - 1e-9; t += dt) { if (each) each(t); core.stepPieces(dt); rain.step(dt, me); events.push(...rain.events.splice(0)); } },
    look(px: number, pz: number): Look { const x = px - me.x, z = pz - me.z, l = Math.hypot(x, z) || 1; return { x: me.x, z: me.z, ux: x / l, uz: z / l, px, pz }; },
    cast(s: 'rain' | 'stone' | 'push', px: number, pz: number) { rain.rest[s] = 0; assert.equal(rain.why(s, 100, w.look(px, pz)), ''); const mana = rain.cast(s, w.look(px, pz)); w.go(T.spells[s].cast + DT * 2); return mana; },
    kept() { for (const l of rain.log) { assert.ok(l.shown >= T.show - 1e-9, `${l.why}: ${l.shown}초만 보였다`); assert.ok(l.off <= 15, `${l.why}: ${l.off}도 어긋났다`); } return rain.log.length; } };
  return w;
}
const foe = (o: Partial<Foe>): Foe => ({ id: 1, kind: 'fox', x: 0, y: 0, z: 0, face: 0, act: 'idle', t: 0, r: 0.5, run: 0, ...o });

test('땅: 비가 오면 젖고, 그치고 다 마르면 비가 오기 전과 같은 상태로 돌아온다', () => {
  const w = world([]), was = w.rain.groundHash(); assert.equal(w.cast('rain', 0, 0), 20); assert.notEqual(w.rain.groundHash(), was); w.go(T.rain.lead - 0.1); assert.equal(w.rain.wetAt(0, 0), 0, '하늘이 먼저다'); assert.equal(w.rain.raining(0, 0), false);
  w.go(3.5); assert.ok(w.rain.wetAt(0, 0) > 0.99 && w.rain.softAt(0, 0) === 1 && w.rain.raining(0, 0)); assert.equal(w.rain.wetAt(T.rain.r + 3, 0), 0, '비 밖은 마른 채다'); w.go(10); assert.equal(w.rain.raining(0, 0), false); assert.notEqual(w.rain.groundHash(), was); assert.equal(w.seen('pour'), 1); assert.equal(w.seen('clear'), 1);
  let t = 0; while (w.rain.groundHash() !== was) { w.go(0.25); t += 0.25; assert.ok(t < 30, '마르지 않는다'); } assert.equal(w.rain.wet.size, 0); console.log(`      비가 그친 뒤 ${t.toFixed(2)}초에 ${was}로 돌아옴`);
});
test('땅: 프레임 수가 달라도 같은 상태를 지난다', () => { const h = [30, 60, 120].map(f => { const w = world([]); w.rain.cast('rain', w.look(3, 5)); w.go(8, 1 / f); return [...w.rain.wet].sort((a, b) => a[0] - b[0]) + ''; }); assert.equal(h[0], h[1]); assert.equal(h[1], h[2]); });
test('기둥: 마른 땅에서는 가만히 있고, 마른 땅에서 한 번 떠민 것으로는 넘어가지 않는다', () => {
  const w = world([[0, 0, 5]]); w.go(30); assert.equal(w.at(0)!.a, 0); w.cast('push', 0, 0); w.go(3); const p = w.at(0)!; assert.ok(p.a > 4 * DEG && p.a < p.limit, (p.a / DEG).toFixed(1) + '도'); w.go(20); assert.equal(w.rain.log.length, 0); assert.ok(Math.abs(w.at(0)!.a - p.a) < 1e-9, '마른 땅에서는 기운 채로 멈춘다');
});
test('기둥: 비 하나로는 눈에 띄게 기울기만 하고, 젖은 땅에서 한 번 떠밀면 떠민 쪽으로 넘어간다', () => {
  const a = world([[0, 0, 5], [6, 0, 3]]); a.cast('rain', 2, 0); a.go(30); assert.equal(a.rain.log.length, 0); for (const i of [0, 1]) assert.ok(a.at(i)!.a > 3 * DEG, '기운 각 ' + a.at(i)!.a / DEG);
  const b = world([[0, 0, 5]]); b.cast('rain', 0, 0); b.go(4.5); b.cast('push', 0, 0); let t = 0; while (!b.rain.log.length && t < 9) { b.go(0.1); t += 0.1; } b.kept(); assert.equal(b.rain.log[0].why, 'push'); b.go(3); const e = b.events.find(e => e.type === 'land'); assert.ok(e && e.hz > 0.99, '떠민 쪽(+z)으로 눕는다'); assert.ok(t < 2.5, '떠민 뒤 ' + t); console.log(`      비만: ${(a.at(0)!.a / DEG).toFixed(1)}도 (평형각 ${(a.at(0)!.limit / DEG).toFixed(1)}도), 비와 떠밀기: 떠밀고 ${t.toFixed(1)}초 뒤`);
});
test('기둥: 아래 조각이 부서지면 주인공에게서 먼 쪽으로 넘어간다. 가운데가 부서지면 밑동이 남는다', () => {
  const w = world([[0, 0, 5]]); w.core.wear(w.posts[0].parts[0], 999, true); w.go(T.show - 0.1); assert.equal(w.rain.log.length, 0); assert.ok(w.at(0)!.pre.on && w.at(0)!.pre.z > 0.99); w.go(0.3); assert.equal(w.kept(), 1); w.go(3); assert.equal(w.seen('land'), 1); assert.equal(w.rain.pillars.length, 0);
  const m = world([[0, 0, 5]]); m.core.wear(m.posts[0].parts[2], 999, true); m.go(4); assert.equal(m.kept(), 1); assert.equal(m.rain.pillars.length, 1); assert.equal(m.rain.pillars[0].parts.length, 2); assert.equal(m.rain.pillars[0].state, 'stand'); assert.ok(Math.abs(m.rain.pillars[0].h - 2.4) < 1e-9);
});
test('기둥: 무른 땅에서는 버티는 힘이 0.7배다', () => {
  const dry = world([[0, 0, 5]]), wet = world([[0, 0, 5]]); wet.cast('rain', 0, 0); wet.go(4); for (const w of [dry, wet]) w.core.wear(w.posts[0].parts[0], 60 * 0.75, true); dry.go(1.5); wet.go(1.5); assert.equal(dry.rain.log.length, 0); assert.equal(wet.seen('crack'), 1); wet.kept();
});
test('도미노: 줄지어 선 기둥이 차례로 넘어가고, 다음 기둥도 0.6초 전에 보인다', () => {
  const w = world([[0, 0, 5], [0, 4, 5], [0, 8, 5]]); w.cast('rain', 0, 4); w.go(4.5); w.cast('push', 0, 0); w.go(8); assert.equal(w.kept(), 3); assert.deepEqual(w.rain.log.map(l => l.why), ['push', 'chain', 'chain']); assert.equal(w.seen('knock'), 2);
});
test('무너지는 것의 피해: 조각과 잔해는 두 배, 도미노는 이어질 때마다 절반씩 더 아프다. 띠 밖과 오래된 잔해에는 덤이 없다', () => {
  const w = world([[0, 0, 5], [0, 4, 5], [0, 8, 5], [0, 12, 5]]); for (const [i, z] of [[1, 2], [2, 7.2], [3, 11.2], [4, 16]]) w.foes.push(foe({ id: i, x: 1.6, z })); w.cast('rain', 0, 6); w.go(4.5); assert.equal(w.rain.crushed(0, 2, 0.5, 10), 10 * T.wreck.crush); w.cast('push', 0, 0); const most = [0, 0, 0, 0];
  w.go(8, DT, () => { [2, 7.2, 11.2, 16].forEach((z, i) => { most[i] = Math.max(most[i], w.rain.crushed(0, z, 0.3, 1)); assert.equal(w.rain.crushed(4, z, 0.3, 1), T.wreck.crush, '띠 밖'); }); }); w.kept(); const C = T.wreck.crush, k = T.wreck.chain;
  assert.deepEqual(most, [C, C * (1 + k), C * (1 + 2 * k), C * (1 + 2 * k)], '셋째 다음부터는 더 오르지 않는다'); assert.equal(w.rain.crushed(0, 16, 0.3, 1), C); const hit = (id: number) => Math.max(0, ...w.hurts.filter(h => h.f.id === id).map(h => h.damage)); assert.equal(hit(1), T.topple.shock); assert.equal(hit(4), T.topple.shock * (1 + 2 * k)); assert.ok(w.hurts.every(h => h.cause === 'crush')); assert.ok(T.wreck.crush > 1 && T.stone.damage === 24, '솟는 돌기둥의 피해는 그대로다');
});
test('날씨: 비를 맞는 동안만 불이 0.7배다. 섞은 속성은 재료의 평균이고, 물·바람·흙은 그대로다', () => {
  const w = world([]), P = (els: string[], x = 0) => w.rain.power(els, x, 0); assert.equal(P(['fire']), 1); w.rain.cast('rain', w.look(0, 0)); w.go(T.spells.rain.cast + 0.5); assert.equal(P(['fire']), 1, '구름만 끼었을 때'); w.go(2);
  assert.equal(P(['fire']), 0.7); assert.equal(P(['fire', 'wind']), 0.85); for (const e of ['water', 'wind', 'earth']) assert.equal(P([e]), 1); assert.equal(P(['fire'], T.rain.r + 0.5), 1, '비 밖'); w.go(T.rain.last); assert.equal(P(['fire']), 1, '그친 뒤. 땅은 아직 젖어 있다'); assert.ok(w.rain.wetAt(0, 0) > 0);
});
test('들이받기: 예고한 돌진은 닿는 순간 넘기고, 예고하지 못한 것은 0.6초를 보여 준 다음 넘긴다', () => {
  const w = world([[0, 0, 5]]), f = foe({ x: 0, z: -6, face: 0, run: 9, act: 'aim', kind: 'horn' }); w.foes.push(f); w.go(0.9); assert.ok(w.at(0)!.pre.on && w.at(0)!.pre.why === 'ram'); f.z = -1; assert.ok(w.rain.ram(0, -1, 0, 1, 1.5)); assert.equal(w.kept(), 1); assert.equal(w.rain.log[0].why, 'ram');
  const v = world([[0, 0, 5]]); assert.ok(v.rain.ram(-1, 0, 1, 0, 1.5)); assert.equal(v.rain.log.length, 0); v.go(0.55); assert.equal(v.rain.log.length, 0); v.go(0.2); assert.equal(v.kept(), 1); assert.equal(v.rain.ram(9, 9, 1, 0, 1.5), false);
});
test('돌기둥: 솟는 자리의 적을 때리고, 셋까지 서고, 20초 뒤 스스로 무너진다', () => {
  const w = world([]); w.foes.push(foe({ x: 0.3, z: 0 }), foe({ id: 2, x: 4 })); assert.equal(w.cast('stone', 0, 0), 12); assert.equal(w.hurts.length, 1); assert.equal(w.hurts[0].damage, T.stone.damage); assert.ok(w.hurts[0].ky > 4); w.go(1); assert.equal(w.seen('stood'), 1); assert.equal(w.rain.why('stone', 100, w.look(0.5, 0)), 'rest'); w.rain.rest.stone = 0; assert.equal(w.rain.why('stone', 100, w.look(0.5, 0)), 'room', '선 기둥 위에는 세우지 못한다'); assert.equal(w.rain.why('stone', 3, w.look(5, 0)), 'mana');
  w.cast('stone', 5, 0); w.cast('stone', -5, 0); w.cast('stone', 0, 6); w.go(4); assert.equal(w.rain.pillars.filter(p => p.raised).length, 3); assert.equal(w.rain.log[0].why, 'old'); w.go(T.stone.life + 3); assert.equal(w.rain.pillars.length, 0); assert.equal(w.kept(), 4);
  const s = world([]); s.cast('rain', 0, 0); s.go(4); s.cast('stone', 0, 0); s.go(0.6); assert.ok(s.rain.pillars[0].a > 4 * DEG, '무른 땅에서는 처음부터 기운다'); s.go(12); s.kept(); assert.equal(s.rain.log[0].why, 'lean');
});
test('등 떠밀기: 선 적은 한 걸음 밀리고, 내달리는 적은 옆으로 휘고, 뒤의 적은 그대로다', () => {
  const w = world([]); w.foes.push(foe({ z: -4 }), foe({ id: 2, z: -3, x: 0.2, act: 'dash', face: Math.PI }), foe({ id: 3, z: -13 })); w.cast('push', 0, 4); assert.equal(w.hurts.length, 1); assert.equal(w.hurts[0].f.id, 1); assert.ok(w.hurts[0].kz > 4); assert.equal(w.bends.length, 1); assert.ok(Math.abs(Math.abs(w.bends[0] - Math.PI) - T.gust.bend * DEG) < 1e-9);
});
test('틈: 땅에 그은 자리에 적이 빠지고, 한 번만 다치고, 틈은 사라진다', () => {
  const w = world([]), was = w.rain.groundHash(); w.foes.push(foe({ x: 0.2 }), foe({ id: 2, x: 5 }), foe({ id: 3, z: 2, y: 2 })); assert.equal(w.rain.openGap(0, 0, 0, 0.5), false); assert.ok(w.rain.openGap(0, -4, 0, 4)); w.go(1); assert.equal(w.traps.length, 1); assert.equal(w.hurts.length, 1); w.foes[2].y = 0; w.go(5); assert.equal(w.traps.length, 2); assert.equal(w.rain.gaps.length, 0); assert.equal(w.rain.groundHash(), was);
});
test('틈: 같은 틈에서도 적마다 발밑 흙을 본다. 지면 위 0.4 m까지 맞고, 더 높으면 착지할 때 한 번 맞는다', () => {
  const w = world([]), x = 2;
  for (const [z, deep] of [[-3, -1.25], [3, 1.25]]) {
    for (let i = 0; i < 2; i++) w.core.dig({ ax: x, az: z, bx: x, bz: z, r: 2, deep, most: 1.25, rim: 0, kind: 1, soot: 0, sootR: 0, worn: 0, wornR: 0 }, []);
  }
  const ground = (z: number) => w.core.digHeight(x, z);
  assert.deepEqual([-3, 0, 3].map(ground), [1.25, 0, -1.25]);
  // 비탈에서 (높이 + 0.4) - 높이가 0.4를 살짝 넘는 자리도 포함한다.
  const slope = -1.7, air = foe({ id: 4, x, z: 3, y: ground(3) + 0.401 });
  w.foes.push(foe({ x, z: -3, y: ground(-3) }), foe({ id: 2, x, z: slope, y: ground(slope) + 0.4 }),
    foe({ id: 3, x, z: 3, y: ground(3) }), air, foe({ id: 5, x, z: slope, y: ground(slope) + 0.400001 }));
  const check = (ids: number[]) => {
    assert.deepEqual(w.hurts.map(h => [h.f.id, h.damage]), ids.map(id => [id, 20]));
    assert.deepEqual(w.traps.map(([f]) => f.id), ids);
  };
  assert.ok(w.rain.openGap(x, -4, x, 4));
  w.go(15 / 64, 1 / 64); check([]);
  w.go(1 / 64, 1 / 64); check([1, 2, 3]);
  air.y = ground(3); w.go(1 / 64, 1 / 64); check([1, 2, 3, 4]);
  w.go(T.gap.last); check([1, 2, 3, 4]);
});
test('무리를 재웠다 깨워도 기운 만큼은 그대로다', () => {
  const w = world([[0, 0, 5]]); w.cast('push', 0, 0); w.go(3); const a = w.at(0)!.a; w.rain.forget(); assert.equal(w.rain.pillars.length, 0); // 게임은 여기서 조각을 다시 싣는다
  for (const [k, i] of w.posts[0].parts.entries()) { w.core.setPiece(i, [0, 0.6 + k * 1.2, 0, 0, 0, 0, 1, 0.6, 0.6, 0.6, 1.4, 1, 1, 1, 0, 0.6 + k * 1.2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]); w.core.setTough(i, 60, 1); } w.rain.put(w.posts); w.go(0.1); assert.ok(Math.abs(w.at(0)!.a - a) < 1e-9);
});
test('약속: 아무렇게나 300판을 해도 모든 기둥이 넘어가기 0.6초 전부터 보인 쪽 15도 안으로 넘어간다', () => {
  const by: Record<string, number> = {}; let least = 9, off = 0, total = 0;
  for (let g = 0; g < 300; g++) {
    const q = rng(g + 1), dt = q() < 0.5 ? 1 / 60 : 1 / 30, w = world(Array.from({ length: 5 }, (_, i): Spec => [(i % 3) * 3.4 - 3 + q(), Math.floor(i / 3) * 4 + q(), 3 + (q() * 3 | 0), 0.45 + q() * 0.3]), g + 1), f = foe({ kind: 'horn' }); w.foes.push(f);
    w.go(16, dt, () => {
      if (q() < dt * 1.2) { const s = (['rain', 'stone', 'push', 'push'] as const)[q() * 4 | 0], k = w.look(q() * 14 - 7, q() * 14 - 4); w.rain.rest[s] = 0; if (!w.rain.why(s, 100, k)) w.rain.cast(s, k); }
      if (q() < dt * 0.25) { const p = w.posts[q() * 5 | 0]; w.core.wear(p.parts[q() * p.parts.length | 0], 20 + q() * 60, true); }
      if (q() < dt * 0.4) { f.x = q() * 14 - 7; f.z = q() * 14 - 7; f.face = q() * 7; f.run = q() < 0.6 ? 9 : 0; } if (q() < dt * 0.4) w.rain.ram(f.x, f.z, Math.sin(f.face), Math.cos(f.face), 2.5);
      if (q() < dt * 0.3) { w.me.x = q() * 16 - 8; w.me.z = q() * 16 - 8; }
    });
    total += w.kept(); for (const l of w.rain.log) { by[l.why] = (by[l.why] || 0) + 1; least = Math.min(least, l.shown); off = Math.max(off, l.off); }
  }
  console.log(`      넘어간 기둥 ${total}: ${JSON.stringify(by)}, 가장 짧게 보인 시간 ${least.toFixed(3)}초, 가장 크게 어긋난 각 ${off.toFixed(1)}도`); for (const k of ['lean', 'push', 'crack', 'ram', 'chain', 'old']) assert.ok(by[k] >= 5, k + ' ' + by[k]);
});
console.log(`모두 확인 ${n}가지`);
