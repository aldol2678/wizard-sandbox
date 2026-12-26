/* node lab/terrain-m05/field.e2e.mts [--accept]
 * 기본 실행은 #46에서 측정한 현상과 목표만 허용한다. --accept에서는 목표만 합격이다. */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import B from '../../docs/invasion.bot.js';
import { field, withGame } from './lane.mts';

const args = process.argv.slice(2);
assert.ok(!args.length || isDeepStrictEqual(args, ['--accept']), '선택 인자는 --accept 하나다.');
const pending: string[] = [];
const near = (a: number, b: number, e = 0.001) => Math.abs(a - b) <= e;
function gate(name: string, value: unknown, pass: boolean, reproduced: boolean) {
  const info = name + ' ' + JSON.stringify(value);
  if (pass) { console.log('통과', info); return; }
  assert.ok(reproduced, '새로운 실패 ' + info);
  console.log('미달', info); pending.push(name);
}

async function gaps(p) {
  const rows = await p.evaluate(() => {
    const f = only('horn');
    const out = [];
    for (const up of [null, true, false]) {
      E.off();
      if (up !== null) heap(up);
      Object.assign(f, { x: -14, hx: -14, tx: -14, z: 360, hz: 360, tz: 360,
        act: 'idle', wander: 99, hp: f.max, y: 0, floor: 0, daze: 0, sunk: 0, kx: 0, ky: 0, kz: 0 });
      V.field.move(f, 0, 0, 0); __T.frames(45);
      const ground = window.surface(f.x, f.z), feet = f.y;
      // 접지까지는 게임 루프를 돌린다. 이후에는 이동·회복·낙하 없이 실제 비 규칙과 피해 연결만 전진시킨다.
      for (const lift of [0, 0.401]) {
        f.y = feet + lift; f.hp = f.max; f.daze = f.sunk = 0;
        if (!V.rain.openGap(-16, 360, -12, 360)) throw Error('틈을 열지 못했다');
        const step = n => { while (n--) V.rain.step(1 / 64, player.pos); };
        step(15); const before = f.hp;
        step(1); const first = f.hp;
        step(48); const last = f.hp;
        out.push({ ground, feet, lift, before, first, last, trapped: f.sunk, ids: V.rain.gaps[0].hit.size });
        V.rain.gaps.length = 0;
      }
    }
    return out;
  });
  assert.deepEqual(rows.map(q => q.ground), [0, 0, 1.25, 1.25, -1.25, -1.25]);
  for (const q of rows) {
    assert.equal(q.feet, q.ground); assert.equal(q.before, 130);
    const got = [q.first, q.last, q.trapped, q.ids];
    const hit = [110, 110, 2.4, 1], miss = [130, 130, 0, 0];
    const known = q.ground === 1.25 && !q.lift ? miss : q.ground === -1.25 && q.lift ? hit : null;
    gate(`G2 지면 ${q.ground} m, 발 간격 ${q.lift} m`, got,
      isDeepStrictEqual(got, q.lift ? miss : hit), isDeepStrictEqual(got, known));
  }
}

async function chase(p, slope: boolean) {
  const a = await p.evaluate(() => {
    const f = only('horn');
    at(-14, 366, 0);
    Object.assign(f, { x: -14, hx: -14, tx: -14, z: 352, hz: 352, tz: 352,
      face: 0, wander: 99, act: 'idle', y: F.groundY(-14, 352), floor: F.groundY(-14, 352) });
    V.field.move(f, 0, 0, 0);
    V.field.sense.hit(f, player.pos); // 이미 알아챈 적의 추격과 돌진
    let worst = 0, peak = 0, dash = false, chase = false;
    for (let i = 0; i < 360 && V.field.hp === 100; i++) {
      __frame();
      if (f.act === 'chase') chase = true;
      if (f.act === 'dash') dash = true;
      if (f.z >= 352 && f.z <= 366) {
        const ground = F.groundY(f.x, f.z);
        worst = Math.max(worst, Math.abs(f.y - ground), Math.abs(f.floor - ground));
        if (f.z >= 364) peak = Math.max(peak, f.y);
      }
    }
    return { chase, dash, z: f.z, hp: V.field.hp, worst, peak };
  });
  assert.ok(a.chase && a.dash && a.z >= 364 && a.hp === 82, JSON.stringify(a));
  gate('N1 뿔멧 발과 바닥', a, a.worst <= 0.08, slope && near(a.worst, 4) && near(a.peak, 0));
}

async function walkLane(p, slope: boolean, bank: boolean, hz: number) {
  console.log(bank ? '원본 흙 둔덕' : slope ? '경사 왕복' : '평지 왕복');
  const rows = await p.evaluate(({ bank, hz }) => {
    only(); at(-14, 344);
    E.off();
    if (bank && heap() !== 1.25) throw Error('흙 솟음 중심 높이');
    const here = (o) => F.groundY(o.x, o.z) + E.at(o.x, o.z);
    const rows = [];
    for (const sign of [1, -1]) {
      player.yaw = sign > 0 ? Math.PI : 0; __T.frames(60);
      let error = 0, mesh = 0, air = 0, minCam = Infinity, jump = 0, n = 0;
      let previous = camera.position.y;
      __T.walk(0, sign);
      while (n < hz * 8 && sign * (player.pos.z - (sign > 0 ? 368 : 344)) < 0) {
        __frame(1000 / hz); n++;
        const m = player.pos, c = camera.position;
        error = Math.max(error, Math.abs(m.y - F.BODY.eye - here(m)));
        if (!player.onGround) air++;
        if (n % 5 === 1) mesh = Math.max(mesh, Math.abs(window.surface(m.x, m.z) - here(m)));
        minCam = Math.min(minCam, c.y - here(c));
        jump = Math.max(jump, Math.abs(c.y - previous)); previous = c.y;
      }
      __T.walk(0, 0); __T.frames(40);
      const follow = Math.abs(HeroView.cam.foot - here(player.pos));
      rows.push({ sign, n, follow, z: player.pos.z, drift: Math.abs(player.pos.x + 14), mesh, error, air, minCam, jump });
    }
    return rows;
  }, { bank, hz });
  for (const q of rows) {
    const tag = (q.sign > 0 ? '오르기' : '내리기') + ' ' + hz + 'Hz';
    assert.ok(Math.abs(q.n / hz - 4) <= (bank ? 0.6 : 0.2) && q.drift < 0.05 && q.mesh < 0.001 &&
      q.air === 0 && (q.sign > 0 ? q.z >= 368 : q.z <= 344), JSON.stringify(q));
    gate('P1 ' + tag, { frames: q.n, error: q.error }, q.error <= 0.03, slope && near(q.error, 4));
    assert.ok(q.jump <= 0.30, '카메라 급변 ' + JSON.stringify(q));
    const oldMin = hz === 60 ? (q.sign > 0 ? -1.40 : -1.63) : (q.sign > 0 ? 0.99 : -0.08);
    gate('C1 ' + tag, { min: q.minCam, jump: q.jump, follow: q.follow },
      q.minCam >= 0.15 && q.follow <= 0.05, slope && near(q.minCam, oldMin, 0.05) && near(q.follow, q.sign > 0 ? 4 : 0, 0.05));
  }
}

async function landing(p, slope: boolean) {
  const a = await p.evaluate(() => {
    at(-14, 348);
    __T.walk(0, 1); V.field.dodgeRest = 0;
    const roll = V.roll();
    __T.walk(0, 0);
    const pos = player.pos, blink = pos.z, feet = pos.y - F.BODY.eye;
    const target = window.surface(pos.x, pos.z);
    __T.frames(60);
    const start = pos.y;
    keys.Space = true; __frame(); keys.Space = false;
    let rise = 0, air = 0;
    for (let i = 0; i < 120; i++) {
      __frame(); rise = Math.max(rise, pos.y - start);
      if (!player.onGround) air++;
    }
    return { kind: roll?.kind, blink, feet, target, air, rise, end: pos.y - F.BODY.eye, drift: Math.abs(pos.z - blink) };
  });
  assert.ok(a.kind === 'blink' && near(a.blink, 354) && a.air > 10 && a.air < 100 &&
    a.rise > 1 && a.rise < 1.3 && a.drift < 0.02 && near(a.target, slope ? 1.5 : 0), JSON.stringify(a));
  gate('P2 블링크 직후와 점프 착지', a, near(a.feet, a.target, 0.03) && near(a.end, a.target, 0.03),
    slope && near(a.feet, 0) && near(a.end, 0));
}

async function placement(p, slope: boolean) {
  const a = await p.evaluate(() => {
    only(); at(-14, 348); __draw();
    const { trees, rocks } = F.scenery();
    const samples: Record<string, number[][]> = { tree: [], rock: [], shrub: [] };
    // GPU로 보내는 iP의 xyz. t.y와 지형 변형을 더한 뒤 검사한다.
    for (const mesh of V.set.group.children) {
      const g = mesh.geometry, pos = g?.attributes.iP;
      if (!pos || !g.attributes.iR) continue;
      for (let i = 0; i < g.instanceCount; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (x < -22 || x > -6 || z < 350 || z > 372) continue;
        const atPoint = q => Math.hypot(q.x - x, q.z - z) < 0.001;
        const kind = trees.some(atPoint) ? 'tree' : rocks.some(atPoint) ? 'rock' : 'shrub';
        samples[kind].push([y, window.surface(x, z)]);
      }
    }
    const rock = rocks.find(q => Math.hypot(q.x + 19.9, q.z - 354.77) < 0.01);
    const { x, z } = rock, y = window.surface(x, z);
    const slide = F.slide(x, z, F.BODY.r, y);
    const through = dy => F.trace(x - 2, y + dy, z, x + 2, y + dy, z, 0.02) >= 0;
    return { samples, y, push: Math.hypot(slide.x - x, slide.z - z), radius: 0.82 * rock.s + F.BODY.r,
      blocked: through(0.5), clear: !through(1.6) };
  });
  for (const kind of ['tree', 'shrub', 'rock']) {
    const rows = a.samples[kind];
    assert.ok(rows.length >= (kind === 'tree' ? 2 : 1) && rows.every(([, y]) => slope ? y > 0.4 : near(y, 0)), kind + ' 표본 누락');
    gate('V1 ' + kind, rows, rows.every(([root, y]) => near(root, y, 0.05)),
      slope && rows.every(([root]) => near(root, 0)));
  }
  assert.ok(a.clear && near(a.y, slope ? 1.6924 : 0));
  gate('K1 바위와 몸·광선 충돌', [a.push, a.blocked], near(a.push, a.radius) && a.blocked,
    slope && near(a.push, 0) && !a.blocked);
}

async function rays(p, slope: boolean) {
  const a = await p.evaluate(() => {
    at(-14, 347, Math.PI, -0.2); __T.sync();
    const floor = V.set.group.children.filter(m => m.isMesh && m.visible && m.renderOrder === 0.5);
    const ray = new THREE.Raycaster();
    const aim = V.aimAt();
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    ray.ray.origin.y -= 0.05;
    const goal = ray.intersectObjects(floor, false)[0].point;
    const aimError = Math.hypot(aim.x - goal.x, aim.y - goal.y - 0.05, aim.z - goal.z);
    Object.assign(cleave, { ax: innerWidth * 0.43, bx: innerWidth * 0.57, ay: innerHeight / 2, by: innerHeight / 2 });
    if (!V.split(true)) throw Error('가르기 선분이 열리지 않음');
    const gap = V.rain.gaps.pop();
    const miss = (ndc, x, z) => {
      ray.setFromCamera({ x: ndc, y: 0 }, camera);
      const goal = ray.intersectObjects(floor, false)[0].point;
      return Math.hypot(x - goal.x, z - goal.z);
    };
    const projectile = y => V.hit(new THREE.Vector3(-14, y, 354), 0.08, new THREE.Vector3(0, 0, 120), 1 / 30);
    const impact = projectile(1.1);
    const sees = up => V.field.sense.canSee({ kind: 'fox', x: -14, y: F.groundY(-14, 357), z: 357, face: 0 },
      -14, F.groundY(-14, 371), 371, up, 1);
    return { aimed: aim.ground, aimError, aimY: aim.y, gapError: Math.max(miss(-0.14, gap.ax, gap.az), miss(0.14, gap.bx, gap.bz)),
      impact: impact && [impact.z, impact.y], high: !!projectile(2),
      lowSight: sees(0.6), highSight: sees(2) };
  });
  assert.ok(a.aimed && !a.high && a.highSight, JSON.stringify(a));
  gate('N2 여우 시야', a.lowSight, a.lowSight === !slope, slope && a.lowSight);
  gate('A1 조준선 오차', a.aimError, a.aimError <= 0.05, slope && near(a.aimY, 0.05) && near(a.aimError, 4.22, 0.05));
  gate('A2 가르기 양 끝 오차', a.gapError, a.gapError <= 0.1, slope && near(a.gapError, 4.30, 0.05));
  const hit = a.impact !== null && near(a.impact[0], 352, 0.02) && near(a.impact[1], 1.05, 0.02);
  gate('A3 탄 지면 접점', a.impact, slope ? hit : a.impact === null, slope && a.impact === null);
  const depth = await p.evaluate(() => {
    const y = window.surface(-14, 366), plan = CR.compile(CR.recipe('fire', 'bolt'));
    V.splash({ plan, c: 1 }, new THREE.Vector3(-14, y + 0.05, 366), 2.7, 1, new THREE.Vector3(0, 0, 1));
    __T.frames(20);
    const delta = E.at(-14, 366), drawn = window.surface(-14, 366) - y;
    E.off();
    return { delta, drawn };
  });
  assert.ok(near(depth.drawn, depth.delta));
  gate('A4 같은 지상 폭발의 파임', depth, near(depth.delta, -0.546875, 1 / 64), slope && depth.delta === 0);
}

async function saved(p, slope: boolean) {
  const a = await p.evaluate(() => {
    const X = EvidenceRules, exp = () => localStorage.getItem(X.KEY);
    const code = () => CR.toCode(shopSave(), Journey.pack());
    const untouched = exp() === null && !Evidence.book.save.notes[X.E];
    const stone = X.STONES.high;
    at(stone.x - 1.6, stone.z); document.getElementById('field-act')!.click(); __T.frames(6);
    const partial = exp(), ws1 = code(), packed = CR.moreOf(ws1);
    // 옛 WS1의 j에는 여섯째 칸이 없다. 현재의 부분 기록을 남겨야 한다.
    const old = CR.toCode(shopSave(), JourneyRules.pack(Journey.save(), []));
    Journey.load(CR.moreOf(old));
    const retained = exp() === partial;
    at(-14, 360); E.off();
    const snapshot = () => Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)]);
    const before = snapshot(), raised = heap();
    const under = window.surface(-14, 360), same = code() === ws1;
    const unchanged = JSON.stringify(before) === JSON.stringify(snapshot());
    at(8, 200); at(-14, 360); const back = E.at(-14, 360), stood = player.pos.y - F.BODY.eye;
    V.goHome(); __T.frames(65);
    const home = [V.field.inVillage, E.any, physEngine.digCount(), E.seen.tiles, window.surface(-14, 360)];
    // 다시 변형한 채 새로고침한다. 귀환한 뒤 빈 상태만 불러오는 거짓 양성을 피한다.
    at(-14, 360); const last = heap();
    return { untouched, partial, ws1, packed, retained, raised, under, stood, same, unchanged, back, home, last };
  });
  assert.ok(a.untouched && a.retained && a.same && a.partial && a.packed.length === 6 && a.packed[5]?.[0] === 1);
  const notes = JSON.parse(a.partial).notes;
  assert.deepEqual(Object.keys(notes), ['exp.valley.w']);
  assert.deepEqual(notes['exp.valley.w'].seen, ['high']); assert.equal(notes['exp.valley.w'].got, false);
  assert.ok(a.unchanged, '같은 칸에서 흙을 쌓는 동안 저장소가 바뀌었다');
  assert.deepEqual([a.raised, a.under, a.back, a.last], [1.25, slope ? 4.25 : 1.25, 1.25, 1.25]);
  gate('D1 복귀 후 흙 위 지면과 발', [a.under, a.stood], near(a.stood, a.under, 0.03), slope && near(a.stood, 1.25));
  assert.deepEqual(a.home, [true, false, 0, 0, slope ? 3 : 0]);
  await p.reload(); await B.wait(p, () => typeof physReady !== 'undefined' && physReady);
  const b = await p.evaluate(ws1 => {
    canvas.requestPointerLock = () => {}; __seed(11); enterField();
    locked = !IS_TOUCH; playing = started = true;
    for (let i = 0; i < 10; i++) __frame();
    const V = FieldView, X = EvidenceRules;
    const seen = JSON.parse(localStorage.getItem('wizard-sandbox:world:v1')!).seen;
    const exp = () => localStorage.getItem(X.KEY), stored = exp();
    const next = Evidence.wayTo(X.W);
    const loaded = CR.moreOf(ws1);
    Evidence.load([...loaded.slice(0, 5), X.pack(X.fresh())]);
    const empty = exp() !== stored;
    Journey.load(loaded);
    return { seen, stored, next, empty, restored: exp(), foes: Journey.save().foes, open: FieldRules.world.open,
      fresh: [V.field.inVillage, V.earth.any, physEngine.digCount(), V.earth.at(-14, 360), FieldRules.groundY(-14, 360)] };
  }, a.ws1);
  assert.ok(b.open && b.empty && b.seen.includes('-1,9') && b.seen.includes('-1,8'));
  assert.ok(near(b.next?.near, 2.2) && b.next.x === 3.2 && b.next.z === 491.2, '재접속 후 남은 물때 돌로 안내');
  assert.equal(b.stored, a.partial); assert.equal(b.restored, a.partial);
  assert.deepEqual(b.foes, { giant: 1, horn: 3 });
  assert.deepEqual(b.fresh, [true, false, 0, 0, slope ? 3 : 0]);
  console.log('통과 S1 구역 왕복, 귀환, 새로고침, 열린 목, 월드맵, 옛 코드와 WS1 부분 기록');
}

await withGame(async (b, url) => {
  console.log('원본 갈라진 틈');
  await field(b, url, false, gaps);
  for (const slope of [false, true]) {
    console.log(slope ? '경사 입력' : '원본 대조');
    await field(b, url + (slope ? '/slope' : ''), false, async p => {
      await chase(p, slope);
      await walkLane(p, slope, false, 60);
      await landing(p, slope);
      await placement(p, slope);
      await rays(p, slope);
      if (!slope) await walkLane(p, false, true, 60);
      await saved(p, slope);
    });
    await field(b, url + (slope ? '/slope' : ''), true, p => walkLane(p, slope, false, 30));
  }
});
console.log(`미달 ${pending.length}건`, pending);
if (pending.length && args.includes('--accept')) process.exitCode = 1;
