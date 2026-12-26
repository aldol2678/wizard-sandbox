/* 비와 무너짐의 규칙: 젖는 땅, 무른 땅에서 기우는 기둥, 넘어갈 자리 미리 보기, 새 마법 셋(소나기·돌기둥·등 떠밀기), 땅에 낸 틈.
 * 화면(DOM·three.js)을 모른다. 기둥의 움직임은 물리 코어(rust-core/src/pillar.rs)가 셈하고, 여기서는 언제 어느 쪽으로 넘어갈지를 정한다.
 * 약속 하나: 어떤 기둥이든 넘어가기 0.6초 전부터 바닥에 보인 쪽으로만 넘어간다. 까닭(기울기·떠밀기·금·들이받기·옆 기둥)이 달라도 `ready` 하나를 지난다.
 * 길이는 m, 시간은 초, 각도는 라디안(표만 도). 설명과 값의 출처는 docs/RAIN_FALL.md
 */
import WeatherRules, { type Weather } from './weather-rules.ts';

/* ---------------- 주고받는 것 ---------------- */
/** 물리 코어에서 쓰는 함수 (wasm-core.js) */
export type Core = {
  digHeight(x: number, z: number): number;
  groundHeight?(x: number, z: number): number;
  newPillar(pieces: number[], round: boolean, lx: number, lz: number, ease: number, up: number): number;
  softPillar(id: number, soft: number): void; pushPillar(id: number, dx: number, dz: number, to: number, least: number): void;
  fallPillar(id: number, dx: number, dz: number, spin: number): boolean; slowPillar(id: number, k: number): void; pillarMeets(id: number, dx: number, dz: number): number; splitPillar(id: number, k: number): number;
  dropPillar(id: number): void; releasePillar(id: number, pieces: number, spread: number, random: () => number): void; stepPillars(dt: number): number[];
  toughLeft(i: number): number; impulse(i: number, vx: number, vy: number, vz: number): void;
};
/** 세로로 쌓인 조각 한 줄. parts는 아래부터, tough는 조각마다 처음 내구도. raised는 마법으로 세운 것 */
export type Post = { tag: number; parts: number[]; tough: number[]; x: number; z: number; foot: number; h: number; w: number; round: boolean; ease?: number; raised?: boolean };
export type Foe = { id: number; kind: string; x: number; y: number; z: number; face: number; act: string; t: number; r: number; run: number; dead?: boolean };
export type Loose = { idx: number; x: number; y: number; z: number };
/** 바깥에 부탁하는 일 */
export type Io = {
  foes(): Foe[]; hurt(f: Foe, damage: number, cause: 'crush' | 'spell', kx: number, ky: number, kz: number): void;
  daze(f: Foe, s: number): void; bend(f: Foe, face: number): void; trap(f: Foe, s: number): void; burnHero(damage: number, x: number, z: number): void;
  loose(x: number, z: number, r: number): Loose[]; raise(x: number, z: number): Post | null; // 돌기둥의 조각을 땅속에 놓는다
};
export type Why = 'lean' | 'push' | 'crack' | 'ram' | 'chain' | 'old';
type Dir = { x: number; z: number };
type Shown = { on: boolean; x: number; z: number; rx: number; rz: number; age: number; why: Why };
export type Pillar = Post & { id: number; state: 'rise' | 'stand' | 'fall'; tx: number; tz: number; a: number; om: number; hx: number; hz: number; limit: number; soft: number; pushing: boolean; pre: Shown; due: (Dir & { om: number; why: Why }) | null; age: number; chain: number; hint: Dir | null; by: 'lean' | 'push' }; // by: 지금 기울기를 만든 것
export type Spell = 'rain' | 'stone' | 'push';
/** 겨눈 것: 주인공의 자리, 보는 쪽(길이 1), 겨눈 땅 */
export type Look = { x: number; z: number; ux: number; uz: number; px: number; pz: number };
export type Gust = { pillar: Pillar | null; dir: Dir; foes: Foe[]; stones: Loose[] };
export type RainEvent = { type: string; x: number; z: number; [more: string]: unknown };

/* ---------------- 값은 모두 이 표에 있다 ---------------- */
const RAD = Math.PI / 180;
const T = {
  cell: 2,                                             // 땅 상태 칸의 크기
  wet: { full: 1000, up: 100, down: 18, every: 0.25 }, // every초마다 이만큼 젖고 마른다
  soft: { from: 0.35, to: 0.8, foe: 0.6, hero: 0.85, hold: 0.7 }, // 이만큼 젖으면 무르다. foe·hero: 진흙에서 남는 빠르기, hold: 무른 땅 위 기둥이 버티는 힘
  rain: { r: 9, lead: 1, last: 12, burn: 0.5, wet: 2, sight: 0.8 },     // lead초 동안 하늘과 소리가 먼저 바뀐다. burn·wet: 불과 물이 남는 시간, sight: 적이 알아채는 거리
  spells: { rain: { mana: 20, cast: 1.2, rest: 40, reach: 24 }, stone: { mana: 12, cast: 0.6, rest: 4, reach: 16 }, push: { mana: 9, cast: 0.25, rest: 3, reach: 14 } },
  stone: { damage: 24, up: 7, reach: 0.45, life: 20, most: 3, lean: 5, gap: 0.35 }, // 솟는 자리의 적, 무른 땅에서 처음 기울기(도), 옆 기둥과의 사이
  // ease: 본래 있던 기둥이 비만 맞고 기우는 빠르기. 비 하나로는 눈에 띄게 기울기만 하고, 떠밀거나 부숴야 넘어간다
  show: 0.6, steady: 7,                                // 넘어가기 전에 보여 주는 시간, 그동안 틀어져도 되는 각(도)
  topple: { ease: 0.2, nudge: 0.8, kick: 2.6, least: 5, crack: 2.4, start: 0.12, ram: 1.1, shock: 45, daze: 0.7, wide: 1.1, hero: 12, near: 0.62 },
  // 무너지는 것이 적에게 주는 피해. crush: 떨어지는 조각과 잔해, chain: 도미노로 한 번 이어질 때마다 더하는 비율(most번까지), hold: 땅에 닿은 뒤 그 줄의 잔해로 치는 시간
  wreck: { crush: 2, chain: 0.5, most: 2, hold: 1.2 },
  // 비 오는 곳에서 바뀌는 속성의 위력. 값은 날씨의 표에 있다 (weather-rules.ts). 섞은 속성은 재료의 평균이다. 여기 없는 속성은 그대로다
  sky: { rain: WeatherRules.T.sky.rain.power },
  gust: { step: 5.5, foe: 8, angle: 24, bend: 65, stones: 3, far: 6.5, speed: 9 }, // 한 걸음, 닿는 거리, 폭, 내달리는 적이 휘는 각, 날리는 돌
  gap: { w: 0.95, height: 0.4, last: 4, open: 0.25, damage: 20, stuck: 2.4, longest: 14, far: 26 },
};
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)), smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angle = (ax: number, az: number, bx: number, bz: number) => Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
const key = (i: number, j: number) => (i + 2048) * 4096 + j + 2048;

/** air: 오늘의 날씨. 없으면 늘 맑다 */
function createRain(core: Core, io: Io, o?: { random?: () => number; air?: Weather }) {
  const random = o && o.random || Math.random, air = o && o.air || null;
  const wet = new Map<number, number>(), rains: { x: number; z: number; t: number }[] = [], gaps: { ax: number; az: number; bx: number; bz: number; t: number; hit: Set<number> }[] = [], events: RainEvent[] = [];
  const pillars: Pillar[] = [], leans = new Map<number, [number, number]>(), rest: Record<Spell, number> = { rain: 0, stone: 0, push: 0 };
  const log: { tag: number; why: Why; shown: number; off: number; t: number }[] = []; // 넘어간 기둥마다: 보여 준 시간과 어긋난 각(도). 시험과 봇이 읽는다
  const laid: { x: number; z: number; hx: number; hz: number; h: number; w: number; chain: number; t: number }[] = []; // 막 누운 기둥
  let hero = { x: 0, z: 0 }, casting: { spell: Spell; t: number; full: number; look: Look; spot: Dir } | null = null, tick = 0, now = 0;
  const say = (type: string, x: number, z: number, more?: object) => { events.push({ type, x, z, ...more }); };

  /* ---------------- 젖는 땅 ---------------- */
  const falling = (r: { t: number }) => r.t >= T.rain.lead && r.t < T.rain.lead + T.rain.last;
  /** 마법으로 내린 비의 안인가 */
  const shower = (x: number, z: number) => rains.some(r => falling(r) && Math.hypot(x - r.x, z - r.z) < T.rain.r);
  const icy = () => !!air && air.frost() > 0.5; // 한파에는 비 구름이 눈을 뿌리고, 젖은 땅은 언다
  const raining = (x: number, z: number) => shower(x, z) && !icy() || !!air && air.pours();
  /** (x, z)에서 이 속성의 위력에 곱하는 값. els: 섞인 원소들 */
  function power(els: string[], x: number, z: number) { if (!els.length) return 1; if (!shower(x, z) || icy()) return air ? air.power(els) : 1; return els.reduce((n, e) => n + (T.sky.rain[e] ?? 1), 0) / els.length; }
  function soak() {
    const C = T.cell, W = T.wet, up = new Set<number>(), down = air ? Math.round(W.down * air.dries()) : W.down;
    for (const r of rains) if (falling(r)) { const n = Math.ceil(T.rain.r / C) + 1, ci = Math.floor(r.x / C), cj = Math.floor(r.z / C); for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) if (Math.hypot((i + 0.5) * C - r.x, (j + 0.5) * C - r.z) < T.rain.r) up.add(key(i, j)); }
    for (const k of up) wet.set(k, Math.min(W.full, (wet.get(k) || 0) + W.up));
    for (const [k, v] of wet) if (!up.has(k)) { if (v <= down) wet.delete(k); else wet.set(k, v - down); }
  }
  /** 젖은 만큼 0~1. 칸 가운데 사이를 잇는다 */
  function wetAt(x: number, z: number) { const day = air ? Math.max(air.damp(), air.pool(x, z)) : 0; return wet.size ? Math.max(day, pooled(x, z)) : day; }
  function pooled(x: number, z: number) {
    const u = x / T.cell - 0.5, v = z / T.cell - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (p: number, q: number) => wet.get(key(p, q)) || 0;
    return ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b) / T.wet.full;
  }
  /** 무른 정도 0~1. 언 땅은 무르지 않다 */
  const softAt = (x: number, z: number) => { const s = smooth(T.soft.from, T.soft.to, wetAt(x, z)); return air ? s * (1 - air.frost()) : s; };
  /** 젖은 땅이 언 정도 0~1 */
  const iceAt = (x: number, z: number) => { const k = air ? air.frost() : 0; return k > 0 ? k * smooth(WeatherRules.T.cold.ice * 0.6, WeatherRules.T.cold.ice, wetAt(x, z)) : 0; };
  /** 땅 상태의 해시. 비가 그치고 다 마르면 비가 오기 전과 같다 */
  function groundHash() {
    let h = 0x811c9dc5, g = 0x9e3779b9; const eat = (n: number) => { h = Math.imul(h ^ n, 0x01000193); h ^= h >>> 15; g = Math.imul(g + n | 0, 0x85ebca6b); g ^= g >>> 13; };
    for (const [k, v] of [...wet].sort((a, b) => a[0] - b[0])) { eat(k); eat(v); } eat(wet.size); eat(rains.length); eat(gaps.length); if (air && air.mark()) eat(air.mark()); return (h >>> 0).toString(16).padStart(8, '0') + (g >>> 0).toString(16).padStart(8, '0');
  }

  /* ---------------- 기둥 ---------------- */
  const fresh = (): Shown => ({ on: false, x: 0, z: 0, rx: 0, rz: 0, age: 0, why: 'lean' });
  function add(post: Post, lx: number, lz: number, up: number): Pillar | null {
    const id = core.newPillar(post.parts, post.round, lx, lz, post.ease || (post.raised ? 1 : T.topple.ease), up); if (!id) return null; const a = Math.hypot(lx, lz);
    const p: Pillar = { ...post, id, state: up < 1 ? 'rise' : 'stand', tx: lx, tz: lz, a, om: 0, hx: a ? lx / a : 0, hz: a ? lz / a : 0, limit: 0.8 * Math.atan(2 * post.w / post.h), soft: 0, pushing: false, pre: fresh(), due: null, age: 0, chain: 0, hint: null, by: 'lean' };
    pillars.push(p); return p;
  }
  /** 깨어난 무리의 기둥을 싣는다. 잠들기 전의 기울기를 이어받는다 */
  function put(posts: Post[]) { for (const q of posts) { const l = leans.get(q.tag) || [0, 0]; add(q, l[0], l[1], 1); } }
  /** 조각을 다시 싣기 전에 부른다. 넘어가던 기둥은 조각으로 풀고, 선 기둥의 기울기는 적어 둔다 */
  function forget() {
    for (const p of pillars.splice(0)) if (p.state === 'fall') { leans.delete(p.tag); core.releasePillar(p.id, p.parts.length, 0.5, random); } else { if (p.a > 1e-4) leans.set(p.tag, [p.tx, p.tz]); else leans.delete(p.tag); core.dropPillar(p.id); }
  }
  /** 가르기가 이 기둥을 베기 직전이다: 보통 조각으로 돌려놓는다 */
  function letGo(tag: number) { for (let i = pillars.length - 1; i >= 0; i--) if (pillars[i].tag === tag) { const p = pillars.splice(i, 1)[0]; if (p.state === 'fall') core.releasePillar(p.id, p.parts.length, 0, random); else core.dropPillar(p.id); } leans.delete(tag); }
  const of = (id: number) => pillars.find(p => p.id === id) || null;
  /** 바닥에 0.6초 동안 이쪽으로 보였는가 */
  const ready = (p: Pillar, x: number, z: number) => p.pre.on && p.pre.age >= T.show && angle(p.pre.rx, p.pre.rz, x, z) <= T.steady * RAD;
  function show(p: Pillar, x: number, z: number, why: Why, dt: number) {
    const s = p.pre; if (!s.on || angle(s.rx, s.rz, x, z) > T.steady * RAD) { s.rx = x; s.rz = z; s.age = 0; } else s.age += dt;
    s.on = true; s.x = x; s.z = z; s.why = why;
  }
  function fall(p: Pillar, x: number, z: number, om: number, why: Why) {
    if (!ready(p, x, z) || !core.fallPillar(p.id, x, z, om)) return false;
    log.push({ tag: p.tag, why, shown: p.pre.age, off: angle(p.pre.rx, p.pre.rz, x, z) / RAD, t: now }); if (log.length > 400) log.shift();
    p.state = 'fall'; p.hx = x; p.hz = z; p.om = om; p.due = null; p.pre.why = why; say('fall', p.x, p.z, { p, why }); return true;
  }
  /** 이쪽으로 넘어가기로 정해졌다. 이미 보인 쪽이면 바로, 아니면 보여 준 다음에 넘어간다 */
  function doom(p: Pillar, x: number, z: number, om: number, why: Why) { if (p.state !== 'stand' || p.due && p.due.why === 'ram') return; if (fall(p, x, z, om, why)) return; p.due = { x, z, om, why }; core.pushPillar(p.id, x, z, 0.9, 0); }
  const bend = (d: Dir) => air ? air.bend(d) : d; // 강풍이면 바람 아래로 휜다
  function away(p: Pillar): Dir { if (p.a > T.topple.crack * RAD) return { x: p.tx / p.a, z: p.tz / p.a }; const x = p.x - hero.x, z = p.z - hero.z, l = Math.hypot(x, z) || 1, d = { x: x / l, z: z / l }; return air ? air.drift(d) : d; } // 저절로 무너지는 것은 바람에 맡겨진다
  // 부서진 조각을 찾는다. 그 조각부터 위가 한 기둥이 되어 넘어가고, 아래에 남은 토막은 그대로 선다
  function cracks(p: Pillar) {
    if (p.state !== 'stand' || p.due && p.due.why === 'crack') return; const spare = 1 - (1 - (1 - T.soft.hold) * p.soft) * (air ? air.holds(false) : 1), k = p.parts.findIndex((idx, i) => core.toughLeft(idx) <= p.tough[i] * spare + 1e-9); if (k < 0) return;
    const d = away(p), one = p.h / p.parts.length; let top = p;
    if (k > 0) {
      const id = core.splitPillar(p.id, k); if (!id) return;
      top = { ...p, id, parts: p.parts.splice(k), tough: p.tough.splice(k), foot: p.foot + one * k, h: p.h - one * k, pre: fresh(), due: null, hint: null }; p.h = one * k; p.due = null; pillars.push(top);
    }
    say('crack', p.x, p.z, { y: p.foot + one * k, p: top }); doom(top, d.x, d.z, T.topple.start, 'crack');
  }
  function read(dt: number) {
    const s = core.stepPillars(dt), done: [Pillar, number, number][] = [];
    for (let i = 0; i + 13 < s.length; i += 14) {
      const p = of(s[i]); if (!p) continue; const was = p.state; p.state = s[i + 1] === 2 ? 'fall' : s[i + 1] === 0 ? 'rise' : 'stand'; p.tx = s[i + 2]; p.tz = s[i + 3]; p.a = s[i + 4]; p.om = s[i + 5]; p.limit = s[i + 8]; p.pushing = s[i + 9] === 1; if (p.state === 'fall' || p.a > 1e-6) { p.hx = s[i + 6]; p.hz = s[i + 7]; }
      if (was === 'rise' && p.state === 'stand') say('stood', p.x, p.z, { p }); if (s[i + 10]) done.push([p, s[i + 10], s[i + 11]]);
    }
    for (const [p, kind, other] of done) {
      const q = kind === 4 ? of(other) : null;
      if (q) { // 옆 기둥에 닿았다. 그 기둥도 보인 쪽이면 함께 넘어가고, 아니면 부딪힌 쪽이 부서진다
        if (q.state === 'fall') continue; const om = Math.max(0.35, p.om * p.h / (p.h + q.h) * 0.75);
        if (q.state === 'stand' && fall(q, p.hx, p.hz, om, 'chain')) { q.chain = p.chain + 1; core.slowPillar(p.id, 0.62); say('knock', q.x, q.z, { p: q, n: q.chain }); continue; }
        core.pushPillar(q.id, p.hx, p.hz, 0.9, 0);
      }
      land(p, kind === 1);
    }
  }
  type Lane = { x: number; z: number; hx: number; hz: number; h: number; w: number };
  /** 넘어가는 띠 안인가. r: 몸의 반지름이나 더 닿는 폭 */
  const under = (p: Lane, ax: number, az: number, r: number) => { const a = (ax - p.x) * p.hx + (az - p.z) * p.hz, b = Math.abs((ax - p.x) * p.hz - (az - p.z) * p.hx); return a > -r && a < p.h + p.w + r && b < p.w + r; };
  const linked = (chain: number) => 1 + T.wreck.chain * Math.min(T.wreck.most, chain);
  /** 코어가 센 깔림 피해 d를 이 자리의 적이 실제로 받을 피해로 바꾼다. 도미노로 넘어온 기둥의 줄이면 더 아프다 */
  function crushed(x: number, z: number, r: number, d: number) {
    let n = 0; for (const p of pillars) if (p.state === 'fall' && p.chain > n && under(p, x, z, r)) n = p.chain; for (const p of laid) if (now - p.t < T.wreck.hold && p.chain > n && under(p, x, z, r)) n = p.chain; return d * T.wreck.crush * linked(n);
  }
  function land(p: Pillar, flat: boolean) {
    pillars.splice(pillars.indexOf(p), 1); leans.delete(p.tag); const { x, z, hx, hz, h, w } = p, K = T.topple; core.releasePillar(p.id, p.parts.length, flat ? 1.6 : 1, random); say(flat ? 'land' : 'break', x, z, { p, hx, hz, h, w, soft: p.soft }); if (!flat) return;
    laid.push({ x, z, hx, hz, h, w, chain: p.chain, t: now }); const on = (ax: number, az: number, r: number) => under(p, ax, az, r), more = linked(p.chain);
    for (const f of io.foes()) if (!f.dead && on(f.x, f.z, K.wide + f.r)) { const side = Math.sign((f.x - x) * hz - (f.z - z) * hx) || 1; io.hurt(f, K.shock * more, 'crush', hz * side * 3, 1.5, -hx * side * 3); io.daze(f, K.daze); } // 곁의 적도 울림에 비틀거린다. 깔린 피해는 코어가 따로 센다
    if (on(hero.x, hero.z, 0.1)) io.burnHero(K.hero, x, z);
  }

  /* ---------------- 넘어갈 자리 미리 보기 ---------------- */
  function previews(dt: number) {
    const seen = new Set<Pillar>(), mark = (p: Pillar, x: number, z: number, why: Why) => { if (seen.has(p) || p.state === 'fall') return false; seen.add(p); show(p, x, z, why, dt); return true; };
    for (const p of pillars) if (p.state === 'stand') { if (p.due) mark(p, p.due.x, p.due.z, p.due.why); else if (p.hint) mark(p, p.hint.x, p.hint.z, 'ram'); }
    // 넘어가는 것, 정해진 것, 많이 기운 것의 차례로 이어지는 기둥을 먼저 정한다: 옆 기둥이 덮치는 쪽이 제 기울기보다 앞선다
    const full = (p: Pillar) => p.state === 'fall' ? 3 : p.due ? 2 : p.a / p.limit, own = (p: Pillar): Dir => p.state === 'fall' || p.pushing ? { x: p.hx, z: p.hz } : p.due || p.hint || { x: p.tx / p.a, z: p.tz / p.a };
    const leaning = (p: Pillar) => p.state === 'stand' && (p.pushing || p.a > 1e-4 && (p.soft > 0.12 || p.a >= p.limit * T.topple.near));
    for (const p of pillars.filter(p => p.state !== 'rise' && (p.state === 'fall' || p.due || p.a > p.limit * T.topple.near)).sort((a, b) => full(b) - full(a))) {
      let at = p, d = own(p); if (p.state !== 'fall') { mark(p, d.x, d.z, p.by); d = { x: p.pre.x, z: p.pre.z }; } for (let k = 0; k < 8; k++) { const q = of(core.pillarMeets(at.id, d.x, d.z)); if (!q || !mark(q, d.x, d.z, 'chain')) break; at = q; }
    }
    for (const p of pillars) if (leaning(p)) { const d = own(p); mark(p, d.x, d.z, p.by); }
    for (const p of pillars) if (p.state !== 'fall' && !seen.has(p)) { p.pre.on = false; p.pre.age = 0; }
  }
  // 내달릴 적의 앞에 선 기둥
  function rams() {
    for (const p of pillars) p.hint = null;
    for (const f of io.foes()) {
      if (f.dead || !(f.run > 0)) continue; const x = Math.sin(f.face), z = Math.cos(f.face); let best: Pillar | null = null, bd = f.run;
      for (const p of pillars) { if (p.state !== 'stand' || p.foot > 1) continue; const a = (p.x - f.x) * x + (p.z - f.z) * z, b = Math.abs((p.x - f.x) * z - (p.z - f.z) * x); if (a > 0 && a < bd && b < p.w + f.r) { bd = a; best = p; } } if (best) best.hint = bend({ x, z });
    }
  }
  /** 적이 (x, z)에서 (dx, dz)로 들이받았다. 닿은 기둥이 있으면 그쪽으로 넘어간다 */
  function ram(x: number, z: number, dx: number, dz: number, r: number) {
    let best: Pillar | null = null, bd = r; for (const p of pillars) { if (p.state !== 'stand' || p.foot > 1) continue; const d = Math.hypot(p.x - x, p.z - z) - p.w; if (d < bd && (p.x - x) * dx + (p.z - z) * dz > -0.4) { bd = d; best = p; } }
    if (!best) return false; const l = Math.hypot(dx, dz) || 1, d = bend({ x: dx / l, z: dz / l }); doom(best, d.x, d.z, T.topple.ram, 'ram'); say('rammed', best.x, best.z, { p: best }); return true;
  }

  /* ---------------- 마법 셋 ---------------- */
  /** 돌기둥을 세울 수 있는 자리인가 */
  const room = (x: number, z: number, w = 0.66) => !pillars.some(p => Math.hypot(p.x - x, p.z - z) < p.w + w + T.stone.gap);
  /** 등 떠밀기가 움직일 것: 겨눈 기둥, 겨눈 자리를 덮칠 기둥, 앞쪽의 적과 떨어진 돌 */
  function aimPush(k: Look): Gust {
    const reach = T.spells.push.reach, out: Gust = { pillar: null, dir: { x: k.ux, z: k.uz }, foes: [], stones: [] }, off = (x: number, z: number) => angle(k.ux, k.uz, x - k.x, z - k.z), G = T.gust;
    let best = 1e9; for (const p of pillars) { if (p.state !== 'stand') continue; const d = Math.hypot(p.x - k.x, p.z - k.z), e = off(p.x, p.z) - Math.atan2(p.w, Math.max(0.5, d)); if (d < reach && e < 0.05 && Math.hypot(k.px - k.x, k.pz - k.z) > d - p.w - 1 && d + e * 20 < best) { best = d + e * 20; out.pillar = p; } }
    if (!out.pillar) { let cost = 0.5; for (const p of pillars) { if (p.state !== 'stand' || Math.hypot(p.x - k.x, p.z - k.z) > reach) continue; const x = k.px - p.x, z = k.pz - p.z, d = Math.hypot(x, z), c = Math.abs(d - p.h * 0.62) / p.h - 0.25 * p.a / p.limit; if (d > p.w + 0.3 && d < p.h + p.w && c < cost) { cost = c; out.pillar = p; out.dir = { x: x / d, z: z / d }; } } }
    if (out.pillar) out.dir = bend(out.dir);
    for (const f of io.foes()) if (!f.dead) { const d = Math.hypot(f.x - k.x, f.z - k.z); if (d < G.foe + f.r && (d < 1.5 || off(f.x, f.z) < G.angle * RAD + Math.atan2(f.r, d))) out.foes.push(f); }
    out.stones = io.loose(k.x, k.z, G.far).filter(s => off(s.x, s.z) < G.angle * RAD * 1.3).sort((a, b) => Math.hypot(a.x - k.x, a.z - k.z) - Math.hypot(b.x - k.x, b.z - k.z)).slice(0, G.stones); return out;
  }
  /** 겨눈 자리를 닿는 데까지 당긴다 */
  function spot(spell: Spell, k: Look): Dir { const x = k.px - k.x, z = k.pz - k.z, l = Math.hypot(x, z), m = T.spells[spell].reach; return l > m ? { x: k.x + x / l * m, z: k.z + z / l * m } : { x: k.px, z: k.pz }; }
  /** 지금 쓸 수 없는 까닭. 쓸 수 있으면 '' */
  function why(spell: Spell, mana: number, k?: Look): '' | 'busy' | 'rest' | 'mana' | 'room' { if (casting) return 'busy'; if (rest[spell] > 0) return 'rest'; if (mana < T.spells[spell].mana) return 'mana'; if (spell === 'stone' && k) { const s = spot(spell, k); if (!room(s.x, s.z)) return 'room'; } return ''; }
  /** 쓰기 시작한다. 드는 마력을 돌려준다 */
  function cast(spell: Spell, k: Look) { const S = T.spells[spell]; casting = { spell, t: 0, full: S.cast, look: k, spot: spot(spell, k) }; say('cast', casting.spot.x, casting.spot.z, { spell }); return S.mana; }
  function cancel() { casting = null; }
  /** 저절로 오는 비 한 줄기. 마법으로 부른 소나기와 같은 비다 (쉬는 시간과 마력은 쓰지 않는다) */
  function pour(x: number, z: number) { rains.push({ x, z, t: 0 }); say('rain', x, z); }
  function fire(c: NonNullable<typeof casting>) {
    rest[c.spell] = T.spells[c.spell].rest; const { x, z } = c.spot;
    if (c.spell === 'rain') { rains.push({ x, z, t: 0 }); say('rain', x, z); return; }
    if (c.spell === 'stone') {
      const old = pillars.filter(p => p.raised && p.state !== 'fall' && !p.due); if (old.length >= T.stone.most) { const p = old[0], d = away(p); doom(p, d.x, d.z, T.topple.start, 'old'); }
      const post = room(x, z) ? io.raise(x, z) : null; if (!post) { rest.stone = 0.4; say('stuck', x, z); return; }
      const s = softAt(x, z), dx = x - c.look.x, dz = z - c.look.z, l = Math.hypot(dx, dz) || 1, a = T.stone.lean * RAD * s, p = add(post, dx / l * a, dz / l * a, 0); say('rise', x, z, { p, soft: s });
      for (const f of io.foes()) if (!f.dead) { const d = Math.hypot(f.x - x, f.z - z); if (d < post.w + T.stone.reach + f.r) io.hurt(f, T.stone.damage, 'spell', (f.x - x) / (d || 1) * 3, T.stone.up, (f.z - z) / (d || 1) * 3); } return;
    }
    const k = c.look, g = aimPush(k), G = T.gust; say('gust', k.x, k.z, { ux: k.ux, uz: k.uz, g });
    if (g.pillar) { const p = g.pillar, K = T.topple, d = g.dir, loose = p.due !== null || p.pre.on && p.a > p.limit * K.near; if (p.due && p.due.why !== 'ram') p.due = { ...p.due, x: d.x, z: d.z }; p.by = 'push'; core.pushPillar(p.id, d.x, d.z, loose ? 1.08 : p.soft > 0.5 ? 1.01 : 0, loose || p.soft > 0.5 ? 0 : Math.max(K.least * RAD, p.a + K.kick * RAD)); }
    for (const f of g.foes) { // 내달리는 적은 옆으로 휘고, 선 적은 한 걸음 밀린다
      if (f.act === 'dash') { const cross = Math.sin(f.face) * k.uz - Math.cos(f.face) * k.ux, side = Math.abs(cross) > 0.12 ? -Math.sign(cross) : (f.x - k.x) * k.uz - (f.z - k.z) * k.ux >= 0 ? 1 : -1; io.bend(f, f.face + side * G.bend * RAD); } else io.hurt(f, 0.01, 'spell', k.ux * G.step, 1.2, k.uz * G.step);
    }
    for (const s of g.stones) { const x2 = k.px - s.x, z2 = k.pz - s.z, l = Math.hypot(x2, z2), far = l > 2, d = far ? { x: x2 / l, z: z2 / l } : { x: k.ux, z: k.uz }; core.impulse(s.idx, d.x * G.speed, 2.6, d.z * G.speed); }
  }
  /** 기둥이 넘어가면 가장 멀리 닿는 자리까지 */
  const reachOf = (p: Pillar) => p.h + p.w;

  /* ---------------- 땅에 낸 틈 ---------------- */
  function openGap(ax: number, az: number, bx: number, bz: number) {
    const l = Math.hypot(bx - ax, bz - az), G = T.gap; if (l < 1.5) return false; if (l > G.longest) { const mx = (ax + bx) / 2, mz = (az + bz) / 2, k = G.longest / l / 2; [ax, az, bx, bz] = [mx + (ax - bx) * k, mz + (az - bz) * k, mx + (bx - ax) * k, mz + (bz - az) * k]; }
    gaps.push({ ax, az, bx, bz, t: 0, hit: new Set() }); say('gap', (ax + bx) / 2, (az + bz) / 2, { ax, az, bx, bz }); return true;
  }
  function stepGaps(dt: number) {
    const G = T.gap;
    for (let i = gaps.length - 1; i >= 0; i--) {
      const g = gaps[i]; g.t += dt; if (g.t > G.last) { gaps.splice(i, 1); continue; } if (g.t < G.open) continue;
      const dx = g.bx - g.ax, dz = g.bz - g.az, l2 = dx * dx + dz * dz;
      for (const f of io.foes()) {
        if (f.dead || g.hit.has(f.id)) continue;
        const u = clamp(((f.x - g.ax) * dx + (f.z - g.az) * dz) / l2, 0, 1), d = Math.hypot(f.x - g.ax - dx * u, f.z - g.az - dz * u);
        if (d > G.w * 0.5 + f.r * 0.5) continue;
        // 틈 안에 든 적의 발밑만 읽는다. 공중에 있으면 다음 틱에 착지 여부를 다시 본다.
        if (f.y > (core.groundHeight?.(f.x, f.z) ?? core.digHeight(f.x, f.z)) + G.height) continue;
        g.hit.add(f.id);
        io.hurt(f, G.damage, 'spell', 0, 0, 0);
        io.trap(f, Math.min(G.stuck, G.last - g.t + 0.4));
        say('trap', f.x, f.z, { foe: f });
      }
    }
  }

  /* ---------------- 한 프레임 ---------------- */
  function step(dt: number, me: Dir) {
    hero = { x: me.x, z: me.z }; now += dt; for (const s of ['rain', 'stone', 'push'] as const) rest[s] = Math.max(0, rest[s] - dt);
    if (casting && (casting.t += dt) >= casting.full) { const c = casting; casting = null; fire(c); }
    for (let i = rains.length - 1; i >= 0; i--) { const r = rains[i], was = falling(r); r.t += dt; if (was !== falling(r)) say(was ? 'clear' : 'pour', r.x, r.z); if (r.t > T.rain.lead + T.rain.last + 2) rains.splice(i, 1); }
    tick += dt; let wetNow = false; while (tick >= T.wet.every) { tick -= T.wet.every; wetNow = true; if (rains.length || wet.size) soak(); }
    for (const p of [...pillars]) {
      p.age += dt; if (wetNow || p.age <= dt) { p.soft = softAt(p.x, p.z); core.softPillar(p.id, p.soft); } if (p.state !== 'stand') continue; cracks(p); if (!pillars.includes(p)) continue;
      if (p.soft > 0.3 && p.a < 0.5 * RAD && !p.pushing && !p.due) { const a = (p.tag * 2.399963) % (Math.PI * 2), d = air ? air.drift({ x: Math.sin(a), z: Math.cos(a) }) : { x: Math.sin(a), z: Math.cos(a) }; core.pushPillar(p.id, d.x, d.z, 0, T.topple.nudge * RAD); } // 곧게 선 기둥도 무른 땅에서는 어느 한쪽으로 기운다
      if (p.raised && !p.due && p.age > T.stone.life) { const d = away(p); doom(p, d.x, d.z, T.topple.start, 'old'); }
    }
    while (laid.length && now - laid[0].t > T.wreck.hold) laid.shift(); rams(); previews(dt);
    for (const p of pillars) if (p.state === 'stand') { if (p.due) { if (p.pre.on && p.pre.age >= T.show) fall(p, p.due.x, p.due.z, p.due.om, p.due.why); } else if (p.a >= p.limit * 0.999) fall(p, p.tx / p.a, p.tz / p.a, T.topple.start, p.pre.why); }
    read(dt); stepGaps(dt);
  }
  /** 처음부터 다시: 비·젖은 땅·기둥을 모두 잊는다 */
  function clear() { forget(); leans.clear(); wet.clear(); rains.length = gaps.length = events.length = log.length = laid.length = 0; casting = null; rest.rain = rest.stone = rest.push = 0; tick = 0; }

  /** p가 d쪽으로 넘어지면 (x, z)를 덮치는가 */
  const covers = (p: Pillar, d: Dir, x: number, z: number, r: number) => under({ x: p.x, z: p.z, hx: d.x, hz: d.z, h: p.h, w: p.w }, x, z, r);

  return { step, pour, put, forget, letGo, clear, wetAt, softAt, iceAt, raining, shower, power, crushed, covers, groundHash, ram, openGap, aimPush, spot, room, why, cast, cancel, reachOf, of, events, pillars, rains, gaps, wet, rest, log, leans, get casting() { return casting; } };
}

const RainRules = { T, createRain, cellKey: key };
export type Rain = ReturnType<typeof createRain>;
export default RainRules;
