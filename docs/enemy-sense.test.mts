/* 적의 눈과 귀(src/enemy-sense.ts) 단위 시험. 브라우저 없이:
     node docs/enemy-sense.test.mts            전부
     node docs/enemy-sense.test.mts bot [판 수]  꾀어내기 성공률 표만 (기본 200판) */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import E, { type Foe, type Player } from '../src/enemy-sense.ts';
import F from '../src/field-rules.ts';
import D from '../dungeon-rules.js';
import I from '../invasion-rules.js';
import A from '../lab/enemy-sense/src/arena.js';
import B from '../lab/enemy-sense/src/bot.js';
const S = E.SENSE, DEG = Math.PI / 180, DT = 1 / 60;
let n = 0; const test = (name, f) => { f(); n++; console.log('확인  ' + name); };

// 원점에서 남쪽(+z)을 보는 적 하나. at(거리, 각도)는 적이 보는 쪽에서 잰 자리
const foe = (kind: string, o?: Partial<Foe>) => ({ kind, x: 0, y: 0, z: 0, face: 0, ...o });
const at = (d: number, deg: number, o?: Partial<Player>): Player => ({ x: Math.sin(deg * DEG) * d, y: 0, z: Math.cos(deg * DEG) * d, gait: 'still', ...o });
function stage(kind: string | null, o?: any) {
  const { foes = [foe(kind)], ...more } = o || {}, sense = E.createSense({ seed: 3, ...more }), minds = foes.map(f => sense.add(f, { pack: 0 })), log = []; let time = 0;
  return { sense, minds, foes, m: minds[0], f: foes[0], log, get time() { return time; },
    go(sec: number, me: Player | ((t: number) => Player), each?: ((t: number) => unknown) | null, view?: any, dt = DT) { for (let i = Math.round(sec / dt); i > 0; i--) { time += dt; sense.update(dt, typeof me === 'function' ? me(time) : me, view); for (const e of sense.events.splice(0)) log.push({ at: time, ...e }); if (each && each(time)) return true; } return false; },
    count: (type) => log.filter(e => e.type === type).length };
}
const seen = (kind: string, me: Player, o?: any) => { const s = stage(kind, o); s.go(0.25, me); return s.m.sees; };

function tables(N: number) {
  const rules = { '시킨 값 그대로 (나머지는 1.5초 뒤 모두 깬다, 돌아보기만 한다)': { pack: { reach: 1e9, scouts: 0 } }, '6 m 안의 나머지만 깬다': { pack: { scouts: 0 } }, '한 마리가 보러 간다': { pack: { reach: 1e9 } }, '둘 다 (지금 값)': {} }, out = {};
  for (const [name, r] of Object.entries(rules)) for (const show of [false, true]) for (const fps of [30, 60]) {
    const c = { lured: 0, many: 0, late: 0, close: 0, norock: 0 }; for (let s = 1; s <= N; s++) c[B.lure(A.createArena({ ...A.seven(s), rules: r }), fps, { show }).result]++;
    out[`${name}|${show ? '모습' : '발소리'}|${fps}`] = c;
  }
  return out;
}
if (process.argv[2] === 'bot') {
  const N = +process.argv[3] || 200; console.log(`무리 일곱 가운데 하나만 꾀어내기, 시드 1~${N}\n규칙 | 부르는 법 | fps | 성공 | 둘 넘게 깸 | 60초 넘김 | 못 떼어 냄`);
  for (const [k, c] of Object.entries<any>(tables(N))) console.log(`${k.split('|').join(' | ')} | ${c.lured} (${(c.lured / N * 100).toFixed(1)}%) | ${c.many} | ${c.late} | ${c.close}`);
  process.exit(0);
}

/* ---------------- 값 ---------------- */
test('보는 거리와 종류가 지금 게임의 값과 같다', () => {
  // 실제로 필드가 쓰는 표에는 골짜기 생물의 시야가 추가된다. 기본 표의 적도 그대로 검증한다.
  const field = F.createField().sense.rules.kinds;
  for (const k of Object.keys(F.KINDS)) {
    assert.ok(field[k], k);
    if (S.kinds[k]) assert.deepEqual(field[k], S.kinds[k], k);
    assert.equal(field[k].sight, F.KINDS[k].sight, k);
    assert.ok(field[k].eye < F.KINDS[k].height && field[k].eye > 0.5, k);
  }
  assert.ok(S.kinds.den.eye < I.KINDS.den.height); assert.deepEqual([S.kinds.fox.view, S.kinds.horn.view, S.kinds.giant.view, S.kinds.den.view, S.kinds.spore.view], [110, 110, 110, 110, 150]);
});
test('시험장의 빠르기가 지금 게임과 같다', () => {
  for (const k of Object.keys(A.FOES)) for (const [a, b] of [['speed', 'speed'], ['radius', 'radius'], ['notice', 'notice'], ['wind', 'windup'], ['rest', 'rest']]) assert.equal(A.FOES[k][a], F.KINDS[k][b], k + ' ' + a);
  assert.ok(fs.readFileSync(path.join(import.meta.dirname, '../index.html'), 'utf8').includes(`? ${A.HERO.run} : ${A.HERO.walk};`));
});
test('표를 일부만 바꿔도 나머지와 원래 표는 그대로다', () => { const t = E.tune({ pack: { reach: 3 }, grass: 0.3 }); assert.equal(t.pack.reach, 3); assert.equal(t.pack.rest, S.pack.rest); assert.equal(t.grass, 0.3); assert.equal(S.pack.reach, 6); });
test('적 종류의 값 하나만 바꿔도 그 적의 나머지 값과 시야가 그대로다', () => {
  const t = E.tune({ kinds: { fox: { sight: 10 } } }); assert.deepEqual(t.kinds.fox, { ...S.kinds.fox, sight: 10 }); assert.deepEqual(t.kinds.horn, S.kinds.horn); assert.equal(S.kinds.fox.sight, 15);
  t.kinds.horn.sight = 1; assert.equal(S.kinds.horn.sight, 14, '바꾼 표를 고쳐도 원래 표는 그대로다');
  const rules = { kinds: { fox: { sight: 10 } } }; for (const [d, deg, want] of [[9.99, 0, true], [10.01, 0, false], [5, 54.9, true], [5, 55.1, false], [5, 180, false]] as const) assert.equal(seen('fox', at(d, deg), { rules }), want, `${d} m ${deg}도`);
  assert.equal(seen('fox', at(5, 0), { rules, cover: E.createCover({ rounds: [[0, 2, 1, 2]] }) }), false, '바위 뒤');
  const wolf = { sight: 12, view: 90, eye: 1 }; assert.equal(seen('wolf', at(11, 0), { rules: { kinds: { wolf } } }), true); assert.equal(seen('wolf', at(5, 46), { rules: { kinds: { wolf } } }), false);
  // 값이 빠진 적은 엉뚱하게 보지 말고 바로 알린다
  for (const kinds of [{ wolf: { sight: 12 } }, { fox: { view: undefined } }, { fox: { eye: NaN } }]) assert.throws(() => E.createSense({ rules: { kinds } }), /SENSE\.kinds/);
});

/* ---------------- 시야 ---------------- */
test('시야 각도: 경계 0.1도 안은 보이고 0.1도 밖은 안 보인다', () => {
  for (const kind of Object.keys(S.kinds)) for (const side of [-1, 1]) for (const turn of [0, 2.5, -3.1]) for (const d of [1, 5, S.kinds[kind].sight - 0.1]) {
    const h = S.kinds[kind].view / 2, see = (a) => seen(kind, at(d, side * a + turn / DEG), { foes: [foe(kind, { face: turn })] });
    assert.ok(see(h - 0.1), `${kind} ${d} m ${h - 0.1}도`); assert.ok(!see(h + 0.1), `${kind} ${d} m ${h + 0.1}도`);
  }
});
test('시야 거리: 경계 1 cm 안은 보이고 1 cm 밖은 안 보인다. 풀숲에서는 절반이다', () => {
  for (const kind of Object.keys(S.kinds)) for (const a of [0, 40, -40]) for (const grass of [false, true]) { const r = S.kinds[kind].sight * (grass ? 0.5 : 1); assert.ok(seen(kind, at(r - 0.01, a, { grass })), kind); assert.ok(!seen(kind, at(r + 0.01, a, { grass })), kind); }
});
test('증기에 눈이 가린 적과, 마을에 있거나 쓰러진 주인공은 보지 못한다', () => { assert.ok(!seen('fox', at(5, 0), { foes: [foe('fox', { blind: 1 })] })); assert.ok(!seen('fox', at(5, 0, { away: true }))); });

/* ---------------- 가림 ---------------- */
test('벽 모서리: 선이 모서리의 1 cm 안쪽이면 가리고 1 cm 바깥이면 보인다', () => {
  // 벽의 오른쪽 모서리가 x = 2, 앞면이 z = 5. 적(0, 0)에서 모서리를 스치는 선의 연장 위에 선다
  const cover = E.createCover({ boxes: [[-6, 0, 5, 2, 4, 5.6]] });
  for (const z of [6, 8, 10]) { const x = 2 / 5 * z; assert.ok(!seen('fox', { x: x - 0.01 * z / 5, y: 0, z, gait: 'still' }, { cover }), '안 ' + z); assert.ok(seen('fox', { x: x + 0.01 * z / 5, y: 0, z, gait: 'still' }, { cover }), '밖 ' + z); }
  const back = E.createCover({ boxes: [[-6, 0, 5, 2, 4, 9]] }); // 두꺼운 벽은 앞이 아니라 뒤 모서리가 가른다: 안쪽을 보는 선은 앞면에 걸린다
  assert.ok(!seen('fox', { x: 1.9, y: 0, z: 10, gait: 'still' }, { cover: back }));
});
test('둥근 바위: 가장자리를 스치는 선의 1 cm 안쪽이면 가리고 바깥이면 보인다', () => {
  const cover = E.createCover({ rounds: [[0, 6, 1.2, 3]] }), edge = Math.asin(1.2 / 6) / DEG, off = Math.asin(0.01 / 6) / DEG;
  for (const s of [-1, 1]) { assert.ok(!seen('fox', at(10, s * (edge - off)), { cover })); assert.ok(seen('fox', at(10, s * (edge + off)), { cover })); }
  assert.ok(seen('fox', at(4, 0), { cover }), '바위 앞에 서면 보인다');
});
test('높낮이: 선이 바위 꼭대기를 1 cm 넘으면 보이고 1 cm 못 넘으면 가린다. 높이 선 주인공과 낮은 천장', () => {
  for (const kind of Object.keys(S.kinds)) { // 바위(반지름 1)는 5 m 앞, 주인공은 10 m 앞
    const eye = S.kinds[kind].eye, low = Math.min(eye + (S.chest - eye) * 0.4, eye + (S.chest - eye) * 0.6);
    assert.ok(seen(kind, at(10, 0), { cover: E.createCover({ rounds: [[0, 5, 1, low - 0.01]] }) }), kind + ' 넘어 본다'); assert.ok(!seen(kind, at(10, 0), { cover: E.createCover({ rounds: [[0, 5, 1, low + 0.01]] }) }), kind + ' 가린다');
    assert.ok(!seen(kind, at(10, 0), { cover: E.createCover({ boxes: [[-1, 0, 4, 1, low + 0.01, 6]] }) }), kind + ' 상자');
  }
  const wall = E.createCover({ boxes: [[-3, 0, 4, 3, 2, 5]] }); assert.ok(!seen('fox', at(8, 0), { cover: wall })); assert.ok(seen('fox', { ...at(8, 0), y: 3 }, { cover: wall }), '담 뒤의 높은 곳에 서면 보인다');
  const roof = E.createCover({ boxes: [[-3, 1.5, 4, 3, 2, 5]] }); assert.ok(seen('fox', at(8, 0), { cover: roof }), '들린 돌 밑으로 본다'); assert.ok(!seen('fox', { ...at(8, 0), y: 2 }, { cover: roof }));
  assert.ok(seen('giant', at(20, 0), { cover: E.createCover({ rounds: [[0, 5, 1, 2.9]] }) }), '거인은 낮은 바위를 넘어 본다'); assert.ok(!seen('fox', at(14, 0), { cover: E.createCover({ rounds: [[0, 5, 1, 2.9]] }) }));
});
test('바위 뒤에 완전히 숨으면 어떤 적도 어느 쪽에서도 보지 못한다', () => {
  // 바위 반지름 1.5, 높이 6 m. 몸(반지름 0.35, 키 1.8)의 어느 점도 눈에서 보이지 않을 때만 센다
  const rock = [0, 0, 1.5, 6], cover = E.createCover({ rounds: [rock] }), R = A.rng(9); let hidden = 0;
  for (let i = 0; i < 60000; i++) {
    const kind = Object.keys(S.kinds)[i % 5], a = R() * 7, d = 2.5 + R() * 18, f = foe(kind, { x: Math.sin(a) * d, z: Math.cos(a) * d }), b = R() * 7, l = 1.86 + R() * 6, me = { x: Math.sin(b) * l, y: 0, z: Math.cos(b) * l, gait: 'still' };
    f.face = Math.atan2(me.x - f.x, me.z - f.z); const px = me.z - f.z, pz = f.x - me.x, pl = Math.hypot(px, pz), eye = S.kinds[kind].eye;
    const all = [-0.35, 0, 0.35].every(s => [0.05, 1.8].every(h => cover.blocked(f.x, eye, f.z, me.x + px / pl * s, h, me.z + pz / pl * s))); if (!all) continue; hidden++;
    const s = E.createSense({ seed: 1, cover }); s.add(f); assert.ok(!s.canSee(f, me.x, 0, me.z, S.chest, 1), JSON.stringify([f, me]));
  }
  assert.ok(hidden > 3000, '숨은 경우 ' + hidden);
  const s = stage(null, { cover, foes: Object.keys(S.kinds).map((k, i) => foe(k, { x: -5 - i, z: 0, face: Math.PI / 2 })) }); s.go(20, { x: 2.2, y: 0, z: 0, gait: 'still' }); assert.equal(s.log.length, 0);
});
test('칸으로 나눈 셈이 물건을 모두 견준 것과 같다', () => {
  const R = A.rng(4), rounds = Array.from({ length: 160 }, () => [R() * 80 - 40, R() * 80 - 40, 0.2 + R() * 2.5, 0.5 + R() * 5]), boxes = Array.from({ length: 60 }, () => { const x = R() * 80 - 40, y = R() * 2, z = R() * 80 - 40; return [x, y, z, x + R() * 12, y + R() * 4, z + R() * 3]; });
  const one = E.createCover({ rounds, boxes }), each = [...rounds.map(c => E.createCover({ rounds: [c], cell: 200 })), ...boxes.map(c => E.createCover({ boxes: [c], cell: 200 }))]; let hit = 0;
  for (let i = 0; i < 6000; i++) { const p: [number, number, number, number, number, number] = [R() * 80 - 40, R() * 4, R() * 80 - 40, R() * 80 - 40, R() * 4, R() * 80 - 40]; if (i % 9 === 0) p[3] = p[0]; if (i % 10 === 0) p[5] = p[2]; if (i % 11 === 0) p[4] = p[1]; if (i % 13 === 0) p[0] = Math.round(p[0] / 8) * 8; const want = Math.min(...each.map(c => c.reach(...p))), got = one.reach(...p); assert.ok(Math.abs(want - got) < 1e-9, JSON.stringify([p, want, got])); assert.equal(one.blocked(...p), want < 1); if (want < 1) hit++; }
  assert.ok(hit > 1000 && hit < 6000, String(hit));
});
test('무너진 것은 빼고, 물리 코어에 묻는 벽도 가린다', () => {
  const cover = E.createCover({ rounds: [[0, 5, 1, 4]] }), c = cover.add([-2, 0, 3, 2, 4, 3.5]); assert.ok(cover.blocked(0, 1, 0, 0, 1, 4)); cover.remove(c); assert.ok(!cover.blocked(0, 1, 0, 0, 1, 3.9)); assert.ok(cover.blocked(0, 1, 0, 0, 1, 9));
  assert.ok(!seen('fox', at(5, 0), { wall: () => true })); assert.ok(seen('fox', at(5, 0), { wall: () => false }));
});
test('게임의 들판과 던전 목록을 그대로 쓴다', () => {
  const field = E.createCover({ rounds: F.solids().list }), t = F.TOWER; assert.ok(field.blocked(t.x - 5, 1, t.z, t.x + 5, 1, t.z)); assert.ok(!field.blocked(t.x - 5, t.h + 1, t.z, t.x + 5, t.h + 1, t.z));
  const room = E.createCover({ boxes: D.solids() }); assert.ok(!room.blocked(0, 1, 12, 0, 1, 8)); assert.ok(room.blocked(0, 1, 12, 0, 1, 30), '방 벽');
  assert.ok(room.blocked(0, 0.75, -3, 0, 1.1, -11), '제단'); assert.ok(!room.blocked(3, 1, 12, 3, 1, 9));
});

/* ---------------- 소리 ---------------- */
test('뒤에서 걸어가면 4 m까지, 달리면 8 m까지 들키지 않는다. 가만히 있으면 모른다', () => {
  for (const [gait, r] of [['walk', 4], ['run', 8]] as const) for (const kind of Object.keys(S.kinds)) {
    const v = A.HERO[gait], s = stage(kind); let d = 20, first = null; s.go(4, () => at(Math.max(r + 0.01, d -= v * DT), 180, { gait })); assert.equal(s.log.length, 0, kind + ' ' + gait); // 경계 바로 밖까지 와서 계속 걷는다
    s.go(0.25, at(r - 0.01, 180, { gait }), () => (first = s.log[0])); assert.equal(first && first.type, 'look', kind); assert.equal(s.m.state, 'look');
  }
  const s = stage('fox'); s.go(10, at(1, 180)); assert.equal(s.log.length, 0);
});
test('소리를 들으면 바로 덤비지 않고 그쪽을 돌아본다', () => { const s = stage('fox'); s.go(0.25, at(3, 180, { gait: 'walk' })); assert.equal(s.m.mark, '?'); assert.equal(s.m.go, null); assert.ok(Math.abs(s.m.look.z + 3) < 1e-9); s.go(0.7, at(3, 180, { gait: 'walk' })); assert.equal(s.count('alert'), 0); });
test('무너지는 소리는 벽을 지나 25 m까지 들린다', () => {
  for (const [d, heard] of [[24.99, 1], [25.01, 0]]) { const s = stage('horn', { cover: E.createCover({ boxes: [[-20, 0, -3, 20, 9, -2]] }) }); s.go(0.3, at(60, 180)); s.sense.noise(0, -d, 'crash'); s.go(0.3, at(60, 180)); assert.equal(s.count('look'), heard, String(d)); s.go(12, at(60, 180)); assert.equal(s.count('look'), heard, '한 소리는 한 번만 듣는다'); }
});
test('앞에 서 있어도 바위 뒤에서 난 발소리는 듣고, 멀면 못 듣는다', () => { const cover = E.createCover({ rounds: [[0, 2, 0.8, 3]] }); for (const [d, k] of [[3.5, 1], [4.5, 0]]) { const s = stage('fox', { cover }); s.go(0.3, at(d, 0, { gait: 'walk' })); assert.equal(s.count('look'), k); assert.equal(s.count('suspect'), 0); } });

/* ---------------- 의심과 알아챔 ---------------- */
const delay = (kind: string, d: number, o?: Partial<Player>) => { const s = stage(kind); s.go(3, at(d, 0, o), () => s.count('alert')); return s.log.find(e => e.type === 'alert').at - s.log.find(e => e.type === 'suspect').at; };
test('의심 0.8초 뒤 알아채고, 가까울수록 짧다', () => {
  for (const kind of Object.keys(S.kinds)) { const r = S.kinds[kind].sight, t = [r - 0.02, r * 0.7, r * 0.45, 1.5].map(d => delay(kind, d)); assert.ok(Math.abs(t[0] - 0.8) < 0.02, kind + t); assert.ok(Math.abs(delay(kind, r / 2 - 0.02, { grass: true }) - 0.8) < 0.02, '풀숲 끝'); for (let i = 1; i < 4; i++) assert.ok(t[i] <= t[i - 1] + 1e-9, kind + t); assert.ok(t[3] < 0.45 && t[3] > 0.2, kind + t); }
});
test('알아채기 전에 숨으면 의심이 풀린다', () => { const s = stage('fox'); s.go(8, (t) => at(12, t < 0.6 ? 0 : 180)); assert.equal(s.count('suspect'), 1); assert.equal(s.count('alert'), 0); assert.equal(s.m.meter, 0); });
test('맞으면 어디를 보고 있든 바로 알아챈다. 맞은 쪽을 안다', () => { const s = stage('horn'); s.go(0.5, at(30, 180)); s.sense.hit(s.f); assert.equal(s.m.state, 'alert'); assert.ok(Math.abs(s.m.spot.z + 30) < 1e-9); s.sense.hit(s.f, { x: 7, z: 1 }); assert.equal(s.m.spot.x, 7); });
test('죽은 적은 빠지고 나머지는 계속 셈한다', () => { const s = stage(null, { foes: [foe('fox'), foe('fox', { x: 1 })] }); s.go(0.1, at(30, 180)); s.foes[0].dead = true; s.go(2, at(8, 0)); assert.equal(s.sense.minds.length, 1); assert.equal(s.sense.of(s.foes[0]), null); assert.equal(s.minds[1].state, 'alert'); });

/* ---------------- 무리 ---------------- */
// 첫 적이 맞아서 깬다. 동료는 (0, d)에 서 있고 첫 적 쪽(180도)이나 반대쪽(0도)을 본다. 주인공은 아무도 못 보는 곳에 있다
const pair = (d: number, face: number, o?: any) => { const s = stage(null, { foes: [foe('fox'), foe('fox', { z: d, face })], ...o }); s.go(0.3, at(60, 90)); s.sense.hit(s.foes[0]); return s; };
test('6 m 안에서 본 동료는 함께 깬다', () => { assert.equal(pair(5.99, Math.PI).minds[1].state, 'alert'); assert.equal(pair(6.01, Math.PI).minds[1].state, 'calm'); });
test('6 m 안이지만 못 본 동료는 1.5초 뒤에 깬다', () => {
  for (const s of [pair(5, 0), pair(5, Math.PI, { cover: E.createCover({ boxes: [[-1, 0, 2, 1, 3, 3]] }) })]) { const t = s.time; assert.equal(s.minds[1].state, 'calm'); s.go(1.45, at(60, 90)); assert.notEqual(s.minds[1].state, 'alert'); s.go(0.1, at(60, 90)); assert.equal(s.minds[1].state, 'alert'); const e = s.log.find(x => x.cause === 'stir'); assert.ok(Math.abs(e.at - t - 1.5) < 0.02, String(e.at - t)); }
});
test('그사이 부른 동료가 6 m 밖으로 끌려가면 깨지 않고 돌아보기만 한다', () => { const s = pair(5, 0); s.go(1, at(60, 90)); s.foes[0].z = -3; s.go(1, at(60, 90)); assert.equal(s.minds[1].state, 'look'); assert.ok(s.minds[1].spot.z < 0); });
test('부른 동료가 1.5초 안에 죽거나 빠지면 나머지는 깨지 않는다', () => {
  for (const gone of [(s) => { s.foes[0].dead = true; }, (s) => s.sense.remove(s.foes[0])]) for (const when of [0, 0.7, 1.4]) { const s = pair(5, 0); s.go(when, at(60, 90)); gone(s); s.go(3, at(60, 90)); assert.equal(s.minds[1].state, 'calm', when + '초'); assert.equal(s.count('look') + s.log.filter(e => e.cause === 'stir').length, 0); }
});
test('부른 동료가 죽어도 살아 있는 다른 동료가 불렀으면 그 부름으로 깬다', () => {
  const s = stage(null, { foes: [foe('fox'), foe('fox', { z: 5 }), foe('fox', { x: 5, z: 5 })] }); s.go(0.3, at(60, 90)); s.sense.hit(s.foes[0]); s.go(0.5, at(60, 90)); assert.equal(s.minds[1].state, 'calm'); s.sense.hit(s.foes[2]); const t = s.time; s.go(0.5, at(60, 90)); s.foes[0].dead = true;
  s.go(0.95, at(60, 90)); assert.equal(s.minds[1].state, 'calm'); s.go(0.1, at(60, 90)); assert.equal(s.minds[1].state, 'alert'); assert.ok(Math.abs(s.log.find(e => e.cause === 'stir').at - t - 1.5) < 0.02);
});
test('불려서 깬 동료는 또 부르지 않고, 다른 무리는 깨지 않는다', () => {
  const s = stage(null, { foes: [foe('fox'), foe('fox', { z: 5, face: Math.PI }), foe('fox', { z: 10, face: Math.PI })] }); s.go(0.3, at(60, 90)); s.sense.hit(s.foes[0]); assert.equal(s.minds[1].state, 'alert'); s.go(2, at(60, 90)); assert.notEqual(s.minds[2].state, 'alert');
  const x = E.createSense({ seed: 1 }), a = foe('fox'), b = foe('fox', { z: 3, face: Math.PI }); x.add(a, { pack: 1 }); x.add(b, { pack: 2 }); x.update(DT, at(60, 90)); x.hit(a); assert.equal(x.of(b).state, 'calm');
});
test('한 소리에는 무리에서 가장 가까운 한 마리만 보러 간다', () => {
  const s = stage(null, { foes: [0, 1, 2, 3].map(i => foe('fox', { x: i * 2 - 3, z: i })) }); s.go(0.3, at(60, 180)); s.sense.noise(-3, -6, 'run'); s.sense.noise(-3, -6, 12); s.go(1.5, at(60, 180));
  assert.equal(s.count('look'), 4); assert.deepEqual(s.minds.map(m => m.state), ['search', 'look', 'look', 'look']); assert.deepEqual([s.minds[0].go.x, s.minds[0].go.z], [-3, -6]); s.go(2.5, at(60, 180)); assert.deepEqual(s.minds.slice(1).map(m => m.state), ['calm', 'calm', 'calm']);
});

/* ---------------- 놓치고 찾기 ---------------- */
test('놓치면 마지막으로 본 자리로 가서 6초 찾다가 돌아간다', () => {
  const s = stage('fox'), f = s.f; let last = null; const walk = () => { const g = s.m.go; if (!g) return; const dx = g.x - f.x, dz = g.z - f.z, l = Math.hypot(dx, dz); if (l > 0.05) { f.x += dx / l * Math.min(l, 5 * DT); f.z += dz / l * Math.min(l, 5 * DT); f.face = Math.atan2(dx, dz); } };
  s.go(2, at(9, 0)); assert.equal(s.m.state, 'alert'); let there = null; s.go(30, at(80, 90), () => { walk(); if (s.m.there && there === null) { there = s.time; last = { ...s.m.spot }; } if (s.m.state === 'search' && s.m.there) assert.ok(Math.hypot(s.m.go.x - 0, s.m.go.z - 9) <= S.lose.roam + 1e-9); });
  const of = (t) => s.log.find(e => e.type === t).at; assert.deepEqual(last, { x: 0, z: 9 }); assert.ok(of('lose') - 2 >= S.lose.after - 0.2 && of('lose') - 2 <= S.lose.after + 0.25, String(of('lose'))); assert.ok(Math.abs(of('back') - there - 6) < 0.05, String(of('back') - there)); assert.equal(s.m.state, 'calm'); assert.ok(Math.hypot(f.x, f.z) < 1.3); assert.equal(s.count('alert'), 1);
});
test('갈 수 없는 자리는 5초 만에 포기하고 그 자리에서 찾는다', () => { const s = stage('fox'); s.go(2, at(9, 0)); s.go(S.lose.after + 0.2 + 5 + 6 + 0.3, at(80, 90)); assert.equal(s.count('back'), 1); });
test('2초 안에 다시 보면 놓치지 않고, 놓쳐서 찾다가 다시 보면 의심 없이 바로 쫓는다', () => {
  const s = stage('fox'); s.go(2, at(9, 0)); assert.equal(s.m.hunt, false); s.go(1.7, at(9, 180)); s.go(0.25, at(9, 0)); assert.equal(s.count('lose'), 0);
  s.go(2.5, at(9, 180)); assert.equal(s.m.state, 'search'); s.go(0.25, at(9, 0)); assert.equal(s.m.state, 'alert'); assert.equal(s.m.hunt, true, '알아챈 동작을 되풀이하지 않게 알려 준다');
  s.go(30, at(80, 90)); s.f.x = s.f.z = 0; s.f.face = 0; s.go(3, at(9, 0)); assert.equal(s.m.state, 'alert'); assert.equal(s.m.hunt, false, '다 잊은 뒤에는 처음부터');
});
test('쫓기를 그만두게 하면 돌아갈 때까지 보지도 듣지도 않고, 맞으면 다시 깬다', () => {
  const s = stage('fox', { foes: [foe('fox', { hx: 0, hz: -20 })] }); s.go(2, at(5, 0)); s.sense.giveUp(s.f); s.go(3, at(3, 0, { gait: 'run' })); assert.equal(s.m.state, 'back'); assert.deepEqual(s.m.go, { x: 0, z: -20 }); s.sense.hit(s.f); assert.equal(s.m.state, 'alert'); s.sense.giveUp(s.f); s.f.z = -20; s.go(0.1, at(80, 0)); assert.equal(s.m.state, 'calm'); s.go(2, { x: 0, y: 0, z: -12, gait: 'still' }); assert.equal(s.m.state, 'alert');
});

/* ---------------- 화면 밖 ---------------- */
const eye = (deg) => ({ x: 0, z: 0, face: deg * DEG, half: 40 * DEG });
test('화면 밖의 적은 멀리서 쏘기 시작하지 않는다', () => {
  const f = foe('spore', { z: 10, face: Math.PI }), me: Player = { x: 0, y: 0, z: 0, gait: 'still' };
  for (const [deg, ok] of [[0, true], [39.9, true], [40.1, false], [-40.1, false], [180, false]] as const) { const s = stage(null, { foes: [f] }); s.go(3, me, null, eye(deg)); assert.equal(s.m.state, 'alert'); assert.equal(s.sense.mayShoot(f), ok, String(deg)); }
  const s = stage(null, { foes: [f] }); s.go(3, me, null, { ...eye(180), has: () => true }); assert.ok(s.sense.mayShoot(f), '화면에 있는지를 게임이 알려 줄 때'); s.go(0.3, { ...me, x: 60 }, null, eye(0)); assert.ok(!s.sense.mayShoot(f), '안 보이면 쏘지 않는다');
});
test('화면 밖 공격은 닿기 0.5초 전에 알린다. 30fps와 60fps', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 144]) for (const need of [0.5, 0.55, 0.8, 1.0, 1.7]) { const f = foe('horn', { x: 8 }), s = stage(null, { foes: [f] }), me: Player = { x: 0, y: 0, z: 0, gait: 'still' }; s.go(0.5, me, null, eye(0), dt); const t = s.time; assert.equal(s.sense.attack({ foe: f, in: need }), 0); s.log.push(...s.sense.events.splice(0).map(e => ({ at: t, ...e }))); s.go(need + 0.1, me, null, eye(0), dt); const e = s.log.filter(x => x.type === 'warn'); assert.equal(e.length, 1); assert.ok(t + need - e[0].at >= 0.5 - 1e-6 && t + need - e[0].at < 0.6, `${dt} ${need} ${t + need - e[0].at}`); assert.equal(e[0].late, false); assert.equal(s.sense.threats().length, 0); }
});
test('예고가 0.5초보다 짧은 공격은 늦춰야 할 시간을 돌려준다', () => { const f = foe('den', { x: 8 }), s = stage(null, { foes: [f] }); s.go(0.1, { x: 0, y: 0, z: 0 }, null, eye(0)); assert.ok(Math.abs(s.sense.attack({ foe: f, in: 0.45 }) - 0.05) < 1e-9); const e = s.sense.events[0]; assert.equal(e.type, 'warn'); assert.ok(!e.late && Math.abs(e.left - 0.5) < 1e-9); s.go(0.1, { x: 0, y: 0, z: 0 }, null, eye(90)); assert.equal(s.sense.attack({ foe: f, in: 0.3, key: 'b' }), 0, '화면 안이면 늦추지 않는다'); });
test('알림의 방향은 보는 쪽에서 오른쪽이 +다. 끊긴 공격과 화면 안 공격은 알리지 않고, 고개를 돌려 놓치면 늦게라도 알린다', () => {
  const me = { x: 0, y: 0, z: 0 }, north = { x: 0, z: 0, face: Math.PI, half: 0.7 }, right = foe('horn', { x: 8 }), left = foe('horn', { x: -8 }), front = foe('horn', { z: -8 }), s = stage(null, { foes: [right, left, front] }); s.go(0.1, me, null, north);
  for (const f of [right, left, front]) s.sense.attack({ foe: f, in: 0.7 }); s.go(0.3, me, null, north); const w = s.log.filter(e => e.type === 'warn'); assert.equal(w.length, 2); assert.ok(Math.abs(w.find(e => e.foe === right).turn - Math.PI / 2) < 1e-9); assert.ok(Math.abs(w.find(e => e.foe === left).turn + Math.PI / 2) < 1e-9); assert.equal(s.sense.threats().length, 2);
  s.sense.cancel(left); assert.equal(s.sense.threats().length, 1); s.go(0.05, me, null, { ...north, face: 0 }); const late = s.log.filter(e => e.type === 'warn' && e.foe === front); assert.equal(late.length, 1); assert.ok(late[0].late);
});
test('미니맵: 모르는 적은 나오지 않고, 보는 쪽이 위다', () => {
  const a = foe('fox', { x: 10, face: -Math.PI / 2 }), b = foe('fox', { z: -20, face: Math.PI }), c = foe('fox', { x: -39.9 }), d = foe('fox', { x: -40.1 }), s = stage(null, { foes: [a, b, c, d] }), me = { x: 0, y: 0, z: 0 }, view = { x: 0, z: 0, face: Math.PI, half: 0.7 };
  s.go(0.25, me, null, view); assert.deepEqual(s.sense.marks().map(m => [m.foe, m.mark]), [[a, '?']]); s.go(1, me, null, view); for (const f of [b, c, d]) { s.sense.of(f).pack = f as any; s.sense.hit(f); } const m = s.sense.marks(); assert.deepEqual(m.map(q => q.foe), [a, b, c]); assert.ok(m.every(q => q.mark === '!')); assert.ok(Math.abs(m[0].right - 0.25) < 1e-9 && Math.abs(m[0].up) < 1e-9); assert.ok(Math.abs(m[1].up - 0.5) < 1e-9 && Math.abs(m[1].right) < 1e-9);
});

/* ---------------- 셈을 나누기, 되풀이 ---------------- */
test('적마다 초당 다섯 번만 선을 긋고, 열여덟이 한 프레임에 몰리지 않는다', () => {
  for (const fps of [30, 60]) { let rays = 0; const foes = Array.from({ length: 18 }, (_, i) => foe('fox', { x: i * 0.3 - 3 })), s = E.createSense({ seed: 5, wall: () => (rays++, true) }); foes.forEach((f, i) => s.add(f, { pack: i })); let most = 0, sum = 0; for (let i = 0; i < fps * 10; i++) { rays = 0; s.update(1 / fps, at(8, 0)); most = Math.max(most, rays); sum += rays; } assert.ok(Math.abs(sum - 18 * 50) <= 18, `${fps}fps 합 ${sum}`); assert.ok(most <= Math.ceil(18 * 5 / fps) + 2, `${fps}fps 한 프레임 ${most}`); }
});
// 정한 조작으로 20초를 돌린 모든 프레임의 값을 하나로 줄인다
function play(seed, fps) {
  const w = A.createArena(A.seven(seed)), h = crypto.createHash('sha256'), R = A.rng(seed + 5), b = new Float64Array(8); let dir = 0, run = false; const code = { calm: 0, look: 1, suspect: 2, alert: 3, search: 4, back: 5 };
  for (let i = 0; i < fps * 45; i++) { const flee = i >= fps * 18 && i < fps * 23; if (i % (fps / 2) === 0) { dir = Math.atan2(-w.hero.x, -w.hero.z) + (flee ? Math.PI : (R() - 0.5) * 3); run = R() < 0.4 || flee; } if (i === fps * 8) w.crash(3, 3); if (i === fps * 12 || i === fps && seed % 4 === 0) w.strike(60); w.step(1 / fps, (i < fps * 23 || i > fps * 34) && R() < 0.9 ? { x: Math.sin(dir), z: Math.cos(dir), run } : null); for (const f of w.foes) { const m = w.sense.of(f); b.set([f.x, f.z, f.face, code[m.state], m.meter, m.spot.x, m.spot.z, m.go ? m.go.x : 0]); h.update(new Uint8Array(b.buffer)); } }
  for (const e of w.log) h.update(`${e.at.toFixed(6)} ${e.type} ${e.foe ? e.foe.id : ''} ${e.cause || ''}`); return { hash: h.digest('hex'), kinds: w.log.map(e => e.cause || e.type) };
}
// 다가가고, 부수고, 때리고, 달아나 숨을 돌렸다가 다시 온다
test('같은 시드의 결과 해시가 30fps와 60fps에서 각각 되풀이해 같다', () => {
  for (const fps of [30, 60]) { const all = new Set(); const kinds = new Set(); for (let seed = 1; seed <= 20; seed++) { const a = play(seed, fps); for (let k = 0; k < 2; k++) assert.equal(play(seed, fps).hash, a.hash, `${fps}fps 시드 ${seed}`); all.add(a.hash); for (const k of a.kinds) kinds.add(k); } assert.equal(all.size, 20, '시드가 다르면 결과도 다르다'); for (const k of ['look', 'suspect', 'scout', 'sight', 'hit', 'call', 'stir', 'lose', 'back', 'warn']) assert.ok(kinds.has(k), k + '이(가) 한 번도 없었다'); console.log(`      ${fps}fps 시드 1: ${play(1, fps).hash.slice(0, 16)}  (시드 20개 × 3번)`); }
});
test('Math.random을 쓰지 않는다', () => { const was = Math.random; Math.random = () => { throw Error('Math.random'); }; try { play(3, 60); } finally { Math.random = was; } });
test('꾀어내기: 무리 일곱 가운데 하나만. 봇이 시드 200판 가운데 90% 넘게 해낸다', () => {
  for (const fps of [30, 60]) { let ok = 0, time = 0; for (let s = 1; s <= 200; s++) { const r = B.lure(A.createArena(A.seven(s)), fps); if (r.result === 'lured') { ok++; time += r.time; } } console.log(`      ${fps}fps ${ok}/200 (${(ok / 2).toFixed(1)}%), 평균 ${(time / ok).toFixed(1)}초`); assert.ok(ok >= 180); }
});
console.log(`\n${n}가지 확인. 실패 없음`);
