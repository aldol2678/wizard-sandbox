/* 이끼거인의 예고와 장면(src/giant-rules.ts, src/field-rules.ts) 단위 시험. 브라우저 없이: node docs/giant.test.mts */
import assert from 'node:assert';
import F from '../src/field-rules.ts';
import G from '../src/giant-rules.ts';
import I from '../invasion-rules.js';
import W from '../workshop-rules.js';
let n = 0; const test = (name: string, f: () => void) => { Math.random = F.rng(5); f(); n++; console.log('확인  ' + name); };
const DT = 1 / 60, HOME = F.PACKS[7];
// 거인만 남긴 판. rise·bow: 장면을 켤지, 켜면 온 판인지
function stage(o: any = {}) {
  const run: any = I.createRun(1, { range: true }), field: any = F.createField(), me: any = { x: HOME.x, y: 0, z: HOME.z - 11 }, log: any[] = [];
  const world = { goal: () => null, strike() {}, integrity: () => 1, crush: () => [], mind: field.mind, move: field.move, knocked: field.knocked };
  field.io.drop = (kind: string, cause: string) => W.drop(kind, cause); if ('rise' in o) field.io.rise = () => o.rise; if ('bow' in o) field.io.bow = () => o.bow; field.fill(run);
  for (const p of field.packs) if (p.i !== 7) { for (const f of p.foes) f.dead = true; p.foes = []; p.gone = 0; } run.foes = run.foes.filter((f: any) => !f.dead);
  const f = field.boss; f.face = Math.PI;
  const g = { run, field, me, log, f, go(sec: number, each?: (t: number) => any) { for (let t = 0; t < sec - 1e-9; t += DT) { if (each && each(t) === false) return t; field.step(DT, run, me); run.step(DT, world); for (const e of run.events.splice(0)) if (e.type === 'die') field.killed(e.foe, e.cause); for (const e of field.events.splice(0)) log.push(e); } return sec; }, seen: (type: string) => log.filter(e => e.type === type).length,
    wake() { g.go(6, () => { field.hp = 100; if (field.scene) return false; if (f.act === 'idle') field.sense.hit(f, me); }); }, fight() { g.wake(); g.go(0.5); field.skip(); }, win() { f.act = 'chase'; f.t = 0; f.hold = false; f.hp = 1; run.wound(f, 9, 'spell', 0, 0, 0); g.go(DT * 2); } };
  return g;
}
// 견줄 끝 모습. 시계처럼 흐르는 값은 뺀다
const pick = (o: any, keys: string[]) => Object.fromEntries(keys.map(k => [k, typeof o[k] === 'number' ? +o[k].toFixed(3) : o[k]]));
const look = (g: any) => ({ foe: pick(g.f, ['act', 'x', 'z', 'hx', 'hz', 'face', 'hp', 'n', 'wait', 'hold', 'rage', 'dead', 'flash', 'burn', 'wet', 'frozen', 'daze']), known: { ...g.f.known }, field: { hp: g.field.hp, phase: g.field.phase, scene: g.field.scene, shots: g.field.shots.length, boss: g.field.stats.boss, safe: +g.field.hurtRest.toFixed(2), rested: g.field.rested === g.f, mana: g.field.manaRate() }, foes: g.run.foes.length, drops: g.field.drops.map((d: any) => d.cat).sort().join() });

test('예고 시간: 평소 1.2초, 체력이 반 아래면 0.94초보다 짧은 공격이 없다', () => {
  for (const m of ['slam', 'throw', 'charge'] as const) { assert.ok(G.full(m, false) >= 1.2 && G.full(m, true) >= 0.94, m); assert.ok(G.full(m, false, true) > G.full(m, false) && G.full(m, true, true) > G.full(m, true)); }
});
test('예고 시간: 실제 싸움에서 세 공격 모두 처음 쓸 때만 40% 길다', () => {
  const g = stage({ rise: false }), f = g.f, took: Record<string, number[]> = {}; g.fight(); let t = 0, move = ''; g.go(90, () => {
    g.field.hp = 100; if (f.act === 'windup') { t += DT; move = f.move; } else if (t) { (took[move] ||= []).push(t); t = 0; }
    if (f.act === 'chase') { const d = f.n % 3 === 2 ? 11 : (took.slam || []).length < 2 ? 6 : 13; g.me.x = f.x + Math.sin(f.face) * d; g.me.z = f.z + Math.cos(f.face) * d; const s = F.slide(g.me.x, g.me.z, 0.35, 0); g.me.x = s.x; g.me.z = s.z; }
    return !(['slam', 'throw', 'charge'].every(m => (took[m] || []).length > 1));
  });
  for (const m of ['slam', 'throw', 'charge'] as const) { const [a, b] = took[m] || []; assert.ok(Math.abs(a - G.full(m, false) * 1.4) < 0.035 && Math.abs(b - G.full(m, false)) < 0.035, `${m} ${took[m]}`); console.log(`      ${m} 첫 ${a.toFixed(2)}초, 다음 ${b.toFixed(2)}초`); }
});
test('성이 나도 준비 중인 공격의 시간은 줄지 않는다', () => {
  const g = stage(), f = g.f; g.wake(); g.go(9, () => { g.field.hp = 100; return f.act !== 'windup'; }); assert.equal(f.act, 'windup'); const full = G.fullOf(f); f.hp = 100; g.go(0.2); assert.ok(f.rage); assert.equal(G.fullOf(f), full);
});
// 준비가 굳은 거인 앞의 여러 자리에 서서 끝까지 가만히 있는다. 맞은 자리와 바닥에 그은 자리가 같아야 한다
function grid(move: 'slam' | 'throw' | 'charge', rage: boolean) {
  let hit = 0, out = 0, bad: string[] = []; const span = move === 'charge' ? 1.3 : 1.05;
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    const g = stage(), f = g.f; Object.assign(f, { hold: false, act: 'windup', move, rage, face: 0.4, hp: rage ? 300 : 950, n: 1, known: { slam: 1, throw: 1, charge: 1 }, t: 0, daze: 0 }); g.field.sense.hit(f, g.me);
    const ax = f.x + Math.sin(0.4) * 9, az = f.z + Math.cos(0.4) * 9; f.cue = G.cue(move, rage, false); [f.ax, f.az] = move === 'slam' ? G.aim(f) : [ax, az]; f.t = G.fullOf(f) - 0.02; f.cue.locked = true; if (move === 'charge') f.cue.lane = g.field.course(f);
    const zones = G.zones(f), box = move === 'charge' ? [f.x + Math.sin(0.4) * 9, f.z + Math.cos(0.4) * 9, 13] : [f.ax, f.az, move === 'slam' ? 7.4 : rage ? 9 : 4.5]; const x = box[0] + (i / 23 * 2 - 1) * box[2] * span, z = box[1] + (j / 23 * 2 - 1) * box[2] * span;
    g.me.x = x; g.me.z = z; g.field.hurtRest = 0; g.field.safe = 0; const drawn = zones.some(q => G.within(q, x, z)); g.go(move === 'slam' ? 0.1 : 2.4, () => { if (f.act !== 'windup' && f.act !== 'dash' && !g.field.shots.length && f.t > 0.05) return false; g.me.x = x; g.me.z = z; if (rage) g.field.shots = g.field.shots.filter((s: any) => s.kind !== 'ring'); });
    const got = g.log.some(e => e.type === 'hurt'), edge = zones.some(q => { const s = q.kind === 'disc' ? Math.abs(Math.hypot(x - q.x, z - q.z) - q.r) : (([on, off]) => Math.min(Math.abs(on), Math.abs(on - q.len), Math.abs(Math.abs(off) - q.half)))(G.local(q, q.face, x, z)); return s < 0.03; });
    if (got) hit++; else out++; if (got !== drawn && !edge) bad.push(`${(x - f.hx).toFixed(2)},${(z - f.hz).toFixed(2)} 그림 ${drawn} 맞음 ${got}`);
  }
  return { hit, out, bad };
}
for (const [move, rage, name] of [['slam', false, '내려치기'], ['throw', false, '바위 하나'], ['throw', true, '바위 셋'], ['charge', false, '돌진']] as const) test(`표시와 판정: ${name}. 576자리에서 바닥에 그은 곳에 선 사람만 맞는다`, () => {
  const r = grid(move, rage); assert.deepEqual(r.bad, []); assert.ok(r.hit > 60 && r.out > 60, JSON.stringify(r)); console.log(`      맞은 자리 ${r.hit}, 안 맞은 자리 ${r.out}`);
});
test('내려치기의 가운데는 주인공이 아니라 거인 앞이고, 반경은 6.4 m다', () => { const f: any = { x: 0, z: 0, face: 0, id: 1, act: 'windup', move: 'slam', rage: false, t: 0 }; assert.deepEqual(G.aim(f), [0, 2.6]); assert.equal(G.MOVES.slam.r, 6.4); });
test('조준이 굳은 뒤에는 표시가 움직이지 않는다', () => {
  for (const mv of ['throw', 'charge'] as const) { const g = stage(), f = g.f; g.fight(); Object.assign(f, { act: 'windup', t: 0, move: mv, cue: G.cue(mv, false, false), ax: g.me.x, az: g.me.z }); let at = '', moved = 0, a = 0; g.go(3, () => { g.field.hp = 100; a += 0.02; g.me.x = HOME.x + Math.sin(a) * 11; g.me.z = HOME.z - Math.cos(a) * 11; if (f.act !== 'windup' && f.act !== 'dash') return false; if (f.cue.locked) { const s = JSON.stringify(G.zones(f).map((q: any) => [q.kind, q.x, q.z, q.r, q.face, q.len])); if (at && s !== at) moved++; at = s; } }); assert.ok(at, mv + ' 굳은 적이 없다'); assert.equal(moved, 0, mv); assert.equal(g.seen('lock'), 1); }
});
test('싸움의 두 번째 공격은 돌진이다. 선돌로 끌어들일 기회가 일찍 온다', () => { const g = stage({ rise: false }), f = g.f, moves: string[] = []; g.fight(); let was = ''; g.go(20, () => { g.field.hp = 100; if (f.act === 'windup' && was !== 'windup') moves.push(f.move); was = f.act; if (f.act === 'chase') { g.me.x = f.x + Math.sin(f.face) * 11; g.me.z = f.z + Math.cos(f.face) * 11; } return moves.length < 2; }); assert.deepEqual(moves, ['throw', 'charge']); });
test('바위가 떨어진 뒤 돌진 준비까지 1.2초, 바위에 맞았으면 1.8초를 둔다', () => {
  for (const [hit, least] of [[false, 1.2], [true, 1.8]] as const) for (const rage of [false, true]) { const g = stage(), f = g.f; g.fight(); g.me.z = f.z - 17; /* 숨 고르는 사이 걸어와 5 m 안이면 돌진 대신 내려친다 */ Object.assign(f, { act: 'windup', t: 0, move: 'throw', rage, hp: rage ? 400 : 950, n: 2, known: { slam: 1, throw: 1, charge: 1 }, cue: G.cue('throw', rage, false), ax: g.me.x, az: g.me.z }); let last = -1, start = -1, t = 0; g.go(8, () => { t += DT; g.field.hp = 100; if (!hit) g.field.safe = 1; else g.field.hurtRest = 0; if (g.log.some(e => e.type === 'boom')) { last = t; } g.log.length = 0; if (f.act === 'windup' && f.move === 'charge') { start = t; return false; } }); assert.ok(last > 0 && start > 0, `${last} ${start}`); assert.ok(start - last >= least - 0.05, `맞음 ${hit} 성 ${rage}: ${(start - last).toFixed(2)}초`); }
});
test('등장: 처음은 9초, 다시 도전하면 3초를 넘지 않는다. 장면 동안 주인공도 거인도 다치지 않는다', () => {
  for (const [whole, least, most] of [[true, 8.5, 9.5], [false, 2.4, 3]] as const) { const g = stage({ rise: whole }); g.wake(); const s = g.field.scene; assert.ok(s && s.kind === 'rise' && s.full === whole); g.field.shots.push({ kind: 'rock', x: g.me.x, y: 1, z: g.me.z, vx: 0, vy: 0, vz: 0, r: 0.6, damage: 50, life: 1, ax: g.me.x, az: g.me.z, t: 0, boom: 3.75, blast: 3.4, who: '', by: g.f }); g.run.wound(g.f, 200, 'spell', 0, 0, 0); const t = g.go(12, () => !!g.field.scene); assert.ok(t >= least && t <= most, t + '초'); assert.equal(g.field.hp, 100); assert.equal(g.f.hp, 950); assert.equal(g.seen('engage'), 1); }
});
test('등장: 끝까지 본 것과 건너뛴 것(언제든)의 끝 모습이 같다', () => {
  for (const whole of [true, false]) { const a = stage({ rise: whole }); a.wake(); a.go(12, () => !!a.field.scene); const end = look(a); assert.equal(end.foe.act, 'chase'); for (const at of [0.42, 1.1, 2, 3.3, 5, 7.7]) { if (!whole && at > 2.5) break; const b = stage({ rise: whole }); b.wake(); b.go(at); assert.equal(b.field.skip(), true); b.go(DT * 0.5); const c = look(b); assert.deepEqual(c.foe, end.foe, at + '초'); assert.deepEqual([c.known, c.foes, c.drops, c.field.hp, c.field.scene, c.field.phase], [end.known, end.foes, end.drops, end.field.hp, end.field.scene, end.field.phase]); assert.ok(b.field.hurtRest > 0.5); } }
});
test('건너뛰기: 시작하고 0.4초는 받지 않는다. 장면이 없으면 아무 일도 없다', () => { const g = stage({ rise: true }); assert.equal(g.field.skip(), false); g.wake(); g.go(0.2); assert.equal(g.field.skip(), false); g.go(0.3); assert.equal(g.field.skip(), true); assert.equal(g.field.skip(), false); });
test('등장 중에 마을로 옮겨지면 거인은 다친 데 없이 제자리에 웅크리고, 다음에 다시 일어난다', () => {
  for (const how of ['away', 'leave']) { const g = stage({ rise: true }); g.wake(); g.go(3); if (how === 'leave') g.field.leave(); g.me.x = F.START.x; g.me.z = F.START.z; g.go(0.1); assert.equal(g.field.scene, null); assert.deepEqual([g.f.act, g.f.x, g.f.z, g.f.hp, g.f.hold], ['idle', g.f.hx, g.f.hz, 950, false]); assert.equal(g.seen('engage'), 0); g.go(4); assert.equal(g.f.act, 'idle'); g.me.x = HOME.x; g.me.z = HOME.z - 11; g.f.face = Math.PI; g.wake(); assert.equal(g.field.scene.kind, 'rise'); }
});
test('싸우다 도망치면 거인은 제자리로 돌아가 다 낫고, 첫 예고는 다시 길다', () => { const g = stage(), f = g.f; g.wake(); g.go(8, () => { g.field.hp = 100; }); f.hp = 500; f.known = { slam: 1, throw: 1, charge: 1 }; g.me.x = F.START.x; g.me.z = F.START.z; g.go(40, () => f.act !== 'idle'); assert.equal(f.act, 'idle'); assert.equal(f.hp, 950); g.me.x = HOME.x; g.me.z = HOME.z - 11; f.face = Math.PI; g.go(9, () => { g.field.hp = 100; if (f.act === 'idle') g.field.sense.hit(f, g.me); return f.act !== 'windup'; }); assert.equal(f.cue.first, true); });
test('승리: 끝까지 본 것, 건너뛴 것, 장면이 없는 것의 기록과 보상이 같다. 거인은 앉아 남는다', () => {
  const ends = [['full', { bow: true }, 9], ['skip', { bow: true }, 0], ['short', { bow: false }, 5], ['none', {}, 0]].map(([name, o, sec]: any) => { const g = stage(o); Math.random = F.rng(3); g.win(); if (name === 'none') assert.equal(g.field.scene, null); else assert.equal(g.field.scene.kind, 'bow'); if (sec) { const t = g.go(12, () => !!g.field.scene); assert.ok(Math.abs(t - G.bowOf(o.bow).end) < 0.1, t + '초'); } else { g.go(0.5); g.field.skip(); } assert.equal(g.field.scene, null); assert.equal(g.seen('victory'), 1); assert.equal(g.field.hp, 100); return { ...look(g), foe: pick(g.f, ['x', 'z', 'dead', 'flash', 'burn', 'wet', 'frozen']) }; });
  for (const e of ends) { assert.deepEqual({ ...e, field: { ...e.field, mana: 0 } }, { ...ends[0], field: { ...ends[0].field, mana: 0 } }); assert.equal(e.field.boss, 1); assert.equal(e.field.rested, true); assert.equal(e.foes, 0); assert.deepEqual([...new Set(e.drops.split(','))], ['moss', 'stone', 'tile', 'tooth', 'wood']); }
});
test('무엇을 하던 중에 이겨도 하던 공격은 그 자리에서 끝난다: 준비·돌진·비틀거림이 앉은 뒤까지 남지 않는다', () => {
  for (const o of [{ bow: true }, { bow: false }, {}]) for (const [act, move] of [['windup', 'slam'], ['windup', 'throw'], ['windup', 'charge'], ['dash', 'charge'], ['stun', 'charge'], ['chase', 'slam']]) {
    const g = stage(o), f = g.f; g.fight(); Object.assign(f, { act, move, t: 0.5, hold: false, hp: 1 }); g.run.wound(f, 9, 'spell', 0, 0, 0); g.go(DT * 2); assert.equal(g.seen('victory'), 1, act + ' ' + move);
    assert.equal(f.act, 'rest', act + ' ' + move); assert.deepEqual(G.zones(f), []); g.go(12); assert.equal(f.act, 'rest'); assert.equal(g.field.rested, f); assert.equal(g.field.hp, 100);
  }
});
test('쉬는 거인: 때릴 수도 부딪힐 수도 없다. 몸 안으로는 들어가지 못하고 밖에서는 막지 않는다', () => { const g = stage({}); g.win(); const f = g.f; g.run.wound(f, 50, 'spell', 0, 0, 0); assert.equal(g.seen('victory'), 1); const a = g.field.aside(f.x + 0.5, f.z); assert.ok(Math.hypot(a.x - f.x, a.z - f.z) >= F.KINDS.giant.radius + F.BODY.r); assert.equal(g.field.aside(f.x + 4, f.z), null); });
test('다시 싸우는 규칙은 전과 같다: 마을에 있고 25초가 지나야 새로 웅크리고, 그때 쉬던 거인은 사라진다', () => {
  const g = stage({ bow: false }); g.win(); g.go(5); g.go(40); assert.equal(g.run.foes.filter((f: any) => f.kind === 'giant').length, 0, '들판에 있는 동안은 돌아오지 않는다'); assert.ok(g.field.rested);
  const h = stage({ bow: false }); h.win(); h.go(5); h.me.x = F.START.x; h.me.z = F.START.z; let t = 0; h.go(60, () => { t += DT; return !h.run.foes.some((f: any) => f.kind === 'giant'); }); const b = h.field.boss; assert.ok(t + 5 > 24 && t + 5 < 32, (t + 5).toFixed(1) + '초'); assert.equal(h.field.rested, null); assert.deepEqual([b.act, b.hp, b.x, b.z], ['idle', 950, b.hx, b.hz]);
});
test('체력·피해·비틀거리는 시간·약점은 그대로다', () => { const k = F.KINDS.giant; assert.deepEqual([k.hp, k.damage, k.stun, F.WEAK, k.speed, k.rest], [950, 26, 4.4, 1.6, 2.7, 1.3]); });
console.log('모두 확인 ' + n + '가지');
