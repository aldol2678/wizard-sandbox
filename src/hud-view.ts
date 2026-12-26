/* 들판의 단추와 표시를 그린다. 자리와 도트의 셈은 hud-rules.ts, 누르는 것은 본편의 단추를 그대로 쓴다
   단추마다 작은 도트 그림(canvas) 하나를 얹고, 보이는 것이 바뀔 때만 다시 그린다. 다른 모드의 단추는 건드리지 않는다 */
import U from './hud-rules.ts';

const HUD = (() => {
  const { DOT, PAD } = U, view: any = { on: false, L: null, drawn: 0, under: 0, fan: false };
  const PROP = { fire: ['#ff7a26', '#4a1f0d', 0], water: ['#4cb2ff', '#12304e', 1], wind: ['#98e36a', '#213a1a', 2], earth: ['#dba85e', '#3b2816', 3], steam: ['#e6eef2', '#3a4149', 4], storm: ['#ffc23c', '#4d3410', 5], lava: ['#ff4a2a', '#480f0c', 6] };
  /* 새 속성(F4): 그림은 아직 없다. 제 빛깔과 글자 하나로 보인다. 어두운 색은 제 빛깔을 0.28배로 낮춘 것 */
  const propOf = (k: string) => { if (PROP[k]) return PROP[k]; const P = WorkshopRules.PROPS[k]; if (!P) return null; const n = parseInt(P.css.slice(1), 16), d = (v: number) => Math.round(v * 0.28).toString(16).padStart(2, '0'); return (PROP[k] = [P.css, '#' + d(n >> 16) + d(n >> 8 & 255) + d(n & 255), null]); };
  const CUT = ['#a06bff', '#2a1a4a', 7], NONE = ['#6b5338', '#140b07'], WOOD = ['#c9a063', '#35241a'], COLD = ['#7cc6ff', '#17283f'];
  const INK = { d: [66, 118, 170], m: [124, 198, 255], w: [240, 250, 255], g: [168, 172, 178], r: [234, 75, 56], p: [255, 190, 170], b: [92, 176, 255], c: [214, 240, 255], s: [226, 176, 112], S: [255, 224, 168], k: [120, 82, 48], y: [255, 226, 110] }, WILD = [['rain', 'sky', ['#7fb4e6', '#1b2b40'], '소나기'], ['stone', 'land', ['#dba85e', '#3b2816'], '돌기둥'], ['push', 'land', ['#a8dc8a', '#20351c'], '등 떠밀기'], ['bolt', 'bolt', ['#ffe27a', '#2b2a4a'], '번개 화살'], ['thunder', 'sky', ['#cfe0ff', '#23264a'], '낙뢰']] as const, DARK = [21, 10, 5], GROUND = 3; // WILD의 앞 셋(비, 돌기둥, 떠밀기)은 폰에서 지형 묶음 한 단추 안에 있다
  const el = (id) => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), step = (v, n) => Math.round(clamp(v, 0, 1) * n) / n;
  const make = (tag, cls?, at?) => { const e = document.createElement(tag); if (cls) e.className = cls; if (at) at.appendChild(e); return e; };

  /* ---------------- 그림: 게임의 마법 그림을 도트로 줄여 쓴다. 새 그림 파일은 없다 ---------------- */
  const icons = [], small = new Map(), medals = []; // medals: 들판 밖에 그려 둔 단추 그림. 그림 파일이 늦게 오면 다시 그린다
  function loadIcons() { if (icons.length) return; SPELLS.forEach((s, i) => { const m = new Image(); icons[i] = null; m.onload = () => { icons[i] = m; small.clear(); bases.clear(); for (const b of all()) b.key = ''; for (const [b, q, c] of medals) if (c.isConnected) draw(b, q); }; m.src = s.icon; }); }
  function icon(i, n) {
    const k = i + ':' + n; if (small.has(k)) return small.get(k); if (!icons[i]) return null; let c = make('canvas'), w = 256; c.width = c.height = w; let x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(icons[i], 0, 0, w, w);
    while (w / 2 >= n) { const d = make('canvas'); d.width = d.height = w / 2; x = d.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w / 2, w / 2); c = d; w /= 2; } // 반씩 줄여야 자글거리지 않는다
    const d = make('canvas'); d.width = d.height = n; x = d.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n, n); const o = { n, px: x.getImageData(0, 0, n, n).data }; small.set(k, o); return o;
  }
  /* ---------------- 도트 찍기 ---------------- */
  const put = (P, i, j, c, a?) => { if (i < 0 || j < 0 || i >= P.W || j >= P.W) return; const k = (j * P.W + i) * 4, d = P.px, t = a === undefined ? 1 : a; d[k] += (c[0] - d[k]) * t; d[k + 1] += (c[1] - d[k + 1]) * t; d[k + 2] += (c[2] - d[k + 2]) * t; d[k + 3] = Math.max(d[k + 3], t * 255); };
  // 격자 그림을 (x, y)를 가운데로. 어두운 외곽선을 먼저 두른다
  function art(P, rows, x, y, col, s?) {
    s = s || 1; const w = rows[0].length, h = rows.length, x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s / 2), on = (i, j) => j >= 0 && j < h && i >= 0 && i < w && rows[j][i] !== '.';
    for (let j = -1; j <= h * s; j++) for (let i = -1; i <= w * s; i++) if (!on(Math.floor(i / s), Math.floor(j / s)) && [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([a, b]) => on(Math.floor((i + a) / s), Math.floor((j + b) / s)))) put(P, x0 + i, y0 + j, DARK);
    for (let j = 0; j < h * s; j++) for (let i = 0; i < w * s; i++) { const c = rows[j / s | 0][i / s | 0]; if (c !== '.') put(P, x0 + i, y0 + j, typeof col === 'function' ? col(j / (h * s)) : INK[c]); }
  }
  function picture(P, i, x, y, n, clip) { // clip: 이 안에만 찍는다 (가르기의 금이 그림에 덮이지 않게)
    const m = icon(i, n); if (!m) return; const x0 = Math.round(x - n / 2), y0 = Math.round(y - n / 2), on = (a, b) => a >= 0 && b >= 0 && a < n && b < n && m.px[(b * n + a) * 4 + 3] > 110 && !(clip && !clip[(y0 + b) * P.W + x0 + a]);
    for (let b = -1; b <= n; b++) for (let a = -1; a <= n; a++) if (on(a, b)) { const k = (b * n + a) * 4; put(P, x0 + a, y0 + b, [m.px[k], m.px[k + 1], m.px[k + 2]]); } else if (on(a - 1, b) || on(a + 1, b) || on(a, b - 1) || on(a, b + 1)) put(P, x0 + a, y0 + b, DARK);
  }
  const badge = (t) => t < 0.55 ? [255, 250, 240] : [255, 226, 166], GEM = { stone: [214, 150, 84], seed: [178, 236, 120], spark: [255, 214, 90] };
  // 바탕: 테두리, 안쪽 색, 그림, 형태 표시, 촉매 보석. 같은 것은 한 번만 찍는다
  const bases = new Map();
  function baseOf(s) {
    const key = [s.form, s.n, s.look, s.pic, s.on ? 1 : 0, s.gems || '', s.twin || '', s.dim ? 1 : 0].join('|'); if (bases.has(key)) return bases.get(key); if (bases.size > 90) bases.clear();
    const [base, deep] = s.colors, pl = U.plate(s.form, s.n, { base, deep, on: s.on, dim: s.dim }), P = { W: pl.W, px: pl.rgba, face: pl.face, rim: pl.rim }, c = P.W / 2, k = s.n / 32;
    if (typeof s.pic === 'number') { const z = { whirl: 0.62, erupt: 0.62, blade: 0.62, wall: 0.6, cleave: 0.74 }[s.form] || 0.72; picture(P, s.pic, c, c + (s.form === 'erupt' ? 2.4 * k : 0), Math.round(s.n * z), s.form === 'cleave' && pl.inside); } else if (s.pic) art(P, U.ART[s.pic], c, c, null, s.pic !== 'eye' && s.n > 38 ? 1.5 : 1);
    else if (s.pic === null && s.look !== 'none') { /* 그림이 없는 새 속성: 제 빛깔의 구슬 하나. 왼쪽 위가 밝고 테가 어둡다 */
      const n = parseInt(base.slice(1), 16), col = [n >> 16, n >> 8 & 255, n & 255], R = Math.round(s.n * 0.25), cx = Math.round(c), cy = Math.round(c);
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const d = Math.hypot(x, y); if (d > R + 0.3) continue; const hi = Math.hypot(x + R * 0.35, y + R * 0.35) < R * 0.38; put(P, cx + x, cy + y, d > R - 1.2 ? DARK : hi ? col.map(v => Math.round(v + (255 - v) * 0.6)) : y > R * 0.35 ? col.map(v => Math.round(v * 0.72)) : col); } }
    if (U.GLYPH[s.glyph]) { const d = s.n * 0.355; art(P, U.GLYPH[s.glyph], c - d, c - d, badge); }
    if (s.gems) s.gems.split(',').forEach((g, i) => { if (!g) return; const x = Math.round(c + (i ? 1 : -1) * s.n * 0.2), y = Math.round(c + s.n * 0.36), G = GEM[g] || [255, 236, 200]; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const m = Math.abs(a) + Math.abs(b); if (m <= 3) put(P, x + a, y + b, m === 3 ? DARK : m === 0 || (a < 0 && b < 0) ? [255, 255, 255] : G); } });
    if (s.twin) art(P, U.DIGIT[s.twin], c + s.n * 0.34, c + s.n * 0.32, () => [255, 250, 240]); bases.set(key, P); return P;
  }
  // 색 대신 글자: 속성의 첫 글자를 단추 아래에 적는다
  const WORD = { fire: '불', water: '물', wind: '바', earth: '흙', steam: '증', storm: '폭', lava: '용', lightning: '번', plant: '식', cloud: '구', light: '빛', bubble: '거', sound: '소', magnet: '자',
    'dense-fire': '불', 'dense-water': '물', 'dense-wind': '바', 'dense-earth': '흙', 'dense-lightning': '번', 'wind-earth': '바', 'earth-wind': '흙',
    ice: '얼', 'dense-ice': '얼', 'water-ice': '물', 'ice-water': '얼', 'wind-ice': '바', 'ice-wind': '얼', 'lightning-ice': '번', 'ice-lightning': '얼' };
  function letter(x, t, W) { const n = W > 46 ? 13 : 11, y = W - PAD - (W > 46 ? 6 : 4); x.font = '900 ' + n + 'px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 4; x.strokeStyle = '#150a05'; x.strokeText(t, W / 2, y); x.fillStyle = '#fff'; x.fillText(t, W / 2, y); }
  /* 바탕 위에 지금의 상태를 얹는다. need: 마력이 찬 만큼(0~1), rest: 남은 재사용 시간(0~1), ring: 테의 게이지(0~1) */
  function draw(b, s) {
    const key = [s.form, s.look, s.pic, s.on ? 1 : 0, s.gems || '', s.twin || '', s.dim ? 1 : 0, s.need, s.rest, s.ring, s.hold, icons[s.pic] ? 1 : 0].join('|'); if (b.key === key) return; b.key = key; view.drawn++;
    const P = baseOf({ ...s, n: b.n }), W = P.W, img = b.img || (b.img = b.x.createImageData(W, W)), o = img.data; o.set(P.px); const lit = s.colors[0], L = [parseInt(lit.slice(1, 3), 16), parseInt(lit.slice(3, 5), 16), parseInt(lit.slice(5, 7), 16)];
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, q = k * 4, to = (c, t) => { o[q] += (c[0] - o[q]) * t; o[q + 1] += (c[1] - o[q + 1]) * t; o[q + 2] += (c[2] - o[q + 2]) * t; };
      if (P.face[k]) { const up = 1 - (j - PAD) / b.n; // 아래에서 위로 찬다
        if (s.need < 1) { if (up > s.need) { const g = (o[q] + o[q + 1] + o[q + 2]) / 3; to([g, g, g], 0.6); to([22, 17, 16], 0.62); } else if (up > s.need - 1.2 / b.n) to([170, 214, 255], 0.75); }
        if (s.rest > 0 && U.turn(i, j, W) < s.rest) to([10, 8, 10], 0.62); }
      else if (P.rim[k] && s.ring < 1) { if (U.turn(i, j, W) >= s.ring) to([24, 16, 14], 0.74); else to(L, 0.55); }
    }
    b.x.putImageData(img, 0, 0); if (WORD[s.look] && (Settings.get('eyes.words') || s.pic === null)) letter(b.x, WORD[s.look], W); /* 그림이 없는 새 속성은 늘 글자를 찍는다 */
    if (s.hold > 0) { const x = b.x, r = b.n / 2 + 3.2; x.lineWidth = 2.4; x.strokeStyle = 'rgba(16,8,4,.7)'; x.beginPath(); x.arc(W / 2, W / 2, r, 0, 7); x.stroke(); x.lineWidth = 1.6; x.strokeStyle = s.hold >= 1 ? '#fff6d8' : lit; x.beginPath(); x.arc(W / 2, W / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.hold); x.stroke(); }
  }
  /* ---------------- 단추에 그림을 얹고 자리를 옮긴다 ---------------- */
  let B = null, zone = null, tag = null, kept = [], fixed = null;
  const all = () => B ? [B.blink, B.jump, B.land, ...B.slots, ...(B.wild || [])].filter(Boolean) : [];
  function fit(b, px) { const n = U.dots(px), W = n + PAD * 2; if (b.n === n) return b; b.n = n; b.img = null; b.key = ''; b.c.width = b.c.height = W; b.c.style.cssText = 'width:' + W * DOT + 'px;height:' + W * DOT + 'px;margin:' + -W * DOT / 2 + 'px 0 0 ' + -W * DOT / 2 + 'px'; b.o = ''; return b; }
  function button(e, px): any { const c = make('canvas', 'hud-cv', e); return fit({ e, n: 0, c, x: c.getContext('2d'), key: '' }, px); }
  const set = (e, o) => { for (const k in o) e.style.setProperty(k, typeof o[k] === 'number' ? o[k] + 'px' : o[k], 'important'); };
  const disc = (e, d) => set(e, { left: d.x - d.d / 2, top: d.y - d.d / 2, right: 'auto', bottom: 'auto', width: d.d, height: d.d }), rect = (e, r) => set(e, { left: r.x, top: r.y, right: 'auto', bottom: 'auto', width: r.w, height: r.h, transform: 'none' });
  function safeArea() { const p = el('hud-safe'), s = getComputedStyle(p), v = (k) => parseFloat(s[k]) || 0; return { t: v('paddingTop'), r: v('paddingRight'), b: v('paddingBottom'), l: v('paddingLeft') }; }
  // 화면 크기, 안전영역, 왼손잡이가 바뀔 때마다 부른다. 시험은 안전영역을 직접 넣는다
  view.want = (w, h) => ({ left: IS_TOUCH && FieldView.ctl.left, size: { small: 0.92, big: 1.15 }[Settings.get('hud.size')] || 1, seats: Settings.seats.get()[w > h ? 'land' : 'port'] }); view.safe = () => fixed || safeArea();
  view.place = (safe) => {
    if (safe !== undefined) fixed = safe; if (!view.on) return; const w = innerWidth, h = innerHeight, S = fixed || safeArea(), L = view.L = U.layout(w, h, S, view.want(w, h)), T = L.top; document.body.classList.toggle('hud-tight', T.tight); document.body.classList.toggle('hud-left', L.left);
    if (!IS_TOUCH) L.map = { x: 12, y: 70, w: 148, h: 148 }; if (FieldView.map) FieldView.map.place(L.map, S, !Settings.get('hud.map')); rect(el('field-boss'), L.boss); view.under = L.under; set(el('den-say'), { left: L.say.x, top: L.say.y, 'max-width': L.say.w }); rect(el('den-stat'), T.stat); rect(el('field-goods'), T.goods); rect(el('den-room'), T.name);
    if (IS_TOUCH) {
      fit(B.blink, L.blink.d); fit(B.jump, L.jump.d); B.slots.forEach((b, i) => fit(b, L.slots[i].d)); fit(B.land, L.land.d); disc(B.land.e, L.land); disc(B.blink.e, L.blink); disc(B.jump.e, L.jump); B.slots.forEach((b, i) => disc(b.e, L.slots[i])); B.wild.forEach((b, i) => { fit(b, L.wild[i].d); disc(b.e, L.wild[i]); }); disc(joyEl, L.joy); set(joyKnob, { width: Math.round(L.joy.d * 0.44), height: Math.round(L.joy.d * 0.44), margin: -Math.round(L.joy.d * 0.22) + 'px 0 0 ' + -Math.round(L.joy.d * 0.22) + 'px' }); joyArt(L.joy.d); zoneAt();
      const anchor = (e, q, y) => { set(e, { left: q.x, top: y, right: 'auto', bottom: 'auto', transform: q.at === 'mid' ? 'translateX(-50%)' : q.at === 'end' ? 'translateX(-100%)' : 'none' }); }; anchor(el('field-act'), L.act, L.act.y); anchor(tag, L.tag, L.tag.y);
    } else { // PC는 단추를 누르지 않으니 아래 가운데에 한 줄로 놓는다
      rect(el('den-stat'), { x: 12, y: 12, w: 236, h: 50 }); rect(el('field-goods'), { x: w - 12 - 196, y: 12, w: 196, h: 44 }); rect(el('den-room'), { x: w - 12 - 196 - 8 - 132, y: 12, w: 132, h: 44 }); rect(el('field-boss'), { x: Math.round(w / 2 - Math.min(210, w * 0.2)), y: 14, w: Math.round(Math.min(420, w * 0.4)), h: 44 }); view.under = 62; set(el('den-say'), { left: '50%', top: '19%', 'max-width': '60vw' }); set(tag, { left: '50%', top: 'auto', bottom: 118, transform: 'translateX(-50%)' }); set(el('field-act'), { left: '50%', bottom: 164, transform: 'translateX(-50%)' });
    }
  };
  /* 조이스틱: 엄지가 닿은 곳이 가운데가 된다. 떼면 제자리로 돌아간다 */
  let joyBg = null, cutting = null;
  function joyArt(d) { const n = U.dots(d), W = n + PAD * 2; if (joyBg && joyBg.n === n) return; if (joyBg) joyBg.c.remove(); const c = make('canvas', 'hud-cv'), x = c.getContext('2d'); joyEl.insertBefore(c, joyEl.firstChild); c.width = c.height = W; c.style.cssText = 'width:' + W * DOT + 'px;height:' + W * DOT + 'px;margin:' + -W * DOT / 2 + 'px 0 0 ' + -W * DOT / 2 + 'px'; const p = U.plate('bolt', n, { base: WOOD[0], deep: WOOD[1], dim: true, body: 0.38 }), P = { W, px: p.rgba }, m = Math.floor(W / 2), t = Math.round(n * 0.37); for (let k = 0; k < 4; k++) for (let a = -k; a <= k; a++) for (const [i, j] of [[a, k - t], [a, t - k], [k - t, a], [t - k, a]]) put(P, m + i, m + j, [226, 189, 124], 0.85); const img = x.createImageData(W, W); img.data.set(P.px); x.putImageData(img, 0, 0); joyBg = { n, c }; }
  function zoneAt() { const L = view.L; cutting = cleaveMode(); const j = L.joy, z = cutting ? { x: j.x - j.d / 2 - 6, y: j.y - j.d / 2 - 6, w: j.d + 12, h: j.d + 12 } : L.zone; set(zone, { left: z.x, top: z.y, width: z.w, height: z.h }); } // 가르기를 긋는 동안에는 자리를 조이스틱만큼으로 줄여 화면을 내준다
  function thumb(e) {
    if (playing && FieldView.pressAct(e)) return; if (!playing || joyId !== null) return; e.preventDefault(); const j = view.L.joy, m = 30, x = clamp(e.clientX, m, innerWidth - m), y = clamp(e.clientY, m, innerHeight - m); joyId = e.pointerId; try { zone.setPointerCapture(e.pointerId); } catch (err) {}
    set(joyEl, { transform: 'translate(' + (x - j.x).toFixed(1) + 'px,' + (y - j.y).toFixed(1) + 'px)' }); joyEl.classList.add('held'); joyUpdate(e);
  }
  const lift = (e?) => { if (e && e.pointerId !== joyId) return; joyReset(); home(); }, home = () => { if (joyEl.classList.contains('held')) { joyEl.classList.remove('held'); set(joyEl, { transform: 'none' }); } };
  // 누르는 순간 나가야 하는 것들: 본편의 단추는 떼는 순간에 듣는다
  const now = (f) => (e) => { if (view.on && playing && e.pointerType !== 'mouse') f(e); };
  const hold = (e, v) => { v.preventDefault(); e.classList.add('held'); try { e.setPointerCapture(v.pointerId); } catch (err) {} };

  /* ---------------- 마법 단추: 누르면 모으고, 끌면 겨누고, 떼면 쏜다 ----------------
     가르기 단추는 누르면 가르기로 바뀐다. 화면을 끄는 것이 선 긋기가 되므로, 둘러보기는 이 단추를 끌어서 한다. 끌지 않고 다시 누르면 가르기를 그만둔다.
     먼저 누른 손가락이 끝날 때까지 다른 마법 단추는 듣지 않는다. 뛰기와 블링크와 조이스틱은 함께 쓸 수 있다 */
  const SLACK = 10; let aim = null; // 엄지가 떨리는 정도(px)는 끈 것으로 치지 않는다
  const press = (i) => now((v) => {
    if (aim) return; const e = B.slots[i].e, was = cleaveMode(); hold(e, v); fold(); if (i === 4 ? !was : was || craftSel !== i) pickCraft(i); // 같은 마법을 이어 쏠 때는 고르는 소리를 내지 않는다
    if (i < 4 && loadout[i]) { charging = true; charge = 0; } aim = { i, e, pid: v.pointerId, x: v.clientX, y: v.clientY, far: false, was };
  });
  function drag(v) {
    if (!aim || v.pointerId !== aim.pid || !playing || cleave.on) return; const dx = v.clientX - aim.x, dy = v.clientY - aim.y; if (!aim.far) { if (Math.hypot(dx, dy) < SLACK) return; aim.far = true; aim.x = v.clientX; aim.y = v.clientY; return; }
    aim.x = v.clientX; aim.y = v.clientY; const k = touchLook(); player.yaw -= dx * k; player.pitch = clamp(player.pitch - dy * (Settings.get('look.flip') ? -k : k), -1.45, 1.45);
  }
  function letGo(v) {
    if (!aim || v.pointerId !== aim.pid) return; const a = aim, c = charge; aim = null; a.e.classList.remove('held'); if (a.i === 4) { if (a.was && !a.far && playing && cleaveMode()) pickCraft(craftSel); return; }
    if (!charging) return; charging = false; if (playing) release(Math.max(0.12, c)); charge = 0;
  }
  // 전화가 오거나 브라우저가 손가락을 가져가면 쏘지 않고 거둔다. 손가락이 화면 가장자리에서 떨어진 것은 뗀 것이다(letGo)
  view.stop = (v?) => { if (!aim || v && v.pointerId !== aim.pid) return; const a = aim; aim = null; a.e.classList.remove('held'); if (a.i < 4) { charging = false; charge = 0; } };
  const halt = () => { if (!view.on || !IS_TOUCH) return; view.stop(); lift(); touchJump = false; el('btn-jump').classList.remove('held'); FieldView.wild.cancel(); for (const b of B.wild) b.e.classList.remove('held'); };
  window.addEventListener('blur', halt); document.addEventListener('visibilitychange', () => { if (document.hidden) halt(); });

  /* ---------------- 지형 묶음: 누르면 비·돌기둥·떠밀기가 펼쳐진다 ----------------
     고른 것은 예전처럼 누르는 동안 자리가 보이고 끌어서 옮기고 떼면 쓴다. 쓰거나, 묶음을 다시 누르거나, 다른 단추를 누르면 접힌다. 걷거나 둘러보는 동안은 펼쳐 둔다 */
  function spread(on) { if (view.fan === on) return; view.fan = on; for (const b of B.wild.slice(0, GROUND)) { b.e.style.setProperty('display', on ? 'block' : 'none', 'important'); b.key = ''; } B.land.e.setAttribute('aria-expanded', String(on)); }
  const fold = () => { if (view.fan && !B.wild.slice(0, GROUND).some(b => b.e.classList.contains('held'))) spread(false); }; // 셋 가운데 하나를 겨누는 중이면 그것이 끝날 때까지 둔다
  function landButton() {
    const e = make('button', 'tc-btn hud-land', castBtn.parentNode) as any; e.type = 'button'; e.setAttribute('aria-label', '지형 마법 펼치기'); e.setAttribute('aria-expanded', 'false');
    e.addEventListener('pointerdown', now((v) => { v.preventDefault(); if (view.fan) fold(); else spread(true); })); return button(e, 47);
  }
  function wildButton([id, , , name], i) {
    const e = make('button', 'tc-btn hud-wild', castBtn.parentNode) as any, W = FieldView.wild; e.type = 'button'; e.setAttribute('aria-label', name); if (i < GROUND) e.style.setProperty('display', 'none', 'important');
    e.addEventListener('pointerdown', now((v) => { v.preventDefault(); if (i >= GROUND) fold(); if (W.down(id, v.pointerId, v.clientX, v.clientY)) hold(e, v); })); e.addEventListener('pointermove', (v) => W.move(v.pointerId, v.clientX, v.clientY));
    e.addEventListener('pointerup', (v) => { e.classList.remove('held'); if (W.up(v.pointerId)) fold(); }); e.addEventListener('pointercancel', (v) => { e.classList.remove('held'); W.cancel(v.pointerId); }); return button(e, 47);
  }

  /* ---------------- 켜고 끄기 ---------------- */
  view.enter = () => {
    if (view.on) return; view.on = true; loadIcons(); if (!el('hud-css')) { const s = make('style', '', document.head); s.id = 'hud-css'; s.textContent = CSS.replace(/BOARD/g, board()); const p = make('div', '', document.body); p.id = 'hud-safe'; }
    const slots = [...craftBar.children], keep = (e) => kept.push([e, e.getAttribute('style')]); kept = []; for (const id of ['field-boss', 'den-say', 'den-stat', 'field-goods', 'den-room', 'field-act', 'btn-reset', 'btn-jump', 'joystick', 'joy-knob']) keep(el(id)); for (const e of slots) keep(e);
    if (!tag) { tag = make('div', 'hud-board', el('den')); tag.id = 'hud-tag'; tag.setAttribute('role', 'status'); } B = { slots: slots.map((e, i) => button(e, 57)) };
    if (IS_TOUCH) {
      B.blink = button(el('btn-reset'), 63); B.jump = button(el('btn-jump'), 49); B.land = landButton(); B.wild = WILD.map(wildButton); view.fan = false; aim = null;
      el('btn-reset').setAttribute('aria-label', '블링크');
      if (!zone) { zone = make('div'); zone.id = 'joy-zone'; zone.addEventListener('pointerdown', thumb); zone.addEventListener('click', (e) => { const a = el('field-act'), r = a.getBoundingClientRect(); if (r.width && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) a.click(); }); zone.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyUpdate(e); }); zone.addEventListener('pointerup', lift); zone.addEventListener('pointercancel', lift); el('btn-reset').addEventListener('pointerdown', now(() => { fold(); FieldView.roll(); })); el('btn-jump').addEventListener('pointerdown', now(fold)); slots.forEach((e, i) => { e.addEventListener('pointerdown', press(i)); e.addEventListener('pointermove', drag); e.addEventListener('pointerup', letGo); e.addEventListener('pointercancel', view.stop); e.addEventListener('lostpointercapture', view.stop); }); } joyEl.parentNode.insertBefore(zone, joyEl);
    } else { const e = make('div', 'cslot hud-dash', craftBar); e.innerHTML = '<span class="key"></span>'; B.blink = button(e, 57); B.dash = e; B.wild = WILD.map(() => { const w = make('div', 'cslot hud-wild', craftBar); w.innerHTML = '<span class="key"></span>'; return button(w, 57); }); }
    joyBg = null; cutting = null; was = ''; tagT = 0; keyNames(); view.place();
  };
  // PC에서 단추 밑에 적는 글쇠. 설정에서 바꾸면 따라 바뀐다
  function keyNames() { if (!B || !B.dash) return; B.dash.firstChild.textContent = Settings.key('blink'); B.wild.forEach((b, i) => { b.e.firstChild.textContent = Settings.key(WILD[i][0]); }); B.slots.forEach((b, i) => { b.e.firstChild.textContent = Settings.key(i < 4 ? 's' + (i + 1) : 'cleave'); }); }
  Settings.hear((id) => { if (!view.on) return; if (id === 'keys' || id === 'all') keyNames(); if (/^(hud\.|hand|seats|all)/.test(id)) view.place(); if (id === 'eyes.words' || id === 'all') for (const b of all()) b.key = ''; });
  view.exit = () => {
    if (!view.on) return; if (IS_TOUCH) halt(); view.on = false; view.fan = false; if (FieldView.map) FieldView.map.place(null); lift(); for (const b of all()) b.c.remove(); if (joyBg) joyBg.c.remove(); joyBg = null; for (const b of B.wild) b.e.remove(); if (B.land) B.land.e.remove(); if (B.dash) { B.dash.remove(); [...craftBar.children].forEach((e, i) => { e.firstChild.textContent = String(i + 1); }); } if (zone) zone.remove(); tag.classList.remove('on'); for (const [e, s] of kept) if (s === null) e.removeAttribute('style'); else e.setAttribute('style', s); el('btn-reset').removeAttribute('aria-label'); kept = []; B = null; document.body.classList.remove('hud-tight', 'hud-left'); craftHud(true);
  };
  window.addEventListener('resize', () => { if (view.on) view.place(); }); window.addEventListener('orientationchange', () => setTimeout(() => { if (view.on) view.place(); }, 250));

  /* ---------------- 매 프레임: 보이는 것이 바뀐 단추만 다시 그린다 ---------------- */
  let was = '', tagT = 0, restOf = 1;
  function spell(q, plan, on): any { if (!q) return { form: 'empty', colors: NONE, look: 'none', pic: null, on, dim: true, need: 1, rest: 0, ring: 1 }; const c = propOf(q.prop) || PROP.fire; return { form: q.form, colors: c, look: q.prop, pic: c[2], glyph: q.form, gems: (q.path || q.end) ? (q.path || '') + ',' + (q.end || '') : '', on, need: plan && mana < plan.mana ? step(mana / plan.mana, 16) : 1, rest: 0, ring: 1 }; }
  view.update = (dt, F) => {
    if (!view.on) return; const field = FieldView.field, cut = cleaveMode(), sel = cut ? 4 : craftSel, q = loadout.map(p => p?.recipe), full = !rule.cleaveGauge || !run ? 1 : clamp(run.gauge, 0, 1), aiming = charging || cleave.on; if (craftRest > restOf || craftRest <= 0) restOf = Math.max(craftRest, 0.001); const rest = craftRest > 0 ? step(craftRest / restOf, 14) : 0;
    const mine = IS_TOUCH ? cut ? 4 : aim && charging ? aim.i : -1 : sel; // 폰에서는 누르는 동안만 밝다. 고르는 단추가 아니라 바로 쏘는 단추다
    for (let i = 0; i < 4; i++) { const o = spell(q[i], loadout[i], i === mine); if (q[i] && (IS_TOUCH || i === sel)) o.rest = rest; if (IS_TOUCH && i === mine) o.hold = step(charge, 40); if (q[i] && q.some((p, j) => j !== i && p && p.prop === q[i].prop && p.form === q[i].form)) o.twin = i + 1; draw(B.slots[i], o); }
    draw(B.slots[4], { form: 'cleave', colors: CUT, look: IS_TOUCH && cut ? 'eye' : 'cut', pic: IS_TOUCH && cut ? 'eye' : 7, glyph: null, on: cut, dim: full < 1, need: full < 1 ? step(full, 20) : 1, rest: 0, ring: full < 1 ? step(full, 28) : 1 });
    const fade = aiming ? '0.45' : '1'; B.slots.forEach((b, i) => { const v = i === (IS_TOUCH ? mine : sel) ? '1' : fade; if (b.o !== v) { b.o = v; b.c.style.opacity = v; } });
    const poor = mana < F.BLINK.mana, wait = field.dodgeRest > 0 ? 1 - field.dodgeRest / (field.dodgeFull || 1) : 1; draw(B.blink, { form: 'bolt', colors: poor ? ['#b9bcc2', '#23242a'] : COLD, look: poor ? 'step' : 'blink', pic: poor ? 'step' : 'blink', on: false, dim: poor, need: 1, rest: 0, ring: step(wait, 28) });
    const states = WILD.map(([id]) => FieldView.wildState(id)); B.wild.forEach((b, i) => { if (IS_TOUCH && i < GROUND && !view.fan) return; const [id, form, colors] = WILD[i], w = states[i], v = w.on ? '1' : fade; draw(b, { form, colors, look: id, pic: id, glyph: null, on: w.on, dim: w.off, need: w.off ? 0 : step(w.need, 16), rest: step(w.rest, 28), ring: 1, hold: step(w.cast, 24) }); if (b.o !== v) { b.o = v; b.c.style.opacity = v; } });
    if (B.land) {
      const g = states.slice(0, GROUND), busy = g.some(w => w.on), v = busy ? '1' : fade, off = g[0].off, soon = HudRules.soonest(g); if (view.fan && !playing) spread(false); // 묶음은 셋 가운데 가장 먼저 쓸 수 있는 하나를 따라 찬다. 마력과 쉬는 시간을 서로 다른 마법에서 따오지 않는다
      draw(B.land, { form: 'land', colors: ['#dba85e', '#3b2816'], look: 'ground', pic: 'ground', glyph: null, on: view.fan, dim: off, need: off ? 0 : step(soon.need, 16), rest: step(soon.rest, 28), ring: 1, hold: step(Math.max(...g.map(w => w.cast)), 24) }); if (B.land.o !== v) { B.land.o = v; B.land.c.style.opacity = v; }
      draw(B.jump, { form: 'bolt', colors: WOOD, look: 'jump', pic: 'jump', on: false, need: 1, rest: 0, ring: 1 }); if (cutting !== cut) zoneAt(); if (joyId === null) home();
    }
    /* 마법 이름: 단추에는 쓰지 않고, 바꿀 때만 잠깐 띄운다 */
    const name = cut ? '가르기' : q[craftSel] ? CR.nameOf(q[craftSel]) : '빈 칸', id = sel + name; if (was !== id) { if (was !== '') { tag.textContent = name; const c = cut ? CUT[0] : q[craftSel] ? (propOf(q[craftSel].prop) || PROP.fire)[0] : '#dcbf90'; tag.style.setProperty('--c', c); tag.classList.add('on'); tagT = 1.2; } was = id; } if (tagT > 0 && (tagT -= dt) <= 0) tag.classList.remove('on');
    if (IS_TOUCH && view.L.tag.up) { const y = el('field-act').classList.contains('on') ? view.L.tag.y - view.L.tag.up : view.L.tag.y; if (view.tagY !== y) { view.tagY = y; set(tag, { top: y }); } }
    const cost = cut ? 0 : loadout[craftSel] ? loadout[craftSel].mana : 0, M = CR.MANA.max, c0 = clamp((mana - cost) / M * 100, 0, 100), c1 = cost <= mana ? cost / M * 100 : 0, k = c0.toFixed(1) + c1.toFixed(1); if (view.cost !== k) { view.cost = k; const e = el('hud-cost'); if (e) { e.style.left = c0 + '%'; e.style.width = c1 + '%'; } }
  };
  // 들판 밖(가방)에서도 같은 단추 그림을 쓴다. 속성은 그림, 형태는 테두리
  // 속성의 그림(메달 가운데에 넣는 그 그림)의 주소. 모르는 속성이면 null
  view.iconOf = (prop) => { const c = propOf(prop); return c && SPELLS[c[2]] ? SPELLS[c[2]].icon : null; };
  view.medal = (q, px, on) => { const n = U.dots(px), W = n + PAD * 2, c = make('canvas', 'hud-cv'); c.width = c.height = W; c.style.cssText = 'width:' + W * DOT + 'px;height:' + W * DOT + 'px;margin:' + -W * DOT / 2 + 'px 0 0 ' + -W * DOT / 2 + 'px'; loadIcons(); const b = { n, x: c.getContext('2d'), key: '' }, s = spell(q, null, on); draw(b, s); if (medals.length > 240) medals.splice(0, medals.length, ...medals.filter(m => m[2].isConnected)); medals.push([b, s, c]); return c; };
  view.board = () => board(); view.tagged = () => tag && tag.classList.contains('on') ? tag.textContent : '';

  /* ---------------- 나무판과 글꼴 ---------------- */
  // 모서리가 계단인 나무판. 아홉 조각으로 늘여 쓴다
  let wood = ''; function board() { if (wood) return wood; const n = 24, c = make('canvas'); c.width = c.height = n; const x = c.getContext('2d'), cut = (i, j) => { const a = Math.min(i, n - 1 - i), b = Math.min(j, n - 1 - j); return a + b < 3; }, near = (i, j, d) => { for (let v = -d; v <= d; v++) for (let u = -d; u <= d; u++) if (Math.abs(u) + Math.abs(v) <= d) { const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= n || b >= n || cut(a, b)) return true; } return false; };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (cut(i, j)) continue; const g = ((i * 5 + j * 11) % 7) / 7; x.fillStyle = near(i, j, 1) ? '#150a05' : near(i, j, 2) ? (j < n / 2 ? '#d3a052' : '#8a5a26') : near(i, j, 3) ? '#1d0f08' : g > 0.8 ? 'rgba(58,36,23,.93)' : 'rgba(46,28,18,.93)'; x.fillRect(i, j, 1, 1); } const b = make('canvas'); b.width = b.height = n * 6; const y = b.getContext('2d'); y.imageSmoothingEnabled = false; y.drawImage(c, 0, 0, n * 6, n * 6); return wood = 'url(' + b.toDataURL() + ')'; }
  const mini = (k, col?) => { const r = U.ART[k]; let s = ''; r.forEach((l, j) => { for (let i = 0; i < l.length; i++) if (l[i] !== '.') s += `<rect x="${i}" y="${j}" width="1.05" height="1.05" fill="rgb(${INK[l[i]].join()})"/>`; }); return `url('data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 6">' + s + '</svg>')}')`; };
  const CSS = `
  #hud-safe { position: fixed; visibility: hidden; pointer-events: none; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  .hud-cv { position: absolute; left: 50%; top: 50%; image-rendering: pixelated; pointer-events: none; transition: transform .08s; }
  body.field .cslot, body.field .tc-btn { background: none !important; border: 0 !important; box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; overflow: visible !important; padding: 0; opacity: var(--hud-see, 1) !important; transform: none; } body.field .tc-btn { font-size: 13px; }
  body.field .cslot > i, body.field .cslot > .nm, body.field.touch .tc-btn > span { position: absolute; opacity: 0; pointer-events: none; font-size: 11px; } body.field.touch #btn-cast, body.field.touch #btn-pause { display: none !important; } body.field.touch .cslot { border-radius: 50%; touch-action: none; } body.field.touch :is(.hud-land, .hud-wild) { border-radius: 50%; } body.field.touch #btn-jump, body.field.touch #btn-reset { color: transparent !important; }
  body.field.touch .cslot::after, body.field.touch .tc-btn::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; } body.field .held > .hud-cv, body.field.touch .cslot:active > .hud-cv, body.field.touch .tc-btn:active > .hud-cv { transform: scale(.93); }
  body.field #joystick { background: none !important; border: 0 !important; box-shadow: none !important; pointer-events: none; opacity: calc(.72 * var(--hud-see, 1)); } body.field #joystick.held { opacity: 1; } body.field #joystick .stick-label { display: none; } body.field #joy-knob { border: 3px solid #2a180e !important; background: radial-gradient(circle at 40% 32%, #ffe6ae, #c98f3e 52%, #7a4c1c) !important; box-shadow: 0 2px 0 rgba(8,4,2,.5); z-index: 1; }
  #joy-zone { position: fixed; z-index: 14; touch-action: none; -webkit-tap-highlight-color: transparent; }
  .hud-board, body.field #den-stat, body.field #den-room, body.field #field-goods { box-sizing: border-box; background: none; border: 9px solid transparent; border-image: BOARD 54 fill / 9px stretch; border-radius: 0; box-shadow: none; image-rendering: pixelated; }
  #hud-tag { position: absolute; padding: 0 8px; height: 34px; line-height: 16px; white-space: nowrap; font-size: 14px; font-weight: 800; color: #ffeccb; text-shadow: 0 1px 0 #150a05; opacity: 0; transition: opacity .15s; pointer-events: none; z-index: 2; } #hud-tag.on { opacity: 1; } #hud-tag::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 7px; background: var(--c); transform: rotate(45deg); box-shadow: 0 0 0 1.5px #150a05; }
  body.field #den-stat { padding: 0 1px; display: flex; flex-direction: column; justify-content: center; gap: 4px; } body.field .den-bar { display: block; position: relative; padding-left: 14px; } body.field .den-bar > b { position: absolute; left: 0; top: 50%; width: 11px; height: 10px; margin-top: -5px; overflow: hidden; text-indent: -99px; background: center / contain no-repeat; image-rendering: pixelated; } body.field .den-bar.hp > b { background-image: ${'HEART'}; } body.field .den-bar.mp > b { background-image: ${'DROP'}; }
  body.field .den-bar > span { display: block; height: 12px; border: 1.5px solid #150a05; border-radius: 0; background: #2b1710; } body.field .den-bar.mp > span { height: 8px; } body.field .den-bar i { background: linear-gradient(180deg, #ff7a63 0 25%, #ea4b38 25% 60%, #b3231a 60%); } body.field .den-bar.mp i { background: linear-gradient(180deg, #a6d8ff 0 25%, #63b6ff 25% 60%, #2f74d0 60%); } body.field.touch .den-bar em { display: none; } body.field:not(.touch) .den-bar em { font-size: 10px; line-height: 12px; } body.field:not(.touch) .den-bar > span, body.field:not(.touch) .den-bar.mp > span { height: 14px; }
  #hud-cost { background: rgba(255,255,255,.42) !important; transition: none; } body.field .den-bar.mp.low > span { border-color: #ff9d7a; } body.field .den-bar.mp.gain > span { box-shadow: 0 0 9px 1px #7fc4ff; }
  body.field #den-room { padding: 0; display: flex; align-items: center; justify-content: center; text-align: center; font-size: 13px; line-height: 13.5px; font-weight: 800; color: #ffeccb; word-break: keep-all; } body.field.hud-tight #den-room { font-size: 11.5px; line-height: 13px; border-width: 6px; } body.field.touch #den-say { font-size: 14px; padding: 7px 14px; z-index: 2; box-sizing: border-box; } body.field .fsign, body.field .fp { z-index: 0; } body.field #den-stat, body.field #den-room, body.field #field-goods, body.field #field-boss, body.field #den-say { z-index: 1; } body.field.touch #den-say { z-index: 2; }
  body.field #field-goods { padding: 0 2px; flex-direction: row; align-items: center; justify-content: space-around; gap: 6px; font-size: 13px; } body.field #field-goods span { gap: 5px; } body.field.hud-tight #field-goods { display: grid; grid-template-columns: 1fr 1fr; gap: 0 3px; font-size: 11.5px; line-height: 13px; } body.field.hud-tight #field-goods span { gap: 4px; } body.field.hud-tight #field-goods span::before { width: 7px; height: 7px; } /* 재료가 여덟(B3): 넓은 칸은 두 줄로 넷씩, 좁은 폰은 방금 얻은 넷만 */ body.field #field-goods:not(.few) { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0 4px; font-size: 11.5px; line-height: 13px; } body.field #field-goods:not(.few) span { gap: 4px; } body.field #field-goods:not(.few) span::before { width: 7px; height: 7px; } body.field.hud-tight #field-goods { grid-template-columns: 1fr 1fr; } body.field.hud-tight #field-goods span.off { display: none; } body.field #field-goods.gain { box-shadow: 0 0 14px 1px #ffd98a; }
  /* 폰: 지역 이름은 들어설 때, 재료는 주웠을 때만 잠깐 (field-view.ts가 see를 붙인다) */
  body.field.touch :is(#den-room, #field-goods) { opacity: 0; transition: opacity .3s; } body.field.touch :is(#den-room, #field-goods).see { opacity: 1; }
  body.field #field-boss { display: block; } body.field:not(.shopping) #field-boss { min-width: 0; }
  body.field:not(.touch) #craftbar { backdrop-filter: none; -webkit-backdrop-filter: none; background: none; border: 0; box-shadow: none; padding: 0; gap: 14px; bottom: 34px; display: flex; } body.field:not(.touch) .cslot { width: 57px; height: 57px; margin: 0; } body.field:not(.touch) .cslot.cut { margin-left: 12px; } body.field .cslot .key { z-index: 1; left: 50%; top: auto; bottom: -23px; transform: translateX(-50%); font-size: 11.5px; line-height: 15px; padding: 0 6px; color: #ffeccb; background: rgba(28,16,10,.85); border: 1px solid #8a6a3c; } body.field.touch .cslot .key { display: none; }
  body.field #den-key { bottom: 6px !important; bottom: 124px !important; } body.shopping .hud-dash, body.shopping #joy-zone, body.shopping #hud-tag { display: none !important; } body:not(.playing) #joy-zone { display: none; }
  body.field:not(.playing) #den, body.field:not(.playing) #craftbar, body.field:not(.playing) #crosshair, body.field:not(.playing) #pops { visibility: hidden; }
  `.replace('HEART', mini('heart')).replace('DROP', mini('drop'));
  return view;
})();
export default HUD;
