/* 침략 규칙: 모드별 규칙 표, 웨이브, 몬스터 판단, 점수. 화면(DOM·three.js)도 물리 코어도 모른다.
 * 바깥 세상에는 아래 `world`의 함수 넷으로만 말을 걸고, 일어난 일은 events 목록으로 알린다.
 * 난수는 판마다 시드 하나로 여기서 만든다 → 같은 시드와 같은 입력이면 같은 침략이 나온다. (M5에서 Rust로 옮길 자리)
 *
 * world = {
 *   goal(x, z)                      집에서 가장 가까운 멀쩡한 조각 → { x, y, z, d(겉면까지 수평 거리) } 또는 null
 *   strike(x, y, z, r, damage, power)  적의 공격: 구에 닿은 조각의 내구도를 깎고, 떨어져 나온 조각은 power로 밀어낸다
 *   integrity()                     집 온전도 0~1
 *   crush(targets)                  targets: [id, x, y, z, 반지름, 키] 목록 → 저마다 받을 깔림 피해
 *   mind(f, dt), knocked(f)         (없어도 된다) 필드의 적은 판단을 field-rules.ts가 한다. knocked: 밀릴 때 true를 돌려주면 현재 동작의 시간을 보존한다
 *   move(f, dx, dy, dz)             (없어도 된다) 벽이 있는 곳에서 몬스터를 옮긴다. f의 자리와 f.floor(발밑 바닥 높이)를 고쳐 준다
 * }
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.InvasionRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* 모드 차이는 이 표 하나로 모은다. 게임 코드는 모드를 묻지 않고 값만 읽는다. */
  const MODES = {
    free: {
      waves: false,        // 웨이브가 오는가
      durability: false,   // 조각 내구도를 쓰는가
      ownGuard: 1,         // 내 주문이 우리 건물(집·탑)에 주는 구조 피해 배율
      cleaveGauge: false,  // 가르기에 게이지가 드는가
      reset: 'rewind',     // R: 아무 때나 월드 전체 되돌리기
      pauseStops: false,   // 일시정지하면 세계도 멈추는가
      start: null,         // 시작 위치 (null = 원래 자리)
    },
    invasion: {
      waves: true, durability: true, ownGuard: 0.25, cleaveGauge: true,
      reset: 'rebuild',    // R: 한 판에 한 번, 준비 시간에 집만 재건
      pauseStops: true,
      start: { x: 1, z: -8, yaw: 0, pitch: 0.02 },
    },
  };
  /* 공방: 직접 만든 마법 네 칸과 마력을 쓴다. crafted: 마법 칸, drops: 쓰러뜨린 적이 재료를 주는가 */
  MODES.workshop = { ...MODES.invasion, crafted: true, drops: true };
  MODES.range = { ...MODES.invasion, waves: false, crafted: true, drops: false, cleaveGauge: false, reset: 'range', start: { x: 32, z: 50, yaw: Math.PI, pitch: -0.05 } }; // 시험 사격장

  /* 던전: 웨이브도 지킬 집도 없다. 방의 규칙은 dungeon-rules.js에 있다. room: 벽·체력·구르기가 있는 방인가 */
  MODES.dungeon = { ...MODES.invasion, waves: false, ownGuard: 1, crafted: true, drops: true, room: true, reset: 'room', start: { x: 0, z: 13.2, yaw: 0, pitch: 0.05 } };

  /* 필드 사냥: 마을에서 걸어 나가는 열린 구역. 규칙은 field-rules.ts에 있다. room이 켜져 있어 체력·구르기·효과는 던전과 같은 길을 쓴다 */
  MODES.field = { ...MODES.dungeon, field: true, reset: 'field', start: { x: 1.2, z: 33, yaw: Math.PI, pitch: 0.045 } };

  const LOSE_BELOW = 0.4;  // 집 온전도가 이보다 낮으면 진다
  const PREP = 20;         // 준비 시간(초)
  const waveTime = (n) => 50 + 3 * n;
  const MAX_ALIVE = 24;
  const PACK = 4, PACK_GAP = 6, SPREAD = 5;
  const THINK = 0.1;       // 판단은 초당 10번, 움직임은 프레임마다

  // 재질별 내구도
  const TOUGH = { prop: 5, leaf: 10, plaster: 40, roof: 40, wood: 60, stone: 100 };

  // 주문 피해. body: 몬스터, struct: 조각. 불폭풍·용암은 초당
  const SPELLS = {
    fire: { body: 60, struct: 60 }, water: { body: 24, struct: 15 }, wind: { body: 50, struct: 40 },
    earth: { body: 90, struct: 160 }, steam: { body: 45, struct: 30 },
    firestorm: { body: 20, struct: 25, perSecond: true }, lava: { body: 30, struct: 40, perSecond: true },
  };
  const bodyDamage = (spell, c) => SPELLS[spell].body * (SPELLS[spell].perSecond ? 1 : 0.35 + 0.65 * c);
  const structDamage = (spell, c) => SPELLS[spell].struct * (SPELLS[spell].perSecond ? 1 : 0.1 + 0.9 * c * c);

  const EDGE = 0.4;        // 폭발 가장자리에서 남는 몸 피해: 살짝 쏘면 맞힌 하나, 꽉 채워 쏘면 무리가 쓰러진다

  const KINDS = {
    // 떼: 벽에 붙어 1초마다 한 번 문다 (초당 6). 물기 전에 몸을 뒤로 젖힌다
    swarm: { hp: 40, speed: 2.8, radius: 0.42, height: 0.95, reach: 0.55, windup: 0.4, rest: 0.6, damage: 6, hitRadius: 0.75, power: 4, gauge: 0.1 },
    // 들이받기: 벽 앞에서 1초 멈췄다가 돌진한다
    rammer: { hp: 160, speed: 1.8, radius: 0.8, height: 1.7, reach: 0.7, windup: 1, rest: 1.4, damage: 120, hitRadius: 1, power: 8, runUp: 4, dash: 8.5, gauge: 0.2 },
    // 던전의 떼: 플레이어를 쫓아 덤빈다. 물기 전에 몸을 낮춘다
    den: { hp: 40, speed: 4, radius: 0.42, height: 0.95, reach: 1.4, windup: 0.45, rest: 0.8, damage: 8, hitRadius: 0.8, power: 0, gauge: 0.15 },
    // 허수아비: 사격장에 서 있기만 한다
    dummy: { hp: 60, speed: 0, radius: 0.42, height: 1.5, reach: 0, windup: 1, rest: 1, damage: 0, hitRadius: 0, power: 0, gauge: 0 },
  };

  const PATHS = {
    nw: { name: '북서', x: -36, z: -34 },
    ne: { name: '북동', x: 34, z: -36 },
  };
  const WAVES = [
    { nw: { swarm: 4 }, ne: { swarm: 4 } },
    { nw: { swarm: 5, rammer: 1 }, ne: { swarm: 7 } },
    { nw: { swarm: 6, rammer: 1 }, ne: { swarm: 6, rammer: 1 } },
  ];

  /* 공방 침략: 떼의 크기는 M1과 같다. 한 판에 30~40발이 들어 늘리지 않았다. 더 어렵게 하려면 여기만 바꾼다 (잰 값은 docs/WORKSHOP.md) */
  const WORKSHOP = { pack: PACK, maxAlive: MAX_ALIVE, waves: WAVES };

  function rng(seed) {
    let s = seed | 0;
    return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // o: { waves, pack, maxAlive } 웨이브 구성, { range: true } 웨이브도 승패도 없는 사격장
  function createRun(seed, o) {
    const rand = rng(seed), { waves = WAVES, pack = PACK, maxAlive = MAX_ALIVE, range = false } = o || {};
    const run = {
      seed, waves, phase: range ? 'range' : 'prep', // prep → wave → prep … → won | lost
      wave: 1, left: PREP,          // 지금(준비 중이면 다음) 웨이브 번호, 남은 시간
      integrity: 1, gauge: 1, rebuilt: false,
      foes: [], queue: [],
      zones: [],                    // 적을 늦추는 자리 { x, z, r, slow(남는 속도), life }
      stats: { kills: 0, crushed: 0, survived: 0, biggest: 0, time: 0 },
      events: [],                   // 화면 쪽이 매 프레임 비운다
      step, hurt, wound, place, fell, spendCleave, canRebuild, markRebuilt, incoming,
    };
    let lastId = 0, sinceCheck = 0, fallN = 0, fallGap = 0;
    const say = (type, more) => run.events.push({ type, ...more });
    const over = () => run.phase === 'won' || run.phase === 'lost';

    // 이번(준비 중이면 다음) 웨이브가 들어올 방향
    function incoming() {
      const w = waves[run.wave - 1];
      return Object.keys(w).map(k => ({ path: k, ...PATHS[k], count: { ...w[k] } }));
    }
    function startWave() {
      run.phase = 'wave'; run.left = waveTime(run.wave);
      for (const { path, x, z, count } of incoming()) {
        let k = 0;
        for (const kind of Object.keys(count)) for (let i = 0; i < count[kind]; i++, k++) {
          // 숲 가장자리에서 pack마리씩 뭉쳐 나온다. 다음 뭉치는 6초 뒤, 들이받기는 무리 뒤를 따른다
          run.queue.push({ kind, path, x: x + (rand() - 0.5) * SPREAD, z: z + (rand() - 0.5) * SPREAD, wait: Math.floor(k / pack) * PACK_GAP + (k % pack) * 0.35 });
        }
      }
      say('wave', { wave: run.wave });
    }
    function endWave() {
      run.stats.survived = run.wave;
      if (run.wave === waves.length) { run.phase = 'won'; say('won'); return; }
      run.wave++; run.phase = 'prep'; run.left = PREP;
      say('prep', { wave: run.wave });
    }
    function spawn(q) {
      const k = KINDS[q.kind];
      const f = { id: ++lastId, kind: q.kind, path: q.path, hp: k.hp, x: q.x, y: 0, z: q.z, vx: 0, vz: 0, kx: 0, ky: 0, kz: 0, face: 0,
        act: 'walk', t: 0, think: rand() * THINK, goal: null, dead: false, flash: 0 };
      run.foes.push(f); say('spawn', { foe: f });
      return f;
    }
    // 정한 자리에 바로 세운다 (사격장)
    function place(kind, x, z, hp) { const f = spawn({ kind, path: 'range', x, z }); if (hp) f.hp = hp; return f; }

    // 몸 피해. (kx, ky, kz)는 밀려나는 속도
    function wound(f, damage, cause, kx, ky, kz) {
      if (f.dead || f.hold || !(damage > 0)) return; // hold: 장면 중이라 다치지 않는다 (field-rules.ts의 거인)
      f.hp -= damage; f.flash = 0.14;
      const K = KINDS[f.kind], heavy = K.firm !== undefined ? K.firm : K.hp > 100 ? 0.35 : 1; // firm: 밀리는 정도를 따로 정한 적
      f.kx += (kx || 0) * heavy; f.ky += (ky || 0) * heavy; f.kz += (kz || 0) * heavy;
      if (f.hp > 0) { say('hurt', { foe: f, damage, cause }); return; }
      f.dead = true;
      if (over()) return;
      run.stats.kills++;
      if (cause === 'crush') run.stats.crushed++;
      const was = run.gauge;
      run.gauge = Math.min(1, run.gauge + KINDS[f.kind].gauge);
      if (was < 0.9995 && run.gauge >= 0.9995) { run.gauge = 1; say('gauge'); }
      say('die', { foe: f, damage, cause });
    }
    /* 구 안의 몬스터에게 주문 피해를 준다. 한가운데가 가장 아프고 가장자리는 EDGE배다. push: 바깥으로 밀어내는 속도, dir: 방향이 정해진 밀기 [x, z]
       o: { lift: 띄우는 비율, edge: 가장자리에서 남는 피해, mult(f): 적마다 곱하는 값 (0이면 건너뛴다) } */
    function hurt(x, y, z, r, damage, cause, push, dir, o) {
      const { lift = 0.45, edge = EDGE, mult = null } = o || {};
      let n = 0;
      for (const f of run.foes) {
        const k = KINDS[f.kind], dx = f.x - x, dz = f.z - z, dy = Math.max(0, y - (f.y + k.height), f.y - y), flat = Math.hypot(dx, dz);
        if (f.dead || Math.hypot(Math.max(0, flat - k.radius), dy) > r) continue;
        const p = push || 0, u = dir || (flat > 0.01 ? [dx / flat, dz / flat] : [0, 1]);
        const near = Math.min(1, Math.hypot(Math.max(0, flat - k.radius), dy) / r);
        const m = mult ? mult(f) : 1;
        if (m === 0) continue;
        wound(f, damage * (1 - (1 - edge) * near) * m, cause, u[0] * p, p * lift, u[1] * p); n++;
      }
      return n;
    }
    // 건물 조각 n개가 새로 무너졌다. 0.8초 안에 이어지면 한 번의 붕괴로 센다
    function fell(n) {
      if (!n) return;
      fallN += n; fallGap = 0.8;
      run.stats.biggest = Math.max(run.stats.biggest, fallN);
    }
    function spendCleave() { if (run.gauge < 1) return false; run.gauge = 0; return true; }
    function canRebuild() { return run.phase === 'prep' && !run.rebuilt; }
    function markRebuilt() { run.rebuilt = true; }

    function step(dt, world) {
      if (!(dt > 0) || over()) return;
      run.stats.time += dt;
      if (fallGap > 0 && (fallGap -= dt) <= 0) fallN = 0;
      if (!range) stepClock(dt);
      if (over()) return;
      if (run.zones.length) run.zones = run.zones.filter(z => (z.life -= dt) > 0);
      const live = run.foes.filter(f => !f.dead);
      if (live.length) {
        const hit = world.crush(live.map(f => [f.id, f.x, f.y, f.z, KINDS[f.kind].radius, KINDS[f.kind].height]));
        live.forEach((f, i) => wound(f, hit[i], 'crush', 0, 0, 0));
      }
      for (const f of live) if (!f.dead) stepFoe(f, dt, world, live);
      run.foes = run.foes.filter(f => !f.dead);
      if (run.phase === 'wave' && !run.queue.length && !run.foes.length) endWave();
      sinceCheck += dt;
      if (sinceCheck >= 0.1 && !range) {
        sinceCheck = 0;
        run.integrity = world.integrity();
        if (run.integrity < LOSE_BELOW && !over()) { run.phase = 'lost'; say('lost'); }
      }
    }
    function stepClock(dt) {
      run.left -= dt;
      if (run.phase === 'prep') { if (run.left <= 0) startWave(); return; }
      let alive = run.foes.length;
      run.queue = run.queue.filter(q => { q.wait -= dt; if (q.wait > 0 || alive >= maxAlive) return true; alive++; spawn(q); return false; });
      if (run.left <= 0) { run.left = 0; endWave(); } // 남은 적은 사라지지 않고 다음 준비 시간에도 계속 싸운다
    }

    function stepFoe(f, dt, world, live) {
      const k = KINDS[f.kind];
      const elapsed = f.t;
      f.flash = Math.max(0, f.flash - dt); f.t += dt;
      // 주문에 밀려나는 중: 땅에 닿을 때까지 공격하지 못한다
      const shift = (dx, dy, dz) => { if (world.move) world.move(f, dx, dy, dz); else { f.x += dx; f.z += dz; f.y += dy; } };
      if (!world.move || f.kx || f.ky || f.kz || f.y > (f.floor || 0)) shift(f.kx * dt, f.ky * dt, f.kz * dt);
      const ground = f.floor || 0;
      if (f.y > ground || f.ky > 0) f.ky -= 16.5 * dt;
      if (f.y <= ground) { f.y = ground; f.ky = 0; const drag = Math.max(0, 1 - 7 * dt); f.kx *= drag; f.kz *= drag; }
      if (f.y > ground + 0.05 && !(world.mind && f.act === 'leap') || Math.hypot(f.kx, f.kz) > 2) {
        const pause = world.mind && world.knocked(f) === true;
        if (!world.mind) f.act = 'walk';
        f.t = pause ? elapsed : 0;
        f.vx = f.vz = 0;
        return;
      }
      if (world.mind) { world.mind(f, dt); return; }

      f.think -= dt;
      if (f.think <= 0) { f.think += THINK; decide(f, k, world, live); }
      if (f.act === 'dash' && f.goal) { const g = world.goal(f.x, f.z, f); if (g && g.d <= k.reach) hit(f, k, g, world); else if (f.t > 1.6) to(f, 'walk'); }
      if (f.act === 'windup' && f.t >= k.windup) { if (k.dash) { to(f, 'dash'); say('dash', { foe: f }); } else hit(f, k, f.goal, world); }
      if (f.act === 'rest' && f.t >= k.rest) to(f, 'walk');
      let slow = 1;
      for (const z of run.zones) if (Math.hypot(f.x - z.x, f.z - z.z) < z.r + k.radius) slow = Math.min(slow, z.slow);
      shift(f.vx * slow * dt, 0, f.vz * slow * dt);
    }
    const to = (f, act) => { f.act = act; f.t = 0; };
    // 다음 0.1초 동안 어디로 움직일지 정한다. 길 찾기는 없다: 집에서 가장 가까운 멀쩡한 조각으로 곧장 간다
    function decide(f, k, world, live) {
      let vx = 0, vz = 0;
      if (f.act === 'walk' || !f.goal) f.goal = world.goal(f.x, f.z, f);
      const g = f.goal;
      if (g) {
        const dx = g.x - f.x, dz = g.z - f.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
        if (f.act === 'walk') {
          f.face = Math.atan2(ux, uz);
          if (g.d <= (k.runUp || k.reach)) { to(f, 'windup'); say('windup', { foe: f }); }
          else { vx = ux * k.speed; vz = uz * k.speed; }
        } else if (f.act === 'dash') { vx = ux * k.dash; vz = uz * k.dash; }
        else if (f.act === 'rest' && k.dash) { vx = -ux * k.speed; vz = -uz * k.speed; } // 다시 달릴 거리를 벌린다
      }
      if (f.act !== 'dash') {
        // 서로 겹치지 않게 살짝 밀어낸다
        for (const o of live) {
          if (o === f || o.dead) continue;
          const dx = f.x - o.x, dz = f.z - o.z, d = Math.hypot(dx, dz), min = k.radius + KINDS[o.kind].radius;
          if (d >= min) continue;
          const push = (1 - d / min) * 2.4, a = d > 0.01 ? null : f.id * 2.4;
          vx += (a === null ? dx / d : Math.cos(a)) * push; vz += (a === null ? dz / d : Math.sin(a)) * push;
        }
      }
      f.vx = vx; f.vz = vz;
    }
    function hit(f, k, g, world) {
      const y = Math.max(0.3, Math.min(g ? g.y : 1, 2.9)), sx = f.x + Math.sin(f.face) * k.reach * 0.6, sz = f.z + Math.cos(f.face) * k.reach * 0.6;
      world.strike(sx, y, sz, k.hitRadius, k.damage, k.power);
      say(k.dash ? 'ram' : 'bite', { foe: f, x: sx, y, z: sz });
      f.vx = f.vz = 0; to(f, 'rest');
    }
    return run;
  }

  return { MODES, LOSE_BELOW, PREP, waveTime, WAVES, WORKSHOP, PATHS, KINDS, TOUGH, SPELLS, bodyDamage, structDamage, createRun };
});
