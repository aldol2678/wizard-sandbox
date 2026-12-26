import Isle from './bestiary.ts';
/* 필드 사냥의 화면: 들어가고 나오기, 걷기와 맞히기, 부서지는 물건 재우고 깨우기, 사냥감의 자세, 싸움 신호, 소리, 화면 표시.
 * 규칙은 field-rules.ts, 풍경과 모양은 field-land.ts, 마법의 파편·빛·소리 도구는 dungeon-view.js의 kit을 함께 쓴다. 본체(index.html)의 변수와 함수를 그대로 쓴다.
 * 본체는 rule.field일 때 DungeonView 대신 이 화면에 묻는다 (index.html의 Stage). 이름과 뜻이 같은 함수는 던전과 같은 때에 불린다.
 */
import Minimap from './minimap-view.ts';
import F from './field-rules.ts';
import L from './field-land.ts';
import VfxRules from './vfx-rules.ts';
import HUD from './hud-view.ts';
import RainRules, { type Rain, type Post, type Spell, type Look } from './rain-rules.ts';
import RainView from './rain-view.ts'; // 비와 무너짐의 그림·소리·겨누기
import WeatherRules, { type Weather, type Changed } from './weather-rules.ts'; // 오늘의 날씨
import WeatherView from './weather-view.ts';
import BoltRules, { type Bolt, type Aim as BoltAim } from './bolt-rules.ts'; // 번개 화살과 낙뢰
import BoltView from './bolt-view.ts';
import Evidence from './evidence-view.ts';
import MillView from './mill-view.ts';
import DigRules from './dig-rules.ts'; // 땅 파임
import DigView from './dig-view.ts';
import Journey from './journey-view.ts'; // 의뢰와 첫 안내: 일어난 일을 tell로 알린다
import H from '../hero-rules.js';
import WorldRules from './world-rules.ts'; // 가 본 곳
import GiantRules from './giant-rules.ts'; // 이끼거인의 예고 표와 장면의 시간표
import GiantView from './giant-view.ts'; // 이끼거인의 자세·장면·예고

const FieldView = (() => {
  const HV = HeroView, DV = DungeonView, K = DV.kit, { BODY } = F;
  const view: any = { on: false, RANGE: { x: 0, z: 24 } }; // RANGE: 마을 공방의 시험 사격 자리
  const { clamp, mix, ease, fr, RND, some, rgbOf, pal, shard, now, put, mark, glow, puff, light, hiss, tone, bell, growl, buzz, fade, width, say: speak, around, dust, chips } = K;
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _r = new THREE.Matrix4(), _c = new THREE.Color();
  const TAU = Math.PI * 2, SUNROT = Math.atan2(L.CAST[0], L.CAST[1]), KIND = F.KINDS;
  const zoneAt = (x: number, z: number) => F.zoneOf(z).id === 'valley' ? 'valley' : 'dusk'; // 이 자리의 하늘 (weather-rules.ts의 ZONES)
  const PLACE = F.ZONES[0]; // 임시 이름 (field-rules.ts의 ZONES)
  /* 가 본 곳은 따로 저장한다. 길이 열렸는지는 여정의 기록에서 읽는다: 거인을 이긴 적이 있는 옛 저장도 그대로 열린다 */
  const worldStore = (() => { try { return window.localStorage; } catch (e) { return null; } })(); let worldSeen = WorldRules.open(worldStore), zoneNow = 'meadow'; let showerT = F.SHOWER.first, showerR = F.rng(4646);
  const beaten = () => (Journey.save().foes.giant || 0) >= 1;
  /* 길은 이긴 순간에 열린다. stay: 돌무더기의 그림은 거인이 치울 때까지 남긴다 */
  function openPass(on, stay = false) { F.unlock(on); if (L.pass) slidePass(on && !stay ? 1 : 0); if (set && set.map) set.map.redraw(); }
  // 돌무더기를 양옆 비탈로 민다. k: 0 막힘 → 1 다 치워 사라짐
  function slidePass(k) { L.pass.visible = k < 1; L.pass.children.forEach((m, i) => { m.matrix.makeTranslation((i ? 1 : -1) * 13 * k, -4.6 * k * k, 0); m.matrixWorldNeedsUpdate = true; }); }
  let stage = null; // 이끼거인의 연출 (giant-view.ts)
  let field = null, set = null, out = null, ui = null, clock = 0, eyeY = 0, hurtT = 0, titleT = 0, found = new Set<string>(), swell = 0;
  let praise = 0, held = null; const say = (t, s) => { if (praise > 0) held = [t, s]; else speak(t, s); }; // 딱 맞춰 피했다는 말은 0.9초 동안 다른 안내에 덮이지 않는다. 그 사이의 안내는 이어서 나온다
  const FADE = 0.45; let later = null; const tell = (t, s, keep = false) => { if (titleT <= -FADE) say(t, s); else if (keep || !(later && later[2])) later = [t, s, keep]; }; // 큰 글자가 떠 있거나 사라지는 동안(#den-title의 transition)에는 안내를 미룬다. keep: 의뢰를 마친 알림은 뒤에 온 도움말이 밀어내지 않는다
  // 화면 아래 한 줄. 설정에서 글쇠를 바꾸면 여기도 바뀐다
  const keyLine = () => { const k = (id) => Settings.key(id), few = ['s1', 's2', 's3', 's4'].map(k).join(''); return [[Settings.moves(), '달리기'], ['왼쪽 버튼', '꾹 눌러 시전'], [k('blink'), '블링크'], [k('jump'), '점프'], [few === '1234' ? '1~4' : few, '마법'], [k('cleave'), '가르기'], [k('rain') + '·' + k('stone') + '·' + k('push'), '비·돌기둥·떠밀기'], [k('bolt') + '·' + k('thunder'), '번개 화살·낙뢰'], ['가운데 버튼', '적 붙들기'], [k('sneak'), '살금살금'], [k('map'), '지도'], [k('bag'), '가방'], [k('quest'), '의뢰']].map(([a, b]) => '<b>' + a.replace('<', '&lt;') + '</b>' + b).join(''); };
  let doing = ''; const actName = () => (doing || '⚗ 공방 열기') + (IS_TOUCH ? '' : ' (' + Settings.key('use') + ')'); // doing: 실험일지의 할 일. 없으면 공방이다
  Settings.hear((id) => { if (IS_TOUCH || id !== 'keys' && id !== 'all' || !ui) return; ui.act.textContent = actName(); if (view.on) ui.key.innerHTML = keyLine(); });
  let big = false; const banner = (small, name, t, stay?) => { big = !!stay; K.titleText(small, name); ui.title.classList.add('on'); titleT = t; ui.say.classList.remove('on'); };
  const feel = () => DV.feel, feet = () => player.pos.y - BODY.eye;

  /* ============================================================ 부서지는 물건: 마을과 물건 무리 가운데 가장 가까운 한 무리만 물리에 싣는다 ============================================================ */
  const cells: any = {}; let awake = null, waitMove = 0;
  const reach = (id) => id === 'village' ? Math.hypot(player.pos.x, player.pos.z + 6) - 30 : (() => { const s = F.SPOTS.find(o => o.id === id); return Math.hypot(player.pos.x - s.x, player.pos.z - s.z) - s.r; })();
  const own = (p) => { if (p.struct >= RAISED) return pieces[p.idx] === p; const c = cells[p.cell]; return !!c && (awake === p.cell ? pieces : c.list)[p.idx] === p; };
  const moving = () => { let n = 0; for (const p of pieces) if (p.chunk || p.state === 'active') n++; return n; };
  // 지금 무리를 있던 모습 그대로 재우고 id를 깨운다 (null이면 아무것도 깨우지 않는다)
  function swap(id) {
    if (awake === id) return;
    cleaveCancel(); while (chunks.length) releaseChunk(chunks[0], 0); if (rain) rain.forget();
    if (awake) {
      const c = cells[awake]; syncPieces();
      for (const p of pieces) { if (p.state === 'active') p.state = 'sleep'; p.vel.set(0, 0, 0); p.burning = 0; }
      drawPieces(true); c.list = pieces.filter(p => p.struct < RAISED); c.cuts = [...cleaveOriginals].filter(([, p]) => p.struct < RAISED).map(([i, p]) => [i - pieces.slice(0, i).filter(q => q.struct >= RAISED).length, p]); c.tough = c.list.map(p => physEngine.toughLeft(p.idx) / view.holds(p)); c.list.forEach((p, i) => { p.idx = i; });
    } else syncPieces();
    for (const p of pieces) if (p.struct >= RAISED && p.frag) { scene.remove(p.mesh); p.mesh.geometry.dispose(); }
    const stay = id === 'village' ? [] : raised; for (const g of raised) if (!stay.length || !g.on || g.parts.some(p => p.disturbed || pieces[p.idx] !== p)) park(g);
    awake = id; pieces.length = 0; cleaveOriginals.clear();
    if (id) { const c = cells[id]; for (const p of c.list) pieces.push(p); for (const [i, p] of c.cuts) cleaveOriginals.set(i, p); }
    for (const g of stay) for (const p of g.parts) pieces.push(p); pieces.forEach((p, i) => { p.idx = i; }); // 돌기둥의 번호는 깨어난 무리 뒤에 이어진다
    loadPieces(); for (const p of pieces) if (p.frag) physEngine.setHull(p.idx, p.hull);
    if (id && cells[id].tough) cells[id].list.forEach((p, i) => { const full = physEngine.toughLeft(i), was = cells[id].tough[i] * view.holds(p); if (was < full - 0.5 && !p.disturbed) physEngine.wear(i, full - was); });
    repost();
  }
  function stepCells(dt) {
    let best = null, bd = 1e9; for (const id in cells) { const d = reach(id) - (id === awake ? F.REST - F.WAKE : 0); if (d < F.WAKE && d < bd) { bd = d; best = id; } }
    if (best === awake) { waitMove = 0; return; }
    if (moving() && (waitMove += dt) < 6) return; // 무너지는 중이면 끝날 때까지 조금 기다린다
    waitMove = 0; swap(best);
  }
  // 필드의 물건 무리를 처음 상태로 새로 놓는다
  function layCell(id, k) {
    const c = cells[id], SK = set.skins, keep = pieces.slice(); pieces.length = 0;
    c.list = c.defs.map(d => {
      const mesh = new THREE.Mesh(boxGeo(d.half[0] * 2, d.half[1] * 2, d.half[2] * 2), d.kind === 'crate' || d.kind === 'log' ? SK.wood : SK.stone); mesh.position.set(d.x, d.y, d.z); mesh.rotation.y = d.ry;
      buildTag = d.tag ? 1000 + k * 20 + d.tag : 900; const p = new Piece(mesh, { half: new THREE.Vector3(...d.half), radius: Math.max(...d.half) * 1.05, mass: d.mass });
      p.den = { ...d }; p.tough = d.tough; p.bid = d.bid; p.cell = id; p.size = d.kind === 'log' ? [1, 1, d.half[2]] : d.kind === 'gem' ? [1, 1, 1] : d.half; return p;
    }); buildTag = 0;
    for (const p of c.list) if (!p.den.tag && p.den.floor > 0) for (const q of c.list) if (q !== p && !q.den.tag && Math.abs(p.home.y - p.half.y - q.home.y - q.half.y) < 0.12 && Math.abs(p.home.x - q.home.x) < p.half.x + q.half.x && Math.abs(p.home.z - q.home.z) < p.half.z + q.half.z) p.supporters.push(q);
    for (const p of c.list) p.homeSupporters = p.supporters.slice();
    pieces.length = 0; for (const p of keep) pieces.push(p); c.cuts = []; c.tough = null; c.shades = shadesOf(c.list); c.fell = new Set(); c.posts = new Map(); for (const p of c.list) if (p.struct >= 1000) c.posts.set(p.struct, (c.posts.get(p.struct) || 0) + 1);
  }
  /* 높이 선 것마다 긴 그림자 하나. 무너지면 짧아진다 */
  function shadesOf(list) { const by = new Map(); for (const p of list) { const k = p.struct >= 1000 || p.cell === 'village' ? p.struct : p.den.kind === 'brick' ? 'b' + (p.half.x > p.half.z ? 1 : 0) : null; if (k === null || p.baseMat === MAT.rock) continue; if (!by.has(k)) by.set(k, []); by.get(k).push(p); } return [...by.values()].map(ps => { const x0 = Math.min(...ps.map(p => p.home.x)), x1 = Math.max(...ps.map(p => p.home.x)), z0 = Math.min(...ps.map(p => p.home.z)), z1 = Math.max(...ps.map(p => p.home.z)); return { ps, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.min(4.6, 0.8 + (Math.abs((x1 - x0) * L.CAST[1]) + Math.abs((z1 - z0) * L.CAST[0])) / 2), h: 0 }; }).filter(s => Math.max(...s.ps.map(p => p.home.y)) > 1.4); }
  // 가르기로 잘린 조각은 본편의 재질을 그대로 써서, 해를 등진 면이 검게 보인다. 들판의 하늘빛만큼 스스로 밝힌 재질로 바꿔 준다
  const lit = new Map(), litOf = (m) => { if (Array.isArray(m)) return m.map(litOf); if (!lit.has(m)) { const b = m.clone(); b.emissive.copy(m.color).multiplyScalar(0.26); b.emissiveIntensity = 1; b.userData = { lit: true }; lit.set(m, b); } return lit.get(m); };
  function dressCuts() { for (const p of pieces) if (p.frag) { const m = p.mesh.material, a = Array.isArray(m) ? m[0] : m; if (a.emissive && !a.userData.lit) p.mesh.material = litOf(m); } }
  function drawPieces(all?) {
    const tick = set.tick = (set.tick + 1) % 8;
    for (const id in cells) {
      const c = cells[id], live = id === awake; if (!live && c.drawn === c.stamp && !all) continue; c.drawn = c.stamp;
      for (const p of c.all) drawPiece(p, live, id === 'village' ? set.town : set.props, tick);
    }
    for (const g of raised) for (const p of g.parts) drawPiece(p, true, set.props, tick);
    for (const id in cells) if (reach(id) < 90) for (const s of cells[id].shades) { if (!tick || !s.h) { s.h = 0.01; for (const p of s.ps) if (own(p) && !p.disturbed) s.h = Math.max(s.h, p.pos.y + p.half.y); } if (s.h > 0.6) quad(s.x, s.z, s.h * 1.85, s.w, SUNROT, 0, 0, 0, SHADE, 0.5); }
  }
  function drawPiece(p, live, b, tick) {
        if (!p.bid && p.bid !== 0) return; const on = own(p) && !(p.den && p.den.hide); if (on !== p.shown) { p.shown = on; b.setVisibleAt(p.bid, on); p.last = null; } if (!on) return;
        if (live && p.den && p.disturbed && !p.burst && (p.den.kind === 'crate' || p.den.kind === 'gem')) { p.burst = 1; shatter(p); return; }
        const a = p.mesh.position, q = p.mesh.quaternion, s = p.mesh.scale, l = p.last; let dark = p.charred ? 1 : 0;
        if (live && tick === (p.idx & 7) && !p.disturbed) { const h = physEngine.toughLeft(p.idx) / toughOf(p) / view.holds(p); p.worn = h > 0.98 ? 0 : clamp(0.62 - h * 0.5, 0, 0.6); }
        dark = Math.max(dark, p.worn || 0); const hot = p.burning > 0 ? 0.85 : 0, key = dark + hot * 9;
        if (key !== p.tint) { if (p.tint !== undefined && dark > (p.dark || 0) && !p.charred) chips(a.x, a.y, a.z, 5, 3); p.tint = key; p.dark = dark; b.setColorAt(p.bid, _c.setRGB(0, hot, dark)); }
        if (l && l[0] === a.x && l[1] === a.y && l[2] === a.z && l[3] === q.x && l[4] === q.y && l[5] === q.z && l[6] === s.x) return;
        p.last = [a.x, a.y, a.z, q.x, q.y, q.z, s.x]; if (p.size) _s.set(s.x * p.size[0], s.y * p.size[1], s.z * p.size[2]); else _s.copy(s); b.setMatrixAt(p.bid, _m.compose(a, q, _s));
  }
  const SHADE = [0.03, 0.035, 0.07];
  function shatter(p) {
    const gem = p.den.kind === 'gem', c = gem ? [[0.85, 0.96, 1], [0.35, 0.75, 1], [0.15, 0.45, 1]] : [rgbOf('#b07a44'), rgbOf('#7a4c28'), rgbOf('#d09a5e')], s = p.half.x, { x, y, z } = p.pos;
    for (let i = some(gem ? 34 : 24); i > 0; i--) { const a = RND() * TAU, v = fr(1, 4.5); shard(x + fr(-s, s), y + fr(-p.half.y, p.half.y), z + fr(-s, s), Math.sin(a) * v, fr(1, 5.5), Math.cos(a) * v, fr(0.7, 1.5), s * fr(0.18, 0.46), c[i % 3], c[gem ? 2 : 1], { g: gem ? -8 : -15 }); }
    p.den.hide = 1; p.pos.set(x, -40, z); p.vel.set(0, 0, 0); p.state = 'static'; sendPiece(p); p.shown = false; set.props.setVisibleAt(p.bid, false); // 조각은 땅 밑에 치워 두고 파편만 남긴다
    if (!gem) { hiss(1600, 300, 0.16, 0.34, { at: p.pos }); tone(180, 70, 0.12, 0.3, { at: p.pos }); return; }
    puff(x, y, z, 2.6, [0.35, 0.75, 1], 0.9, 0.5, 0.8); light(x, 1.2, z, 8, [0.35, 0.72, 1], 2, 0.5); for (let i = 0; i < 5; i++) bell(1180 + i * 260, 0.05, i * 0.05, p.pos);
    if (Math.hypot(player.pos.x - x, player.pos.z - z) < 30) { mana = Math.min(WorkshopRules.MANA.max, mana + F.MANA.gem); say('마력 수정 · 마력 +' + F.MANA.gem, 1.4); }
  }
  /* ---------------- 기둥과 선돌, 마법으로 세운 돌기둥 ----------------
     언제 어느 쪽으로 넘어갈지는 rain-rules.ts가, 넘어가는 움직임은 물리 코어가 정한다. 여기서는 깨어난 무리의 조각을 기둥으로 묶어 넘기고, 돌기둥의 조각을 대 준다 */
  /* ---------------- 파인 땅 ----------------
     무엇이 얼마나 파이는지는 dig-rules.ts, 높이는 물리 코어, 그림은 dig-view.ts. 여기서는 맞은 자리를 넘기고, 걷기·겨누기·바닥 표시에 그 높이를 쓴다 */
  let earth: any = null; const low = (x, z) => earth ? earth.at(x, z) : 0;
  const ZONE = { closed: (x, z) => Math.hypot(x - F.VILLAGE.x, z - F.VILLAGE.z) < F.VILLAGE.r + 1 || F.edge(x, z) > -1.2 || F.streamD(x, z) < F.STREAM_HALF + 1.2 || F.grassIn(x, z) > -0.8, solids: () => F.world.open ? F.solids() : { list: F.solids().list.concat(F.PASS.rocks) } }; // 목을 막은 돌무더기는 solids().list에 없으므로 닫힌 동안에만 더한다
  // 서 있는 물건의 밑은 파이지 않는다. 이미 떨어져 나온 조각은 구덩이로 굴러든다
  function standingOn(heap?) { const top = heap ? DigRules.T.heap.arch : 0.4, out = []; for (const l of [...Object.keys(cells).filter(id => id !== 'village').map(id => id === awake ? [] : cells[id].list), pieces]) for (const p of l) if (!p.disturbed && !p.chunk && p.pos.y > -10 && p.pos.y - p.half.y < top) out.push([p.pos.x, p.pos.z, Math.hypot(p.half.x, p.half.z) + 0.1]); return out; }
  function scar(cast, at, r, size, dir) { const list = DigRules.scars(cast, at, r, size, dir, low(at.x, at.z)); if (!list.length) return; const heap = list[0].deep < 0; earth.dig(list, standingOn(heap)); refloor(); if (heap) unbury((p) => Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < r * 2 + 5); }
  // 바람칼과 회오리가 땅을 스치면 지나간 줄을 따라 풀이 눕는다 (1.2 m마다 한 번)
  view.skim = (cast, at, r) => { if (!field) return; const was = cast.skim, l = was ? Math.hypot(at.x - was.x, at.z - was.z) : 0; if (was && l < 1.2) return; cast.skim = { x: at.x, z: at.z }; const d = was && l < 4 ? DigRules.skim(cast, was, at, r) : null; if (d) earth.dig([d], []); };
  // 땅이 바뀌면 가만히 서 있던 적도 새 높이를 딛는다
  function refloor() { for (const f of run.foes) if (!f.dead) field.move(f, 0, 0, 0); }
  // 메우기: 땅에 묻힌 조각은 평평해진 땅 위로 올린다
  function refill() {
    if (!earth.fill()) return; refloor(); unbury(() => true);
  }
  // 땅이 올라와 묻힌 조각을 땅 위로 올린다
  function unbury(near) {
    const up = (p, live) => { const e = _m.makeRotationFromQuaternion(p.mesh.quaternion).elements, y = low(p.pos.x, p.pos.z) + Math.abs(e[1]) * p.half.x + Math.abs(e[5]) * p.half.y + Math.abs(e[9]) * p.half.z; if (p.pos.y < -10 || p.pos.y >= y - 0.01) return; p.pos.y = y; if (live) sendPiece(p); };
    for (const id in cells) if (id !== 'village') { for (const p of id === awake ? pieces : cells[id].list) if (near(p)) up(p, id === awake); cells[id].stamp++; }
  }
  // 바닥 표시의 높이: 그림자는 땅에 붙고, 위험을 알리는 표시는 구덩이 위로 떠서 둔덕에도 묻히지 않는다
  function over(x, z, len, w, rot, kind) { if (!earth || !earth.any) return 0; const y = low(x, z); if (kind < 1) return y; let top = Math.max(0, y); const s = Math.sin(rot), c = Math.cos(rot); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, u = kind < 2 || kind > 2 && kind !== 5 ? [s * len * i / 11, c * len * i / 11] : [Math.sin(a) * len, Math.cos(a) * len]; top = Math.max(top, low(x + u[0], z + u[1])); } return top; }
  view.low = low;
  const RAISED = 3000, SLOTS = 5, TALL = 6; let rain: Rain | null = null; // RAISED: 세운 돌기둥의 구조물 번호. 셋까지 서고, 넷째를 세우면 가장 오래된 것이 넘어가니 자리는 다섯
  const raised: { parts: any[]; on: boolean; gone: number }[] = [];
  const cracked = (x, y, z) => { chips(x, y, z, 12, 5); for (let i = 0; i < 3; i++) hiss(2400, 700, 0.05, 0.3, { at: { x, z }, w: i * 0.05, type: 'bandpass', q: 4 }); };
  // 아직 서 있는 조각을 구조물마다 아래부터 묶는다
  function postsOf(): Post[] {
    const by = new Map<number, any[]>(), out: Post[] = []; for (const p of pieces) if (p.struct >= 1000 && p.den && !p.frag && !p.disturbed && !p.chunk && p.pos.y > -10) { if (!by.has(p.struct)) by.set(p.struct, []); by.get(p.struct).push(p); }
    for (const [tag, all] of by) {
      all.sort((a, b) => a.den.floor - b.den.floor); let n = 0; while (n < all.length && all[n].den.floor === n) n++; for (const p of all.slice(n)) disturb(p); if (!n) continue; // 아래를 잃은 조각은 떨어진다
      const ps = all.slice(0, n), a = ps[0]; out.push({ tag, parts: ps.map(p => p.idx), tough: ps.map(toughOf), x: a.home.x, z: a.home.z, foot: a.home.y - a.half.y, h: ps.reduce((h, p) => h + p.half.y * 2, 0), w: Math.min(a.half.x, a.half.z), round: a.den.kind === 'drum', raised: tag >= RAISED });
    }
    return out;
  }
  function repost() { if (rain && awake !== 'village') rain.put(postsOf().filter(q => !rain.pillars.some(p => p.tag === q.tag))); }
  function park(g) { g.on = false; g.gone = 0; for (const p of g.parts) { p.home.set(0, -40, 0); p.pos.copy(p.home); p.mesh.quaternion.copy(p.homeQ); p.mesh.scale.copy(p.baseScale); p.vel.set(0, 0, 0); p.state = 'static'; p.disturbed = p.charred = false; p.chunk = null; p.burning = 0; if (pieces[p.idx] === p) sendPiece(p); } }
  function makeRaised() {
    const keep = pieces.slice(); pieces.length = 0; if (!raised.length) for (let k = 0; k < SLOTS; k++) {
      buildTag = RAISED + k; const parts = []; for (let i = 0; i < TALL; i++) { const half = [0.66 - i * 0.02, 1 / 3 - 0.003, 0.62 - i * 0.02], mesh = new THREE.Mesh(boxGeo(half[0] * 2, half[1] * 2, half[2] * 2), set.skins.stone); mesh.position.set(0, -40, 0); mesh.rotation.y = Math.sin(k * 7 + i * 2.4) * 0.12; const p = new Piece(mesh, { half: new THREE.Vector3(...half), radius: 0.7, mass: 1.3 }); p.den = { kind: 'slab', floor: i, tag: 0, tough: i < 2 ? 40 : 80 }; p.tough = p.den.tough; p.bid = set.spare[k * TALL + i]; p.cell = 'raised'; p.size = half; parts.push(p); }
      raised.push({ parts, on: false, gone: 0 });
    }
    buildTag = 0; pieces.length = 0; for (const p of keep) pieces.push(p); for (const g of raised) { park(g); for (const p of g.parts) { p.shown = undefined; p.last = null; p.tint = undefined; p.worn = 0; } }
  }
  // 돌기둥을 세울 수 있는 땅인가: 마을과 물 밖, 나무·바위·다른 물건과 겹치지 않는 곳
  function roomAt(x, z) {
    if (awake === 'village' || !rain.room(x, z) || F.edge(x, z) > -1 || F.streamD(x, z) < F.STREAM_HALF + 0.6 || [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].some(([a, b]) => Math.abs(low(x + a, z + b)) > DigRules.T.flat)) return false; const s = F.slide(x, z, 0.75); if (Math.hypot(s.x - x, s.z - z) > 0.05) return false;
    return !pieces.some(p => p.pos.y > -10 && !p.disturbed && p.pos.y - p.half.y < 4 && Math.hypot(p.pos.x - x, p.pos.z - z) < 0.66 + Math.min(p.half.x, p.half.z) + 0.2);
  }
  function raise(x, z): Post | null {
    const free = raised.filter(g => g.parts.every(p => pieces[p.idx] === p)), g = free.find(o => !o.on) || free.filter(o => o.gone > 0).sort((a, b) => b.gone - a.gone)[0]; if (!g || !roomAt(x, z)) return null;
    park(g); g.on = true; g.parts.forEach((p, i) => { p.home.set(x, (i + 0.5) * 2 / 3, z); p.pos.copy(p.home); sendPiece(p); }); return postsOf().find(q => q.tag === g.parts[0].struct) || null;
  }
  // 무너진 돌기둥은 7초 뒤 흙으로 돌아간다
  function stepRaised(dt) {
    for (const g of raised) if (g.on && g.parts.some(p => p.disturbed || pieces[p.idx] !== p)) { const was = g.gone; g.gone += dt; const k = clamp((g.gone - 7) / 0.6, 0, 1); if (k <= 0) continue; for (const p of g.parts) if (pieces[p.idx] === p) { if (was <= 7) dust(p.pos.x, 0.1, p.pos.z, 3, 0.5, 0.8); setPieceScale(p, Math.max(0.02, 1 - k)); } if (k >= 1 && g.parts.every(p => pieces[p.idx] === p)) park(g); }
  }
  const FOE = (f) => { const k = KIND[f.kind], go = f.kind === 'horn' || f.kind === 'giant' && f.move === 'charge'; f.r = k.radius; f.run = !go || f.dead ? 0 : f.act === 'windup' ? k.dash * k.run : f.act === 'dash' ? k.dash * Math.max(0, k.run - f.t) : 0; return f; }; // run: 앞으로 내달릴 거리
  const makeRain = () => RainRules.createRain(physEngine, {
    foes: () => run.foes.map(FOE), hurt: (f, damage, cause, kx, ky, kz) => { run.wound(f, damage, cause === 'crush' ? 'crush' : 'craft', kx, ky, kz); }, daze: (f, s) => { field.dazed(f, s); }, bend: (f, face) => { f.face = face; }, trap: (f, s) => { field.trapped(f, s); },
    burnHero: (damage, x, z) => { if (feet() - low(player.pos.x, player.pos.z) < 1.2) field.hurt(damage, '무너지는 기둥', { x, z }); }, raise,
    loose: (x, z, r) => pieces.filter(p => p.disturbed && !p.chunk && !p.burst && p.pos.y > -1 && p.pos.y < 2.5 && p.mass < 3 && Math.hypot(p.pos.x - x, p.pos.z - z) < r).map(p => ({ idx: p.idx, x: p.pos.x, y: p.pos.y, z: p.pos.z })),
  }, { air });
  /* ---------------- 오늘의 날씨: 규칙은 weather-rules.ts, 화면과 소리는 weather-view.ts. 여기서는 자리와 구역, 마을에 드나든 것을 알려 준다 ---------------- */
  let air: Weather | null = null, warned = -1; const slide = { x: 0, z: 0 }, grassy = (x, z) => Math.hypot(x, z) > F.VILLAGE.r + 2 && F.edge(x, z) < -1 && F.pathD(x, z) > 1.8 && F.streamD(x, z) > 3;
  const makeAir = () => WeatherRules.createWeather({ zone: zoneAt(F.START.x, F.START.z), day: WeatherView.load(), random: F.rng(WeatherView.load() * 977 + 5), dry: grassy, pools: (x, z) => Math.hypot(x, z) > F.VILLAGE.r + 4 && F.edge(x, z) < -1 });
  const inStream = (x, z) => F.streamD(x, z) < F.STREAM_HALF, muddy = (x, z) => earth.look(x, z) >> 16 === DigRules.KIND.mud;
  // 물보라가 남긴 진흙도 한파에는 언다: 무르지 않고 미끄럽다 (땅의 그림도 언 것으로 그린다)
  const iceAt = (x, z) => inStream(x, z) ? air.frost() : muddy(x, z) ? air.frost() : rain.iceAt(x, z), mudSlow = (x, z) => air.frost() > 0.5 && muddy(x, z) ? DigRules.slow(low(x, z), 0) : earth.slow(x, z);
  const skyName = () => air.sky === 'clear' ? '' : ` (${WeatherRules.NAME[air.sky]})`;
  function stepAir(dt) {
    air.enter(zoneAt(player.pos.x, player.pos.z)); air.step(dt, !field.inVillage && !field.practice); if (!air.flames.length) return;
    for (const r of rain.rains) if (rain.shower(r.x, r.z)) air.douse(r.x, r.z, RainRules.T.rain.r); // 소나기가 들불을 끈다
  }
  // 문 가까이 가면 바깥의 날씨를 한 번 말해 준다: 나서기 전에 마법을 바꿀 수 있다
  function warnAir() { if (warned === air.day || air.sky === 'clear' || !field.inVillage || Journey.guiding() || Math.hypot(player.pos.x - F.GATE.x, player.pos.z - F.GATE.z) > 12) return; warned = air.day; tell(`오늘은 ${WeatherRules.NAME[air.sky]} · ${WeatherRules.TELL[air.sky]}`, 4.5); }
  function onAir(e: Changed) { if (e.type === 'sky') set.air.change(e.sky); else if (!field.inVillage || field.time < 2) return; else if (e.sky !== 'clear') tell(`날씨가 바뀌었다 · ${WeatherRules.NAME[e.sky]}`, 3); }
  /** 의뢰 창의 예보: 오늘부터 사흘 */
  view.forecast = () => air ? air.forecast(3) : [];
  /** 길이 열렸으면 다른 들판의 예보도: 하늘이 달라서, 건너가기 전에 알아야 한다 */
  view.farForecast = () => { if (!air || !F.world.open) return null; const far = F.ZONES[air.zone === 'valley' ? 0 : 1]; return { name: far.name, list: WeatherRules.forecast(zoneAt(0, far.from), air.day, 3) }; };
  // 본체의 불탄이 날아가는 동안: 강풍이 옆으로 민다. 바람 마법은 밀리지 않는다
  view.blow = (vel, plan, dt) => { const g = air ? air.gust() * WeatherRules.T.gale.bolt * dt : 0; if (g > 0 && !WorkshopRules.PROPS[plan.prop].els.includes('wind')) { vel.x += air.wind.x * g; vel.z += air.wind.z * g; } };
  // 번개 속성이 옮아가는 수: 가뭄에는 옮지 않고, 언 땅에서는 끊긴다
  view.hops = (n, at) => !air || air.chain() > 0 && iceAt(at.x, at.z) < 0.5 ? n : 0;
  // 들판의 물건이 버티는 힘. 기둥은 금이 갈 때 따로 셈한다 (rain-rules.ts의 cracks)
  view.holds = (p) => air && p.den && p.den.kind !== 'drum' && p.den.kind !== 'slab' ? air.holds(p.den.kind === 'crate' || p.den.kind === 'log') : 1;
  // 불이 붙은 물건 옆의 불이 옮겨붙는 빠르기
  view.spread = () => air ? air.rate('burn') : 1;
  /* ---------------- 번개: 누가 젖었는지, 무엇이 가리는지를 들판이 대 준다. 규칙은 bolt-rules.ts ---------------- */
  let bolt: Bolt | null = null; const SOAK = RainRules.T.soft.from, wetFoe = (f) => f.wet > 0 || !!rain && rain.wetAt(f.x, f.z) >= SOAK; // 물을 맞았거나 젖은 땅에 서 있으면 젖은 것이다
  const boltAim = (): BoltAim => { const o = aimRay(), a = aimAt(), t = HV.tip(); return { from: { x: t[0], y: t[1], z: t[2] }, o: { x: o.x, y: o.y, z: o.z }, d: { x: o.d.x, y: o.d.y, z: o.d.z }, end: { x: a.x, y: a.y, z: a.z } }; };
  view.boltAim = boltAim;
  const makeBolt = () => BoltRules.createBolt({
    foes: () => run.foes.map(f => { f.r = KIND[f.kind].radius; f.h = KIND[f.kind].height; return f; }), wet: wetFoe, wetAt: (x, z) => rain.wetAt(x, z) >= SOAK, raining: (x, z) => rain.raining(x, z), chain: (x, z) => iceAt(x, z) > 0.5 ? 0 : air.now === 'clear' && rain.raining(x, z) ? BoltRules.T.chain.rain : rain.shower(x, z) && rain.raining(x, z) ? BoltRules.T.chain.rain : air.chain(),
    blocked: (a, b) => wallOn(a.x, a.y, a.z, b.x, b.y, b.z, 0.05) >= 0, aim: boltAim,
    hurt: (f: any, damage, from) => { const x = f.x - from.x, z = f.z - from.z, l = Math.hypot(x, z) || 1; run.wound(f, damage * (f.mill ? set.mill.weak(f) : f.kind === 'giant' && f.act === 'stun' ? F.WEAK : 1), 'craft', x / l * 1.5, 0.6, z / l * 1.5); field.react(f,{prop:'lightning'},{}); }, daze: (f, s) => { field.dazed(f, s); },
  });
  function stepPillars(dt) {
    rain.step(dt, player.pos); stepRaised(dt); if (!awake || awake === 'village') return;
    const up = new Map(); for (const p of pieces) if (p.struct >= 1000 && p.struct < RAISED && p.den && !p.disturbed && !p.chunk) up.set(p.struct, (up.get(p.struct) || 0) + 1);
    for (const [tag, n] of cells[awake].posts) if (!cells[awake].fell.has(tag) && (up.get(tag) || 0) <= n / 2) { cells[awake].fell.add(tag); Journey.tell('fell'); } // 절반 넘게 무너졌으면 넘긴 것으로 친다
  }
  // 가르기가 기둥을 베기 직전: 기운 채로 보통 조각이 된다. 베고 남은 밑동은 다시 기둥으로 묶는다
  view.posted = (p) => p.struct >= 1000 && !!rain && rain.pillars.some(q => q.tag === p.struct && q.state === 'stand');
  view.loosen = (plan) => { if (!plan || !rain) return; for (const tag of new Set<number>([...plan.structs, ...plan.cut.map(p => p.struct)])) if (rain.pillars.some(q => q.tag === tag)) { rain.letGo(tag); syncPieces(); for (const p of pieces) if (p.struct === tag && !p.disturbed) { p.home.copy(p.pos); p.homeQ.copy(p.mesh.quaternion); } } };
  view.repost = () => {
    let n = 0; for (const p of pieces) if (p.frag && p.struct >= 1000 && !p.chunk && !p.disturbed && !p.supporters.length) { let q = null; for (const o of pieces) if (o !== p && o.struct === p.struct && !o.disturbed && !o.chunk && o.pos.y < p.pos.y && (!q || o.pos.y > q.pos.y)) q = o; if (q) { p.supporters = [q]; n++; } } // 잘린 밑동의 윗조각은 바로 아래 조각이 받친다
    if (n) sendSupports(); repost();
  };
  // 그은 선이 땅에 닿은 만큼 틈이 벌어진다. open이 거짓이면 벌어질지만 본다
  view.split = (open) => {
    if (!rain || !field || field.inVillage) return false; const P = player.pos, e = camera.position, G = RainRules.T.gap; let best: number[][] = [], now2: number[][] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, d = screenRay(mix(cleave.ax, cleave.bx, t), mix(cleave.ay, cleave.by, t)); let p: number[] | null = null;
      if (d[1] < -0.01) { const k = -e.y / d[1], x = e.x + d[0] * k, z = e.z + d[2] * k; if (Math.hypot(x - P.x, z - P.z) < G.far && F.edge(x, z) < -0.5) { const w = wallOn(e.x, e.y, e.z, x, 0.06, z, 0.02); if (w < 0 || (1 - w) * k < 0.6) p = [x, z]; } }
      if (p) { now2.push(p); if (now2.length > best.length) best = now2; } else now2 = [];
    }
    if (best.length < 3) return false; const a = best[0], b = best[best.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5) return false; return open ? rain.openGap(a[0], a[1], b[0], b[1]) : true;
  };
  // 기둥을 넘기는 의뢰를 받았는데 남은 것이 모자라면, 멀리 잠든 무리를 새로 놓는다 (의뢰는 마을에서 받으니 보이지 않는다)
  view.accepted = (q) => {
    const need = q.goals.filter(g => g.type === 'fell').reduce((n, g) => n + g.n, 0); if (!need || view.pillars() >= need) return;
    swap('village'); for (const s of F.SPOTS) { const c = cells[s.id]; if (!c.fell.size) continue; for (const p of c.list) if (p.frag) { scene.remove(p.mesh); p.mesh.geometry.dispose(); } layCell(s.id, c.k); freshCell(c); for (const tag of c.posts.keys()) rain.leans.delete(tag); }
  };
  // 아직 서 있는 기둥과 선돌의 자리: 의뢰의 길 찾기가 가리킨다
  /* 길이 닫혀 있는 동안 골짜기의 기둥은 세지 않는다 (닿을 수 없는 기둥을 의뢰가 가리키거나 남은 수로 치지 않게) */
  const within = (id) => { const s = F.SPOTS.find(o => o.id === id); return !s || F.world.open || F.zoneOf(s.z).id !== 'valley'; };
  view.columns = () => F.SPOTS.filter(s => within(s.id)).flatMap(s => cells[s.id].defs.filter(d => d.tag && d.floor === 0 && !(cells[s.id].fell && cells[s.id].fell.has(1000 + cells[s.id].k * 20 + d.tag))).map(d => ({ kind: d.kind, x: d.x, z: d.z })));
  view.pillars = () => Object.entries<any>(cells).reduce((n, [id, c]) => n + (c.posts && within(id) ? c.posts.size - c.fell.size : 0), 0);
  function freshCell(c) { c.all = c.list.slice(); c.stamp = (c.stamp || 0) + 1; for (const p of c.all) { p.shown = undefined; p.last = null; p.tint = undefined; p.worn = 0; } }
  // 이대로 곧게 len만큼 가면 들이받을 기둥의 자리. 마법으로 세운 돌기둥에도 부딪힌다
  function stone(x, z, dx, dz, len) { for (const p of rain.pillars) { if (p.state === 'fall' || p.foot > 1 || p.h < 1.6) continue; const a = p.x - x, b = p.z - z, on = a * dx + b * dz; if (on > 0 && on < len && Math.abs(a * dz - b * dx) < 2.6) return { x: p.x, z: p.z }; } return null; }
  const topple = (x, z, dx, dz) => rain.ram(x, z, dx, dz, 2.9);

  /* ============================================================ 바닥에 눕는 그림자와 돌진 예고 ============================================================ */
  function quad(x, z, len, w, rot, kind, p, y, c, a, q = set.quads) { if (q.n >= q.cap) return; const i = q.n++ * 4; q.a.iA.set([x, z, len, w], i); q.a.iB.set([rot, kind, p, y + over(x, z, len, w, rot, kind)], i); q.a.iC.set([c[0], c[1], c[2], a], i); }

  /* ============================================================ 사냥감 ============================================================ */
  // 부위: 이름, 자리 x·y·z
  const RIG = {
    fox: [['foxBody', 0, 0.56, 0], ['foxHead', 0, 0.74, 0.42], ['foxLeg', -0.13, 0.45, 0.27], ['foxLeg', 0.13, 0.45, 0.27], ['foxLeg', -0.13, 0.45, -0.27], ['foxLeg', 0.13, 0.45, -0.27], ['foxTail', 0, 0.62, -0.4]],
    horn: [['hornBody', 0, 0.98, 0], ['hornHead', 0, 1.0, 0.78], ['hornLeg', -0.32, 0.83, 0.48], ['hornLeg', 0.32, 0.83, 0.48], ['hornLeg', -0.32, 0.83, -0.48], ['hornLeg', 0.32, 0.83, -0.48]],
    spore: [['sporeCore', 0, 1.2, 0], ['sporeCap', 0, 1.42, 0], ['sporeRoot', 0, 1.2, 0]],
    giant: [['giantBody', 0, 2.95, 0], ['giantHead', 0, 4.5, 0.55], ['giantArm', -1.75, 3.85, 0], ['giantFist', 1.75, 3.85, 0], ['giantLeg', -0.68, 1.62, 0], ['giantLeg', 0.68, 1.62, 0]],
  }, BIG = { fox: 1.12, horn: 1.12, spore: 1.32, giant: 1 };
  for (const b of Isle.list) {
    const {key,rig,radius:w,height:h} = b, y = Isle.center(b);
    const neck = rig === 'wader' ? .76 : rig === 'siphon' ? .43 : h*.09;
    RIG[key] = [[key,0,y,0],[key+'Head',0,y+neck,w*.72],
      [key+'-1',-w*.58,y,.12],[key+'1',w*.58,y,.12]];
    BIG[key] = 1;
  }
  const views = new Map(), _parts = Array.from({ length: 6 }, () => new THREE.Matrix4());
  function viewOf(f) { if (f.mill) return null; let v = views.get(f.id); if (!v) { const slot = set.free[f.kind].pop(); if (!slot) return null; views.set(f.id, v = { f, slot, run: RND() * 6, land: 0, hurt: 0, seen: 0, alert: 0, dead: false }); } return v; }
  function dropFoe(id) { const v = views.get(id); if (!v) return; views.delete(id); for (const i of v.slot) set.beasts.setVisibleAt(i, false); set.free[v.f.kind].push(v.slot); if (v.copy) { for (const i of v.copy) set.beasts.setVisibleAt(i,false); set.free[v.f.kind].push(v.copy); } if (v.plate) freePlate(v); }
  function drawFoes(dt) {
    const T = clock;
    for (const t of field.trails) {
      const color = t.type==='water'?[.14,.65,1]:t.type==='mud'?[.46,.26,.086]:t.type==='fire'?[1,.27,.04]:[.92,.72,.26];
      put(0,t.x,low(t.x,t.z)+.06,t.z,t.r,color,Math.min(.83,t.life));
      if (t.type==='fire') now(t.x,.24+low(t.x,t.z),t.z,.19,color,.2);
    }
    for (const [id, v] of views) if (v.f !== field.rested && (v.f.dead || !run.foes.includes(v.f))) dropFoe(id);
    for (const f of field.rested ? [...run.foes, field.rested] : run.foes) { // 앉아 쉬는 거인은 적의 명단에 없고 그림에만 있다
      const v = viewOf(f); if (!v) continue; const k = KIND[f.kind], dist = Math.hypot(f.x - player.pos.x, f.z - player.pos.z), near = dist < (IS_TOUCH ? 95 : 130); if (near !== v.near) { v.near = near; for (const i of v.slot) set.beasts.setVisibleAt(i, near); if (!near && f.kind === 'giant') stage.hide(); } if (!near) { if (v.copy) for (const i of v.copy) set.beasts.setVisibleAt(i,false); continue; }
      const g = f.floor || 0, sp = Math.hypot(f.vx || 0, f.vz || 0), act = f.act, wind = act === 'windup' ? clamp(f.t / (f.kind === 'giant' ? GiantRules.fullOf(f) : k.windup), 0, 1) : 0, stun = act === 'stun' || f.daze > 0, air = f.y > g + 0.06; v.y = v.y === undefined || air || f.y < v.y ? f.y : Math.min(f.y, v.y + dt * 6);
      v.run += dt * sp * (f.kind === 'fox' ? 2.7 : f.kind === 'horn' ? 2.0 : 0.85); v.hurt *= Math.max(0, 1 - dt * 8); if (f.flash > 0.1 && v.hurt < 0.3) v.hurt = 0.85; v.pace = mix(v.pace || 0, clamp(sp / 2.5, 0, 1), Math.min(1, dt * 9)); v.alert = Math.max(0, v.alert - dt);
      const s1 = Math.sin(v.run), w = v.pace, noticing = act === 'notice' && f.t >= 0 ? Math.min(1, f.t * 6) : 0; v.sink = mix(v.sink || 0, f.sunk > 0.3 ? 1 : 0, Math.min(1, dt * 9)); let dy = -v.sink * k.height * 0.42, rx = 0, rz = 0, sy = 1, lean = 0, R, pose = null;
      if (stun) rz = Math.sin(T * 7) * 0.12; const breath = Math.sin(T * 2.2 + f.id) * 0.012;
      const b = Isle.byKind[f.kind];
      if (b) {
        const {rig,skill} = b, beat = Math.sin(v.run*3.4)*w;
        const fly = ['moth','bat','bee','pecker','bell','halo'].includes(rig);
        const fold = ['moth','bat','bee','pecker'].includes(rig);
        const blade = rig==='mantis'||rig==='shrimp';
        const flap = fold ? .22 + Math.sin(T*(rig==='bee'?32:10))*.48 + wind*.5 : 0;
        dy += fly ? .14*Math.sin(T*3+f.id) - (act==='rest'?.29:0) : Math.abs(beat)*.075;
        if (skill==='bound' && act==='chase') dy+=Math.sin(Math.min(1,f.t/.45)*Math.PI)*.6;
        sy = f.shell>0 ? .55 : skill==='ambush' && act==='idle' && !(f.exposed>0) ? .42 : 1+breath*2-wind*.11;
        rx = act==='dash'?.19:wind*.13;
        const jab = rig==='pecker' ? Math.sin(wind*Math.PI*(skill==='volley'?6:4))*.46 : .34*wind;
        R = [[0,0,0],[jab,stun?.25:0,0], ...[-1,1].map(s=>[blade?-wind*1.3:fold?0:s*beat*.64, blade?s*wind*.75:0,fold?s*flap:0])];
      } else if (f.kind === 'fox') {
        const leap = act === 'leap', rest = act === 'rest' ? Math.max(0, 1 - f.t * 3) : 0; dy = Math.abs(s1) * 0.07 * w - 0.17 * wind - 0.08 * rest + (noticing ? Math.sin(Math.min(1, f.t * 3.4) * Math.PI) * 0.18 : 0); rx = leap ? mix(-0.5, 0.55, clamp(f.t / k.air, 0, 1)) : 0.16 * wind + Math.cos(v.run) * 0.06 * w; lean = wind ? -0.16 * wind : 0;
        const a = leap ? 1.05 : 0; R = [[0, 0, 0], [-0.1 - 0.25 * noticing + 0.42 * wind - rx * 0.6 + (act === 'idle' ? Math.sin(T * 0.7 + f.id * 3) * 0.3 + 0.25 : 0), act === 'idle' ? Math.sin(T * 0.5 + f.id) * 0.7 : 0, stun ? Math.sin(T * 9) * 0.4 : 0], [s1 * 0.85 * w - a - 0.55 * wind, 0, 0], [-s1 * 0.85 * w - a - 0.55 * wind, 0, 0], [-s1 * 0.85 * w + a + 0.45 * wind, 0, 0], [s1 * 0.85 * w + a + 0.45 * wind, 0, 0], [0.35 * wind - 0.4 * noticing + 0.15, Math.sin(T * (wind ? 22 : 4) + f.id) * (wind ? 0.25 : 0.4), 0]];
      } else if (f.kind === 'horn') {
        const dash = act === 'dash', paw = wind ? Math.sin(f.t * 15) : 0; dy = Math.abs(s1) * 0.06 * w; rx = 0.1 * wind + (dash ? 0.13 : 0) + Math.cos(v.run * 2) * 0.03 * w - 0.12 * noticing; lean = -0.25 * wind; if (wind) rz = Math.sin(T * 50) * 0.012 * wind;
        R = [[breath * 2, 0, 0], [(dash ? 0.5 : 0.55 * wind) - 0.35 * noticing + (act === 'idle' ? 0.45 + Math.sin(T * 0.8 + f.id) * 0.18 : 0) + (stun ? 0.4 : 0), act === 'idle' ? Math.sin(T * 0.4 + f.id) * 0.4 : 0, stun ? Math.sin(T * 6) * 0.35 : 0], [s1 * 0.75 * w + Math.max(0, paw) * -0.8, 0, 0], [-s1 * 0.75 * w, 0, 0], [-s1 * 0.75 * w, 0, 0], [s1 * 0.75 * w, 0, 0]];
      } else if (f.kind === 'spore') {
        dy = Math.sin(T * 1.7 + f.id) * 0.14 + 0.1; sy = 1 + (wind ? 0.22 * wind + Math.sin(T * 40) * 0.02 * wind : breath * 2) - (act === 'rest' ? Math.max(0, 0.3 - f.t) : 0); rx = 0.18 * w; rz += Math.sin(T * 1.1 + f.id) * 0.08;
        R = [[0, 0, 0], [0, T * (0.35 + 2 * wind), 0], [Math.sin(T * 2 + f.id) * 0.12 - 0.35 * w, 0, 0]];
      } else {
        pose = stage.pose(f, v, v.run, w, rz, stun); dy = pose.dy - v.sink * k.height * 0.42; rx = pose.rx; rz = pose.rz; R = pose.parts;
        if (act === 'dash' && Math.floor(v.run / Math.PI) !== v.foot) { v.foot = Math.floor(v.run / Math.PI); thud(f, 0.5); dust(f.x, 0, f.z, 10, 1.4, 3); K.quake = Math.max(K.quake, 0.14 / (1 + dist * 0.06)); } else if (w > 0.4 && act === 'chase' && Math.floor(v.run / Math.PI) !== v.foot) { v.foot = Math.floor(v.run / Math.PI); thud(f, 0.28); dust(f.x, 0, f.z, 5, 1, 2); }
      }
      const B = BIG[f.kind]; _e.set(rx, pose ? pose.face : f.face, rz, 'YXZ'); _m.compose(_a.set(f.x + Math.sin(f.face) * lean, v.y + dy, f.z + Math.cos(f.face) * lean), _q.setFromEuler(_e), _s.set(B, B * sy, B));
      const burn = f.burn > 0 ? 0.62 + 0.16 * Math.sin(T * 15 + f.id) : f.frozen > 0 ? 0.54 : f.wet > 0 ? 0.42 : 0; _c.setRGB(v.hurt > 0.06 ? 0.5 + 0.5 * v.hurt * (feel().flash ? 1 : 0.5) : pose && wind && f.cue && f.cue.locked ? 0.13 : wind * (0.11 + 0.1 * Math.sin(T * 24)), burn, 0); // 준비는 붉게 달아오르고 (거인은 조준이 굳으면 깜박임이 멎는다), 맞으면 짧게 희게 번쩍인다
      if (pose) RIG.giant.forEach((_, i) => { const q = R[i]; _e.set(q[3], q[4], q[5], 'XYZ'); _r.makeRotationFromEuler(_e).setPosition(q[0], q[1], q[2]); _parts[i].multiplyMatrices(_m, _r); set.beasts.setMatrixAt(v.slot[i], _parts[i]); set.beasts.setColorAt(v.slot[i], _c); if (i === 3) v.hand = _b.set(0, -1.6, 0.3).applyMatrix4(_parts[i]).toArray(); });
      else RIG[f.kind].forEach(([, x, y, z], i) => { _e.set(...R[i], 'XYZ'); _r.makeRotationFromEuler(_e).setPosition(x, y, z); _m2.multiplyMatrices(_m, _r); set.beasts.setMatrixAt(v.slot[i], _m2); set.beasts.setColorAt(v.slot[i], _c); });
      if (pose) stage.dress(f, _parts, true);
      // 허상은 그림자와 충돌이 없는 같은 부품 한 벌이다. 매번 따로 만들지 않는다.
      if (b && (b.skill==='mirage' || b.skill==='mirror')) {
        const show = act==='windup' && !(f.exposed>0);
        v.copy ||= set.free[f.kind].pop();
        if (v.copy) RIG[f.kind].forEach(([,x,y,z],i) => {
          const slot = v.copy[i]; set.beasts.setVisibleAt(slot,show);
          if (show) { _e.set(...R[i],'XYZ'); _r.makeRotationFromEuler(_e).setPosition(x,y,z);
            _m2.multiplyMatrices(_m,_r); _m2.elements[12]+=Math.cos(f.face)*2.45; _m2.elements[14]-=Math.sin(f.face)*2.45;
            set.beasts.setMatrixAt(slot,_m2); set.beasts.setColorAt(slot,_c); }
        });
      }
      quad(f.x, f.z, (k.height + 0.2) * 1.75, k.radius * 0.95, SUNROT, 0, 0, 0, SHADE, 0.55 / (1 + f.y * 0.5)); put(0, f.x, 0.04 + low(f.x, f.z), f.z, k.radius * 1.5, [0, 0, 0], 0.42);
      if (f !== field.rested) foeFx(f, v, k, dt, wind, stun);
    }
  }
  const thud = (at, k) => { tone(70, 30, 0.22, k, { at }); hiss(420, 90, 0.16, k * 0.6, { at }); };
  view.struckBy = (f, prop) => { const v = views.get(f.id); if (v) v.by = prop; }; // 무엇에 맞아 비틀거리는가: 그림만 갈린다 (감전, 덩굴, 눈부심)
  // 몸에 걸린 원소: 불은 타오르고, 물은 뚝뚝 흐르고, 증기는 눈앞을 가리고, 흙과 어질어질함은 별이 돈다
  function foeFx(f, v, k, dt, wind, stun) {
    const T = clock, h = k.height, r = k.radius, act = f.act;
    const sick = (name) => K.fx.status(name, f.id, f.x, f.y, f.z, r, h, dt), bind = v.by && VfxRules.recipe(v.by).bind, ice = f.frozen > 0;
    if (f.burn > 0) { sick('burn'); glow(f.x, f.y + h * 0.5, f.z, h * 0.8, [1, 0.5, 0.14], 0.5); }
    if (ice) sick('frozen'); else { if (f.wet > 0) sick('wet'); if (f.chill > 0) sick('slow'); }
    if (f.blind > 0) sick(bind === 'dazzle' ? bind : 'fog');
    if (stun && !ice) { sick('stun'); if (bind === 'shock' || bind === 'vine') sick(bind); }
    if (f.spark > 0 || f.crack > 0) {
      const c = f.crack > 0 ? [.45,.83,1] : [.5,1,.74];
      for (let i=0; i<8; i++) {
        const a=T*3+i*TAU/8, reach=r+.15+(f.spark>0 ? .8-f.spark : 0);
        now(f.x+Math.cos(a)*reach,f.y+h*.54,f.z+Math.sin(a)*reach,.085,c,a);
      }
    }
    if (f.kind==='isle-025' && wind>0) {
      for(const angle of [-.46,0,.46]) now(f.x+Math.sin(f.face+angle)*.85,f.y+.78+wind*.35,f.z+Math.cos(f.face+angle)*.85,.105,[1,.71,.31],.16);
    }
    if (f.covered) boulder(f.x + .66*Math.sin(f.face),f.y+.65,f.z+.66*Math.cos(f.face),.51,0);
    if (f.kind === 'spore') { const q = 0.35 + 0.6 * wind; glow(f.x, f.y + 1.45, f.z, 0.9 + wind * 0.7, [0.85, 1, 0.4], q); if (RND() < dt * 7) shard(f.x + fr(-0.6, 0.6), f.y + fr(1, 2.1), f.z + fr(-0.6, 0.6), 0.3, -0.15, 0.2, 1.6, 0.035, [1, 0.98, 0.7], [0.8, 0.9, 0.4], { g: -0.05, d: 0.3 }); }
    if (f.kind === 'giant' && act !== 'idle' && !field.scene) glow(f.x + Math.sin(f.face) * 1.2, f.y + 3.05, f.z + Math.cos(f.face) * 1.2, 1.5, f.rage ? [1, 0.35, 0.15] : [0.25, 0.65, 1], 0.45 + 0.2 * Math.sin(T * 4));
    if (act === 'stun' && f.kind === 'giant') glow(f.x + Math.sin(f.face) * 1.3, f.y + 2.4, f.z + Math.cos(f.face) * 1.3, 2.6, [0.4, 0.8, 1], 0.7 + 0.3 * Math.sin(T * 12));
    if (act === 'dash') { if (RND() < dt * 40) dust(f.x, 0, f.z, 1, r, 1.6); }
    /* 공격 예고: 어디가 위험한지 땅에 먼저 보인다 */
    const RED = [1, 0.27, 0.08]; if (field.scene) return; if (f.kind === 'giant') { stage.warn(f, v); return; } if (!wind) return; const p = wind;
    const b = Isle.byKind[f.kind];
    if (b) {
      if (b.skill === 'fall' || b.skill === 'hop') circle(f.ax,f.az,b.skill==='fall'?2.1:1.55,p,.85);
      else {
        const color = b.skill==='skid'?[.2,.7,1]:b.skill==='echo'?[1,.72,.08]:RED;
        const fan = b.skill==='fan', jet = b.skill==='jet';
        const offsets = fan ? [-.46,0,.46] : jet ? [-.4,0,.4] : [0];
        offsets.forEach((offset,i) => {
          if (jet && i<f.burst) return;
          quad(f.x,f.z,f.len||4,fan||jet?.4:b.radius+.38,f.face+offset,1,p,.04,color,jet && i>f.burst?.29:.83);
        });
      }
      if (['ash','veil','comet'].includes(b.skill) && !(f.exposed>0)) {
        for(let i=-3;i<=3;i++) now(f.x+i*.34*Math.cos(f.face),f.y+1.25+.23*Math.sin(T*5+i),f.z-i*.34*Math.sin(f.face),b.skill==='comet'?.08:.26,rgbOf(b.trim),.1);
      }
      return;
    }
    if (f.kind === 'fox') circle(f.ax || f.x, f.az || f.z, 1.15, p, 0.4 + 0.5 * p);
    else if (f.kind === 'horn') lane(f.x, f.z, f.len || 14, r + 0.45, f.face, p, RED, 0.9);
    else if (f.kind === 'spore') { for (let i = 0; i < 4; i++) { const a = T * 9 + i * 1.57, q = (1 - p) * 1.1 + 0.3; now(f.x + Math.sin(a) * q, f.y + 1.3 + Math.cos(a * 1.3) * 0.25, f.z + Math.cos(a) * q, 0.09, [0.95, 1, 0.5], i * 0.2); } }
  }
  /* 적의 예고: 마법의 그림보다 나중에 그리고, 마법의 엔진에는 비켜 줄 자리를 알린다 (fx.warnings). 풀도 그 안에서 눕는다 */
  let warns = []; const HOT = [1, 0.2, 0.05], warn = (x0, z0, r, x1 = x0, z1 = z0) => warns.push({ x0, z0, x1, z1, r, d: Math.hypot((x0 + x1) / 2 - player.pos.x, (z0 + z1) / 2 - player.pos.z) });
  const circle = (x, z, r, p, a, c = HOT) => { quad(x, z, r, r, 0, 2, p, 0.03, c, a, set.alarm); warn(x, z, r); }, lane = (x, z, len, w, rot, p, c, a, kind = 1) => { quad(x, z, len, w, rot, kind, p, 0.03, c, a, set.alarm); warn(x, z, w, x + Math.sin(rot) * len, z + Math.cos(rot) * len); };
  let rockN = 0;
  function boulder(x, y, z, s, spin) { if (rockN >= set.rocks.length) return; const id = set.rocks[rockN++]; _e.set(spin * 2.2, spin, 0); set.beasts.setMatrixAt(id, _m.compose(_a.set(x, y, z), _q.setFromEuler(_e), _s.setScalar(Math.max(0.01, s)))); set.beasts.setVisibleAt(id, true); }
  const FUR = { fox: ['#8a4a22', '#c07a34', '#3a2018'], horn: ['#5c4a3c', '#8a7a58', '#2e2622'], spore: ['#fff4c8', '#c8d86a', '#7c6a34'], giant: ['#7b7268', '#5a5450', '#6c7a34'] };
  function killFx(f, cause) {
    const b = Isle.byKind[f.kind], c = (b ? [b.coat,b.trim,'#534234'] : FUR[f.kind]).map(rgbOf), k = KIND[f.kind], big = f.kind === 'giant', kx = clamp(f.kx || 0, -7, 7), kz = clamp(f.kz || 0, -7, 7), h = k.height, r = k.radius;
    if (big) { for (let i = some(46); i > 0; i--) { const a = RND() * TAU; shard(f.x + Math.sin(a) * r * RND(), f.y + fr(1, h), f.z + Math.cos(a) * r * RND(), Math.sin(a) * fr(0.4, 2), fr(0, 2), Math.cos(a) * fr(0.4, 2), fr(0.9, 1.8), fr(0.06, 0.16), c[2], c[i % 2], { g: -5, d: 0.6 }); } dust(f.x, 0.2, f.z, 20, 1.8, 2.4); tone(120, 40, 0.5, 0.45, { at: f }); hiss(900, 120, 0.4, 0.25, { at: f }); return; } // 거인은 부서지지 않는다. 이끼와 흙먼지만 떨어진다
    for (let i = some(26 + h * 14); i > 0; i--) { const a = RND() * TAU, v = fr(0.6, 3.8); shard(f.x + Math.sin(a) * r * RND(), f.y + fr(0.1, h), f.z + Math.cos(a) * r * RND(), Math.sin(a) * v + kx * 0.5, fr(1.5, 6), Math.cos(a) * v + kz * 0.5, fr(0.6, 1.2), fr(0.07, 0.22), c[i % 3], c[(i + 1) % 3], { g: f.kind === 'spore' ? -1.4 : -14, d: f.kind === 'spore' ? 1.6 : 0 }); }
    for (let i = some(18); i > 0; i--) shard(f.x + fr(-r, r), f.y + fr(0.2, h), f.z + fr(-r, r), fr(-0.5, 0.5), fr(1, 3.4), fr(-0.5, 0.5), fr(0.9, 2), fr(0.03, 0.08), [1, 0.92, 0.6], [1, 0.7, 0.2], { g: 1, d: 0.9 });
    puff(f.x, f.y + h * 0.5, f.z, 0.8 + h * 0.6, [1, 0.8, 0.4], 0.7, 0.35, 0.7); mark(3, f.x, f.z, 1.6 + r, [1, 0.85, 0.45], 0.45, (t) => ({ a: (1 - t) * 0.9, p: Math.sqrt(t) })); light(f.x, 1, f.z, 6, [1, 0.8, 0.4], 1.3, 0.35);
    // 처치 소리: 낮은 울림 하나와 맑은 두 음. 명중의 짧은 딱 소리와 헷갈리지 않는다
    tone(180, 48, 0.3, 0.4, { at: f }); hiss(1400, 160, 0.22, 0.28, { at: f }); bell(880, 0.075, 0.03); bell(1318, 0.07, 0.11); if (cause === 'crush') { chips(f.x, 0.3, f.z, 8, 4); tone(70, 32, 0.4, 0.5, { at: f }); }
  }
  /* ---------------- 이름표: 싸우는 적 위의 체력, 알아챈 순간의 느낌표 ---------------- */
  function freePlate(v) { v.plate.el.className = 'fp'; v.plate.v = null; v.plate = null; }
  /* 적이 나를 아는가: 모름은 감은 눈, 의심은 차오르는 ?, 발견은 !와 이름 옆의 붉은 !. 모르는 적의 눈은 CALM m 안에서 바로 보일 때만 뜬다 */
  const CALM = 24;
  function clearTo(v) { if ((v.lookT = (v.lookT || 0) - 1) < 0) { v.lookT = 11; const c = camera.position, f = v.f; v.clear = F.trace(c.x, c.y, c.z, f.x, f.y + KIND[f.kind].height, f.z, 0.02) < 0; } return v.clear; }
  const knows = (v, bang, aimed) => bang ? '' : v.mind.mark === '?' ? ' ask' + (v.mind.state === 'search' ? ' seek' : '') : v.mind.mark === '!' ? ' known' : v.f.act === 'back' ? '' : aimed || v.f.hp < v.f.max ? ' calm' : ' calm bare';
  function ring(p, m) { const k = m.mark === '?' ? Math.round(m.meter * 16) / 16 : 0; if (p.fill !== k) { p.fill = k; p.ask.style.setProperty('--k', String(100 - k * 100) + '%'); } }
  function plates(aimed) {
    const first = (v) => v.mind.mark ? 2 : v.f === aimed || v.f.hp < v.f.max || v.f.act !== 'idle' ? 1 : 0;
    const list = [...views.values()].filter(v => { const f = v.f, d = Math.hypot(f.x - player.pos.x, f.z - player.pos.z); v.d = d; v.mind = field.sense.of(f); if (f.kind === 'giant' || f.dead || d >= 34) return false; if (f.act !== 'idle' || f === aimed || f.hp < f.max || v.mind.mark) return true; return d < CALM && clearTo(v); }).sort((a, b) => first(b) - first(a) || a.d - b.d).slice(0, set.plates.length), W = innerWidth, H = innerHeight;
    for (const p of set.plates) if (p.v && !list.includes(p.v)) freePlate(p.v);
    const put = []; for (const v of list) {
      if (!v.plate) { const p = set.plates.find(o => !o.v); p.v = v; v.plate = p; const b = KIND[v.f.kind]; setText(p.name, b.level ? 'Lv.'+b.level+' '+b.name : b.name); } const f = v.f, p = v.plate; _a.set(f.x, f.y + KIND[f.kind].height * BIG[f.kind] + 0.45, f.z).project(camera);
      const sx = (_a.x + 1) / 2 * W, sy = (1 - _a.y) / 2 * H, plain = f.act === 'idle' && f !== aimed && f.hp >= f.max && !v.mind.mark, near = plain && put.some(q => Math.abs(q[0] - sx) < 58 && Math.abs(q[1] - sy) < 30); // 감은 눈은 다른 표시와 겹치면 양보한다
      const off = _a.z > 1 || Math.abs(_a.x) > 1.05 || near, bang = f.act === 'notice', k = clamp(1.15 - v.d * 0.013, 0.72, 1.1); p.el.className = 'fp' + (off ? '' : ' on') + (bang ? ' bang' : '') + (f.act === 'back' ? ' away' : '') + knows(v, bang, f === aimed) + (f.openUntil > field.time ? ' opening' : f.flankUntil > field.time ? ' flank' : ''); if (off) continue; put.push([sx, sy]); ring(p, v.mind);
      // 틈 표식을 붙인 이름이 화면 끝에 잘리지 않게 한다. 매 프레임 DOM 너비를 재지 않는다.
      const marked = f.openUntil > field.time || f.flankUntil > field.time;
      const inset = marked ? Math.min(W/2, (KIND[f.kind].level ? 88 : 57)*k) : 0;
      const labelX = marked ? clamp(sx,inset,W-inset) : sx;
      width(p.bar, clamp(f.hp / f.max, 0, 1) * 100); p.el.style.transform = 'translate(' + labelX.toFixed(1) + 'px,' + ((1 - _a.y) / 2 * H).toFixed(1) + 'px) translate(-50%,-100%) scale(' + k.toFixed(2) + ')';
    }
    // 이름이 크게 뜨는 동안에는 체력 띠를 미뤄 둔다. 낮은 가로 화면에서 겹친다
    const lord = run.foes.find(f => f.kind === 'isle-101' && !f.dead && f.act !== 'idle' && f.act !== 'back');
    const mill = set.mill.boss, b = mill || lord || field.boss, on = !!b && !b.dead && !field.scene && b.act !== 'idle' && b.act !== 'back'; document.body.classList.toggle('field-fight', on); ui.boss.classList.toggle('on', on && !(big && titleT > 0)); if (on) { setText(ui.boss.querySelector('b'), mill && IS_TOUCH ? '물레 망령' : KIND[b.kind].name); width(ui.bossBar, b.hp / b.max * 100); width(ui.bossLag, b.hp / b.max * 100); ui.boss.classList.toggle('weak', b.act === 'stun'); setText(ui.bossNote, mill ? set.mill.tip() : b.act === 'stun' ? '비틀거린다! 피해 ×' + (lord ? 1.55 : F.WEAK) : (!lord && stage.note(b)) || (b.rage ? '성났다' : '')); }
    const way = set.map && set.map.goal; for (const m of set.signs) { const d = Math.hypot(m.x - player.pos.x, m.z - player.pos.z), show = d > 42 && !(way && way.name === m.name) && playing && field.calm > 1 && titleT <= 0; _a.set(m.x, m.y, m.z).project(camera); const y = Journey.signAt((_a.x + 1) / 2 * W, Math.max(HUD.under + 44, (1 - _a.y) / 2 * H)), see = show && y >= 0 && _a.z < 1 && Math.abs(_a.x) < 0.94 && Math.abs(_a.y) < 0.9; if (see !== m.see) { m.see = see; m.el.classList.toggle('on', see); } if (see) { setText(m.far, Math.round(d) + 'm'); m.el.style.transform = 'translate(' + ((_a.x + 1) / 2 * W).toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-100%)'; } }
  }

  /* ============================================================ 싸움 신호: 명중 · 빗나감 · 처치 ============================================================ */
  let casts = [], cross = 0, crossKind = '';
  function flick(kind) { const el = ui.crossMark; el.className = ''; void el.offsetWidth; el.className = kind; crossKind = kind; cross = kind === 'kill' ? 0.5 : 0.28; }
  let lastTick = 0;
  // 본체의 맞히기를 감싸 누가 얼마나 다쳤는지 본다
  view.watch = (cast, go) => {
    if (!run) return; const list = run.foes.slice(), was = list.map(f => f.hp); go(); let sum = 0;
    list.forEach((f, i) => {
      const d = was[i] - f.hp;
      if (d <= 0) return;
      sum += d;
      if (!f.dead) {
        const wet = f.wet > 0;
        field.struck(f, cast.plan.prop); view.struckBy(f, cast.plan.prop);
        field.react(f, cast.plan, cast, wet);
      }
      if (d > 4) reactFx(f, cast.plan.prop);
    });
    if (sum > 0) { if (!cast.hit) Journey.tell('hit', cast.plan.id); cast.hit = (cast.hit || 0) + sum; if (clock - lastTick > 0.09) { lastTick = clock; if (crossKind !== 'kill' || cross <= 0) flick('hit'); tone(2100, 1500, 0.045, 0.13, { type: 'triangle' }); hiss(5200, 2600, 0.03, 0.12, { type: 'bandpass', q: 2 }); if (sum > 30) tone(150, 70, 0.1, 0.24); } }
  };
  view.weak = (f, prop?: string) => Isle.power(f,player.pos.x,player.pos.z,prop,field.time) * (f.mill ? set.mill.weak(f) : f.kind === 'giant' && f.act === 'stun' ? F.WEAK : 1) * (rain && prop ? rain.power(WorkshopRules.PROPS[prop].els, f.x, f.z) : 1); // 어질어질한 우두머리는 더, 비 맞는 적은 불에 덜 다친다
  let doused = false; // 비 속에서는 불이 약하다는 말을 했는가
  // 맞은 자리에서 튀는 것은 속성의 대표 조각이다 (vfx-rules.ts의 sign)
  function reactFx(f, prop) {
    const k = KIND[f.kind], x = f.x, y = f.y + k.height * 0.55, z = f.z;
    if (rain && rain.power(WorkshopRules.PROPS[prop].els, x, z) < 1) { // 비에 식는다: 김이 오르고 치익 한다
      K.fx.play('quench', { x, y, z }, k.radius + 0.9); hiss(5200, 1700, 0.32, 0.16, { at: f }); if (!doused) { doused = true; tell(rain.raining(x, z) ? '비를 맞으면 불의 힘이 약해진다' : '가뭄에는 물의 힘이 약해진다', 2.4); }
    }
    K.fx.react(prop, { x, y, z }, k.radius + 0.9);
  }
  function stepCasts(dt) {
    for (let i = casts.length - 1; i >= 0; i--) {
      const o = casts[i]; o.t += dt; if (crafts.some(u => u.den && u.den.cast === o.cast)) continue; casts.splice(i, 1); if (o.cast.hit || o.t < 0.02) continue;
      let broke = 0; for (const p of pieces) if (p.disturbed) broke++; if (broke > o.broke) continue; // 물건을 부쉈으면 빗나간 것이 아니다
      const at = o.cast.at || player.pos, foe = run.foes.some(f => f.act !== 'idle' && f.act !== 'back' && Math.hypot(f.x - player.pos.x, f.z - player.pos.z) < 30) || o.aimed; if (!foe) continue;
      field.stats.miss = (field.stats.miss || 0) + 1; flick('miss'); const el = document.createElement('div'); el.className = 'miss'; el.textContent = '빗나감'; popBox.appendChild(el); pops.push({ id: 'miss' + clock, el, t: 0, sum: 0, x: at.x, y: Math.max(1.1, at.y + 0.6), z: at.z });
      hiss(420, 160, 0.16, 0.2, { a: 0.02 }); tone(230, 150, 0.14, 0.1, { type: 'triangle' }); // 둔하고 낮은 소리
    }
  }
  /* ---------------- 3인칭의 조준 ----------------
     화면 가운데 줄을 주인공이 선 깊이부터 따라가 처음 닿는 곳을 찾는다: 카메라와 주인공 사이에 있는 것은 겨누지 않는다 */
  const FAR = 70, aimed = { x: 0, y: 0, z: 0, foe: null, t: 0, hit: false, ground: false };
  function aimRay() { const d = aimDir(), e = camera.position, t0 = Math.max(0, (player.pos.x - e.x) * d.x + (HV.cam.foot + H.PIVOT - e.y) * d.y + (player.pos.z - e.z) * d.z + 0.5); return { d, x: e.x + d.x * t0, y: e.y + d.y * t0, z: e.z + d.z * t0 }; }
  function foeOn(o, far, slack) { let best = null, bt = far; for (const f of run.foes) { if (f.dead) continue; const k = KIND[f.kind], x = f.x - o.x, y = f.y + k.height / 2 - o.y, z = f.z - o.z, t = x * o.d.x + y * o.d.y + z * o.d.z; if (t < 0 || t > bt) continue; const q = Math.hypot(x - o.d.x * t, y - o.d.y * t, z - o.d.z * t); if (q < Math.max(k.radius, k.height / 2) + slack) { best = f; bt = t; } } return best && { f: best, t: bt }; }
  function wallOn(ax, ay, az, bx, by, bz, r) { let t = pieces.length ? physEngine.ray(ax, ay, az, bx, by, bz, r)[0] : -1; const q = F.trace(ax, ay, az, bx, by, bz, r); return q >= 0 && (t < 0 || q < t) ? q : t; }
  const aimAt = view.aimAt = () => {
    const o = aimRay(), { d } = o; let t = FAR, hit = false; if (d.y < -1e-4) { const g = DigRules.meet(earth.any ? low : null, o, d, 0.05, FAR); if (g < t) { t = Math.max(0.5, g); hit = true; } } const foe = foeOn(o, t, 0), far = foe ? foe.t : t, w = wallOn(o.x, o.y, o.z, o.x + d.x * far, o.y + d.y * far, o.z + d.z * far, 0.05);
    aimed.foe = foe && w < 0 ? foe.f : null; t = w >= 0 ? w * far : far; aimed.ground = hit && w < 0 && !aimed.foe; aimed.hit = hit || w >= 0 || !!aimed.foe; aimed.t = t; aimed.x = o.x + d.x * t; aimed.y = o.y + d.y * t; aimed.z = o.z + d.z * t; return aimed;
  };
  function aimedFoe() { const o = aimRay(), a = foeOn(o, 60, 0.12); return a && F.trace(o.x, o.y, o.z, a.f.x, a.f.y + 1, a.f.z, 0.05) < 0 ? a.f : null; }
  view.tip = (v) => { const t = HV.tip(); return v.set(t[0], t[1], t[2]); };
  // 땅에 놓는 마법의 자리: 겨눈 땅. 주인공에게서 REACH보다 멀리는 놓지 못한다
  view.spot = (plan) => {
    const o = aimRay(), a = foeOn(o, FAR, 0.15), P = player.pos, s = new THREE.Vector3(); if (a) s.set(a.f.x, 0, a.f.z); else { const l = Math.hypot(o.d.x, o.d.z) || 1e-6, t = o.d.y < -0.001 ? Math.min(FAR, Math.max(0, earth.any ? DigRules.meet(low, o, o.d, 0, FAR) : o.y / -o.d.y)) : FAR; s.set(o.x + o.d.x * t, 0, o.z + o.d.z * t); if (o.d.y >= -0.001) s.set(P.x + o.d.x / l * FAR, 0, P.z + o.d.z / l * FAR); }
    const dx = s.x - P.x, dz = s.z - P.z, l = Math.hypot(dx, dz), R = WorkshopRules.REACH; if (l > R) s.set(P.x + dx / l * R, 0, P.z + dz / l * R); view.clampSpot(P, s); return plan.form === 'whirl' ? wallAim(P, s) : s;
  };
  // 겨눈 곳 바로 뒤가 꺼지면 조금 낮게 겨눈다: 굵기만큼 위를 겨눈 탄이 몇 cm 차이로 가장자리를 넘어간다
  const brink = (a) => { if (!earth.any) return 0; const x = a.x - player.pos.x, z = a.z - player.pos.z, l = Math.hypot(x, z) || 1; return low(a.x, a.z) - low(a.x + x / l * 0.4, a.z + z / l * 0.4) > 0.03 ? 0.09 : 0; };
  // 쏘는 순간: 몸을 겨눈 쪽으로 돌려 내지르고, 지팡이 끝에서 겨눈 곳까지 닿는 각도를 셈한다. 지팡이 끝이 벽 속이면 벽 앞에서 나간다
  // 땅을 겨눈 탄은 탄의 굵기만큼 위를 겨눈다: 스치듯 내려가는 탄은 굵기 때문에 몇 m 앞에서 먼저 닿는다
  view.shot = (plan, c) => {
    const a = aimAt(), P = player.pos, ground = plan.form === 'erupt' || plan.form === 'whirl' || plan.form === 'wall', spot = ground ? view.spot(plan) : null, tx = ground ? spot.x : a.x, ty = ground ? 0.4 + low(spot.x, spot.z) : a.ground && plan.form === 'bolt' ? low(a.x, a.z) - brink(a) + 0.02 + Math.min(0.35, (0.17 + 0.17 * c) * (plan.path === 'stone' ? 2 : plan.count > 1 ? 0.75 : 1)) : a.y, tz = ground ? spot.z : a.z, cy = heroY() + H.PIVOT, far = Math.hypot(tx - P.x, tz - P.z);
    const t = HV.fire({ ...heroAt(), yaw: far > 0.4 ? Math.atan2(tx - P.x, tz - P.z) : player.yaw + Math.PI, pitch: clamp(Math.atan2(ty - cy, Math.max(1, far)), -1.1, 1.1) }), from = new THREE.Vector3(t[0], Math.max(0.35 + low(t[0], t[2]), t[1]), t[2]), w = wallOn(P.x, cy, P.z, from.x, from.y, from.z, 0.12); if (w >= 0) from.set(mix(P.x, from.x, w * 0.9), mix(cy, from.y, w * 0.9), mix(P.z, from.z, w * 0.9));
    let x = tx - from.x, y = ty - from.y, z = tz - from.z; if (x * Math.sin(HV.root.yaw) + z * Math.cos(HV.root.yaw) < 0.4 && !ground) { const d = aimDir(); x = d.x * 8; y = d.y * 8; z = d.z * 8; } // 코앞을 겨눴을 때 뒤로 쏘지 않는다
    if (plan.form === 'bolt') { const v = H.loft(x, y, z, plan.prop === 'earth' || plan.path === 'stone' ? H.FLY.heavy : H.FLY.light, frameT); return { from, dir: new THREE.Vector3(v.x, v.y, v.z), spot }; }
    return { from, dir: new THREE.Vector3(x, y, z).normalize(), spot };
  };
  // 가르기가 닿는가: 주인공보다 앞에 있고 70 m 안인 것. 평면은 카메라를 지나므로 그은 선과 잘리는 곳은 화면에서 늘 같다
  view.reach = (p) => { const P = player.pos, s = Math.sin(player.yaw), c = Math.cos(player.yaw), x = p.pos.x - P.x, z = p.pos.z - P.z, r = Math.max(p.half.x, p.half.y, p.half.z); return -(x * s + z * c) > -r && Math.hypot(x, z) < FAR; };
  let frameT = 1 / 60; // 요즘 한 프레임의 길이

  /* ============================================================ 날아오는 것과 주울 것 ============================================================ */
  const GOODS = {}; for (const c of Object.keys(WorkshopRules.CATS)) GOODS[c] = rgbOf(WorkshopRules.CATS[c].css);
  function drawShots() {
    const T = clock;
    for (const s of field.shots) {
      if (s.kind === 'spore') { now(s.x, s.y, s.z, 0.34, s.tint ? rgbOf(s.tint) : [0.98, 1, 0.6], 0.1); for (let i = 0; i < 6; i++) { const a = T * 6 + i * 1.05; now(s.x + Math.sin(a) * 0.4, s.y + Math.sin(a * 1.7) * 0.3, s.z + Math.cos(a) * 0.4, 0.12, i % 2 ? [0.7, 0.9, 0.25] : [1, 1, 0.8], i * 0.15); } glow(s.x, s.y, s.z, 1.5, [0.8, 1, 0.3], 0.8); put(0, s.x, 0.05, s.z, 0.6, [0, 0, 0], 0.4); }
      else if (s.kind === 'ring') {
        // 피해 반경을 따라가는 붉은 점선. 맞은 뒤에는 다시 다치지 않으므로 지운다.
        put(3, s.x, 0.06, s.z, s.r / 0.92, [1, 0.12, 0.04], s.hit ? 0.12 : 0.48, 1);
        if (!s.hit) put(5, s.x, 0.09, s.z, s.r / 0.95, [1, 0.015, 0.005], 2.6, 1);
        for (let i = 0; i < 26; i++) { const a = i / 26 * TAU + s.r; now(s.x + Math.sin(a) * s.r, 0.22 + 0.14 * Math.sin(i * 5), s.z + Math.cos(a) * s.r, 0.3, i % 2 ? [0.62, 0.43, 0.33] : [1, 0.22, 0.055], i * 0.07); }
      }
      else { boulder(s.x, s.y, s.z, 0.85, T * 2); const p = 1 - s.life / s.full; circle(s.tx, s.tz, s.boom, 0.25 + 0.75 * p, 0.9); quad(s.x, s.z, 1.4, 0.9, SUNROT, 0, 0, 0, SHADE, 0.4); }
    }
    for (const d of field.drops) { const c = GOODS[d.cat], y = d.y + (d.vy === 0 ? 0.14 + Math.sin(T * 3 + d.id) * 0.08 : 0); now(d.x, y, d.z, 0.24, c, (d.id * 0.37) % 1); now(d.x, y, d.z, 0.15, [1, 1, 0.9], (d.id * 0.71) % 1); glow(d.x, y, d.z, 0.75, c, 0.6); if (d.t > 1) glow(d.x, y + 0.7, d.z, 0.35, c, 0.3); }
  }

  /* ============================================================ 살아 있는 풍경: 빛가루, 낙엽, 새, 반짝임, 굴뚝 연기 ============================================================ */
  const MOTES = Array.from({ length: 26 }, (_, i) => [(i * 0.618) % 1, (i * 0.377) % 1, (i * 0.791) % 1]);
  function drawLife(dt) {
    const T = clock, e = camera.position, n = Math.round((IS_TOUCH ? 14 : 26) * (1 - 0.85 * stage.quiet)), W = 15; // 거인의 공격이 닿기 직전에는 떠다니는 것을 줄인다
    for (let i = 0; i < n; i++) { const m = MOTES[i], x = e.x + ((m[0] * W + T * 0.35 - e.x) % W + W) % W - W / 2, z = e.z + ((m[1] * W + T * 0.22 - e.z) % W + W) % W - W / 2, y = 0.35 + m[2] * 2.6 + Math.sin(T * 0.7 + i) * 0.3, a = 0.4 + 0.6 * Math.sin(T * 1.6 + i * 2.1); if (a > 0 && Math.hypot(x - e.x, z - e.z) > 1.6) now(x, y, z, 0.022 * (0.6 + a), [1, 0.86, 0.5], m[0]); }
    const td = Math.hypot(player.pos.x - F.TREE.x, player.pos.z - F.TREE.z); if (td < 70 && RND() < dt * (IS_TOUCH ? 7 : 13) * (1 - stage.quiet)) { const [x, z] = around(10); shard(F.TREE.x + x, fr(9, 15), F.TREE.z + z, fr(0.4, 1.3), fr(-0.6, -0.2), fr(-0.8, -0.2), fr(6, 9), fr(0.09, 0.17), [1, 0.72, 0.16], [0.75, 0.36, 0.05], { g: -0.12, d: 0.05 }); }
    if (awake === 'village' && RND() < dt * 5) { const q = cells.village.chimney; if (q && !q.disturbed) shard(q.home.x + fr(-0.2, 0.2), q.home.y + 0.5, q.home.z + fr(-0.2, 0.2), 0.35, fr(0.6, 1.1), -0.3, 4, fr(0.18, 0.4), [0.78, 0.72, 0.7], [0.6, 0.58, 0.62], { g: 0.05, d: 0.1 }); }
    for (const id in cells) if (id !== 'village' && reach(id) < 40) for (const p of cells[id].all) if (p.den.kind === 'gem' && p.shown) glow(p.pos.x, p.pos.y + 0.1, p.pos.z, 1.3, [0.25, 0.65, 1], 0.42 + 0.16 * Math.sin(T * 2.3 + p.idx));
    glow(F.TOWER.x, 13, F.TOWER.z, 5, [0.2, 0.6, 1], 0.5 + 0.12 * Math.sin(T * 1.2)); glow(F.STALL.x, 1.3, F.STALL.z - 0.35, 1.6, [0.3, 0.75, 1], 0.5); for (const s of [-1, 1]) { const x = F.GATE.x + s * (F.GATE.half - 0.75), c = camera.position; glow(x, 3.1, F.GATE.z, 1.3, [1, 0.6, 0.2], (0.6 + 0.08 * Math.sin(T * 9 + s)) * clamp((Math.hypot(c.x - x, c.y - 3.1, c.z - F.GATE.z) - 1.8) / 3, 0, 1)); }
    if (Math.hypot(player.pos.x - F.STALL.x, player.pos.z - F.STALL.z) < 30 && RND() < dt * 8) shard(F.STALL.x + fr(-0.4, 0.4), 1.25, F.STALL.z - 0.35 + fr(-0.4, 0.4), 0, fr(0.5, 1.2), 0, 1.2, fr(0.04, 0.1), [0.6, 0.92, 1], [0.2, 0.5, 1], { g: 0.4, d: 0.5 });
    set.birds.forEach((id, i) => { const g = i < 8 ? 0 : 1, a = T * (g ? 0.11 : 0.085) + g * 2.4 - (i % 8) * 0.055, R = (g ? 42 : 60) + (i % 3) * 3.5, x = (g ? 44 : -62) + Math.sin(a) * R, z = (g ? 160 : 150) + Math.cos(a) * R, y = (g ? 34 : 25) + Math.sin(a * 3 + i) * 2 + (i % 4), f = Math.sin(T * 7 + i * 1.3) * (Math.sin(T * 0.6 + i) > -0.2 ? 0.55 : 0.08); _e.set(0, a + Math.PI / 2, f * 0.4, 'YXZ'); set.beasts.setMatrixAt(id, _m.compose(_a.set(x, y, z), _q.setFromEuler(_e), _s.set(1.7 * Math.cos(f), 1, 1.5))); });
  }

  /* ============================================================ 소리: 바람과 풀벌레, 새소리, 낮은 배경 가락. 모두 그 자리에서 만든다. 가락은 배경음악(src/music.ts)이 나는 동안 쉰다 ============================================================ */
  let loops = [], nextBird = 3, nextNote = 2, fightGain = null;
  function ambience(on) {
    for (const l of loops.splice(0)) { try { l.stop(); } catch (e) {} } fightGain = null; if (!on || !K.snd()) return; const bus = K.bus(), ac = bus.ac;
    const loop = (f, q, type, gain, rate) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), d = ac.createGain(); s.buffer = bus.noise || (bus.noise = noiseBuffer(ac, 2)); s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = gain; l.frequency.value = rate; d.gain.value = gain * 0.7; l.connect(d); d.connect(g.gain); s.connect(b); b.connect(g); g.connect(bus.out); s.start(); l.start(); loops.push(s, l); return g; };
    loop(260, 0.8, 'lowpass', 0.05, 0.07); loop(1900, 0.7, 'bandpass', 0.012, 0.13); loop(5200, 9, 'bandpass', 0.006, 5.5); set.brook = loop(900, 0.9, 'bandpass', 0.0001, 0.8); set.patter = [loop(3400, 0.5, 'highpass', 0.0001, 3.1), loop(620, 0.6, 'lowpass', 0.0001, 0.6)]; // 후드득, 쏴
    set.air.sounds(loop); const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = 55; f.type = 'lowpass'; f.frequency.value = 170; g.gain.value = 0; o.connect(f); f.connect(g); g.connect(bus.out); o.start(); loops.push(o); fightGain = g;
  }
  const TUNE = [220, 261.6, 293.7, 329.6, 392, 440, 523.3];
  function stepSound(dt) {
    const bus = K.bus(); if (!bus || !loops.length) return; const fight = field.calm < 1.5; swell = mix(swell, fight ? 1 : 0, Math.min(1, dt * 1.2)); if (fightGain) fightGain.gain.value = (Music.playing() ? 0 : 0.05) * swell * (0.75 + 0.25 * Math.sin(clock * 5.2));
    if (set.brook) { const d = F.streamD(player.pos.x, player.pos.z); set.brook.gain.value = 0.05 / (1 + d * d * 0.02); }
    if (set.patter) { const k = set.sky.on / (1 + Math.max(0, set.sky.near - 6) * 0.14); set.patter[0].gain.value = 0.0001 + 0.075 * k; set.patter[1].gain.value = 0.0001 + 0.16 * k; }
    set.air.volume(air, stage); if ((nextBird -= dt) <= 0) { nextBird = fr(2.5, 8); if (!fight) { const at = { x: player.pos.x + fr(-26, 26), z: player.pos.z + fr(-26, 26) }, f = fr(2100, 3600); for (let i = 0, n = 2 + RND() * 4 | 0; i < n; i++) tone(f * fr(0.9, 1.1), f * fr(1.05, 1.35), 0.07, air.sky === 'clear' || air.sky === 'drought' ? 0.035 : 0.006, { at, w: i * 0.13 }); } }
    if (!Music.playing() && Settings.music() > 0 && (nextNote -= dt) <= 0) { nextNote = fight ? 0.58 : fr(1.6, 3.4); if (fight) { tone(62, 40, 0.2, 0.16); if (RND() < 0.4) hiss(300, 120, 0.09, 0.1); } else { const f = TUNE[RND() * TUNE.length | 0]; tone(f, f, 2.6, 0.022, { a: 0.35, type: 'triangle' }); if (RND() < 0.4) tone(f * 1.5, f * 1.5, 2.2, 0.012, { a: 0.5, w: 0.3 }); } }
  }

  /* ============================================================ 규칙의 사건 ============================================================ */
  const CRY = {
    fox: (f) => { tone(620, 940, 0.09, 0.12, { at: f, type: 'sawtooth', lp: 1800 }); tone(900, 480, 0.16, 0.12, { at: f, w: 0.1, type: 'sawtooth', lp: 1600 }); },
    horn: (f) => { tone(150, 96, 0.55, 0.26, { at: f, type: 'sawtooth', lp: 520, a: 0.05 }); hiss(700, 260, 0.4, 0.14, { at: f, w: 0.1 }); },
    spore: (f) => { for (let i = 0; i < 4; i++) tone(700 + i * 170, 900 + i * 170, 0.12, 0.06, { at: f, w: i * 0.07 }); },
    giant: (f) => { tone(70, 34, 2, 0.8, { at: f, type: 'sawtooth', lp: 240, a: 0.3 }); hiss(420, 80, 1.7, 0.5, { at: f, a: 0.25 }); },
  };
  function onField(e) {
    (globalThis as any).SurimaSheets?.field(K.fx, e);
    const f = e.foe, P = player.pos;
    if (f && f.kind === 'giant' && stage.on(e)) return; // 거인의 장면과 예고는 giant-view.ts가 맡는다
    if (e.type === 'reaction') {
      if (e.bit) {
        if (f.trial) view.practiceFindings[f.kind] = (view.practiceFindings[f.kind] || 0) | e.bit;
        else Journey.discover(f.kind, e.bit);
      }
      tell(KIND[f.kind].name+' · '+e.text,2);
    }
    else if (e.type === 'opening') {
      if (f.trial && field.practice !== f) return;
      const gain = Math.min(e.mana, WorkshopRules.MANA.max - mana);
      mana += gain;
      const message = e.allies ? '무리 빈틈 · '+Isle.link.duration+'초간 충전 ×'+Isle.link.charge :
        '빈틈 · '+Isle.link.duration+'초간 피해 ×'+Isle.link.power;
      tell(message+(gain >= 1 ? ' · 마력 +'+Math.floor(gain) : ''), 2);
    }
    else if (e.type === 'notice') { const v = viewOf(f); if (v) v.alert = 1; (CRY[f.kind] || (KIND[f.kind].hp > 100 ? CRY.horn : CRY.spore))(f); if (f.kind === 'giant') { tell('땅이 울린다. 이끼 덮인 바위가 일어선다', 3); K.quake = 0.3; dust(f.x, 0.2, f.z, 40, 2.4, 4); buzz(80); } else { bell(1568, 0.05, 0, f); } }
    else if (e.type === 'engage') {}
    else if (e.type === 'suspect') { tone(520, 700, 0.14, 0.05, { at: f, type: 'triangle' }); if (!set.toldSee && !field.scene && !f.trial) { set.toldSee = true; tell('? 가 차오르면 들킨다. 바위 뒤나 풀숲으로 숨자', 3.2); } }
    else if (e.type === 'look') tone(430, 520, 0.1, 0.035, { at: f, type: 'triangle' });
    else if (e.type === 'scout') { if (!set.toldScout) { set.toldScout = true; tell('한 마리가 소리 난 곳을 살피러 온다', 2.6); } }
    else if (e.type === 'refind') { const v = viewOf(f); if (v) v.alert = 1; (CRY[f.kind] || (KIND[f.kind].hp > 100 ? CRY.horn : CRY.spore))(f); }
    else if (e.type === 'miss') { tone(480, 300, 0.24, 0.06, { at: f, type: 'triangle' }); if (!set.toldMiss) { set.toldMiss = true; tell('적이 나를 놓쳤다. 마지막으로 본 자리를 찾는다', 2.8); } }
    else if (e.type === 'warn') { hiss(1500, 500, 0.16, 0.16, { at: f || e, type: 'bandpass', q: 3 }); tone(340, 250, 0.16, 0.12, { type: 'square', at: f || e }); }
    else if (e.type === 'lose') { const v = viewOf(f); if (v) v.alert = 0; tone(420, 260, 0.2, 0.06, { at: f, type: 'triangle' }); }
    else if (e.type === 'windup') { if (f.kind === 'fox') growl(f, 0); else if (f.kind === 'horn') { hiss(900, 300, 0.3, 0.24, { at: f, a: 0.05 }); hiss(900, 300, 0.3, 0.2, { at: f, w: 0.42, a: 0.05 }); } else tone(380, 1150, 0.85, 0.09, { at: f, a: 0.2 }); }
    else if (e.type === 'leap') { hiss(500, 1600, 0.2, 0.2, { at: f, a: 0.04, type: 'bandpass' }); dust(f.x, 0, f.z, 4, 0.3, 1.6); }
    else if (e.type === 'land') { dust(f.x, 0, f.z, 6, 0.4, 2); hiss(700, 200, 0.12, 0.16, { at: f }); }
    else if (e.type === 'dash') { hiss(300, 900, 0.6, 0.32, { at: f, a: 0.1 }); if (f.kind === 'giant') CRY.giant(f); }
    else if (e.type === 'ram') { const big = !!e.big; chips(e.x, 1, e.z, big ? 26 : 10, big ? 7 : 4); dust(e.x, 0.3, e.z, big ? 30 : 12, 1.2, 4); thud(e, big ? 1 : 0.6); K.quake = Math.max(K.quake, big ? 0.4 : 0.16); if (big) buzz(70); }
    else if (e.type === 'stun') { bell(660, 0.06, 0.1, f); bell(554, 0.06, 0.28, f); if (f.kind === 'giant') say(e.by === 'stone' ? '선돌에 부딪혀 비틀거린다. 지금이다!' : '부딪혀 잠깐 비틀거린다', 2.6); }
    else if (e.type === 'shoot') { tone(900, 320, 0.16, 0.14, { at: f }); puff(f.x, 1.5, f.z, 1, [0.85, 1, 0.4], 0.7, 0.25, 0.8); }
    else if (e.type === 'pop') { const s = e.shot; for (let i = some(16); i > 0; i--) { const a = RND() * TAU, v = fr(0.6, 3); shard(s.x, s.y, s.z, Math.sin(a) * v, fr(-0.4, 2), Math.cos(a) * v, fr(0.4, 0.9), fr(0.05, 0.13), [1, 1, 0.75], [0.6, 0.8, 0.25], { g: -1.5, d: 2 }); } hiss(1700, 500, 0.12, 0.14, { at: s }); }
    else if (e.type === 'slam' || e.type === 'boom') { const big = e.type === 'slam'; dust(e.x, 0.2, e.z, big ? 44 : 22, e.r * 0.6, 5); chips(e.x, 0.4, e.z, big ? 28 : 16, 7); mark(3, e.x, e.z, e.r * 1.25, big && f?.rage ? [0.26, 0.18, 0.1] : [1, 0.75, 0.45], 0.45, (t) => ({ a: 1 - t, p: Math.sqrt(t) })); mark(1, e.x, e.z, e.r * 0.8, [0.4, 0.28, 0.16], 7, (t) => ({ a: Math.min(1, (1 - t) * 3) * 0.7, p: 0 })); thud(e, big ? 1.1 : 0.8); hiss(1200, 70, 0.7, 0.6, { at: e }); K.quake = Math.max(K.quake, (big ? 0.42 : 0.22) / (1 + Math.hypot(P.x - e.x, P.z - e.z) * 0.03)); buzz(big ? 60 : 30); }
    else if (e.type === 'throw') { hiss(400, 1200, 0.3, 0.4, { at: f, a: 0.05 }); }
    else if (e.type === 'rage') { CRY.giant(f); tell('이끼거인이 성났다', 2); K.quake = 0.34; puff(f.x, 3, f.z, 5, [1, 0.35, 0.12], 0.8, 0.8, 0.6); }
    else if (e.type === 'hurt') { HV.hit(); hurtT = 0.85; if (feel().shake) shake = Math.max(shake, 0.24); buzz(35); tone(150, 60, 0.18, 0.45); hiss(900, 200, 0.14, 0.32); }
    else if (e.type === 'down') { HV.fell(); hurtT = 1; charging = false; charge = 0; cleaveCancel(); praise = 0; held = null; say(e.who + '에게 쓰러졌다 · 주운 것은 남는다', 2.2); tone(110, 36, 1.3, 0.55); }
    else if (e.type === 'practiceEnd') { clearSpells(); tell('연습 구역을 벗어나 모의전을 마쳤다',2); }
    else if (e.type === 'wake') { HV.rise(); toStart(); fade(ui.dark, 0.6); tell('마을에서 다시 일어났다', 2.6); bell(523, 0.09, 0); bell(784, 0.09, 0.14); }
    else if (e.type === 'freeze') { set.air.freeze(f, KIND[f.kind].radius, KIND[f.kind].height, e.whole); once('freeze', air.sky === 'cold' ? '한파에는 젖은 적이 얼어붙는다' : '젖었거나 느려진 적은 얼음에 얼어붙는다'); }
    else if (e.type === 'slip') { set.air.slip(f); once('slip', '내달리던 적이 얼음에 미끄러졌다'); }
    else if (e.type === 'home') { if (DigRules.T.fill === 'home') refill(); if (air.home()) WeatherView.save(air.day); if (field.time > 2) { banner('돌아왔다', '마을', 1.5); bell(392, 0.06, 0); bell(587, 0.06, 0.16); } }
    else if (e.type === 'out') { if (field.time > 30) banner('다시 들판으로', PLACE.name + skyName(), 1.8); bell(440, 0.05, 0); bell(659, 0.05, 0.2); bell(880, 0.04, 0.42); }
    else if (e.type === 'take') { gain({ [e.cat]: 1 }); recent = [e.cat, ...recent.filter(c => c !== e.cat)].slice(0, 4); Journey.tell('take', e.cat); const n = 1 + (clock - (set.took || 0) < 0.6 ? set.run = (set.run || 0) + 1 : set.run = 0); set.took = clock; tone(880 * Math.pow(1.122, Math.min(9, n)), 1400 * Math.pow(1.122, Math.min(9, n)), 0.09, 0.11, { type: 'triangle' }); puff(P.x + Math.sin(player.yaw) * -0.8, P.y - 0.4, P.z + Math.cos(player.yaw) * -0.8, 0.5, GOODS[e.cat], 0.5, 0.2); set.lootGlow = 1; set.lootSee = SEE; }
    else if (e.type === 'dodge') { dodgeFx(e); Journey.tell('dodge'); }
  }
  /* 블링크: 떠난 자리에 빛 조각이 남아 가는 쪽으로 빨려 가고, 닿은 자리에서 고리가 퍼진다. 짧은 회피는 먼지만 인다 */
  const PALE = [0.62, 0.86, 1], DEEP = [0.1, 0.32, 0.85];
  function dodgeFx(e) {
    const P = player.pos; if (e.kind === 'step') { HV.play('roll', 0.5, 1.1); dust(P.x, 0, P.z, 7, 0.35, 1.5); }
    else {
      const b = e.to, a = b.from, l = Math.max(0.5, b.d), robe = H.DYES[HV.dyeName].robe.map(v => v * 1.7), O = { d: 3.2 }; HV.play('dash', 0.62, 1.12); tone(260, 1300, 0.12, 0.13, { type: 'triangle' }); tone(1500, 700, 0.16, 0.08, { type: 'sine', w: 0.07 }); buzz(18);
      for (let i = some(34); i > 0; i--) { const y = fr(0.1, 1.9), q = RND() * TAU, r = fr(0.05, 0.34), v = fr(0.4, 1.9) * l; shard(a.x + Math.sin(q) * r, a.y + y, a.z + Math.cos(q) * r, e.ux * v + fr(-0.7, 0.7), fr(-0.3, 0.9), e.uz * v + fr(-0.7, 0.7), fr(0.22, 0.5), fr(0.04, 0.1), i % 3 ? PALE : robe, DEEP, O); }
      for (let i = some(16); i > 0; i--) { const t = RND(), y = fr(0.3, 1.6); shard(mix(a.x, b.x, t) + fr(-0.1, 0.1), mix(a.y, b.y, t) + y, mix(a.z, b.z, t) + fr(-0.1, 0.1), e.ux * 2.5, 0, e.uz * 2.5, fr(0.16, 0.34), fr(0.04, 0.08), PALE, DEEP, O); }
      for (let i = some(18); i > 0; i--) { const q = RND() * TAU, v = fr(1.2, 3.4); shard(b.x + Math.sin(q) * 0.2, b.y + fr(0.1, 1.2), b.z + Math.cos(q) * 0.2, Math.sin(q) * v, fr(0, 1.4), Math.cos(q) * v, fr(0.2, 0.45), fr(0.05, 0.11), PALE, DEEP, O); }
      puff(a.x, a.y + 1, a.z, 0.9, PALE, 0.5, 0.16, 0.6); puff(b.x, b.y + 1, b.z, 1.1, PALE, 0.55, 0.22, 1); if (b.y < 0.2) mark(3, b.x, b.z, 1.5, PALE, 0.34, (t) => ({ a: 1 - t, p: Math.sqrt(t) }));
    }
    // 딱 맞춘 순간도 둘이 다르다. 블링크: 맑은 종 둘과 푸른 가장자리, 짧은 회피: 낮은 종 하나와 호박빛 가장자리
    if (e.perfect) { const low = e.kind === 'step'; if (low) bell(659, 0.1, 0.02); else { bell(1318, 0.09, 0.02); bell(1976, 0.07, 0.1); } ui.slow.classList.toggle('step', low); if (ctl.slow) hiss(1400, 180, 0.42, 0.2, { a: 0.02, type: 'lowpass' }); tell(low ? '아슬아슬하게 피했다' : '딱 맞춰 피했다', 0.9); if (titleT <= 0) praise = 0.9; buzz(40); }
  }
  let dying = null;
  /* 좁은 폰의 재료 칸에는 넷만 들어간다: 방금 얻은 것부터, 모자라면 가진 것, 그래도 모자라면 처음 넷 */
  let recent: string[] = [];
  const lately = (m: Record<string, number>): string[] => { const all = WorkshopRules.MATS as string[], pick = [...recent]; for (const c of [...all.filter(c => m[c] > 0), ...all]) if (pick.length < 4 && !pick.includes(c)) pick.push(c); return pick; };
  view.event = (e) => {
    (globalThis as any).SurimaSheets?.field(K.fx, e);
    const f = e.foe;
    if (f?.mill) { if (e.type === 'hurt' || e.type === 'die') popDamage(f, e.damage); set.mill.event(e); return true; }
    if (e.type === 'hurt') { popDamage(f, e.damage); field.struck(f, null); }
    else if (e.type === 'die') { popDamage(f, e.damage); dying = f; mana = Math.min(WorkshopRules.MANA.max, mana + field.killed(f, e.cause)); dying = null; if (!f.trial) Journey.tell('kill', f.kind);
      else { view.practiceResults[f.kind]='격파'; tell('모의전 완료 · 도감에서 다시 고를 수 있다',3); }
      flick('kill'); killFx(f, e.cause); set.manaGlow = 1; if (field.rested !== f) dropFoe(f.id); if (feel().freeze) K.hold = Math.max(K.hold, 0.05); buzz(25); }
    else if (e.type === 'gauge') { tell('가르기가 준비됐다', 1.6); bell(1046, 0.08, 0); }
    return true;
  };
  view.world = { goal: () => null, integrity: () => 1, strike() {}, crush: (t) => pieces.length ? physEngine.takeCrush(t).map((d, i) => d > 0 && rain ? rain.crushed(t[i][1], t[i][3], t[i][4], d) : d) : t.map(() => 0), mind: (f, dt) => field.mind(f, dt), knocked: (f) => field.knocked(f), move: (f, dx, dy, dz) => field.move(f, dx, dy, dz) };
  const nearPieces = (x, z) => !!awake && Math.hypot(x - set.mid[awake][0], z - set.mid[awake][1]) < set.mid[awake][2] + 4 || raised.some(g => g.on && Math.hypot(x - g.parts[0].home.x, z - g.parts[0].home.z) < 8);
  const IO = {
    rise: () => !stage.seen(), bow: () => !F.world.open, // 처음이면 온 판, 다시 도전할 때는 짧은 판
    wetGround: (x,z) => !!rain && rain.wetAt(x,z) >= SOAK,
    finishPractice() {
      casts.length = 0;
      if (!loan) return;
      const keep = loan;
      loan = null;
      clearSpells();
      loadout.splice(0,4,...keep.plans);
      craftRest = keep.rest;
      mana = keep.mana;
      craftSel = keep.slot;
      pickCraft(keep.cut ? 4 : keep.slot);
    },
    rubble: (x,z) => pieces.some(p => p.disturbed && !p.chunk && !p.burst && p.pos.y > -1 && p.pos.y < 2 && Math.hypot(p.pos.x-x,p.pos.z-z)<2.4),
    walk(x, y, z, dx, dz, r, h) { const dug = earth.near(x + dx, z + dz); if (!dug && (!pieces.length || !nearPieces(x, z))) return null; const o = physEngine.walk(x, y, z, dx, 0, dz, r, h, 0.45); return { x: o[0], z: o[2], floor: o[3], bump: !!o[4], land: dug && o[3] === low(o[0], o[2]) }; }, low,
    smash(x, y, z, r, damage, power) { if (pieces.length) physEngine.damageSphere(x, y, z, r, damage, power, false); }, topple, stone, ram: (x, z, dx, dz, r) => rain.ram(x, z, dx, dz, r), rain: (x, z) => rain.raining(x, z), air: () => air, ice: iceAt, mud: (x, z) => Math.min(mudSlow(x, z), mix(1, RainRules.T.soft.foe, rain.softAt(x, z))),
    wall: (ax, ay, az, bx, by, bz) => pieces.length > 0 && physEngine.ray(ax, ay, az, bx, by, bz, 0.1)[0] >= 0,
    hide: (ax, ay, az, bx, by, bz) => { if (earth.any && DigRules.land(low, ax, ay, az, bx, by, bz, 0) >= 0) return true; if (!pieces.length) return false; const h = physEngine.ray(ax, ay, az, bx, by, bz, 0.02); return h[0] >= 0 && h[0] < 0.98; }, // 적의 눈을 가리는 조각과 쌓은 흙
    drop: (kind, cause) => WorkshopRules.drop(kind, cause === 'crush' && dying ? crusherOf(dying) : dying && dying.burn > 0 ? 'burn' : null), /* 불에 타는 채로 쓰러지면 하나가 숯으로 바뀐다 */
  };

  /* ============================================================ 본체가 묻는 것 ============================================================ */
  view.busy = () => !field || field.phase === 'down' || !!field.scene;
  view.manaRate = () => field.manaRate();
  view.atHome = () => !!field && field.inVillage;
  // 얼음 위에서는 가던 쪽으로 미끄러지고, 바람을 등지면 조금 빠르고 마주 걸으면 조금 느리다. 날씨가 없으면 하던 그대로다
  function skid(vx, vz, wade, slick, push, dt) {
    const g = push ? 0 : air.gust(), l = Math.hypot(vx, vz), k = wade * (g > 0 && l > 0.1 ? 1 + WeatherRules.T.gale.walk * g * (vx * air.wind.x + vz * air.wind.z) / l : 1); vx *= k; vz *= k;
    if (slick > 0.01) { const t = Math.min(1, dt * 14 * mix(1, WeatherRules.T.cold.grip, slick)); vx = slide.x + (vx - slide.x) * t; vz = slide.z + (vz - slide.z) * t; } slide.x = vx; slide.z = vz; return [vx, vz];
  }
  view.move = (dt) => {
    const push = field.pushOf(dt), slick = feet() - low(player.pos.x, player.pos.z) < 0.1 && !push ? iceAt(player.pos.x, player.pos.z) : 0, wade = inStream(player.pos.x, player.pos.z) && feet() < 0.1 ? mix(0.62, 1, air.frost()) : feet() - low(player.pos.x, player.pos.z) < 0.1 && !push ? mix(1, RainRules.T.soft.hero, rain.softAt(player.pos.x, player.pos.z)) : 1, [vx, vz] = skid(push ? push[0] : player.vel.x, push ? push[1] : player.vel.z, wade * (push ? 1 : field.drag), slick, push, dt), was = feet();
    const o = physEngine.walk(player.pos.x, was, player.pos.z, vx * dt, player.vel.y * dt, vz * dt, BODY.r, BODY.h, BODY.step);
    if (player.onGround && Math.abs(o[1] - was) > 0.02 && Math.abs(o[1] - was) < 0.5) eyeY += o[1] - was;
    if (player.onGround && player.vel.y <= 0 && o[1] - o[3] < 0.36) { if (o[1] > o[3]) eyeY -= o[1] - o[3]; o[1] = o[3]; }
    const by = field.aside(o[0], o[2]); if (by) { o[0] = by.x; o[2] = by.z; } const s = F.slide(o[0], o[2], BODY.r, o[1]); player.pos.set(s.x, Math.max(low(s.x, s.z), o[1]) + BODY.eye, s.z); if (o[1] <= o[3] + 1e-6 && player.vel.y <= 0) { player.vel.y = 0; player.onGround = true; } else player.onGround = false;
    field.tick(dt); if (soon > 0) { soon -= dt; if (field.dodgeRest <= 0) view.roll(); }
  };
  view.hit = (p, radius, vel, dt) => {
    const k = vel ? dt : 0, ax = p.x - (vel ? vel.x * k : 0), ay = p.y - (vel ? vel.y * k : 0), az = p.z - (vel ? vel.z * k : 0); let t = pieces.length ? physEngine.ray(ax, ay, az, p.x, p.y, p.z, radius)[0] : -1; const q = F.trace(ax, ay, az, p.x, p.y, p.z, radius * 0.5); if (q >= 0 && (t < 0 || q < t)) t = q; const g = low(p.x, p.z);
    if (earth.any && vel) { const s = DigRules.land(low, ax, ay, az, p.x, p.y, p.z, radius + 0.02); if (s >= 0 && (t < 0 || s < t)) { const x = mix(ax, p.x, s), z = mix(az, p.z, s); return new THREE.Vector3(x, 0.05 + low(x, z), z); } } // 한 프레임에 1 m 넘게 나는 탄이 좁은 둔덕을 건너뛰지 않는다
    if (t >= 0) return new THREE.Vector3(mix(ax, p.x, t), Math.max(0.05 + Math.min(0, g), mix(ay, p.y, t)), mix(az, p.z, t)); if (p.y <= radius + 0.02 + g) { const s = ay > p.y ? clamp((ay - radius - 0.02 - g) / (ay - p.y), 0, 1) : 1; return new THREE.Vector3(mix(ax, p.x, s), 0.05 + g, mix(az, p.z, s)); } return null; // 한 프레임 안에서 땅에 닿은 바로 그 자리
  };
  view.clampSpot = (eye, s) => { const dx = s.x - eye.x, dz = s.z - eye.z, l = Math.hypot(dx, dz); if (l < 0.01) return s; let d = 0; while (d < l) { const n = Math.min(l, d + 1.2); if (F.edge(eye.x + dx / l * n, eye.z + dz / l * n) > -0.4) break; d = n; } return s.set(eye.x + dx / l * d, 0, eye.z + dz / l * d); };
  /* 피하기 단추. 가는 쪽으로, 멈춰 있으면 뒤로. 마력이 모자라거나 코앞이 막혀 있으면 짧은 회피가 나간다 */
  const PROBE = {
    pass(x, y, z, dx, dz, lift) { if (!pieces.length) return true; const o = physEngine.walk(x, y, z, dx, 0, dz, BODY.r - 0.03, BODY.h, lift); return Math.abs(o[0] - x - dx) < 0.004 && Math.abs(o[2] - z - dz) < 0.004; },
    stand(x, y, z, lift) {
      for (const f of run.foes) if (!f.dead && Math.hypot(f.x - x, f.z - z) < KIND[f.kind].radius + BODY.r && y < f.y + KIND[f.kind].height) return null; if (field.aside(x, z)) return null; // 적은 지나가지만, 적 속에 서지는 않는다
      if (!pieces.length && !earth.any) return player.onGround ? 0 : y; let o = physEngine.walk(x, y, z, 0, 0, 0, BODY.r, BODY.h, lift); if (o[4]) return null; const h = player.onGround ? o[3] : Math.max(y, o[3]); o = physEngine.walk(x, h, z, 0, 0, 0, BODY.r, BODY.h, 0.02); return o[4] ? null : h;
    },
  };
  let soon = 0; // 다시 쓸 수 있기 직전에 누른 회피는 잊지 않고 내보낸다
  view.roll = () => {
    if (!field || !playing || cleave.on || field.scene || field.phase !== 'play') return null; if (field.dodgeRest > 0) { if (field.dodgeRest < 0.15) soon = 0.2; return null; } soon = 0; let mx = joyVec.x, mz = joyVec.y; if (!joyVec.mag) { mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); } if (!mx && !mz) mz = 1;
    const s = Math.sin(player.yaw), c = Math.cos(player.yaw), l = Math.hypot(mx, mz), ux = (mx * c + mz * s) / l, uz = (-mx * s + mz * c) / l, P = player.pos, from = { x: P.x, y: feet(), z: P.z, ground: player.onGround }, to = mana >= F.BLINK.mana ? F.blinkTo(from, ux, uz, PROBE) : null;
    const o = field.dodge(ux, uz, !!to && to.d >= 1, (x, z) => Object.assign(x === ux && z === uz ? to : F.blinkTo(from, x, z, PROBE), { from })); if (!o) return null; const b = o.to; // 덤비는 적 쪽이면 규칙이 방향을 조금 튼다
    if (o.kind === 'step') HV.dodged(o.ux, o.uz, F.STEP.time + 0.1);
    else { mana -= F.BLINK.mana; P.set(b.x, b.y + BODY.eye, b.z); player.vel.y = from.ground ? 0 : Math.max(0, player.vel.y * 0.3); eyeY = 0; wasAt = [P.x, P.z]; HV.blinked(b.x - from.x, b.y - from.y, b.z - from.z); if (charging) charge *= 0.5; }
    return o;
  };
  view.runs = () => (!joyVec.mag || joyVec.mag > 0.92) && !keys.KeyC; // 폰은 끝까지 밀면 달린다. PC는 늘 달리고, C를 누르는 동안 살금살금 걷는다 (Shift는 블링크)
  view.chargeRate = () => field && field.slow > 0 ? F.SLOW.charge :
    field && field.quickUntil > field.time ? Isle.link.charge : 1;
  view.time = (wdt, dt) => { if (K.hold > 0) { K.hold -= dt; if (K.hold <= 0 || dt > 0.03) K.hold = 0; return 0; } return field && field.slow > 0 && ctl.slow ? wdt * F.SLOW.rate : wdt; };
  view.dress = (u, kind, cast, o) => { DV.dress(u, kind, cast, o); u.den.cast = cast; return u; };
  view.splash = (cast, at, r, size, dir) => { if (size >= 1 || !cast.at) cast.at = { x: at.x, y: at.y, z: at.z }; if (field) scar(cast, at, r, size, dir); DV.splash(cast, at, r, size, dir); if (field && size > 0) {
      field.noiseAt(at.x, at.z, SPLASH);
      if (at.y - low(at.x,at.z) <= 1.4) field.sweep(cast.plan.prop,at.x,at.z,r);
    } if (!air || !(size > 0) || at.y - low(at.x, at.z) > 1.4) return; const p = WorkshopRules.PROPS[cast.plan.prop]; if (p.ignite) air.ignite(at.x, at.z); else if (p.extinguish) air.douse(at.x, at.z, r); };
  view.cast = (cast) => { let broke = 0; for (const p of pieces) if (p.disturbed) broke++; const a = aimedFoe(); casts.push({ cast, t: 0, broke, aimed: !!a }); Journey.tell('cast'); };
  for (const k of ['bolt', 'pool', 'trail', 'castFlash', 'particle', 'mark', 'landed', 'drawn']) view[k] = (...a) => DV[k](...a);
  let justSkipped = false; view.skip = () => { if (!field || !field.skip()) return; justSkipped = true; stage.sync(); }; Object.defineProperty(view, 'intro', { get: () => !!field && !!field.scene }); view.bus = () => (view.on && K.bus() ? K.bus().dry : null); view.dropFoe = dropFoe;
  /* ---------------- 주인공과 카메라 ---------------- */
  /* 조준 도움(폰)과 붙들기. 겨누는 동안 화면 가운데에서 12도 안에 있는 적이나 서 있는 기둥 쪽으로 카메라를 살짝 당긴다. 쏜 것을 휘게 하지는 않는다
     긋는 손가락의 방향에 있는 것을 먼저 고르고, 거슬러 끌면 놓아준다. 붙들기는 적을 톡 치거나(폰) 가운데 버튼(PC)으로 건다 */
  const HELP = { angle: 12 * Math.PI / 180, near: 2.5, far: 42, hold: 6, look: 2, most: 0.95, loose: 0.3 }; let lock = null, posts = [], postT = 0, lastYaw = null, lastPitch = 0, pullX = 0, pullY = 0, helped = null;
  const aimReset = () => { lock = null; posts = []; postT = 0; lastYaw = null; pullX = pullY = 0; helped = null; soon = 0; ui.lock.classList.remove('on'); }, turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // 서 있는 기둥: 선돌, 망루의 돌기둥, 나무줄기. 조각을 세로로 묶는다
  function standing() {
    const by = new Map(); for (const p of pieces) { const k = p.den && p.den.kind, id = k === 'slab' || k === 'drum' ? k + Math.round(p.home.x / 1.4) + ',' + Math.round(p.home.z / 1.4) : p.baseMat === MAT.trunk ? 't' + p.struct : null; if (id === null || !stands(p) || Math.hypot(p.pos.x - player.pos.x, p.pos.z - player.pos.z) > HELP.far) continue; const y0 = p.pos.y - p.half.y, y1 = p.pos.y + p.half.y, g = by.get(id); if (!g) by.set(id, { x: p.pos.x, z: p.pos.z, y0, y1, r: Math.max(p.half.x, p.half.z), n: 1 }); else { g.x += (p.pos.x - g.x) / ++g.n; g.z += (p.pos.z - g.z) / g.n; g.y0 = Math.min(g.y0, y0); g.y1 = Math.max(g.y1, y1); } }
    const out = [...by.values()].filter(g => g.y1 - g.y0 > 1.2 && g.y0 < 1.5);
    if (Journey.breaking()) for (const p of pieces) if (p.den && p.den.kind === 'crate' && !p.den.hide && stands(p)) out.push({ x: p.pos.x, z: p.pos.z, y0: p.pos.y - p.half.y * 0.5, y1: p.pos.y + p.half.y * 0.5, r: p.half.x, n: 1 }); // 첫 안내가 상자 더미를 부수라고 하는 동안에는 상자도 당긴다. 낮아서 그냥 쏘면 위로 지나간다
    return out;
  }
  // 카메라에서 볼 때 화면 가운데에서 대상까지 돌려야 하는 각. 세로로는 대상의 몸통 어디든 좋다
  function errTo(o, g) { const x = g.x - o.x, z = g.z - o.z, l = Math.hypot(x, z) || 1e-6, a = turnTo(Math.atan2(-x, -z) - player.yaw), slack = Math.atan(g.r * 0.4 / l), p0 = Math.atan2(g.y0 - o.y, l), p1 = Math.atan2(g.y1 - o.y, l), dp = clamp(player.pitch, p0, p1) - player.pitch, dy = Math.sign(a) * Math.max(0, Math.abs(a) - slack); return { dy, dp, l, a: Math.hypot(dy * Math.cos(player.pitch), dp) }; }
  const bodyOf = (f) => ({ x: f.x, z: f.z, y0: f.y + KIND[f.kind].height * 0.3, y1: f.y + KIND[f.kind].height * 0.8, r: KIND[f.kind].radius, f });
  // 이때 camera.position은 본체가 주인공의 눈에 돌려놓은 자리다. 화면에 보인 카메라의 자리는 HV.cam에 있다
  const bolting = () => (view.wild.spell as any) === 'bolt' || !!bolt && !!bolt.casting && bolt.casting.spell === 'bolt'; // 번개 화살을 겨누거나 외우는 중
  function assist(dt) {
    const du = lastYaw === null ? 0 : turnTo(player.yaw - lastYaw), dv = lastYaw === null ? 0 : player.pitch - lastPitch, fadeK = Math.exp(-dt / 0.12); pullX = pullX * fadeK + du; pullY = pullY * fadeK + dv; helped = null; const o = { x: player.pos.x, y: heroY() + H.PIVOT, z: player.pos.z }, eye = HV.cam; let e = null, k = 0, most = HELP.most;
    if (lock) { const d = Math.hypot(lock.x - player.pos.x, lock.z - player.pos.z); if (lock.dead || field.phase !== 'play' || d > 48 || Math.hypot(pullX, pullY) > HELP.loose) lock = null; else { e = errTo(eye, { ...bodyOf(lock), y0: lock.y + KIND[lock.kind].height * 0.5, y1: lock.y + KIND[lock.kind].height * 0.66 }); k = 8; most = 5; helped = lock; } }
    else if (IS_TOUCH && ctl.help && (charging || lookId !== null || bolting()) && !cleaveMode() && field.phase === 'play') {
      if ((postT -= dt) <= 0) { postT = 0.4; posts = standing(); } const pull = Math.hypot(pullX, pullY), list = []; for (const g of [...run.foes.filter(f => !f.dead).map(bodyOf), ...posts]) { const q = errTo(eye, g), far = Math.hypot(g.x - player.pos.x, g.z - player.pos.z); if (q.a > HELP.angle || far < HELP.near || far > HELP.far) continue; let s = q.a + (g.f ? 0 : 0.03); if (pull > 0.004 && q.a > 0.002) { const c = (pullX * q.dy + pullY * q.dp) / (pull * Math.hypot(q.dy, q.dp) || 1); if (c < -0.2) continue; s *= 1 - 0.45 * c; } list.push([s, g, q]); }
      list.sort((a, b) => a[0] - b[0]); for (const [, g, q] of list.slice(0, 3)) { const y = clamp(eye.y + Math.tan(player.pitch) * q.l, g.y0, g.y1), l = Math.hypot(g.x - o.x, y - o.y, g.z - o.z), w = wallOn(o.x, o.y, o.z, g.x, y, g.z, 0.05); if (w >= 0 && w * l < l - g.r - 0.7) continue; e = q; helped = g.f || g; break; } k = charging || bolting() ? HELP.hold : HELP.look; if (!charging && !bolting()) most *= 0.4;
    }
    if (e) { const s = 1 - Math.exp(-k * dt), l = Math.hypot(e.dy, e.dp), m = l * s > most * dt ? most * dt / l : s; player.yaw += e.dy * m; player.pitch = clamp(player.pitch + e.dp * m, -1.45, 1.45); } lastYaw = player.yaw; lastPitch = player.pitch;
  }
  // 붙들기를 걸거나 푼다. 자리를 주면(폰의 톡) 그 둘레의 적, 없으면 화면 가운데에 가장 가까운 적
  view.hold = (x, y) => {
    if (!field || !playing || field.phase !== 'play') return null; const tap = x !== undefined; if (lock && !tap) { lock = null; return null; } let best = null, bs = 1e9; const o = aimRay();
    for (const f of run.foes) { if (f.dead || Math.hypot(f.x - player.pos.x, f.z - player.pos.z) > 45) continue; const g = bodyOf(f); let s; if (tap) { const h = KIND[f.kind].height; _sp.set(f.x, f.y + h * 0.5, f.z).project(camera); if (_sp.z > 1) continue; const px = (_sp.x + 1) / 2 * innerWidth, py = (1 - _sp.y) / 2 * innerHeight; _sp.set(f.x, f.y + h, f.z).project(camera); const half = Math.abs((1 - _sp.y) / 2 * innerHeight - py); s = Math.max(0, Math.hypot(px - x, (py - y) * 0.8) - half) ; if (s > 34) continue; } else { s = errTo(camera.position, g).a; if (s > 0.6) continue; } if (s < bs && F.trace(o.x, o.y, o.z, f.x, f.y + 1, f.z, 0.05) < 0) { bs = s; best = f; } }
    if (!best) return null; if (best === lock) { lock = null; return null; } lock = best; pullX = pullY = 0; K.tone(880, 0.05, 0.05); return best;
  };
  function lockMark() { const on = !!lock && !lock.dead; let v = false; if (on) { const k = KIND[lock.kind], s = BIG[lock.kind] || 1; _sp.set(lock.x, lock.y + k.height * 0.55, lock.z).project(camera); if (_sp.z < 1) { const x = (_sp.x + 1) / 2 * innerWidth, y = (1 - _sp.y) / 2 * innerHeight; _sp.set(lock.x, lock.y + k.height * 1.1 * s, lock.z).project(camera); const r = clamp(Math.abs((1 - _sp.y) / 2 * innerHeight - y) * 1.15, 18, 120); ui.lock.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; ui.lock.style.setProperty('--r', r.toFixed(0) + 'px'); v = true; } } if (ui.lock.on !== v) { ui.lock.on = v; ui.lock.classList.toggle('on', v); } }
  let tapAt = null; canvasTap();
  function canvasTap() { const c = document.querySelector('canvas'); if (!c) return; c.addEventListener('pointerdown', (e) => { tapAt = view.on && playing && e.pointerType !== 'mouse' && !cleaveMode() ? [e.pointerId, e.clientX, e.clientY, performance.now()] : null; }); c.addEventListener('pointerup', (e) => { const t = tapAt; if (!t || t[0] !== e.pointerId) return; tapAt = null; if (view.on && performance.now() - t[3] < 260 && Math.hypot(e.clientX - t[1], e.clientY - t[2]) < 12) view.hold(e.clientX, e.clientY); }); document.addEventListener('mousedown', (e) => { if (view.on && playing && e.button === 1) { e.preventDefault(); view.hold(); } }); }
  const heroY = () => feet() - eyeY + (set.dip || 0), ground = (x, z) => F.edge(x, z) > 0 ? F.groundY(x, z) : low(x, z);
  const heroAt = () => { const V = field.pushOf(1 / 60), still = V ? V : [player.vel.x, player.vel.z]; return { x: player.pos.x, y: heroY(), z: player.pos.z, vx: still[0], vz: still[1], vy: player.onGround ? 0 : player.vel.y, ground: player.onGround, yaw: player.yaw + Math.PI, pitch: player.pitch, high: Math.max(0, feet()), charging: charging && charge > 0, charge }; };
  // 카메라와 주인공 사이: 0~1. 조각과 굵은 나무·바위·비탈에 막힌다. 날아다니는 작은 조각과 가는 선돌은 지나친다
  // 선돌에도 막히면, 선돌을 등질 때 카메라가 주인공 몸속까지 당겨져 주인공이 사라지고 다가온 적만 화면을 채운다. 대신 선돌을 비치게 한다
  const isStone = (p) => !!p.den && p.den.kind === 'slab', thinOne = (p) => isStone(p) || p.state === 'active' && p.half.length() < 1.1;
  const wide = (ax, ay, az, bx, by, bz, r) => F.sight(ax, ay, az, bx, by, bz, r, 1.2);
  function sight(ax, ay, az, bx, by, bz, r) {
    let t = F.sight(ax, ay, az, bx, by, bz, r, 0.75), f = 0; const l = Math.hypot(bx - ax, by - ay, bz - az); if (!pieces.length || l < 1e-3) return t;
    for (let i = 0; i < 12 && f < t; i++) { const [h, n] = physEngine.ray(mix(ax, bx, f), mix(ay, by, f), mix(az, bz, f), bx, by, bz, r); if (h < 0) break; const at = f + (1 - f) * h, p = pieces[n]; if (p && thinOne(p)) { f = Math.min(1, at + 0.5 / l); continue; } t = Math.min(t, at); break; }
    return t;
  }
  // 카메라와 주인공 사이에 끼어든 것은 성글게 비친다
  const LOW = [[F.GATE.x, F.GATE.z, 7], [F.STALL.x, F.STALL.z, 6]];
  function seeThrough(c, dt) {
    const P = player.pos, e = L.U.uSee.value, y = heroY() + 1.1; e.set(P.x, y, P.z, 0.95); const dx = c.x - P.x, dz = c.z - P.z, l = Math.hypot(dx, dz) || 1, by = (x, z, r) => { const t = clamp(((x - P.x) * dx + (z - P.z) * dz) / (l * l), 0, 1); return t > 0.02 && Math.hypot(x - P.x - dx * t, z - P.z - dz * t) < r; };
    let foe = false; for (const f of run.foes) if (!f.dead && by(f.x, f.z, KIND[f.kind].radius + 1.1)) { foe = true; break; } L.see(set.beasts, foe); const near = LOW.some(q => by(q[0], q[1], q[2])); if (near !== set.lowSeen) { set.lowSeen = near; for (const m of set.land.statics) L.see(m, near); }
    // 큰 조각도 본다: 카메라는 어깨 옆에서 보므로, 카메라 길이 트여 있어도 기우는 선돌이 주인공만 가릴 수 있다
    const between = (p) => { const x = p.pos.x - P.x, z = p.pos.z - P.z, t = (x * dx + z * dz) / (l * l); return t > 0.02 && t < 0.97 && p.pos.y + p.half.length() > y - 1 && Math.hypot(x - dx * t, z - dz * t) < Math.hypot(p.half.x, p.half.z) + 0.3; };
    let hid = false, col = false; for (const p of pieces) { if (isStone(p)) { if (!col && between(p)) hid = col = true; } else if (!hid && (p.state === 'active' && p.half.length() < 1.1 && by(p.pos.x, p.pos.z, 1.4) || between(p))) hid = true; }
    const u = set.col; u.value = dt > 0 ? H.near(u.value, col ? 1 : 0, 9, dt) : col ? 1 : 0; if (!col && u.value < 0.02) u.value = 0; hid = hid || u.value > 0; L.see(set.props, hid); L.see(set.town, hid);
  }
  // 땅에 놓는 마법의 자리: 풀과 햇빛 위에서도 보이게 흰 줄에 어두운 테를 두르고 안을 옅게 채운다. 본편의 고리에 붙어 함께 움직인다
  function ringOn() {
    const m = craftKit.mark; if (!set.ring) set.ring = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uC: { value: m.material.color }, uTime: K.U.uTime }, vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vP; uniform vec3 uC; uniform float uTime; void main() { float d = length(vP), w = max(fwidth(d), 0.004), e = abs(d - 1.0), l = 1.0 - smoothstep(1.1 * w, 2.1 * w, e), o = 1.0 - smoothstep(2.6 * w, 4.2 * w, e), a = atan(vP.y, vP.x), s = step(0.35, fract(a * 1.2732 + uTime * 0.25)), f = d < 1.0 ? 0.13 + 0.2 * d * d * d : 0.0; vec3 c = mix(uC * 1.2, vec3(1.0, 0.97, 0.88), l); c = mix(c, vec3(0.09, 0.05, 0.03), (1.0 - l) * o); float k = max(f, max(l * (0.55 + 0.45 * s), o * 0.6)); if (k < 0.01) discard; gl_FragColor = vec4(c, k); }' }));
    set.ring.renderOrder = 6; if (set.ring.parent !== m) m.add(set.ring);
  }
  let wasAt = null, stepK = 0;
  view.camera = (dt) => {
    stage.sync(); { const a = stage.aim(); if (a) { player.yaw = a.yaw; player.pitch = a.pitch; lastYaw = null; } } // 장면이 끝나면 거인을 보고 있다. 끝까지 보든 건너뛰든 같다
    if (!ctl.shake && shake > 0) { shake = 0; camera.position.copy(player.pos); camera.rotation.z = 0; } // 본체가 이미 흔든 것까지 되돌린다
    const P = player.pos, sx = camera.position.x - P.x, sy = camera.position.y - P.y, sz = camera.position.z - P.z, tilt = camera.rotation.z; if (dt > 0) frameT = mix(frameT, clamp(dt, 0.005, 0.05), 0.2); // sx·sy·sz: 본체가 더한 흔들림
    eyeY *= Math.max(0, 1 - dt * 14); const jump = !wasAt || Math.hypot(P.x - wasAt[0], P.z - wasAt[1]) > 4; set.dip = mix(jump ? 0 : set.dip || 0, Math.min(0, F.groundY(P.x, P.z)) * 0.8 * clamp(1 - feet() * 3, 0, 1), jump ? 1 : Math.min(1, dt * 7)); wasAt = [P.x, P.z];
    const frozen = cleave.on || cleave.fire; if (dt > 0 && playing && !frozen && K.hold <= 0 && !field.scene) assist(dt); const still = frozen || K.hold > 0 || (!playing && field.phase === 'play' && started), h = heroAt(); if (jump) HV.reset(h.x, h.y, h.z, h.yaw); HV.step(still ? 0 : dt, h); if (HV.state.stepped && player.onGround && playing) footstep();
    if (HV.state.landed) { const k = HV.state.landed; HV.state.landed = 0; if (k > 0.3) { HV.play('land', 0.5, 0.9); step2(k); } }
    if (field.phase === 'down') fade(ui.dark, ease((1 - field.down) / 0.8)); else { const o = +ui.dark.dataset.o || 0; if (o > 0) fade(ui.dark, Math.max(0, o - dt * 1.6)); }
    const p = curPlan(), sp = Math.hypot(h.vx, h.vz), kick = K.kick; if (kick > 0) K.kick = Math.max(0, kick - dt); const c = frozen && !jump ? HV.cam : HV.look(jump ? 0 : dt, { x: h.x, y: h.y, z: h.z, yaw: player.yaw, pitch: player.pitch, fight: field.calm < 2.5, place: charging && charge > 0.05 && !!p && (p.form === 'erupt' || p.form === 'whirl' || p.form === 'wall'), down: field.phase === 'down' ? 1 : 0, more: clamp((sp - 6.5) * 0.7, 0, 3) + (kick > 0 ? 2.5 * Math.sin(Math.PI * (1 - kick / 0.4)) : 0) - 1.5 * K.gather, sight, wide, floor: ground });
    camera.position.set(c.x + sx * 0.6, c.y + sy * 0.6, c.z + sz * 0.6); camera.rotation.set(player.pitch, player.yaw, tilt); stage.look(sx * 0.6, sy * 0.6, sz * 0.6, tilt); wand.visible = false; wandBase.s = camera.aspect < 1 ? 1.5 : 1.15; if (!frozen) seeThrough(c, dt);
  };
  // 발소리: 발이 땅에 닿는 때에 맞춘다. 물에서는 첨벙인다
  const STEPS = ['step0', 'step1', 'step2', 'step3', 'step4'];
  function step2(k) { dust(player.pos.x, heroY(), player.pos.z, 5, 0.35, 1.4 + k); tone(80, 42, 0.12, 0.22); }
  function footstep() {
    const P = player.pos, wet = F.streamD(P.x, P.z) < F.STREAM_HALF, sp = Math.hypot(player.vel.x, player.vel.z), v = clamp(sp / 10, 0.3, 1); stepK = (stepK + 1 + (RND() * 3 | 0)) % 5; if (wet) { hiss(1500, 500, 0.16, 0.12); for (let i = some(9); i > 0; i--) shard(P.x + fr(-0.3, 0.3), 0, P.z + fr(-0.3, 0.3), fr(-1.2, 1.2), fr(1.4, 3), fr(-1.2, 1.2), 0.5, fr(0.04, 0.1), pal.water[0], pal.water[3], { g: -12 }); return; }
    HV.play(STEPS[stepK], 0.34 * v, fr(0.86, 1.02), 2600); if (sp > 8) for (let i = some(3); i > 0; i--) shard(P.x + fr(-0.2, 0.2), heroY() + 0.05, P.z + fr(-0.2, 0.2), -player.vel.x * 0.12 + fr(-0.4, 0.4), fr(0.5, 1.2), -player.vel.z * 0.12 + fr(-0.4, 0.4), 0.45, fr(0.05, 0.11), rgbOf('#a08a6a'), rgbOf('#5b4d3f'), { g: -2, d: 2 });
  }
  function toStart() { field.leave(); stage.sync(); placeAt(F.START); wasAt = null; mana = WorkshopRules.MANA.max; eyeY = 0; stepCells(9); }
  // 일시정지 화면의 '마을로 돌아가기'
  view.tell = tell;
  view.goHome = () => { field.clearPractice(); clearSpells(); field.shots.length = 0; toStart(); tell('마을로 돌아왔다', 2); };

  /* ---------------- 매 프레임 ---------------- */
  // 적의 눈과 귀에 넘기는 주인공: 자리, 걸음, 카메라가 보는 쪽과 가로로 보이는 각도의 절반
  const SPLASH = 10; // 마법이 터지는 소리가 들리는 거리(m). 뛰는 소리(8)보다 조금 멀리, 무너지는 소리(25)보다 훨씬 가까이. 빗맞힌 마법으로 한 마리를 부를 수 있다
  const half = () => Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect), face = () => Math.atan2(Math.sin(player.yaw + Math.PI), Math.cos(player.yaw + Math.PI));
  function meNow() { const v = Math.hypot(player.vel.x, player.vel.z); return { x: player.pos.x, y: feet(), z: player.pos.z, gait: v < 0.6 ? 'still' as const : v > 8 ? 'run' as const : 'walk' as const, eye: { x: camera.position.x, z: camera.position.z, face: face(), half: half() } }; }
  /* 미니맵에 넘기는 것. 모르는 적은 넘기지 않는다. 부술 수 있는 것은 0.5초에 한 번 다시 센다 */
  let breaks = [], breakT = 0; const HOW = { drop: {} as Record<string, string> }; for (const c in WorkshopRules.CATS) HOW.drop[c] = WorkshopRules.CATS[c].css;
  function standingNow() { const by = new Map<string, any>(); for (const s of F.SPOTS) for (const p of cells[s.id].list) { if (p.frag || p.disturbed || p.chunk) continue; const big = p.den && (p.den.kind === 'slab' || p.den.kind === 'drum'), k = Math.round(p.home.x / 1.4) + ',' + Math.round(p.home.z / 1.4), g = by.get(k); if (!g) by.set(k, { x: p.home.x, z: p.home.z, big: !!big }); else if (big) g.big = true; } return [...by.values()]; }
  const mapShot = () => { const all = field.sense.minds.filter(m => m.mark && !m.foe.dead); return { x: player.pos.x, z: player.pos.z, face: face(), half: half(), hidden: field.hidden && field.phase === 'play', found, foes: all.map(m => ({ x: m.foe.x, z: m.foe.z, mark: m.mark })), drops: field.drops.map(d => ({ x: d.x, z: d.z, color: HOW.drop[d.cat] })), breaks, threats: field.phase === 'play' ? field.sense.threats() : [] }; };
  function mapFrame(dt) { if ((breakT -= dt) <= 0) { breakT = 0.5; breaks = standingNow(); } set.map.frame(mapShot()); }
  /* ---------------- 비·돌기둥·등 떠밀기: 누르는 동안 자리를 보이고, 떼면 쓴다 ---------------- */
  const lookNow = (dx = 0, dz = 0): Look => { const s = view.spot({ form: 'erupt' }), P = player.pos, a = player.yaw, x = s.x + Math.cos(a) * dx - Math.sin(a) * dz, z = s.z - Math.sin(a) * dx - Math.cos(a) * dz, l = Math.hypot(x - P.x, z - P.z); return { x: P.x, z: P.z, ux: l > 0.5 ? (x - P.x) / l : -Math.sin(a), uz: l > 0.5 ? (z - P.z) / l : -Math.cos(a), px: x, pz: z, drag: dx !== 0 || dz !== 0 } as Look; };
  const canWild = () => view.on && playing && !!rain && field.phase === 'play' && !field.scene && !cleave.on && !shop.open;
  // 쓸 수 없는 까닭. 쓸 수 있으면 ''
  type Wild = Spell | 'bolt' | 'thunder'; const isBolt = (s: Wild): s is 'bolt' | 'thunder' => s === 'bolt' || s === 'thunder', busy = () => !!rain.casting || !!bolt.casting; // 들판 마법은 한 번에 하나만 외운다
  function wildWhy(spell: Wild, k?: Look) { if (busy()) return 'busy'; const w = isBolt(spell) ? bolt.why(spell, mana) : rain.why(spell, mana, k); if (w) return w; if (field.inVillage) return 'town'; if (spell === 'stone' && k) { const s = rain.spot(spell, k); if (!roomAt(s.x, s.z)) return 'room'; } return ''; }
  function wildCast(spell: Wild, k: Look) {
    const why = wildWhy(spell, k); if (why) { say(({ busy: '아직 외우는 중이다', rest: '아직 다시 쓸 수 없다', mana: '마력이 모자란다', room: '여기에는 돌기둥을 세울 수 없다', town: '마을에서는 쓰지 않는다' } as Record<string, string>)[why], 1.2); buzz(8); return false; }
    if (isBolt(spell)) { mana -= bolt.cast(spell, k); field.calm = Math.min(field.calm, 1.2); const d = aimDir(); HV.fire({ ...heroAt(), yaw: spell === 'bolt' ? Math.atan2(d.x, d.z) : Math.atan2(k.ux, k.uz), pitch: spell === 'bolt' ? Math.asin(clamp(d.y, -1, 1)) : 1 }); wandFlash = 1; return true; }
    mana -= rain.cast(spell, k); field.calm = Math.min(field.calm, 1.2); HV.fire({ ...heroAt(), yaw: Math.atan2(k.ux, k.uz), pitch: spell === 'rain' ? 1 : spell === 'stone' ? -0.5 : 0 }); wandFlash = 0.7; return true;
  }
  // 번개를 겨누는 중이면 맞을 적과 옮아갈 차례를 보인다
  const boltShown = () => { const a = view.wild.shown() as any; if (!a || !isBolt(a.spell)) return null; return { spell: a.spell, ok: a.ok, aim: a.spell === 'bolt' ? boltAim() : undefined, look: a.look }; };
  const told: Record<string, boolean> = {}, hints: { text: string; t: number }[] = [], once = (id: string, text: string, wait = 0.7) => { if (told[id]) return; told[id] = true; hints.push({ text, t: Math.max(wait, ...hints.map(h => h.t + 3.2)) }); }; // 처음 한 번만 알려 준다. 번개가 다 옮아간 뒤에 뜨고, 적이 소리를 들었다는 말에 덮이지 않는다
  function onBolt(e) {
    set.bolt.event(e); if (e.type === 'bolt' || e.type === 'strike') field.noiseAt(e.x, e.z, 'crash');
    if (e.type === 'bolt' && !e.foe) { field.stats.miss = (field.stats.miss || 0) + 1; flick('miss'); }
    else if (e.type === 'bolt' && e.hops) once('hop', '젖은 적에게 닿은 번개는 옆의 젖은 적에게 옮아간다');
    else if (e.type === 'strike' && e.hops) once('hop', '젖은 땅에 떨어진 번개는 젖은 적에게 옮아간다');
    else if (e.type === 'dry' && run.foes.some(f => !f.dead && f !== e.foe && Math.hypot(f.x - e.x, f.z - e.z) < BoltRules.T.chain.reach)) once('dry', '마른 적에게는 번개가 옮아가지 않는다. 물이나 비로 적셔 보자');
    if ((e.type === 'hit' || e.type === 'hop') && e.strong) once('strong', '비 오는 곳에서는 번개가 더 세다');
    if (e.type === 'hit' || e.type === 'hop') { if (crossKind !== 'kill' || cross <= 0) flick('hit'); }
  }
  view.wild = RainView.aiming({ look: lookNow, can: canWild, why: wildWhy as any, cast: wildCast as any });
  view.frame = (dt, wdt) => {
    if (!view.on || !run) return; clock += dt; K.U.uTime.value += dt; wandFlash = Math.max(0, wandFlash - dt * 3.2); rockN = 0;
    if (titleT > 0.3 && field.calm < 1 && !big) titleT = 0.3; // 싸움이 시작되면 큰 글자는 비켜난다
    if (titleT > -FADE) { const on = titleT > 0; titleT -= dt; if (on && titleT <= 0) ui.title.classList.remove('on'); if (titleT <= -FADE && later) { say(later[0], later[1]); later = null; } } if (K.quake > 0 && K.hold <= 0) { if (feel().shake) shake = Math.max(shake, K.quake); K.quake = 0; }
    if (wdt > 0) { stepAir(wdt); field.step(wdt, run, meNow());
      if (!field.expanded && field.inVillage && Evidence.book.save.solved && beaten()) field.expand();
      if (!physSuspended) { stepPillars(wdt); if (!cleave.on) stepCells(wdt); } bolt.step(wdt); stepCasts(wdt); }
    set.mill.frame(field, wdt);
    justSkipped = false; set.saidWas = ui.say.textContent; stage.sync(); for (const e of field.events.splice(0)) onField(e); stage.frame(wdt > 0 ? dt : 0); if (field.scene) { const k = innerWidth + 'x' + innerHeight; if (set.foot !== k) { set.foot = k; ui.say.style.setProperty('--foot', innerHeight - ui.say.offsetTop + 'px'); } } else set.foot = ''; for (const e of air.events.splice(0)) onAir(e); warnAir(); set.air.frame(dt, air, camera.position, stage);
    const aimNow = view.wild.shown(); set.sky.frame(dt, rain, player.pos, camera.position, aimNow && !isBolt(aimNow.spell as Wild) ? aimNow : null, air, stage.quiet, !!field.scene); for (const e of rain.events.splice(0)) { if (e.type === 'stuck') mana += RainRules.T.spells.stone.mana; if (e.type === 'rain') field.washed(e.x, e.z, RainRules.T.rain.r); if (e.type === 'crack') cracked(e.x, e.y, e.z); if (e.type === 'fall') field.noiseAt(e.x, e.z, 'crash'); set.sky.event(e, player.pos); }
    if (earth.frame(wdt, player.pos)) refloor(); set.bolt.frame(dt, bolt, boltShown()); for (const e of bolt.events.splice(0)) onBolt(e); if (titleT <= -FADE) for (let i = hints.length - 1; i >= 0; i--) if ((hints[i].t -= dt) <= 0) { say(hints[i].text, 3); hints.splice(i, 1); }
    set.land.grass(gfx.particles < 0.5 ? 0 : gfx.particles < 0.99 ? 1 : 2); const towerSays = set.land.step(dt, camera.position, camera.rotation.y, camera.fov, camera.aspect * (shop.open ? 2 : 1), { x: HV.root.x, z: HV.root.z, high: Math.max(0, HV.root.y - (HV.state.base || 0)) }); if (towerSays) tell(towerSays, 2.6);
    drawFoes(wdt > 0 ? dt : 0); drawShots(); for (let i = rockN; i < set.rocks.length; i++) set.beasts.setVisibleAt(set.rocks[i], false); drawLife(wdt > 0 ? dt : 0); dressCuts(); drawPieces(); craftMark(); set.quads.flush(); set.alarm.flush(); set.town.visible = visible(0, -6, 34);
    K.chant = chantNow(); tellFx(dt); K.staffLight(1, set.gem); K.effects(dt, wdt); stepSound(dt); hud(dt);
    HV.gem(pal[(curPlan() || { prop: 'fire' }).prop][1], 0.55 + 0.9 * K.gather + 0.5 * wandFlash); if (!shop.open) { const b = HV.state.base, h = Math.max(0, HV.root.y - b); put(0, HV.root.x, b + 0.04, HV.root.z, 0.55 + h * 0.1, [0, 0, 0], 0.5 / (1 + h * 1.4)); }
  };
  /* 마법의 그림(src/vfx.ts)에 지금의 빛, 날씨, 주인공의 자리, 적의 예고를 알린다. 햇빛은 풍경의 것(uSun)을 화면 색의 배수로 눌러 쓴다 */
  const soft = (v) => 1.22 * v / (v + 1.4), AMB = { x: 0, y: 0, z: 0 }, SUNC = { x: 0, y: 0, z: 0 }, SUND = { x: L.SUN[0], y: L.SUN[1], z: L.SUN[2] };
  /* 전용 마법을 외우는 동안의 모으기: 가장 가까운 속성 × 형태의 그림을 쓴다. 자리와 반지름은 그 마법의 것이다 */
  const CHANT: Record<string, [string, string]> = { rain: ['water', 'erupt'], stone: ['earth', 'erupt'], push: ['wind', 'blade'], bolt: ['lightning', 'bolt'], thunder: ['lightning', 'erupt'] }, _tip = new THREE.Vector3();
  function chantNow() {
    const c: any = rain.casting || bolt.casting; if (!c || !playing) return null; const [prop, form] = CHANT[c.spell], p = player.pos, s = c.spell === 'stone' || c.spell === 'thunder' ? c.spot : null; _tip.copy(wandTipWorld());
    return { prop, form, c: Math.min(1, c.t / c.full), tip: _tip, feet: { x: p.x, y: 0, z: p.z }, dir: aimDir(), aim: s && { x: s.x, y: 0, z: s.z }, r: c.spell === 'stone' ? 1.3 : BoltRules.T.thunder.r };
  }
  /* 빗방울이 땅에 닿는 물결: 화면 앞쪽에만 놓는다. 부른 소나기면 그 둥근 자리 안으로 당긴다 */
  function dropsOn(dt: number, day: number) {
    const P = player.pos, c = camera.position, dx = P.x - c.x, dz = P.z - c.z, l = Math.hypot(dx, dz) || 1, at = { x: P.x + dx / l * 5, z: P.z + dz / l * 5 }; if (day > 0.25) { K.fx.emit('rain', '', at, 9, dt, day); return; }
    const u = L.U.uRain.value, x = at.x - u.x, z = at.z - u.y, d = Math.hypot(x, z), m = Math.max(1, u.z - 5); if (set.sky.on < 0.1 || d > u.z + 14) return; if (d > m) { at.x = u.x + x / d * m; at.z = u.y + z / d * m; } K.fx.emit('rain', '', at, 5, dt, set.sky.on * 0.8);
  }
  function tellFx(dt = 0) {
    const U = L.U, fx = K.fx, g = U.uGloom.value, wet = Math.max(air.inSky('rain'), U.uRain.value.w > 0 && Math.hypot(player.pos.x - U.uRain.value.x, player.pos.z - U.uRain.value.y) < U.uRain.value.z + 2 ? U.uRain.value.w : 0), dull = 1 - 0.3 * Math.max(g, air.inSky('rain')), s = U.uSun.value, k = 1 - 0.5 * g;
    AMB.x = 0.46 * dull; AMB.y = 0.48 * dull; AMB.z = 0.56 * dull; SUNC.x = soft(s.x) * k; SUNC.y = soft(s.y) * k; SUNC.z = soft(s.z) * k; fx.setLight(AMB, SUND, SUNC);
    Object.assign(fx.air, { wet, cold: air.onLand('cold'), dry: air.onLand('drought'), dark: 0.3 * Math.max(g, air.inSky('rain')) }); if (dt > 0) dropsOn(dt, air.inSky('rain')); fx.air.wind[0] = U.uBlow.value.x * 0.5; fx.air.wind[1] = U.uBlow.value.y * 0.5;
    const D = fx.u.uDugAt.value; fx.u.uDug.value = U.uDug.value; D.set(U.uDugAt.value.x, U.uDugAt.value.y, 1); fx.hero(HV.root.x, HV.root.y + 1, HV.root.z); warns.sort((a, b) => a.d - b.d); fx.warnings(warns); warns = [];
  }
  function visible(x, z, r) { const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz); if (d > 215) return false; return d < r + 6 || -(dx * Math.sin(camera.rotation.y) + dz * Math.cos(camera.rotation.y)) > -r - d * 0.05; }
  const SEE = 2.6; // 폰에서 지역 이름은 들어설 때, 재료는 주웠을 때 이만큼(초)만 보인다. PC는 자리가 넉넉해 늘 보인다
  function where() { const p = player.pos; if (field.inVillage) return '마을'; for (const m of Object.values(F.MARKS)) if (Math.hypot(p.x - m.x, p.z - m.z) < (m.name === set.place ? 30 : 26)) return m.name; return F.zoneOf(p.z).name; } // 경계에서 서성여도 이름이 거듭 뜨지 않게 나갈 때는 조금 더 멀리서 바뀐다
  // 손과 조준점 사이가 막혀 있으면, 실제로 닿을 자리에 작은 × 를 띄운다 (카메라는 비켜서 보고 있어 가운데 점만으로는 모른다)
  const _sp = new THREE.Vector3(), _hb = new THREE.Vector3(); let stopN = 0;
  // 막힌 곳이 가까우면 그 자리가 화면에서 주인공의 몸 위다. 쏘는 길(손 → 조준점)을 따라 몸 밖으로 나올 때까지 옮긴다. 좌표는 화면 가운데에서 잰 px
  const HAT = 2.1; // 모자 끝의 높이(m). 이보다 높게 잡으면 표시가 조준점에 닿는다
  function heroBox() { const b = HV.root, put = (h) => { _hb.set(b.x, b.y + h, b.z).project(camera); return [_hb.x * 0.5 * innerWidth, -_hb.y * 0.5 * innerHeight]; }, [x0, low] = put(0), [x1, top] = put(HAT), half = Math.abs(low - top) * 0.27, x = (x0 + x1) / 2; return { l: x - half - 12, r: x + half + 12, t: top - 11, b: low + 12 }; }
  function clearOf(x, y) { const b = heroBox(), over = (u, v) => u > b.l && u < b.r && v > b.t && v < b.b; if (!over(x, y)) return [x, y]; for (let i = 1; i <= 32; i++) { const k = 1 - i / 32; if (!over(x * k, y * k)) return [x * k, y * k]; } return [b.r < -b.l ? b.r : b.l, y]; }
  function stopMark() {
    if (stopN++ % 4) return; const p = curPlan(), P = player.pos, el = ui.stop; let on = false;
    if (playing && p && !cleaveMode() && !cleave.on && (p.form === 'bolt' || p.form === 'blade') && field.phase === 'play') { const a = aimAt(), cy = heroY() + H.PIVOT, far = Math.hypot(a.x - P.x, a.y - cy, a.z - P.z), w = far > 1.5 ? wallOn(P.x, cy, P.z, a.x, a.y, a.z, 0.1) : -1;
      if (w >= 0 && (1 - w) * far > 0.9) { _sp.set(mix(P.x, a.x, w), mix(cy, a.y, w), mix(P.z, a.z, w)).project(camera); on = _sp.z < 1; if (on) { const [x, y] = clearOf(_sp.x * 0.5 * innerWidth, -_sp.y * 0.5 * innerHeight); el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; } } }
    if (on !== el.on) { el.on = on; el.classList.toggle('on', on); }
  }
  function hud(dt) {
    const p = curPlan(), max = WorkshopRules.MANA.max, hp = field.hp; width(ui.hpBar, hp); width(ui.hpLag, hp); setText(ui.hpText, Math.ceil(hp) + ' / ' + F.HERO.hp); ui.hp.classList.toggle('low', hp <= 30); width(ui.mpBar, mana / max * 100); setText(ui.mpText, Math.floor(mana) + ' / ' + max); ui.mp.classList.toggle('low', !!p && mana < p.mana);
    set.manaGlow = Math.max(0, (set.manaGlow || 0) - dt * 1.6); ui.mp.classList.toggle('gain', set.manaGlow > 0); { const at = where(); if (at !== set.place) { set.place = at; set.placeSee = SEE; } } setText(ui.room, set.place + skyName()); if (playing) { set.placeSee = Math.max(0, set.placeSee - dt); set.lootSee = Math.max(0, (set.lootSee || 0) - dt); } ui.room.classList.toggle('see', set.placeSee > 0); ui.goodsBox.classList.toggle('see', set.lootSee > 0); { const m = shopSave().mats, four = lately(m); for (const c in ui.goods) { setText(ui.goods[c], String(m[c] || 0)); ui.goods[c].classList.toggle('off', !four.includes(c)); } } set.lootGlow = Math.max(0, (set.lootGlow || 0) - dt * 2); ui.goodsBox.classList.toggle('gain', set.lootGlow > 0);
    { const v = clamp((player.pos.z - 298) / 34, 0, 1), k = v * v * (3 - 2 * v); L.U.mood = 0.46 * k; L.U.uHaze.value += 0.0032 * k; } /* 골짜기는 늘 흐리고 안개가 짙다. 오늘의 날씨가 넣은 안개(weather-view.ts)에 더한다. 목을 지나는 동안 천천히 바뀐다 */
    if (field.phase === 'play') { const P = player.pos, z = F.zoneOf(P.z + (zoneNow === 'meadow' ? -6 : 6)); if (zoneNow === 'valley' && (showerT -= dt) <= 0) { const at = F.showerAt(showerR, P.x, P.z); rain.pour(at.x, at.z); showerT = F.SHOWER.every + showerR() * F.SHOWER.more; } if (!field.practice && WorldRules.visit(worldSeen, P.x, P.z)) WorldRules.keep(worldSeen, worldStore);
      if (z.id !== zoneNow) { zoneNow = z.id; if (playing && titleT <= 0) { banner(z.small, z.name, 3); bell(392, 0.06, 0); bell(587, 0.06, 0.18); } } } /* 경계에서 서성여도 거듭 뜨지 않게 6 m 더 들어가야 바뀐다 */
    for (const [id, m] of Object.entries(F.MARKS)) if (!found.has(id) && Math.hypot(player.pos.x - m.x, player.pos.z - m.z) < 24 && titleT <= 0 && field.phase === 'play' && playing) { found.add(id); if (id === 'ring') continue; banner('찾아냈다', m.name, 2); bell(523, 0.07, 0); bell(784, 0.07, 0.15); bell(1046, 0.06, 0.32); }
    if (IS_TOUCH && cleaveMode() && playing) once('cut', '가르기 단추를 누른 채 끌면 둘러보고, 한 번 더 누르면 그만둔다', 0.2);
    ui.key.classList.toggle('off', field.time > 14); K.stepSay(dt); if (praise > 0 && (praise -= dt) <= 0 && held) { speak(held[0], held[1]); held = null; } hurtT = Math.max(0, hurtT - dt * 2.2); fade(ui.slow, ctl.slow && field.slow > 0 ? Math.min(1, field.slow / 0.1) : 0); fade(ui.hurt, Math.min(1, hurtT + (hp <= 30 && field.phase === 'play' ? 0.24 + 0.1 * Math.sin(clock * 5) : 0)));
    const near = playing && Math.hypot(player.pos.x - F.STALL.x, player.pos.z - F.STALL.z) < F.STALL.r; const what = playing && !near && field.phase === 'play' ? (!field.practice && (set.mill.offer(field) || Evidence.offer(here))) || (sample() ? '생물 관찰' : challenge() ? '늪왕에 도전' : '') : ''; if (near !== set.near || what !== doing) { set.near = near; doing = what; setText(ui.act, actName()); ui.act.classList.toggle('on', near || !!what); }
    const a = playing ? aimedFoe() : null; crossEl.classList.toggle('foe', !!a); stopMark(); lockMark(); HUD.update(dt, F); mapFrame(dt); Journey.frame(dt); if (cross > 0 && (cross -= dt) <= 0) ui.crossMark.className = ''; plates(a);
  }
  /* ---------------- 옷 색: 메뉴의 캐릭터 쪽에서 고른다. 조작과 연출은 설정 창의 값을 읽는다 ---------------- */
  const DYE_KEY = 'wizard-sandbox:hero:v1', setting = (id) => ({ get: () => !!Settings.get(id), set: (v) => Settings.set(id, v), enumerable: true });
  const ctl = view.ctl = Object.defineProperties({}, { slow: setting('eyes.slow'), shake: setting('eyes.shake'), help: setting('aim.help'), left: setting('hand.left') }) as { slow: boolean; shake: boolean; help: boolean; left: boolean };
  view.wear = (name) => { HV.dye(name); try { localStorage.setItem(DYE_KEY, JSON.stringify({ v: 1, dye: HV.dyeName })); } catch (e) {} };
  function dyes() { let saved = null; try { saved = JSON.parse(localStorage.getItem(DYE_KEY)); } catch (e) {} HV.dye(saved && saved.dye); }
  /* ---------------- 화면 표시. 상자와 색은 던전의 것을 함께 쓴다 ---------------- */
  const CSS = `
  body.field #den-vig { background: radial-gradient(ellipse 86% 80% at 50% 48%, transparent 58%, rgba(30,14,10,.34) 100%); }
  body.field #crosshair { z-index: 9; } body.field #crosshair .dot { width: 6px; height: 6px; margin: -3px 0 0 -3px; background: #fff; box-shadow: 0 0 0 2px rgba(20,10,6,.85), 0 0 7px 2px rgba(0,0,0,.5); }
  body.field #crosshair::before { content: ''; position: absolute; left: calc(50% - 13px); top: calc(50% - 13px); width: 26px; height: 26px; box-sizing: border-box; border-radius: 50%; border: 2px solid rgba(255,250,235,.92); box-shadow: 0 0 0 1.5px rgba(20,10,6,.65), inset 0 0 0 1.5px rgba(20,10,6,.55); transition: transform .1s; }
  body.field #crosshair.foe .dot { background: #ff5a3c; } body.field #crosshair.foe::before { border-color: #ff6a48; transform: scale(1.14); }
  #field-mark { position: absolute; left: 50%; top: 50%; width: 0; height: 0; opacity: 0; } #field-mark i { position: absolute; width: 4px; height: 15px; margin: -7.5px 0 0 -2px; border-radius: 2px; background: #fff; box-shadow: 0 0 0 1.5px rgba(20,10,6,.8); } #field-mark i:nth-child(1) { transform: rotate(-45deg) translateY(-21px); } #field-mark i:nth-child(2) { transform: rotate(45deg) translateY(-21px); } #field-mark i:nth-child(3) { transform: rotate(135deg) translateY(-21px); } #field-mark i:nth-child(4) { transform: rotate(225deg) translateY(-21px); }
  #field-mark.hit { animation: fhit .26s ease-out; } #field-mark.kill { animation: fkill .5s ease-out; } #field-mark.kill i { background: #ffcf4a; width: 5px; height: 20px; } #field-mark.miss { animation: fmiss .28s; } #field-mark.miss i { background: #aeb4bd; height: 4px; }
  #field-stop { position: absolute; left: 50%; top: 50%; width: 0; height: 0; opacity: 0; } #field-stop.on { opacity: 1; } #field-stop::before, #field-stop::after { content: ''; position: absolute; left: -8px; top: -1.5px; width: 16px; height: 3px; border-radius: 2px; background: #ffb06a; box-shadow: 0 0 0 1.5px rgba(20,10,6,.85); transform: rotate(45deg); } #field-stop::after { transform: rotate(-45deg); }
  @keyframes fhit { 0% { opacity: 1; transform: scale(1.35); } 60% { opacity: 1; transform: scale(1); } 100% { opacity: 0; } } @keyframes fkill { 0% { opacity: 1; transform: scale(1.9) rotate(20deg); } 45% { opacity: 1; transform: scale(1.1); } 100% { opacity: 0; transform: scale(1.2); } } @keyframes fmiss { 0% { opacity: .9; } 100% { opacity: 0; transform: scale(1.35); } }
  body.field #pops .miss { font-size: 18px; color: #eef2f8; font-weight: 800; -webkit-text-stroke: 0; text-shadow: 0 1px 2px #10141c, 0 0 5px #10141c, 0 0 9px rgba(16,20,28,.8); }
  .fp { position: absolute; left: 0; top: 0; width: 92px; text-align: center; opacity: 0; transition: opacity .15s; } .fp.on { opacity: 1; } .fp b { display: block; font-size: 12.5px; font-weight: 800; color: #fff3da; text-shadow: 0 1px 2px #000, 0 0 5px #000; } .fp span { display: block; height: 7px; margin: 2px 8px 0; border-radius: 4px; background: rgba(18,9,6,.85); border: 1px solid #000; overflow: hidden; } .fp span i { display: block; height: 100%; background: linear-gradient(180deg, #ff8a5c, #cf3424); } .fp u { display: none; font-size: 44px; line-height: .9; font-weight: 900; text-decoration: none; color: #ffd23c; text-shadow: 0 0 0 #000, 2px 2px 0 #5a1c08, -2px 2px 0 #5a1c08, 2px -2px 0 #5a1c08, -2px -2px 0 #5a1c08; } .fp.bang u { display: block; animation: fbang .3s ease-out; } .fp.away { opacity: .45; }
  .fp b { white-space:nowrap; width:max-content; position:relative; left:50%; transform:translateX(-50%); }
  .fp.flank b { color:#b8f1ed; }
  .fp.flank b::after { content:'틈'; margin-left:4px; color:#dcfffe; background:#17555e; padding:1px 3px; }
  .fp.flank span i { background:#73dedb; }
  .fp.opening b { color:#ffea7c; }
  .fp.opening b::after { content:'빈틈'; margin-left:4px; color:#fff9cf; background:#88411e; border-radius:3px; padding:1px 3px; }
  .fp.opening span i { background:#ffcd59; }
  .fp s, .fp em { display: none; } .fp.ask s { display: block; position: relative; font-size: 38px; line-height: .95; font-weight: 900; text-decoration: none; color: #fff6dc; text-shadow: 2px 2px 0 #3d1c05, -2px 2px 0 #3d1c05, 2px -2px 0 #3d1c05, -2px -2px 0 #3d1c05, 0 3px 0 #3d1c05, 0 0 8px rgba(0,0,0,.8); } .fp.ask s i { position: absolute; inset: 0; font-style: normal; color: #ffae12; text-shadow: none; clip-path: inset(var(--k) 0 0 0); }
  .fp.ask b, .fp.ask span, .fp.bare b, .fp.bare span { display: none; } .fp.seek s { animation: fseek 1.1s ease-in-out infinite; } @keyframes fseek { 0%, 100% { transform: translateX(-5px) rotate(-8deg); } 50% { transform: translateX(5px) rotate(8deg); } }
  .fp.calm em { display: block; height: 18px; line-height: 0; opacity: .9; } .fp.known b::before { content: '! '; color: #ff6a3d; font-weight: 900; } @keyframes fbang { 0% { transform: scale(.2) translateY(14px); } 60% { transform: scale(1.35); } 100% { transform: none; } }
  #field-boss { position: absolute; left: 50%; top: calc(14px + env(safe-area-inset-top)); transform: translateX(-50%); width: min(420px, 44vw); text-align: center; opacity: 0; transition: opacity .4s; } #field-boss.on { opacity: 1; } #field-boss b { font-size: 16px; font-weight: 900; color: #fff3da; text-shadow: 0 2px 3px #000, 0 0 8px #000; } #field-boss em { margin-left: 8px; font-style: normal; font-size: 13px; font-weight: 800; color: #ffb06a; text-shadow: 0 1px 3px #000; } #field-boss.weak em { color: #7fd4ff; } #field-boss > span { position: relative; display: block; height: 15px; margin-top: 4px; border-radius: 6px; background: #170c09; border: 2px solid #b98a42; overflow: hidden; } #field-boss u, #field-boss i { position: absolute; left: 0; top: 0; bottom: 0; } #field-boss u { background: #ffd9a0; transition: width .6s ease .25s; } #field-boss i { background: linear-gradient(180deg, #ff9a5c, #c93a22 55%, #8f1f16); } #field-boss.weak i { background: linear-gradient(180deg, #a8e2ff, #3b8fe0 55%, #2459a8); }
  .fsign { position: absolute; left: 0; top: 0; font-size: 12.5px; font-weight: 800; color: #fff3da; text-shadow: 0 1px 2px #000, 0 0 6px rgba(0,0,0,.9); white-space: nowrap; text-align: center; opacity: 0; transition: opacity .35s; } .fsign.on { opacity: .92; } .fsign small { display: block; font-size: 11px; color: #ffd98a; font-weight: 700; } .fsign::after { content: ''; display: block; width: 7px; height: 7px; margin: 3px auto 0; background: #ffd98a; transform: rotate(45deg); box-shadow: 0 0 0 1.5px #3a1e0a; }
  #field-goods { position: absolute; right: calc(12px + env(safe-area-inset-right)); top: calc(58px + env(safe-area-inset-top)); padding: 5px 11px; display: flex; gap: 11px; font-size: 13px; font-weight: 800; transition: box-shadow .2s; } #field-goods span { display: flex; align-items: center; gap: 5px; color: #fff3da; font-variant-numeric: tabular-nums; } #field-goods span::before { content: ''; width: 9px; height: 9px; background: var(--c); transform: rotate(45deg); box-shadow: 0 0 0 1.5px #1b0f0a; } #field-goods.gain { box-shadow: inset 0 0 0 2px #1b0f0a, 0 0 16px 2px #ffd98a; } .den-bar.mp.gain > span { box-shadow: 0 0 12px 2px #7fc4ff; }
  #field-act { position: absolute; left: 50%; bottom: 150px; transform: translateX(-50%); display: none; pointer-events: auto; padding: 11px 20px; font: 900 16px inherit; font-family: inherit; color: #3a1e0a; background: linear-gradient(180deg, #ffd98a, #d8953a); border: 2px solid #5a3616; border-radius: 11px; box-shadow: inset 0 2px 0 rgba(255,255,255,.4), 0 4px 0 #2b170c; cursor: pointer; } #field-act.on { display: block; }
  /* 거인의 장면: 이름, 안내 한 줄, 건너뛰기만 남긴다 */
  body.field-scene :is(#field-boss, #field-goods, #field-act, #field-map, #field-warn, #field-lock, #field-slow, #jn-line, #joy-zone, #hud-tag, #hud-panel, .hud-dash, .fp, .fsign, #gfx-hud-btn, #pops, #jn-way) { opacity: 0 !important; pointer-events: none !important; }
  body.field-scene #den-skip { bottom: calc(14px + env(safe-area-inset-bottom)); right: 16px; font-size: 14px; }
  @media (min-aspect-ratio: 1/1) { body.field-scene #den-say { position: fixed; translate: 0 calc(var(--foot, 0px) - 100% - 12px - env(safe-area-inset-bottom)); transition: opacity .25s; transform: translate(-50%, 0); } } /* 가로에서는 자막 자리에 둔다. 거인의 얼굴과 이름을 가리지 않는다 */
  @media (max-height: 480px) { body.field-fight:not(.field-scene) #den-say { margin-top: 36px; } body.field-scene #den-title { top: 4%; } body.field-scene #den-title b { font-size: 32px; } body.field-scene #den-title small { font-size: 14px; } body.field-scene #den-title::before, body.field-scene #den-title::after { margin: 5px auto; } }
  body.field #den-loot { display: none; } body.touch.den.field #btn-jump { display: flex !important; } body.shopping #field-act, body.shopping .fp, body.shopping .fsign, body.shopping #field-boss { display: none !important; } body.field.shopping #den { display: none; }
  #field-slow { position: absolute; inset: 0; opacity: 0; background: radial-gradient(ellipse 74% 72% at 50% 50%, transparent 52%, rgba(96,176,255,.34) 86%, rgba(120,200,255,.6) 100%); box-shadow: inset 0 0 0 3px rgba(190,232,255,.95), inset 0 0 26px 6px rgba(70,160,255,.75); }
  #field-slow.step { background: radial-gradient(ellipse 74% 72% at 50% 50%, transparent 52%, rgba(232,160,72,.32) 86%, rgba(255,200,120,.56) 100%); box-shadow: inset 0 0 0 3px rgba(255,226,150,.95), inset 0 0 26px 6px rgba(255,140,20,.8); }
  .start-btn.hunt { background: linear-gradient(180deg, #ffe08a, #7fb24a); color: #20300c; box-shadow: 0 10px 30px rgba(140,180,60,.35); }
  #field-act { white-space: nowrap; min-height: 44px; } body.field.touch #den-fps:not(.small) { font-size: 9px; } @media (orientation: portrait) { body.field.touch #den-fps { top: calc(20% + 150px); left: 8px; max-width: 58vw; overflow: hidden; } } /* 지역 이름(위에서 20%)의 아래: 좁은 폰에서 이름의 첫 글자를 가리지 않는다 */ @media (orientation: landscape) { body.field.touch #den-fps { top: auto; bottom: 4px; } body.field.touch #den-fps.small { top: calc(4px + env(safe-area-inset-top)); bottom: auto; } } body.field.touch #den-fps.small { max-width: 94vw; }
  #field-lock { --r: 30px; position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 0; } #field-lock.on { opacity: 1; } #field-lock i { position: absolute; width: 10px; height: 10px; border: 3px solid #ffcf4a; border-right: 0; border-bottom: 0; filter: drop-shadow(0 0 1px #150a05) drop-shadow(0 0 1px #150a05); } #field-lock i:nth-child(1) { transform: translate(calc(0px - var(--r)), calc(0px - var(--r))); } #field-lock i:nth-child(2) { transform: translate(calc(var(--r) - 13px), calc(0px - var(--r))) rotate(90deg); } #field-lock i:nth-child(3) { transform: translate(calc(var(--r) - 13px), calc(var(--r) - 13px)) rotate(180deg); } #field-lock i:nth-child(4) { transform: translate(calc(0px - var(--r)), calc(var(--r) - 13px)) rotate(270deg); }
  `;
  function makeUi() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); const box = K.ui().box, el = (tag, id, html?, at?) => { const e = document.createElement(tag); if (id) e.id = id; e.innerHTML = html || ''; (at || box).appendChild(e); return e; };
    const boss = el('div', 'field-boss', '<b>' + KIND.giant.name + '</b><em></em><span><u></u><i></i></span>'), goods = el('div', 'field-goods', WorkshopRules.MATS.map(c => '<span style="--c:' + WorkshopRules.CATS[c].css + '" title="' + WorkshopRules.CATS[c].name + '"></span>').join('')); goods.className = 'den-wood'; const act = el('button', 'field-act', actName()); act.type = 'button'; act.addEventListener('click', () => { if (set.near || performance.now() - pressed > 700) useNear(); }); act.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') pressAct(e); });
    ui = { ...K.ui(), skip: document.getElementById('den-skip'), say: document.getElementById('den-say'), slow: el('div', 'field-slow'), boss, bossBar: boss.querySelector('i'), bossLag: boss.querySelector('u'), bossNote: boss.querySelector('em'), goodsBox: goods, goods: {}, act, crossMark: el('div', 'field-mark', '<i></i><i></i><i></i><i></i>', crossEl), stop: el('div', 'field-stop', '', crossEl) }; dyes(); el('i', 'hud-cost', '', ui.mpBar.parentNode); ui.lock = el('div', 'field-lock', '<i></i><i></i><i></i><i></i>'); WorkshopRules.MATS.forEach((c, i) => { ui.goods[c] = goods.children[i]; });
    set.plates = Array.from({ length: 6 }, () => { const e = el('div', '', '<u>!</u><s>?<i>?</i></s><em><svg viewBox="0 0 30 18" width="26" height="16"><path d="M3 5Q15 16 27 5M7 10 4 14M15 12v5M23 10l3 4" fill="none" stroke="#1a0f08" stroke-width="6" stroke-linecap="round"/><path d="M3 5Q15 16 27 5M7 10 4 14M15 12v5M23 10l3 4" fill="none" stroke="#f3e6c8" stroke-width="2.6" stroke-linecap="round"/></svg></em><b></b><span><i></i></span>'); e.className = 'fp'; return { el: e, ask: e.querySelector('s'), fill: -1, name: e.querySelector('b'), bar: e.querySelector('span i'), v: null }; });
    set.signs = [[F.TOWER.x, 19, F.TOWER.z, F.MARKS.ruin.name], [F.TREE.x, 28, F.TREE.z, F.MARKS.tree.name], [4, 33, 300, F.MARKS.ring.name], [0, 13, -12, '마을']].map(([x, y, z, name]) => { const e = el('div', '', name + '<small></small>'); e.className = 'fsign'; return { x, y, z, name, el: e, far: e.querySelector('small'), see: false }; });
  }
  const makeMap = () => Minimap.makeMinimap({ land: F as any, seen: () => worldSeen.seen, board: HUD.board(), touch: IS_TOUCH, look: mapShot, canOpen: () => view.on && (playing || Journey.lending) && !shop.open && field.phase === 'play' && !field.scene && !justSkipped && !cleave.on, say: (t) => tell(t, 2.4), home: { no: noHome, go: view.goHome },
    // 조이스틱은 놓지 않는다: 민 채로 지도를 보고 닫으면 이어서 달린다
    pause: (on, rest) => { if (on) { playing = false; charging = false; charge = 0; touchJump = false; cleaveCancel(); document.body.classList.remove('playing'); pauseOverlay.classList.add('hidden'); if (document.pointerLockElement) document.exitPointerLock(); } else if (rest) pauseOverlay.classList.remove('hidden'); else beginPlay(); } });
  // 지도에서 마을로 돌아가지 못하는 까닭. 돌아갈 수 있으면 ''
  view.fighting = () => !field.inVillage && !!noHome(); // 멈춤 화면의 단추도 같은 때에 막는다
  const noHome = () => field.phase !== 'play' ? '지금은 돌아갈 수 없다' : field.inVillage ? '지금 마을에 있다' : field.calm < 2.5 || field.sense.minds.some(m => m.mark === '!' && !m.foe.dead) ? '싸우는 중에는 바로 돌아갈 수 없다' : '';
  /* 메뉴의 그림: 도감의 적과 캐릭터 창의 주인공 */
  const LOOK = { fox: [0.62, 2.1, 0.1], horn: [0.95, 3.1, 0.15], spore: [1.25, 2.7, 0], giant: [2.75, 6.6, 0] }; let beasts = null; const pics = new Map();
  for (const b of Isle.list) LOOK[b.key] = [b.height*.5,Math.max(b.height*1.35,b.radius*4.25),0];
  view.beastArt = (kind, known) => { const id = kind + known; if (!pics.has(id)) { beasts = beasts || L.foeShapes(); const made = new Map(), parts = RIG[kind].map(([n, x, y, z]) => { if (!made.has(n)) made.set(n, beasts[n].build()); return { geo: made.get(n), x, y, z }; }), [y, size, z] = LOOK[kind]; pics.set(id, Portrait.take({ parts, at: [0, y, z], size, yaw: kind === 'giant' || kind === 'spore' ? 0.35 : 0.8, shade: !known }, kind === 'giant' || kind === 'isle-101' ? 64 : 48)); for (const g of made.values()) g.dispose(); } return pics.get(id); };
  view.heroArt = () => { const P = player.pos; return Portrait.take({ hero: { geo: set.hero.mesh.geometry, own: set.hero.own, bones: set.hero.mesh.material.defines.SKIN }, at: [P.x, feet() + 1.0, P.z], size: 2.45, yaw: player.yaw + Math.PI + 0.45, tilt: 0.12 }, 64); };
  function openStall() { if (view.on && set.near && !shop.open) openShop('field', true); }
  /* 실험일지에 넘기는 지금 여기. 적은 화면 안에 있고, 주인공의 눈에서 가슴까지 조각과 지형에 막히지 않아야 보인 것이다 */
  function here() { const P = player.pos; return { me: { x: P.x, z: P.z }, open: F.world.open, zoneOf: F.zoneOf, foes: run.foes, clear(f) { const y = f.y + KIND[f.kind].height * 0.6; _a.set(f.x, y, f.z).project(camera); return _a.z < 1 && Math.abs(_a.x) < 0.95 && Math.abs(_a.y) < 0.95 && wallOn(P.x, P.y, P.z, f.x, y, f.z, 0.02) < 0; } }; }
  /* 손가락은 누르는 순간에 적는다: 조이스틱을 쥔 채 둘째 손가락으로 누르면 click이 오지 않는 브라우저가 있고, 관찰할 적은 움직인다. 공방은 전처럼 뗄 때(click) 연다
     낮은 가로 화면에서는 조이스틱 자리(#joy-zone)가 이 단추를 덮는다. 그 자리가 받은 손가락을 hud-view.ts가 여기에 먼저 묻는다. 참이면 단추를 누른 것이다 */
  let pressed = -1e9; function pressAct(e) { const r = ui.act.getBoundingClientRect(); if (!r.width || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return false; if (!set.near) { e.preventDefault(); pressed = performance.now(); useNear(); } return true; }
  view.pressAct = pressAct;
  view.practiceResults = {};
  view.practiceFindings = {};
  let loan = null;
  view.practice = (key, borrow = false) => {
    if (!Isle.practiceMode || !view.on || !field.inVillage || !field.encounter(key,true)) return false;
    if (borrow) {
      // 대여는 시전 칸만 교체한다. 공방과 저장 코드에는 대여 주문을 넣지 않는다.
      field.practice.loan = true;
      loan = {plans:loadout.slice(), slot:craftSel, cut:cleaveMode(), rest:craftRest, mana};
      const recipes = Isle.counters[Isle.byKind[key].skill].map(({ spell:q }) =>
        WorkshopRules.recipe(q.prop,q.form,q.path,q.end));
      const b = Isle.byKind[key], q = Isle.combined(b);
      recipes.push(Isle.canLink(b) ? WorkshopRules.recipe(q.prop,q.form,q.path,q.end) :
        WorkshopRules.recipe('water','bolt'),WorkshopRules.recipe('earth','bolt'));
      loadout.splice(0,4,...recipes.map((q,i) => ({...WorkshopRules.compile(q),id:-1-i})));
      craftRest=0;
      pickCraft(0);
    }
    clearSpells(); field.shots.length = 0; mana = WorkshopRules.MANA.max;
    titleT=0; later=null; big=false; ui.title.classList.remove('on');
    placeAt({x:Isle.arena.x,z:Isle.arena.z-Isle.arena.distance,yaw:Math.PI,pitch:-.24}); wasAt=null; eyeY=0; stepCells(9);
    field.inVillage=false; set.near=false; field.calm=0;
    view.camera(0);
    tell(borrow?'대여 중 · 1 융합 / 2 공방 / 3 '+(Isle.canLink(Isle.byKind[key])?'연계':'물')+' / 4 흙':'시작 지점 근처에서 싸우자 · 멀어지면 종료',2.6);
    return true;
  };
  function sample() {
    if (!field.expanded && !field.practice) return;
    const h = here(), f = run.foes.find(f => !f.dead && Isle.byKind[f.kind] &&
      (f.trial ? !f.studied : !Journey.save().research?.[f.kind] && Isle.byKind[f.kind].region===F.zoneOf(f.z).id) &&
      Math.hypot(f.x-h.me.x,f.z-h.me.z)<=12 && h.clear(f));
    return f;
  }
  function challenge() {
    return field.expanded && F.world.open && field.calm>=2.5 && Math.hypot(player.pos.x+37,player.pos.z-398)<=18 &&
      Math.hypot(player.pos.x+29,player.pos.z-386)>=4 &&
      !field.packs.some(p => (p.single==='lord'||p.x===-29 && p.z===386) && p.foes.some(f=>!f.dead));
  }
  function useNear() {
    if (field && (field.scene || justSkipped)) return;
    if (set.near) { openStall(); return; }
    if (!view.on || !playing || field.phase!=='play') return;
    if (!field.practice && set.mill.use(field)) return;
    if (!field.practice && Evidence.offer(here)) { Evidence.use(here()); return; }
    const f=sample();
    if (f) {
      if (f.trial) { f.studied=true; view.practiceResults[f.kind]='관찰'; }
      else Journey.study(f.kind);
      tell((f.trial?'모의 관찰 · ':'생태 기록 · ')+KIND[f.kind].name,2.4);
    } else if (challenge() && field.encounter('isle-101',false)) tell('돌 축대 · 제방의 늪왕이 나타났다',3);
  }
  window.addEventListener('keydown', (e) => { if (view.on && e.code === 'KeyE' && playing && !e.repeat) useNear(); });
  /* 비 Q, 돌기둥 T, 떠밀기 V: 누르는 동안 자리를 보이고 떼면 쓴다. 오른쪽 단추로 그만둔다 */
  const WILD: Record<string, any> = { KeyQ: 'rain', KeyT: 'stone', KeyV: 'push', KeyX: 'bolt', KeyZ: 'thunder' };
  window.addEventListener('keydown', (e) => { if (WILD[e.code] && !e.repeat && view.on && playing && !field.scene && !justSkipped) view.wild.down(WILD[e.code], e.code); }); window.addEventListener('keyup', (e) => { if (WILD[e.code] && view.on) view.wild.up(e.code); }); window.addEventListener('mousedown', (e) => { if (e.button === 2 && view.on) view.wild.cancel(); }); window.addEventListener('blur', () => { if (view.on) view.wild.cancel(); });
  // 단추 셋의 지금: 마력이 찬 만큼, 남은 재사용 시간, 누르고 있는가
  view.wildState = (spell: Wild) => { const lit = isBolt(spell), S = lit ? BoltRules.T.spells[spell] : RainRules.T.spells[spell], w: any = lit ? bolt : rain, c = w && w.casting; return { need: Math.min(1, mana / S.mana), rest: w && S.rest ? w.rest[spell] / S.rest : 0, on: (view.wild.spell as any) === spell, cast: c && c.spell === spell ? c.t / c.full : 0, off: !!field && field.inVillage }; };
  window.addEventListener('resize', () => { if (view.on) K.updateCap(); });

  /* ============================================================ 들어가고 나오기 ============================================================ */
  function build() {
    K.fxReady(); const phone = IS_TOUCH, world = L.build(K, phone), group = world.group; set = { land: world, group, tick: 0, mid: {}, free: {}, skins: { wood: MAT.wood, stone: MAT.stoneDark } };
    set.mill = MillView.create(group, low, K, tell);
    set.quads = L.makeQuads(K); set.alarm = L.makeQuads(K, 24, 6); group.add(set.quads.m, set.alarm.m); const all = (shapes) => { const flat = [], at = {}; for (const k in shapes) { const l = Array.isArray(shapes[k]) ? shapes[k] : [shapes[k]]; at[k] = [flat.length, l.length]; flat.push(...l); } return [flat, at]; };
    /* 필드의 물건 */
    const [pf, pat] = all(L.pieceShapes()), defs = F.SPOTS.map(s => F.pieces(s.id)), props = L.batch(K, pf, defs.reduce((n, d) => n + d.length, SLOTS * TALL)); set.props = props.b; set.col = props.b.material.uniforms.uCol = { value: 0 }; group.add(props.b);
    F.SPOTS.forEach((s, k) => { defs[k].forEach((d, i) => { const [first, n] = pat[d.kind]; d.bid = props.b.addInstance(props.ids[first + (d.kind === 'slab' ? (d.floor === 1 ? 1 : 0) : (i * 7 + d.floor) % n)]); props.b.setColorAt(d.bid, _c.setRGB(0, 0, 0)); }); cells[s.id] = { defs: defs[k], k, list: [], cuts: [], all: [] }; set.mid[s.id] = [s.x, s.z, s.r]; });
    set.spare = Array.from({ length: SLOTS * TALL }, (_, i) => { const [first] = (pat as any).slab, id = props.b.addInstance(props.ids[first + (i % TALL === 1 ? 1 : 0)]); props.b.setColorAt(id, _c.setRGB(0, 0, 0)); props.b.setVisibleAt(id, false); return id; }); // 마법으로 세우는 돌기둥
    set.sky = RainView.makeView(K, L, { group, quad, phone }); { const real = Math.random; let q = (performance.now() * 1000 | 0) % 2147483646 + 1; Math.random = () => (q = q * 48271 % 2147483647) / 2147483647; try { set.bolt = BoltView.makeView(K, L, { group, quad, phone }); set.air = WeatherView.makeView(K, L, { group, phone, mark: (x, z, r, c, a) => put(0, x, 0.04 + low(x, z), z, r, c, a), low }); } finally { Math.random = real; } } // three.js는 물체를 만들 때마다 Math.random으로 이름표를 짓는다. 번개 그림 때문에 씨앗 난수의 차례가 밀려 적의 움직임이 달라지지 않게, 만드는 동안만 다른 난수를 쓴다
    earth = DigView.makeView(L, ZONE, { group, phone, core: () => physEngine });
    /* 마을의 조각: 본체가 만든 모양을 그대로 묶는다 */
    const shapes = [], key = new Map(), town = pieces.filter(p => !p.mesh.userData.flag); L.seed(7); for (const p of town) { const k = p.mesh.geometry.uuid + p.baseMat.uuid; if (!key.has(k)) { key.set(k, shapes.length); shapes.push(L.fromMesh(p.mesh.geometry, p.baseMat.color)); } } const tb = L.batch(K, shapes, town.length); set.town = tb.b; group.add(tb.b);
    for (const p of town) { p.bid = tb.b.addInstance(tb.ids[key.get(p.mesh.geometry.uuid + p.baseMat.uuid)]); tb.b.setColorAt(p.bid, _c.setRGB(0, 0, 0)); } for (const p of pieces) p.cell = 'village'; cells.village = { list: pieces.slice(), cuts: [], all: town, chimney: pieces.filter(p => p.struct === 1 && p.baseMat === MAT.stoneDark).sort((a, b) => b.home.y - a.home.y)[0] }; cells.village.shades = shadesOf(cells.village.list); set.mid.village = [0, -6, 34];
    /* 사냥감 */
    const S = L.foeShapes(), names = Object.keys(S), many = {}; for (const p of F.PACKS) for (const k of p.kinds) many[k] = (many[k] || 0) + 1; for (const b of Isle.list) many[b.key] = 1 + (b.region === 'valley' || b.skill==='mirage' || b.skill==='mirror' ? 1 : 0);
    let total = 4 + 14 + GiantView.STONES.length + GiantView.PERCH.length * 2 + GiantView.BLOOMS.length; for (const k in many) total += many[k] * RIG[k].length;
    const bb = L.batch(K, names.map(n => S[n]), total), add = (n) => { const id = bb.b.addInstance(bb.ids[names.indexOf(n)]); bb.b.setColorAt(id, _c.setRGB(0, 0, 0)); return id; }; set.beasts = bb.b; group.add(bb.b); for (const k in many) set.free[k] = Array.from({ length: many[k] }, () => RIG[k].map(([n]) => { const id = add(n); bb.b.setVisibleAt(id, false); return id; })); set.rocks = Array.from({ length: 4 }, () => { const id = add('boulder'); bb.b.setVisibleAt(id, false); return id; }); set.birds = Array.from({ length: 14 }, () => add('bird'));
    { const own = (n, k) => Array.from({ length: k }, () => { const id = add(n); bb.b.setVisibleAt(id, false); return id; }); stage = GiantView.make({ K, ids: { stones: own('boulder', GiantView.STONES.length), perch: own('perch', GiantView.PERCH.length), fly: own('bird', GiantView.PERCH.length), bloom: own('bloom', GiantView.BLOOMS.length) }, vis: (id, on) => bb.b.setVisibleAt(id, on), at: (id, m) => bb.b.setMatrixAt(id, m), field: () => field, pillars: () => rain ? rain.pillars : [], open: () => F.world.open, beaten, unlock: (stay) => openPass(true, stay), pass: slidePass, PASS: F.PASS, name: KIND.giant.name, low, sight, circle, lane, boulder, ring: (x, z, r, c, a) => quad(x, z, r, r, 0, 2, 0.35, 0.04, c, a, set.alarm),
      tell, banner: (small, name, t) => banner(small, name, t, true), untitle: () => { titleT = 0; ui.title.classList.remove('on'); },
      veil: HV.veil, hold: () => { if (ui.say.textContent === set.saidWas) ui.say.classList.remove('on'); /* 싸우던 때의 안내는 걷는다. 이번 프레임에 나온 알림(의뢰를 마침)은 둔다 */ charging = false; charge = 0; soon = 0; cleaveCancel(); view.wild.cancel(); ui.skip.textContent = (IS_TOUCH ? '눌러서' : '아무 키나 눌러') + ' 건너뛰기'; }, free: () => { aimReset(); } }); }
    set.gem = K.gemMesh(); set.hero = HV.create(); group.add(set.hero.group); set.rubble = L.plain([0.3, 0.27, 0.24]);
  }
  function enter() {
    if (!physReady) return false; leaveRange(); shopHide(); if (run) leaveInvasion(); resetInstant(); prepareKits(); if (!set) { build(); makeUi(); set.map = makeMap(); } view.rubble = set.rubble;
    set.group.add(...K.meshes()); earth.off(); K.stand({ floorAt: (x, z, kind) => kind === 3 ? Math.max(0, low(x, z)) : low(x, z), /* 퍼지는 고리(3)는 구덩이 위에 뜬다 */ wet: 0.12, day: 1, dug: 1, canAim: () => !!field && field.phase === 'play' && !field.scene }); ui.lives.parentNode.style.display = 'none';
    const pole = pieces.find(p => p.mesh.userData.flag), keep = new Set([camera, projGroup, craftKit.mark, cleavePreview, pole && pole.mesh]), rest = scene.children.filter(o => !(keep.has(o) || o.isLight || o.isPoints));
    out = { children: scene.children.slice(), rest: new Set(rest), bg: scene.background.clone(), fog: [scene.fog.color.clone(), scene.fog.near, scene.fog.far], hemi: hemi.intensity, sun: sun.intensity, sunAt: sun.position.clone(), sunC: sun.color.clone(), shaft: wand.children.filter(o => o !== crystal && !o.isLight) };
    scene.children = scene.children.filter(o => !out.rest.has(o)); scene.add(set.group); scene.background.setRGB(0.5, 0.42, 0.4); scene.fog.color.setRGB(0.55, 0.45, 0.4); scene.fog.near = 60; scene.fog.far = 330; hemi.intensity = 0.8; sun.intensity = 2.6; sun.position.set(L.SUN[0] * 60, L.SUN[1] * 60, L.SUN[2] * 60); sun.color.setRGB(1, 0.72, 0.42);
    for (const o of out.shaft) o.visible = false; wand.visible = false; crystalMat.visible = false; scene.onBeforeRender = (r, s, c) => { if (c === camera || view.film) set.hero.draw(r); }; craftKit.mark.visible = false; ringOn();
    view.on = true; setRule('field'); document.body.classList.add('den', 'field'); awake = 'village'; air = makeAir(); warned = -1; slide.x = slide.z = 0; rain = makeRain(); bolt = makeBolt(); makeRaised(); loadPieces(); physEngine.setWalls([]);
    for (const s of F.SPOTS) { layCell(s.id, cells[s.id].k); cells[s.id].all = cells[s.id].list.slice(); } for (const id in cells) { cells[id].stamp = (cells[id].stamp || 0) + 1; for (const p of cells[id].all) { p.shown = undefined; p.last = null; p.tint = undefined; p.worn = 0; } }
    for (const id of [...views.keys()]) dropFoe(id); clearFoes(); run = InvasionRules.createRun((Math.random() * 0x7fffffff) | 0, { range: true }); view.practiceResults={}; view.practiceFindings={}; field = F.createField(); field.io = IO; field.fill(run); run.events.length = 0; runEnd = 0; hideResult();
    casts = []; found = new Set<string>(); zoneNow = 'meadow'; worldSeen = WorldRules.open(worldStore); showerT = F.SHOWER.first; showerR = F.rng(4646); openPass(beaten()); hurtT = titleT = eyeY = cross = praise = 0; held = null; clock = 0; lastTick = 0; mana = WorkshopRules.MANA.max; towerUp = true; craftRest = 0; loot = { stone: 0, wood: 0, tile: 0, tooth: 0 }; placeAt(F.START); wasAt = null; HV.rise(); K.updateCap(); K.resetFov(); set.near = false; doing = ''; Evidence.rest(); ui.act.classList.remove('on'); saveShop(); pickCraft(Math.max(0, loadout.findIndex(Boolean))); Journey.enter(); set.keyHint = ui.key.innerHTML; ui.key.innerHTML = keyLine(); HUD.enter(); breaks = []; breakT = 0; set.place = ''; set.placeSee = set.lootSee = 0; set.toldSee = set.toldScout = set.toldMiss = false; aimReset();
    ambience(true); stage.hide(); banner(PLACE.small, PLACE.name, 3); fade(ui.dark, 1); if (!Journey.guiding()) tell('문을 나서면 들판이다. 멀리 보이는 곳부터 골라 가 보자', 5); view.camera(0); drawPieces(true); try { renderer.compile(scene, camera); } catch (e) {} preStartDirty = true; return true;
  }
  // leaveInvasion이 부른다: 마을을 되돌리고 본체의 장면을 다시 놓는다
  view.exit = () => {
    if (!view.on) return; document.body.classList.remove('field-fight'); stage.off(); set.mill.off(); field.clearPractice(); Journey.leave(); view.wild.cancel(); HUD.exit(); ui.key.innerHTML = set.keyHint; aimReset(); delete scene.onBeforeRender; craftKit.mark.remove(set.ring); swap('village'); rain.clear(); bolt.clear(); set.sky.off(); set.bolt.off(); earth.off(); set.air.off(); set.air.hush(); ambience(false); K.hushHum(); document.body.classList.remove('den', 'field'); ui.title.classList.remove('on'); ui.boss.classList.remove('on'); crossEl.classList.remove('foe'); ui.crossMark.className = ''; for (const m of set.signs) { m.see = false; m.el.classList.remove('on'); } fade(ui.dark, 0); fade(ui.hurt, 0); fade(ui.slow, 0); ui.lives.parentNode.style.display = '';
    cleaveCancel(); cleave.fire = false; cleave.slow = 0; cleave.plan = null; cleaveFade = 0; cleavePreview.visible = false; cleaveHud.className = ''; clearSpells(); chunks.length = 0; for (const id of [...views.keys()]) dropFoe(id);
    for (const id in cells) if (id !== 'village') { for (const p of cells[id].list) if (p.frag) { scene.remove(p.mesh); p.mesh.geometry.dispose(); } cells[id].list = []; cells[id].cuts = []; }
    scene.remove(set.group); const lamps = scene.children.filter(o => o.isLight), frags = pieces.filter(p => p.frag).map(p => p.mesh), was = new Set(out.children); scene.children = out.children.filter(o => !o.isLight || lamps.includes(o)).concat(lamps.filter(o => !was.has(o)), frags);
    scene.background.copy(out.bg); scene.fog.color.copy(out.fog[0]); scene.fog.near = out.fog[1]; scene.fog.far = out.fog[2]; hemi.intensity = out.hemi; sun.intensity = out.sun; sun.position.copy(out.sunAt); sun.color.copy(out.sunC); for (const o of out.shaft) o.visible = true; crystalMat.visible = true; wand.visible = true;
    K.chant = null; awake = null; view.on = false; field = null; rain = null; bolt = null; air = null; out = null; K.resetFov(); applyViewport(); resetInstant(); physSuspended = false; shadowDirty = true; preStartDirty = true;
  };
  Object.assign(view, { enter });
  for (const [k, f] of Object.entries({ lock: () => lock, helped: () => helped, posts: () => (posts = standing()), field: () => field, awake: () => awake, cells: () => cells, views: () => views, set: () => set, crossKind: () => crossKind, map: () => set && set.map, rain: () => rain, bolt: () => bolt, air: () => air, raised: () => raised, earth: () => earth, stage: () => stage })) Object.defineProperty(view, k, { get: f });
  view.wakeCell = swap; view.clock = () => clock;
  return view;
})();
export default FieldView;
