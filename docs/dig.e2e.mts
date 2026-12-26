/* 들판의 땅 파임을 실제 게임 페이지에서 확인한다: node docs/dig.e2e.mts [이름 일부]
 * 높이 셈과 주문마다의 값은 dig.test.mts와 terrain.rs의 시험이 본다. 여기서는 걷기·적·조각·겨누기·풀·메우기와 이어진 것을 본다. 재미와 폰의 속도는 재지 않는다. */
import assert from 'node:assert';
import B from './invasion.bot.js';
const pick = process.argv[2] || '', tests: [string, any, (p: any) => Promise<void>][] = [], test = (name: string, opt: any, f: (p: any) => Promise<void>) => tests.push([name, opt, f]);
const enter = (p: any, foes = false) => p.evaluate((foes: boolean) => {
  canvas.requestPointerLock = () => {}; __seed(11); enterField(); locked = playing = started = true; document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
  window.F = FieldRules; window.V = FieldView; window.E = V.earth; __T.frames(5);
  window.at = (x, z) => { player.pos.set(x, F.groundY(x, z) + E.at(x, z) + 1.7, z); player.vel.set(0, 0, 0); };
  window.go = (x, z, tx, tz, pitch) => { at(x, z); player.yaw = Math.atan2(x - tx, z - tz); player.pitch = pitch || -0.15; __T.frames(2); };
  window.only = (kind, n) => { let k = 0; run.foes = run.foes.filter(f => f.kind === kind && k++ < n || (V.dropFoe(f.id), false)); return run.foes[0]; };
  window.tank = () => { V.field.hp = 100; };
  window.boom = (prop, form, x, z, c = 1) => { const from = new THREE.Vector3(player.pos.x, player.pos.y - 0.2, player.pos.z), to = new THREE.Vector3(x, form === 'bolt' ? 0.1 : 0.6, z); castCraft(CR.compile(CR.recipe(prop, form)), c, from, to.clone().sub(from).normalize(), to.clone().setY(0)); };
  window.hit = (prop, x, z, r, n = 1) => { for (let i = 0; i < n; i++) V.splash({ plan: CR.compile(CR.recipe(prop, 'bolt')), c: 1 }, new THREE.Vector3(x, 0.05 + E.at(x, z), z), r, 1, new THREE.Vector3(0, 0, 1)); }; // 맞은 순간만
  if (!foes) only('none', 0); go(8, 192, 8, 202); __T.frames(30);
}, foes);

test('진짜 주문을 쏘면 땅이 파이고, 그림과 풀이 읽는 지도가 따라온다. 한 프레임에 묶음 둘까지만 만든다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => {
    const was = [E.any, physEngine.digCount(), E.seen.built]; boom('fire', 'bolt', 8, 201); let most = 0, late = 0; for (let i = 0; i < 90; i++) { const b = E.seen.built; __frame(); most = Math.max(most, E.seen.built - b); if (E.any && E.seen.waiting) late++; }
    let low = 0, spot = [0, 0]; for (let z = 194; z < 206; z += 0.25) for (let x = 2; x < 14; x += 0.25) if (E.at(x, z) < low) { low = E.at(x, z); spot = [x, z]; }
    const px = FieldLand.U.uDug.value.image.data; let gone = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 200) gone++; return { was, low, spot, most, late, gone, tiles: E.seen.tiles, count: physEngine.digCount(), waiting: E.seen.waiting, steep: physEngine.digSteepest() };
  });
  console.log('      깊이 ' + (-r.low).toFixed(2) + ' m, 묶음 ' + r.tiles + '개, 다 그리기까지 ' + r.late + '프레임'); assert.deepEqual(r.was, [false, 0, 0]); assert.ok(r.low < -0.5 && r.low >= -1.25, r.low + ''); assert.ok(r.most <= 2); assert.equal(r.waiting, 0); assert.equal(r.tiles, r.count); assert.ok(r.gone > 20); assert.ok(r.steep <= 32);
});

test('바람칼은 땅을 파지 않고 지나간 줄의 풀을 눕힌다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => { go(8, 192, 8, 210, -0.2); boom('wind', 'blade', 8, 200); __T.frames(90); let worn = 0, deep = 0; for (let z = 192; z < 225; z += 0.5) { worn += (E.look(8, z) & 255) > 60 ? 1 : 0; for (let x = 5; x <= 11; x += 0.5) deep = Math.max(deep, Math.abs(E.at(x, z))); } return { worn, deep }; });
  assert.ok(r.worn > 15, r.worn + ''); assert.equal(r.deep, 0);
});

test('가장 깊은 구덩이의 바닥에서 여덟 방향으로, 뛰지 않고 걸어 나온다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => {
    hit('fire', 8, 200, 9, 8); const out: any[] = [], bottom = E.at(8, 200);
    for (let k = 0; k < 8; k++) { at(8, 200); __T.frames(2); const a = k * Math.PI / 4, y0 = player.pos.y - 1.7; player.yaw = a; let i = 0, off = 0, last = player.pos.y; for (; i < 60 * 6; i++) { __T.walk(0, -1); __frame(); off = Math.max(off, Math.abs(player.pos.y - 1.7 - E.at(player.pos.x, player.pos.z))); if (Math.hypot(player.pos.x - 8, player.pos.z - 200) > 7) break; } __T.walk(0, 0); __T.frames(2); out.push([y0, Math.hypot(player.pos.x - 8, player.pos.z - 200), i, off]); }
    return { bottom, out };
  });
  console.log('      바닥 ' + r.bottom + ' m, 나오기까지 ' + r.out.map((o: number[]) => (o[2] / 60).toFixed(1)).join('·') + '초'); assert.equal(r.bottom, -1.25); for (const [y0, d, , off] of r.out) { assert.ok(Math.abs(y0 + 1.25) < 0.01, '바닥을 딛지 않음 ' + y0); assert.ok(d > 7, '갇힘 ' + d); assert.ok(off < 0.02, '땅에서 뜨거나 묻힘 ' + off); }
});

test('빠진 적은 바닥까지 내려가고, 기어오르느라 느려진다. 진흙에서도 느리다', {}, async (p) => {
  await enter(p, true);
  const r = await p.evaluate(() => {
    const f = only('fox', 1) || only('horn', 1); at(8, 180); const still = (x, z) => { f.x = x; f.z = z; f.act = 'idle'; f.t = 0; f.vx = f.vz = 0; };
    still(8, 200); __T.frames(5); const flat = f.y; still(8, 200); hit('fire', 8, 200, 9, 8); let down = 0; for (let i = 0; i < 60; i++) { tank(); still(8, 200); __frame(); down = f.y; } hit('water', 2, 212, 2.7);
    const out = [flat, down, E.at(8, 200), E.slow(8, 200), E.slow(2, 212), E.slow(8, 188)]; at(0, 20); __T.frames(30); return { out, after: f.dead ? 0 : f.y, slow: E.slow(8, 200) };
  });
  const [flat, down, h, pit, mud, dry] = r.out; assert.equal(flat, 0); assert.ok(Math.abs(down - h) < 0.03 && h === -1.25, down + ' ' + h); assert.ok(Math.abs(pit - 0.5) < 0.01); assert.ok(mud <= 0.6); assert.equal(dry, 1);
  assert.ok(Math.abs(r.after) < 0.01, '메운 뒤 땅에 묻힌 적 ' + r.after); assert.equal(r.slow, 1);
});

test('마을에 돌아가면 메워지고, 구덩이에 남은 조각은 땅 위로 올라온다. 마을과 개울은 파이지 않는다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => {
    const flat = physEngine.digHash.call(physEngine), S = F.STREAM[2], tries = [[0, 40], [S[0], S[1]]].map(([x, z]) => { hit('fire', x, z, 9, 3); return E.at(x, z); }); const none = physEngine.digSteepest();
    hit('fire', 8, 200, 9, 8); at(8, 150); __T.frames(60); const kept = E.at(8, 200), n = physEngine.digCount(); at(0, 20); __T.frames(30); return { tries, none, kept, n, any: E.any, left: physEngine.digCount(), h: E.at(8, 200), tiles: E.seen.tiles };
  });
  assert.deepEqual(r.tries.map(Math.abs), [0, 0]); assert.equal(r.kept, -1.25, '들판에 있는 동안은 그대로'); assert.ok(r.n > 0); assert.deepEqual([r.any, r.left, r.h, r.tiles], [false, 0, 0, 0]);
});

test('부서진 조각은 구덩이로 굴러들고, 서 있는 물건의 밑은 파이지 않으며, 메우면 묻히지 않는다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => {
    go(-13, 170, -13, 184); __T.frames(60); const stand = pieces.filter(q => !q.disturbed && !q.chunk && q.pos.y - q.half.y < 0.3), a = stand[0], x = a.pos.x, z = a.pos.z, y0 = a.pos.y; hit('fire', x + 1.6, z, 5, 1); const under = E.at(x, z), beside = E.at(x + 2.4, z);
    const pit = [x + 5.5, z - 9]; for (let i = 0; i < 6; i++) hit('fire', pit[0], pit[1], 7, 1); const box = pieces.filter(q => q.struct === 1084 && q.pos.y > 2).slice(-3); box.forEach((q, i) => { q.pos.set(pit[0] + i - 1, 1.5, pit[1]); q.vel.set(0, 0, 0); q.disturbed = true; q.state = 'active'; sendPiece(q); }); __T.frames(300); const depth = E.at(pit[0], pit[1]), dbg = box.map(q => [q.pos.x - pit[0], q.pos.y, q.pos.z - pit[1], q.half.y, q.state, E.at(q.pos.x, q.pos.z)]);
    const sunk = pieces.filter(q => q.pos.y > -10 && q.pos.y < -0.05).length, buried = pieces.filter(q => q.pos.y > -10 && q.pos.y < E.at(q.pos.x, q.pos.z) - 0.05).length; at(0, 20); __T.frames(120); at(-13, 170); __T.frames(120); const low = pieces.filter(q => q.pos.y > -10 && q.pos.y < 0).length; return { y0, under, beside, depth, dbg, sunk, buried, low, n: pieces.length };
  });
  console.log('      구덩이에 든 조각 ' + r.sunk + '개'); assert.equal(r.under, 0); assert.ok(r.beside < -0.3); assert.ok(r.sunk >= 3, '구덩이에 들지 않음 ' + JSON.stringify(r)); assert.equal(r.buried, 0, '땅에 묻힌 조각'); assert.equal(r.low, 0, '메운 땅에 묻힌 조각');
});

test('겨누기: 구덩이 안을 가리키면 그 바닥이 겨눠진다. 판 자리에는 돌기둥이 서지 않는다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => {
    const aim = () => { __T.look(); return V.spot(14, 0); }; go(8, 194, 8, 200, -0.32); __T.frames(20); const flat = aim(); hit('fire', 8, 200, 9, 8); const pit = aim();
    const wild = (x, z) => { mana = 100; V.rain.rest.stone = 0; __T.look(); V.rain.cast('stone', { x: player.pos.x, z: player.pos.z, ux: 0, uz: 1, px: x, pz: z }); __T.frames(120); return V.rain.pillars.filter(q => q.tag >= 3000).length; };
    return { flat: flat && [flat.x, flat.z], pit: pit && [pit.x, pit.z], h: pit && E.at(pit.x, pit.z), inside: wild(8, 200), side: wild(8, 208.5) };
  });
  console.log('      ' + JSON.stringify(r)); assert.ok(r.h < -0.5, '구덩이 바닥이 겨눠지지 않음'); assert.ok(r.pit[1] > r.flat[1] + 0.5, '더 낮은 바닥은 더 멀리서 만난다'); assert.equal(r.inside, 0, '구덩이에 돌기둥이 섬'); assert.equal(r.side, 1, '고른 땅에는 선다');
});

test('겨눈 자리에 닿는다: 파인 땅과 둔덕을 겨눠도 지나쳐 떨어지지 않는다. 먼저 터지면 그 자리가 더 높은 둔덕이다', {}, async (p) => {
  await enter(p);
  for (const fps of [60, 30]) {
    const r = await p.evaluate((fps: number) => {
      const out: any[] = [], keep = V.hit, step = () => __frame(fps === 30 ? 1000 / 30 : undefined);
      const field = () => { E.off(); for (const [x, z, n] of [[8, 201, 2], [5.6, 205, 1], [9.4, 206, 3], [7, 210, 2], [11, 211, 1], [8, 215, 3], [4.5, 214, 2], [9, 220, 2]]) hit('fire', x, z, 2.4, n); }; // 쏠 때마다 같은 땅
      for (const slot of [0, 1, 3]) for (let i = 0; i < 24; i++) {
        field(); go(8, 192, 8 + (i % 5 - 2) * 1.2, 210, -0.1 - 0.006 * i); for (let k = 0; k < 20; k++) step(); charging = false; charge = 0; mana = 100; craftRest = 0; pickCraft(slot); const a = V.aimAt(); if (!a.ground) continue; const T = { x: a.x, y: E.at(a.x, a.z), z: a.z };
        let c: any = null; V.hit = (...v: any[]) => { const h = keep(...v); if (h && !c) c = { x: h.x, y: E.at(h.x, h.z), z: h.z }; return h; }; release(1); for (let k = 0; k < 200 && !c; k++) step(); V.hit = keep; if (!c) { out.push([slot, i, 99, 0]); continue; }
        const far = (q) => Math.hypot(q.x - player.pos.x, q.z - player.pos.z); out.push([slot, i, far(c) - far(T), c.y - T.y, T.y]); for (let k = 0; k < 40; k++) step();
      }
      return out;
    }, fps);
    const near = r.filter((s: any) => Math.abs(s[2]) <= 0.3), short = r.filter((s: any) => s[2] < -0.3), over = r.filter((s: any) => s[2] > 0.3), dug = r.filter((s: any) => Math.abs(s[4]) > 0.05);
    console.log(`      ${fps}fps ${r.length}발(파이거나 솟은 곳 ${dug.length}발): 0.3 m 안 ${near.length}, 앞 둔덕에 먼저 닿음 ${short.length}, 지나침 ${over.length}${over.length ? ' ' + JSON.stringify(over) : ''}`);
    assert.ok(r.length > 50 && dug.length > 15); assert.ok(near.length >= r.length * 0.85, near.length + ''); assert.equal(over.length, 0); for (const s of short) assert.ok(s[3] > 0.05, s + '');
  }
});

test('구덩이 속의 적도 땅에서 솟는 마법에 평지와 같이 아프다', {}, async (p) => {
  await enter(p, true);
  const r = await p.evaluate(() => {
    const f = only('horn', 1), out: any = {}, one = (form, deep) => { E.off(); if (deep) hit('fire', 8, 201, 5, 8); go(8, 192, 8, 201); f.hp = f.max = 1e4; f.burn = 0; let y = 0; const hold = () => { tank(); f.x = 8; f.z = 201; f.vx = f.vz = f.kx = f.ky = f.kz = 0; f.act = 'idle'; f.t = 0; f.y = E.at(8, 201); f.floor = f.y; }; hold(); boom('water', form, 8, 201); for (let i = 0; i < 60 * 5; i++) { hold(); y = Math.min(y, f.y); __frame(); } return [1e4 - f.hp, y]; };
    for (const form of ['erupt', 'whirl', 'wall']) out[form] = [one(form, false), one(form, true)]; return out;
  });
  console.log('      ' + JSON.stringify(r)); for (const k of Object.keys(r)) { const [[a], [b, y]] = r[k]; assert.ok(a > 2 && y < -1, k + a + ',' + y); assert.ok(Math.abs(b / a - 1) < 0.1, `${k} ${a} → ${b}`); }
});

/* ---------------- 메우기와 쌓기 ---------------- */
// 진짜 주문으로 쌓는다. 바로 앞에서 보고 있는 것처럼 흙 솟음을 n번 놓는다
const heaps = (p: any) => p.evaluate(() => { window.pile = (x, z, n = 1, form = 'erupt', prop = 'earth') => { for (let i = 0; i < n; i++) { boom(prop, form, x, z); for (let k = 0; k < 50; k++) { tank(); __frame(); } } return E.at(x, z); }; window.heap = (x, z, n = 1, r = 1.7) => { for (let i = 0; i < n; i++) V.splash({ plan: CR.compile(CR.recipe('earth', 'erupt')), c: 1 }, new THREE.Vector3(x, 0.5, z), r, 1, new THREE.Vector3(0, 0, 1)); return E.at(x, z); }; });

test('흙 솟음을 쏘면 구덩이가 평평하게 메워지고, 더 쏘면 1.25 m까지 쌓인다. 흙벽은 길게 쌓인다. 마을에 돌아가면 함께 돌아간다', {}, async (p) => {
  await enter(p); await heaps(p);
  const r = await p.evaluate(() => {
    const flat = physEngine.digHash(); boom('fire', 'bolt', 8, 201); for (let i = 0; i < 60; i++) __frame(); let spot = [8, 201]; for (let z = 196; z < 206; z += 0.25) for (let x = 4; x < 12; x += 0.25) if (E.at(x, z) < E.at(spot[0], spot[1])) spot = [x, z];
    const line: any[] = [E.at(spot[0], spot[1])]; for (let i = 0; i < 8; i++) line.push(pile(spot[0], spot[1])); go(20, 192, 20, 201); const wall = pile(20, 201, 1, 'wall'), side = [E.at(18.8, 201), E.at(21.2, 201), E.at(20, 203)], kind = E.look(20, 201) >> 16;
    const save = JSON.stringify(localStorage); at(0, 20); __T.frames(30); return { flat, line, wall, side, kind, back: physEngine.digHash(), h: E.at(20, 201), any: E.any, saved: /digHash|terrain|heap/.test(save), steep: physEngine.digSteepest() };
  });
  console.log('      깊이와 높이: ' + r.line.map((v: number) => v.toFixed(2)).join(' → ') + ' m'); assert.ok(r.line[0] < -0.5); const k = r.line.findIndex((v: number) => v >= -0.06); assert.ok(k > 0 && k <= 3 && r.line[k] <= 0, '먼저 평평해진다'); assert.equal(r.line.at(-1), 1.25); assert.equal(Math.max(...r.line), 1.25);
  assert.ok(r.wall > 0.3 && r.side[0] > 0.2 && r.side[1] > 0.2 && r.side[2] < 0.1, JSON.stringify(r)); assert.equal(r.kind, 1); assert.equal(r.back, r.flat); assert.deepEqual([r.h, r.any, r.saved], [0, false, false]);
});

test('가르기 틈에 흙더미 위 뿔멧은 빠지고 구덩이 위 뿔멧은 착지한 뒤에만 빠진다', {}, async (p) => {
  await enter(p, true); await heaps(p);
  const r = await p.evaluate(() => {
    only('horn', 2);
    const [top, air] = run.foes;
    heap(8, 200, 6); hit('fire', 20, 200, 9, 8);
    const high = E.at(8, 200), low = E.at(20, 200);
    Object.assign(top, { x: 8, z: 200, y: high });
    Object.assign(air, { x: 20, z: 200, y: 0 });
    // 이동과 중력은 멈추고 실제 틈의 피해와 갇힘만 전진시킨다.
    const step = () => {
      for (let i = 0; i < 16; i++) V.rain.step(1 / 64, player.pos);
      return [top.hp, top.sunk > 0, air.hp, air.sunk > 0];
    };
    const before = [top.hp, air.hp];
    V.rain.openGap(7, 200, 21, 200);
    const first = step(); air.y = low;
    return { high, low, before, first, landed: step(), again: step() };
  });
  assert.deepEqual([r.high, r.low], [1.25, -1.25]);
  assert.deepEqual(r.before, [130, 130]);
  assert.deepEqual(r.first, [110, true, 130, false]);
  assert.deepEqual(r.landed, [110, true, 110, true]);
  assert.deepEqual(r.again, r.landed);
});

test('발밑에 쌓아도 주인공과 적이 묻히거나 갇히지 않는다: 위로 올라서고, 여덟 방향으로 걸어 내려온다', {}, async (p) => {
  await enter(p, true); await heaps(p);
  const r = await p.evaluate(() => {
    const out: any = { hero: [], walk: [], foe: [] }, f = only('horn', 1), rest = () => { f.act = 'idle'; f.t = 0; f.vx = f.vz = f.kx = f.kz = 0; }; go(8, 200, 8, 210);
    for (let i = 0; i < 6; i++) { heap(8, 200); f.x = 8; f.z = 214; rest(); for (let k = 0; k < 6; k++) { tank(); __frame(); out.hero.push(Math.abs(player.pos.y - 1.7 - E.at(player.pos.x, player.pos.z))); } } const top = player.pos.y - 1.7;
    for (let k = 0; k < 8; k++) { at(8, 200); __T.frames(2); player.yaw = k * Math.PI / 4; let i = 0; for (; i < 360; i++) { tank(); f.x = 8; f.z = 240; rest(); __T.walk(0, -1); __frame(); if (Math.hypot(player.pos.x - 8, player.pos.z - 200) > 6) break; } __T.walk(0, 0); __T.frames(2); out.walk.push([i, player.pos.y - 1.7]); }
    at(8, 185); for (let i = 0; i < 6; i++) { f.x = 20; f.z = 200; rest(); heap(20, 200); for (let k = 0; k < 6; k++) { f.x = 20; f.z = 200; rest(); tank(); __frame(); out.foe.push(Math.abs(f.y - E.at(f.x, f.z))); } } const up = f.y;
    for (let i = 0; i < 240; i++) { rest(); V.field.move(f, 0.06, 0, 0); __frame(); } return { ...out, top, up, end: [f.x, f.y] };
  });
  assert.ok(Math.abs(r.top - 1.25) < 1e-6); assert.ok(Math.max(...r.hero) < 0.06, '주인공이 묻힘 ' + Math.max(...r.hero)); for (const [i, y] of r.walk) assert.ok(i < 200 && Math.abs(y) < 0.3, JSON.stringify(r.walk));
  assert.ok(Math.abs(r.up - 1.25) < 0.02 && Math.max(...r.foe.slice(-3)) < 0.06, r.up + ' ' + Math.max(...r.foe)); assert.ok(r.end[0] > 26 && Math.abs(r.end[1]) < 0.05, r.end + '');
});

test('쌓은 흙을 딛고도 들판을 막은 비탈을 넘지 못한다: 걷기, 달려 뛰기, 블링크. 끝과 마을과 물가에는 쌓이지 않는다', {}, async (p) => {
  await enter(p); await heaps(p);
  const r = await p.evaluate(() => {
    const spots: any[] = [], seenAt = new Set(); for (let z = 40; z < 320 && spots.length < 26; z += 7) for (const s of [-1, 1]) { let x = 0; if (F.edge(x, z) > -3) continue; while (F.edge(x, z) < -1.6 && Math.abs(x) < 90) x += s * 0.25; if (Math.abs(x) < 90 && Math.hypot(x, z) > 30) spots.push([x, z, s]); }
    let worst = -99, made = 0; const why: any[] = [], over = (how) => { const e = F.edge(player.pos.x, player.pos.z); if (e > worst) worst = e; if (e > 0) why.push([how, player.pos.x, player.pos.z, e]); };
    for (const [x, z, s] of spots) {
      E.off(); for (let i = 0; i < 8; i++) for (const d of [0, 1.5, 3]) heap(x - s * d, z); if (E.at(x - s * 1.5, z) > 0.8 || E.at(x - s * 3, z) > 0.8) made++;
      for (const how of ['walk', 'jump', 'blink']) { at(x - s * 3, z); player.yaw = -s * Math.PI / 2; __T.frames(2); for (let i = 0; i < 70; i++) { tank(); mana = 100; __T.walk(0, -1); if (how === 'jump' && player.onGround) { player.vel.y = 8; player.onGround = false; } if (how === 'blink' && i === 5) { V.field.dodgeRest = 0; V.roll(); } __frame(); over(how); } __T.walk(0, 0); }
    }
    E.off(); const S = F.STREAM[2], shut = [[0, 40], [0, 10], [2, -44], [2, -47], [2, -50], [S[0], S[1]]].map(([x, z]) => heap(x, z, 6)); return { n: spots.length, made, worst, why: why.slice(0, 5), shut };
  });
  console.log(`      끝 ${r.n}곳 가운데 ${r.made}곳에 쌓고 넘어 보기, 가장 가까이 간 거리 ${(-r.worst).toFixed(2)} m`); assert.ok(r.n >= 15 && r.made >= r.n * 0.6, JSON.stringify(r)); assert.ok(r.worst <= 0, JSON.stringify(r.why)); assert.deepEqual(r.shut.map(Math.abs), [0, 0, 0, 0, 0, 0], '마을, 마탑 층계 문의 앞뒤, 개울');
});

test('서 있는 돌의 밑과 떠 있는 돌 밑에는 쌓이지 않고, 떨어진 조각은 흙에 묻히지 않는다', {}, async (p) => {
  await enter(p); await heaps(p);
  const r = await p.evaluate(() => {
    const out: any = { stand: [], arch: [] }; for (const [px, pz] of [[-13, 184], [8, 264]]) {
      go(px, pz - 12, px, pz); __T.frames(60); const up = pieces.filter(q => !q.disturbed && !q.chunk && q.pos.y > -10), foot = up.filter(q => q.pos.y - q.half.y < 0.3), was = foot.map(q => q.pos.y); for (let x = px - 9; x <= px + 9; x += 3) for (let z = pz - 9; z <= pz + 9; z += 3) heap(x, z, 4); __T.frames(30);
      foot.forEach((q, i) => out.stand.push(Math.max(Math.abs(E.at(q.pos.x, q.pos.z)), Math.abs(q.pos.y - was[i])))); for (const q of up) { const b = q.pos.y - q.half.y; if (b > 0.4 && b < 3.3) out.arch.push(E.at(q.pos.x, q.pos.z)); }
    }
    E.off(); go(8, 190, 8, 200); __T.frames(30); const box = pieces.filter(q => q.pos.y > 1 && !q.den?.hide).slice(-3); box.forEach((q, i) => { q.pos.set(7 + i, 1.2, 200); q.vel.set(0, 0, 0); q.disturbed = true; q.state = 'active'; sendPiece(q); }); __T.frames(240); const flat = box.map(q => q.pos.y - q.half.y * 0); heap(8, 200, 5, 2.4); const now = box.map(q => q.pos.y - E.at(q.pos.x, q.pos.z)); __T.frames(240);
    return { ...out, n: box.length, flat, now, end: box.map(q => q.pos.y - E.at(q.pos.x, q.pos.z)), top: E.at(8, 200) };
  });
  console.log(`      받침 ${r.stand.length}개, 떠 있는 돌 ${r.arch.length}개, 흙 위의 조각 ${r.end.map((v: number) => v.toFixed(2))}`); assert.ok(r.stand.length >= 6); assert.ok(Math.max(0, ...r.stand) < 0.02, '받침이 들림 ' + Math.max(...r.stand)); assert.ok(Math.max(0, ...r.arch) === 0, '떠 있는 돌 밑 ' + r.arch);
  assert.equal(r.n, 3); assert.ok(r.top > 1); for (const v of [...r.now, ...r.end]) assert.ok(v > 0.03, '묻힌 조각 ' + JSON.stringify(r));
});

test('둔덕에는 돌기둥이 서지 않고, 이미 선 돌기둥은 밑에 흙을 쌓아도 그대로 서 있다', {}, async (p) => {
  await enter(p); await heaps(p);
  const r = await p.evaluate(() => {
    const wild = (x, z) => { mana = 100; V.rain.rest.stone = 0; __T.look(); V.rain.cast('stone', { x: player.pos.x, z: player.pos.z, ux: 0, uz: 1, px: x, pz: z }); __T.frames(120); return V.rain.pillars.filter(q => q.tag >= 3000).length; };
    go(8, 194, 8, 200, -0.32); heap(8, 200, 6); const on = wild(8, 200), flat = wild(8, 206), q = V.rain.pillars.find(o => o.tag >= 3000), was = q && [q.x, q.z, q.foot, q.state]; if (q) for (const [a, b] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) heap(q.x + a, q.z + b, 5); __T.frames(120);
    return { on, flat, was, now: q && [q.x, q.z, q.foot, q.state], under: q && E.at(q.x, q.z), beside: q && Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map(k => E.at(q.x + Math.sin(k * 0.785) * 2.2, q.z + Math.cos(k * 0.785) * 2.2))) };
  });
  console.log('      ' + JSON.stringify(r)); assert.equal(r.on, 0, '둔덕에 돌기둥이 섬'); assert.equal(r.flat, 1); assert.deepEqual(r.now, r.was); assert.equal(Math.abs(r.under), 0); assert.ok(r.beside > 0.3, '곁에는 쌓인다');
});

test('쌓은 흙은 적의 눈을 가린다. 낮으면 보이고, 거인은 넘겨다본다. 알아챈 적은 흙을 넘어와 문다', {}, async (p) => {
  await enter(p, true); await heaps(p);
  const r = await p.evaluate(() => {
    const out: any = {}; for (const kind of ['fox', 'horn', 'giant']) { let f = run.foes.find(q => q.kind === kind); if (!f) { f = run.place(kind, 8, 210); f.pack = 0; }
      const sees = () => { const w = V.field.io.hide; f.y = E.at(f.x, f.z); return !w(f.x, f.y + { fox: 0.75, horn: 1.1, giant: 4.4 }[kind], f.z, 8, E.at(8, 200) + 1.1, 200); }; f.x = 8; f.z = 210; const row: any[] = []; E.off(); row.push(sees()); heap(8, 202.4); row.push(sees()); for (const x of [5, 6.5, 8, 9.5, 11]) heap(x, 202.4, 6); row.push(sees()); out[kind] = row; }
    const f = only('fox', 1); E.off(); for (const x of [2, 3.5, 5, 6.5, 8, 9.5, 11, 12.5, 14]) heap(x, 203, 6); go(8, 200, 8, 210); f.x = 8; f.z = 207; f.y = 0; f.hx = 8; f.hz = 207; /* 제 무리의 자리를 옮겨 놓는다: 멀면 싸우지 않고 돌아간다 */ V.field.hp = 100; run.hurt(8, 0.5, 207, 1, 1, 'craft', 0, null, {}); let low = 100, top = 0; for (let i = 0; i < 60 * 12 && low === 100; i++) { __frame(); low = Math.min(low, V.field.hp); top = Math.max(top, f.y); } return { out, low, top };
  });
  console.log('      ' + JSON.stringify(r)); for (const k of ['fox', 'horn']) assert.deepEqual(r.out[k], [true, true, false], k); assert.deepEqual(r.out.giant, [true, true, true]); assert.ok(r.low < 100 && r.top > 0.8, '흙벽을 넘지 못함');
});

test('쌓은 흙 위도 안전하지 않다: 땅을 치는 공격은 발밑의 흙에서 뜬 높이로 가린다', {}, async (p) => {
  await enter(p, true); await heaps(p);
  const r = await p.evaluate(() => {
    const one = (n) => { E.off(); if (n) heap(8, 200, n, 2.4); go(8, 200, 8, 210); run.foes.forEach(f => { f.x = 8; f.z = 260; }); const out: any[] = []; for (const kind of ['ring', 'rock']) { V.field.hp = 100; V.field.hurtRest = V.field.safe = 0; V.field.shots.length = 0; V.field.shots.push(kind === 'ring' ? { kind, x: 8, y: 0, z: 206, r: 1, grow: 11, end: 17, damage: 14, life: 2, who: '이끼거인' } : { kind, x: 8, y: 5, z: 206, vx: 0, vy: 2, vz: -8, g: 22, r: 0.8, damage: 22, life: 0.4, full: 0.4, tx: 8, tz: 200, boom: 3.4, who: '이끼거인' }); for (let i = 0; i < 90; i++) { run.foes.forEach(f => { f.x = 8; f.z = 260; f.act = 'idle'; }); __frame(); } out.push(V.field.hp < 100); } return [E.at(8, 200), ...out]; };
    return [one(0), one(6)];
  });
  assert.deepEqual(r, [[0, true, true], [1.25, true, true]]);
});

test('들판을 나가면 다른 모드의 땅은 평평하다. 저장에는 아무것도 남지 않는다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => { const keys = () => JSON.stringify(Object.keys(localStorage).sort()), a = keys(); hit('fire', 8, 200, 9, 8); __T.frames(60); const n = physEngine.digCount(), b = keys(), dug = JSON.stringify(localStorage).includes('dig'); V.exit(); return { n, left: physEngine.digCount(), same: a === b, dug, h: physEngine.digHeight(8, 200) }; });
  assert.ok(r.n > 0); assert.equal(r.left, 0); assert.equal(r.h, 0); assert.ok(r.same && !r.dug);
});

test('메우는 때를 다른 쪽(time)으로 바꿔도 돈다: 저절로 메워지고, 그 안에 선 주인공이 함께 올라온다', {}, async (p) => {
  await enter(p);
  const r = await p.evaluate(() => { const T = E.T, was = [T.fill, T.heal]; T.fill = 'time'; T.heal = 0.05; hit('fire', 8, 200, 9, 8); at(8, 200); __T.frames(3); const y0 = player.pos.y - 1.7; let i = 0, off = 0; while (physEngine.digCount() && i++ < 60 * 20) { __frame(); off = Math.max(off, Math.abs(player.pos.y - 1.7 - E.at(player.pos.x, player.pos.z))); } __T.frames(5); const out = { y0, y: player.pos.y - 1.7, i, off, tiles: E.seen.tiles, any: E.any }; [T.fill, T.heal] = was; return out; });
  assert.ok(r.y0 < -1.2); assert.ok(Math.abs(r.y) < 0.01, r.y + ''); assert.ok(r.off < 0.06, '땅과 어긋남 ' + r.off); assert.deepEqual([r.tiles, r.any], [0, false]);
});

(async () => {
  const s = await B.serve(), list = tests.filter(t => t[0].includes(pick)), fails: string[] = []; let ok = 0;
  const lane = async () => { const b = await B.launch(); for (let t; (t = list.shift());) { const [name, o, f] = t; let p: any; try { p = await B.open(b, s.url, o); await f(p); assert.equal(await p.evaluate(() => document.getElementById('error-box')!.textContent), ''); assert.deepEqual(p.logs, []); ok++; console.log('확인  ' + name); } catch (e: any) { fails.push(name); console.log('실패  ' + name + '\n      ' + String(e.stack || e).slice(0, 900)); } if (p) await p.context().close(); } await b.close(); };
  await Promise.all([lane(), lane()]); s.close(); console.log(ok + '가지 확인' + (fails.length ? ', ' + fails.length + '가지 실패' : '')); process.exit(fails.length ? 1 : 0);
})();
