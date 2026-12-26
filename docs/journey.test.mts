/* 의뢰와 첫 안내의 규칙, 저장, 내보내기 코드. 화면 없이 셈만 본다: node docs/journey.test.mts */
import assert from 'node:assert';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import J from '../src/journey-rules.ts';
import type { Data, Quest, Save } from '../src/journey-rules.ts';
import U from '../src/hud-rules.ts';
import F from '../src/field-rules.ts';
const W = createRequire(import.meta.url)('../workshop-rules.js'), read = (f: string) => JSON.parse(fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));
const QUESTS = read('quests.json'), GUIDE = read('guide.json'), STORY = read('story.json'), data: Data = { quests: QUESTS.quests, steps: GUIDE.steps };
let n = 0; const test = (name: string, f: () => void) => { f(); n++; console.log('확인  ' + name); };
const Q = (id: string) => data.quests.find(q => q.id === id) as Quest, box = (o: Record<string, string> = {}) => ({ o, getItem: (k: string) => k in o ? o[k] : null, setItem: (k: string, v: string) => { o[k] = v; } }), types = (l: { type: string }[]) => l.map(e => e.type).join();
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

test('데이터: id가 겹치지 않고, 의뢰마다 글이 있으며, 사냥감과 재료가 실제로 있다', () => {
  const ids = [...data.quests, ...data.steps].map(q => q.id); assert.equal(new Set(ids).size, ids.length); assert.deepEqual(ids, ['q.hunt.fox', 'q.gather.wood', 'q.fell.pillar', 'q.craft.new', 'q.valley.tracks', 'g.move', 'g.cast', 'g.blink', 'g.break', 'g.craft'], '한 번 붙인 id는 바꾸지 않는다 (저장이 읽히지 않는다)');
  assert.deepEqual(Object.keys(STORY.quests).sort(), data.quests.map(q => q.id).sort()); assert.deepEqual(Object.keys(STORY.guide).filter(k => k !== 'end').sort(), data.steps.map(q => q.id).sort());
  for (const q of data.quests) { const t = STORY.quests[q.id]; assert.equal(t.goals.length, q.goals.length); assert.ok(t.title && t.text && t.where); for (const g of q.goals) { assert.ok(g.n > 0); if (g.type === 'kill') assert.ok(has(F.KINDS, g.of as string)); if (g.type === 'take') assert.ok(W.MATS.includes(g.of)); } for (const k in q.reward) assert.ok(W.MATS.includes(k) && q.reward[k] > 0); }
  const names = [...Object.keys(F.KINDS), ...Object.keys(F.MARKS), ...W.MATS, 'move', 'blink']; for (const m of JSON.stringify(STORY).matchAll(/\{(\w+)\}/g)) assert.ok(names.includes(m[1]), m[0]); for (const s of data.steps) assert.ok(STORY.guide[s.id].touch.length <= 26 && STORY.guide[s.id].pc.length <= 26, '안내는 짧게 ' + s.id);
});
test('들판에 있는 것만으로 의뢰를 마칠 수 있다', () => {
  const many = (k: string) => (F.PACKS as { kinds: string[] }[]).flatMap(p => p.kinds).filter(x => x === k).length, need = (id: string) => Q(id).goals[0].n; assert.ok(many('fox') >= need('q.hunt.fox')); assert.ok(many('spore') * W.drop('spore', null).wood >= need('q.gather.wood'));
  const posts = new Set<string>(); for (const id of ['ruin', 'ring']) for (const o of F.pieces(id) as { tag: number }[]) if (o.tag) posts.add(id + o.tag); assert.ok(posts.size >= need('q.fell.pillar'), '기둥 ' + posts.size); const s = W.fresh(), had = { ...s.mats }; assert.ok(W.make(s, W.recipe('fire', 'whirl', null, null)).spell); assert.deepEqual(s.mats, had, '촉매 없이 공짜');
});
test('의뢰: 받기 전에는 세지 않고, 받은 뒤 맞는 일만 세며, 넘치지 않는다', () => {
  const s = J.fresh(), q = Q('q.hunt.fox'); assert.equal(J.phase(s, q), 'open'); assert.deepEqual(J.tell(s, data, 'kill', 'fox'), []); assert.ok(J.accept(s, q)); assert.ok(!J.accept(s, q)); assert.equal(s.track, q.id);
  assert.deepEqual(J.tell(s, data, 'kill', 'spore'), []); assert.equal(types(J.tell(s, data, 'kill', 'fox')), 'count'); assert.equal(J.gotOf(s, q, 0), 1); assert.equal(J.claim(s, q, data), null); assert.equal(types(J.tell(s, data, 'kill', 'fox', 9)), 'ready'); assert.equal(J.gotOf(s, q, 0), 4); assert.deepEqual(J.tell(s, data, 'kill', 'fox'), []);
});
test('보상은 한 번만 받고, 다음 의뢰를 따라간다', () => {
  const s = J.fresh(), a = Q('q.hunt.fox'), b = Q('q.gather.wood'); J.accept(s, b); J.accept(s, a); J.tell(s, data, 'kill', 'fox', 4); const pay = J.claim(s, a, data); assert.deepEqual(pay, a.reward); (pay as Record<string, number>).tile = 99; assert.equal(a.reward.tile, 6, '데이터를 건드리지 않는다'); assert.equal(J.claim(s, a, data), null); assert.equal(J.phase(s, a), 'done'); assert.ok(!J.accept(s, a)); assert.equal(s.track, b.id); assert.ok(!J.follow(s, a.id)); assert.ok(J.follow(s, b.id));
});
test('골짜기 의뢰는 수락 뒤 해당 종의 뿌리 반응 또는 격파로 완료하고, 다시 불러와도 한 번만 마친다', () => {
  const q = Q('q.valley.tracks');
  for (const route of ['kill', 'root']) {
    const s = J.fresh();
    J.tell(s, data, route, 'isle-001');
    assert.ok(J.accept(s, q));
    for (const [what, target] of [['root', 'isle-003'], ['kill', 'isle-002'], ['hit', 'isle-001']]) {
      assert.deepEqual(J.tell(s, data, what, target), []);
    }
    assert.equal(J.phase(s, q), 'on');
    assert.equal(types(J.tell(s, data, route, 'isle-001')), 'ready');
    assert.deepEqual(J.tell(s, data, 'kill', 'isle-001'), []);
    const t = J.unpack(J.pack(s, []), []) as Save;
    assert.deepEqual(J.claim(t, q, data), {});
    assert.equal(J.claim(t, q, data), null);
    assert.equal(J.phase(J.unpack(J.pack(t, []), []) as Save, q), 'done');
  }
});
test('새 마법 의뢰: 받은 뒤에 만든 마법으로 맞힌 것만 센다', () => {
  const s = J.fresh(), q = Q('q.craft.new'); J.tell(s, data, 'make', 7); J.accept(s, q); assert.deepEqual(J.tell(s, data, 'hit', 7), []); J.tell(s, data, 'make', 8); assert.deepEqual([J.gotOf(s, q, 0), J.goalOf(s, q)], [1, 1]); J.tell(s, data, 'make', 9); assert.equal(J.gotOf(s, q, 0), 1); assert.deepEqual(J.tell(s, data, 'hit', undefined), []); J.tell(s, data, 'hit', 8); J.tell(s, data, 'hit', 9); assert.equal(J.gotOf(s, q, 1), 2); assert.equal(types(J.tell(s, data, 'hit', 9, 3)), 'ready');
});
test('첫 안내: 차례대로만 나아가고, 끝나고, 건너뛰고, 다시 볼 수 있다', () => {
  const s = J.fresh(); assert.equal(J.stepOf(s, data), null); J.begin(s, data); assert.deepEqual(J.tell(s, data, 'cast'), []); J.tell(s, data, 'move', undefined, 5); assert.equal(s.guide.got, 5); assert.equal(types(J.tell(s, data, 'move', undefined, 3)), 'step'); J.tell(s, data, 'cast', undefined, 2); J.tell(s, data, 'dodge'); J.tell(s, data, 'break', undefined, 3); assert.equal(types(J.tell(s, data, 'make', 5)), 'end'); assert.equal(s.guide.state, 'done'); J.begin(s, data); assert.equal((J.stepOf(s, data) as { id: string }).id, 'g.move'); J.skip(s); assert.equal(J.stepOf(s, data), null); assert.equal(s.guide.state, 'skip');
});
const some = () => { const s = J.fresh(); J.begin(s, data); J.tell(s, data, 'move', undefined, 9); for (const q of data.quests) J.accept(s, q); J.tell(s, data, 'kill', 'fox', 4); J.claim(s, Q('q.hunt.fox'), data); J.tell(s, data, 'fell'); J.tell(s, data, 'make', 31); J.tell(s, data, 'hit', 31, 2); return s; };
test('저장: 그대로 다시 읽히고, 모르는 의뢰도 버리지 않는다', () => {
  const st = box(), a = J.open(st); a.save = some(); a.save.quests['q.later.one'] = { state: 'on', got: [2], made: [] }; assert.ok(J.keep(a, st)); const b = J.open(st); assert.deepEqual(b.save, a.save); assert.ok(!b.broken && b.ok); assert.deepEqual(Object.keys(st.o), [J.KEY]);
});
test('깨진 저장은 지우지 않고 따로 남긴다. 옮길 자리가 없으면 덮어쓰지 않는다', () => {
  for (const bad of ['{', 'null', '[]', '{"v":2,"quests":{},"guide":{}}', '{"v":1}']) { const st = box({ [J.KEY]: bad }), o = J.open(st); assert.ok(o.broken); J.keep(o, st); assert.equal(st.o[J.KEY + ':broken'], bad); assert.ok(J.parse(st.o[J.KEY])); st.o[J.KEY] = bad + ' '; const p = J.open(st); J.keep(p, st); assert.deepEqual([st.o[J.KEY + ':broken'], st.o[J.KEY + ':broken2']], [bad, bad + ' ']); }
  const full = { o: { [J.KEY]: '{' } as Record<string, string>, getItem: (k: string) => full.o[k] ?? null, setItem: () => { throw new Error('quota'); } }, o = J.open(full); assert.ok(!J.keep(o, full)); assert.equal(full.o[J.KEY], '{');
  // 옆자리 아홉이 이미 차 있어도 다음 자리로 옮기고, 자리가 없어 잠겼다가도 자리가 나면 원본을 옮긴 뒤 저장한다
  const nine = box({ [J.KEY]: '{열째', ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [J.KEY + ':broken' + (i ? i + 1 : ''), '{' + i])) }), p = J.open(nine); assert.ok(!p.locked); p.save = some(); assert.ok(J.keep(p, nine)); assert.equal(nine.o[J.KEY + ':broken10'], '{열째'); assert.equal(nine.o[J.KEY + ':broken'], '{0'); assert.deepEqual(J.open(nine).save, p.save);
  let room = false; const tight = { o: { [J.KEY]: '{' } as Record<string, string>, getItem: (k: string) => tight.o[k] ?? null, setItem: (k: string, v: string) => { if (!room) throw new Error('quota'); tight.o[k] = v; } }, q = J.open(tight); q.save = some(); assert.ok(q.locked && !J.keep(q, tight)); assert.deepEqual(tight.o, { [J.KEY]: '{' }); room = true; assert.ok(J.keep(q, tight) && !q.locked); assert.equal(tight.o[J.KEY + ':broken'], '{'); assert.deepEqual(J.open(tight).save, q.save);
  const none = J.open(null); assert.ok(!none.ok && !J.keep(none, null)); const shut = { getItem: () => { throw new Error('막힘'); }, setItem: () => { throw new Error('막힘'); } }; assert.ok(!J.open(shut).ok);
});
test('이상한 값은 걸러 읽는다', () => { const s = J.clean({ v: 1, quests: { 'q.hunt.fox': { state: 'on', got: [-1, 'x', 1e9], made: [0, 3.5, 4] }, __proto__x: { state: 'on' }, 'q.a.b': { state: '?' } }, track: 'q.none.x', guide: { state: '??', got: 3 } }) as Save; assert.deepEqual(s, { v: 1, quests: { 'q.hunt.fox': { state: 'on', got: [0, 0, 9999], made: [4] } }, track: '', foes: {}, guide: { state: 'new', step: '', got: 0 } }); });

// 진행을 담기 전의 게임(bf12271)이 만든 코드
const OLD = 'WS1.eyJtIjpbMTIsMyw0MCwwXSwibCI6WzAsNCwyLDNdLCJzIjpbWyJmaXJlIiwiYm9sdCIsMCwwLDAsIuu2iOq9g-2DhCIsMF0sWyJ3YXRlciIsImJvbHQiLDAsMCwwLCLrrLzrs7TrnbwiLDBdLFsid2luZCIsImJsYWRlIiwwLDAsMCwi67CU656M7Lm8IiwwXSxbImVhcnRoIiwiYm9sdCIsMCwwLDAsIuuwlOychCDrjZjsp4DquLAiLDBdLFsiZmlyZSIsIndoaXJsIiwwLDAsMCwi7LKrIOu2iCIsMF1dfQ.qc32v';
const shop = () => { const s = W.fresh(); Object.assign(s.mats, { stone: 12, wood: 3, tile: 40, tooth: 0 }); const r = W.make(s, W.recipe('fire', 'whirl', null, null), '첫 불'); assert.ok(r.spell, r.error); W.equip(s, 1, r.spell.id); return s; };
test('내보내기 코드: 의뢰와 안내가 함께 가고, 다시 붙은 마법 id를 따라간다', () => {
  const s = shop(), made = s.spells[s.spells.length - 1].id, j = some(); s.spells.splice(1, 1); s.slots = s.slots.map((x: number) => s.spells.some((q: { id: number }) => q.id === x) ? x : 0); j.quests['q.craft.new'].made = [made]; const code = W.toCode(s, J.pack(j, s.spells.map((q: { id: number }) => q.id))), t = W.fromCode(code), k = J.unpack(W.moreOf(code), t.spells.map((q: { id: number }) => q.id)) as Save;
  const at = s.spells.findIndex((q: { id: number }) => q.id === made); assert.deepEqual(k.quests['q.craft.new'].made, [t.spells[at].id]); assert.notEqual(t.spells[at].id, made); assert.equal(t.spells[at].name, '첫 불'); k.quests['q.craft.new'].made = [made]; j.quests['q.hunt.fox'].got = []; assert.deepEqual(k, j); assert.equal(J.gotOf(k, Q('q.hunt.fox'), 0), 4, '마친 의뢰는 수를 적지 않아도 다 찬 것으로 본다'); assert.deepEqual(t.mats, s.mats);
});
test('옛 코드는 그대로 읽히고, 새 코드도 옛 게임이 읽는다', () => {
  const t = W.fromCode(OLD); assert.ok(t); assert.deepEqual(t.mats, { ...W.fresh().mats, stone: 12, wood: 3, tile: 40, tooth: 0 }); assert.equal(t.spells[t.spells.length - 1].name, '첫 불'); assert.equal(W.moreOf(OLD), null); assert.equal(J.unpack(null, []), null); // 두 공방 전의 저장(재료를 아는지 적지 않은 것)을 열어 다시 내보내면 예전과 한 글자도 다르지 않다. 두 공방에서 새로 시작한 저장은 아는 것을 b에 더 적는다
  const before = (o: Record<string, unknown>) => { for (const k of ['known', 'book', 'shelf', 'hints']) delete o[k]; return W.clean(o); };
  assert.equal(W.toCode(before(shop())), OLD, '진행을 담지 않으면 예전과 한 글자도 다르지 않다'); assert.notEqual(W.toCode(shop()), OLD); assert.deepEqual(W.fromCode(W.toCode(shop())).known, []);
  // 옛 fromCode는 m, l, s만 읽는다: 새 코드에서 그 셋이 그대로인지 본다
  const open = (c: string) => JSON.parse(Buffer.from(c.split('.')[1], 'base64url').toString('utf8')), a = open(OLD), b = open(W.toCode(shop(), J.pack(some(), []))); assert.deepEqual([b.m, b.l, b.s], [a.m, a.l, a.s]); assert.ok(b.j && !a.j);
  for (const bad of [0, {}, [2], [1, {}, '', []], [1, [], '', null], 'x']) assert.equal(J.unpack(bad, []), null); assert.equal(W.moreOf('WS1.xx.yy'), null);
});
test('도감: 만나면 이름이, 하나 잡으면 재료가, 셋 잡으면 상대하는 법이 보인다. 우두머리는 한 번이면 된다', () => {
  const s = J.fresh(), at = (k: string, boss = false) => { const o = J.known(s, k, boss); return [o.met, o.n, o.drop, o.how, o.left].map(Number).join(); }; assert.equal(at('fox'), '0,0,0,0,1'); assert.ok(J.meet(s, 'fox')); assert.ok(!J.meet(s, 'fox')); assert.equal(at('fox'), '1,0,0,0,1');
  J.tell(s, data, 'kill', 'fox'); assert.equal(at('fox'), '1,1,1,0,2'); J.tell(s, data, 'kill', 'fox', 2); assert.equal(at('fox').slice(0, 7), '1,3,1,1'); J.tell(s, data, 'kill', 'giant'); assert.equal(at('giant', true).slice(0, 7), '1,1,1,1');
  const t = J.parse(JSON.stringify(s)) as Save; assert.deepEqual(t.foes, s.foes); const old = JSON.parse(JSON.stringify(s)); delete old.foes; assert.deepEqual((J.clean(old) as Save).foes, {}, '도감이 생기기 전의 저장도 읽힌다'); assert.deepEqual((J.unpack(J.pack(s, []), []) as Save).foes, s.foes); assert.deepEqual((J.unpack((J.pack(s, []) as unknown[]).slice(0, 4), []) as Save).foes, {}, '예전 코드도 읽힌다');
  assert.deepEqual(Object.keys(STORY.foes).sort(), Object.keys(F.KINDS).sort()); for (const k in STORY.foes) assert.ok(STORY.foes[k].how.length && STORY.foes[k].tale);
});
test('칸 빼기: 칸만 비고 마법은 남는다', () => { const s = shop(), id = s.slots[1], many = s.spells.length; assert.ok(W.unequip(s, id)); assert.deepEqual([s.slots[1], s.spells.length], [0, many]); assert.ok(!W.unequip(s, id)); });
test('자리: 모든 화면에서 단추·윗줄·미니맵 자리와 겹치지 않고 44px 이상이다', () => {
  type B = { x: number; y: number; w: number; h: number }; const over = (a: B, b: B) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, disc = (d: { x: number; y: number; d: number }): B => ({ x: d.x - d.d / 2, y: d.y - d.d / 2, w: d.d, h: d.d }); let k = 0;
  for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [568, 320], [667, 375], [740, 360], [844, 390], [915, 412], [932, 430], [768, 1024], [1024, 768]]) for (const s of w > h ? [{}, { l: 59, r: 59, b: 21 }, { l: 32 }] : [{}, { t: 59, b: 34 }]) for (const left of [false, true]) {
    if (w === 568 && 'r' in s) continue; const safe = { t: 0, r: 0, b: 0, l: 0, ...s }, L = U.layout(w, h, safe, { left }), at = `${w}×${h} ${JSON.stringify(s)} ${left}`, seat = J.seats(L, true), bag = seat.bag as B, rest: B[] = [L.blink, L.jump, L.joy, L.land, ...L.slots, ...L.wild].map(disc).concat([L.top.stat, L.top.name, L.top.goods, L.map]); k++;
    for (const b of [seat.card, bag, seat.low].filter(Boolean) as B[]) { assert.ok(b.h >= 44 && b.w >= 44, at); assert.ok(b.x >= safe.l && b.y >= safe.t && b.x + b.w <= w - safe.r, at + ' 밖 ' + JSON.stringify(b)); for (const r of rest) assert.ok(!over(b, r), `${at} 겹침 ${JSON.stringify(b)} ${JSON.stringify(r)}`); assert.ok(b.y + b.h < h / 2 - 20 || b.x > w / 2 + 44 || b.x + b.w < w / 2 - 44, at + ' 조준점'); }
    assert.ok(!over(seat.card, bag), at); assert.ok(seat.card.w >= 200, at + ' 글 자리 ' + seat.card.w); assert.ok(!over(bag, L.boss), at + ' 우두머리 체력'); assert.deepEqual(bag, L.top.menu, at + ' 메뉴는 오른쪽 위'); if (seat.low) { assert.ok(!over(seat.low, bag) && !over(seat.low, L.boss), at); }
  } assert.ok(k > 50); });
test('그림과 글꼴: 재료와 할 일마다 도트 그림이 있고, 문구의 글자가 모두 글꼴에 담은 범위(KS X 1001 한글 2,350자와 기본 부호) 안이다', () => {
  const PIX = read('journey-art.json'); for (const [k, r] of Object.entries<string[]>(PIX.art)) for (const l of r) { assert.equal(l.length, r[0].length, k); for (const c of l) assert.ok(c === '.' || PIX.ink[c], k + ' 색 ' + c); }
  for (const k of [...W.MATS, ...data.quests.flatMap(q => q.goals.map(g => 't_' + g.type))]) assert.ok(PIX.art[k], '그림 없음 ' + k);
  const D = new TextDecoder('euc-kr'), ok = new Set('·‘’“”…×→←↑↓✓℃〈〉《》—–'); for (let a = 0xb0; a < 0xc9; a++) for (let b = 0xa1; b < 0xff; b++) ok.add(D.decode(new Uint8Array([a, b]))); for (let c = 32; c < 127; c++) ok.add(String.fromCharCode(c));
  const text = JSON.stringify([STORY, W.CATS, W.PROPS, W.FORMS, F.KINDS, F.MARKS]) + fs.readFileSync(new URL('../src/journey-view.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''); for (const c of text) if (c > '~') assert.ok(ok.has(c), '글꼴에 없는 글자 ' + c);
});
console.log('모두 확인 ' + n + '가지');
