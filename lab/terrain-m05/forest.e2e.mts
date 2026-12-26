/* 실제 조이스틱 입력으로 큰나무 → 오르막 → 새 → 고리 → 두 그루 → 큰나무를 걷는다. */
import assert from 'node:assert/strict';
import B from '../../docs/invasion.bot.js';
import { serve } from './forest.mts';

const server = await serve();
const browser = await B.launch();
async function walk(touch: boolean) {
  const p = await B.open(browser, server.root + '/forest', { fieldOnly: true, touch,
    vp: touch ? { width: 390, height: 844 } : { width: 1280, height: 720 } });
  try {
    const result = await p.evaluate((phone: boolean) => {
      const F = FieldRules, V = FieldView, dt = phone ? 1000 / 30 : 1000 / 60;
      canvas.requestPointerLock = () => {};
      __seed(11); document.getElementById('field-btn')!.click();
      if (!V.on) throw Error('모험 시작으로 들판 진입 실패');
      locked = !IS_TOUCH; playing = started = true;
      document.body.classList.add('playing');
      startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
      V.air.hold('clear'); __T.frames(40); __draw();
      const p = player.pos, hud = document.getElementById('forest-journal')!;
      const state = () => ({ ...hud.dataset });
      const start = [p.x, p.z, F.edge(99, 130)], samples: number[][] = [];
      const tiles = V.set.group.children.filter(m => m.isMesh && m.visible && m.renderOrder === .5);
      let worst = 0, low = Infinity, peak = 0, drift = 0;
      const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
      function go(x, z) {
        for (let i = 0; i < 500; i++) {
          if (Math.hypot(p.x - x, p.z - z) < .28) {
            __T.walk(0, 0); __T.frames(6); samples.push([p.x, p.z, p.y - F.BODY.eye]); return;
          }
          __T.walk(x - p.x, z - p.z); __frame(dt);
          const feet = p.y - F.BODY.eye;
          peak = Math.max(peak, feet);
          worst = Math.max(worst, Math.abs(feet - F.landBase(p.x, p.z)));
          const c = camera.position; low = Math.min(low, c.y - F.groundY(c.x, c.z));
          if (!(i % 10)) {
            ray.set(new THREE.Vector3(p.x, 40, p.z), down);
            const hit = ray.intersectObjects(tiles, false);
            if (!hit.length) throw Error('지면 없음');
            drift = Math.max(drift, Math.abs(feet - hit[0].point.y));
          }
        }
        throw Error(JSON.stringify({ goal: [x,z], at: [p.x,p.z], samples, text: hud.textContent }));
      }
      go(81, 130); __T.frames(100);
      const startled = state();
      go(77, 130); __T.frames(276); __draw();
      const watched = state();
      const shot = V.hit(new THREE.Vector3(84, 4.1, 130), .08, new THREE.Vector3(120, 0, 0), 1 / 30);
      go(99, 130); __T.frames(30); __draw(); const silent = state();
      go(100.5, 128); const first = state();
      go(100.5, 132); const second = state(), note = hud.textContent;
      player.yaw = Math.PI / 2; __T.frames(45); go(99, 130); go(62, 130);
      const end = [p.x, p.y - F.BODY.eye, p.z];
      if (!hud.textContent?.includes('왕복 완료')) throw Error('복귀 지점에 닿지 못했다');
      return { start, worst, low, peak, drift, startled, watched, silent, first, second, note, end,
        shot: shot && [shot.x, shot.y], pass: F.world.open };
    }, touch);
    console.log(touch ? '세로 터치' : 'PC', result);
    assert.ok(result.start[2] < -4 && !result.pass);
    assert.ok(result.peak >= 5.99 && result.worst <= .03 && result.drift <= .03);
    assert.ok(result.low >= .15);
    assert.deepEqual([result.startled.alarm, result.startled.observed], ['true', 'false']);
    assert.equal(result.watched.observed, 'true');
    assert.deepEqual([result.silent.quiet, result.silent.singing], ['true', 'false']);
    assert.equal(result.first.seen, '1'); assert.equal(result.second.seen, '2');
    assert.match(result.note, /같은 날.+7개와 13개/);
    assert.ok(result.shot && Math.abs(result.shot[0] - 82) < .02 && Math.abs(result.shot[1] - 4.05) < .02);
    assert.ok(Math.hypot(result.end[0] - 62, result.end[2] - 130) <= .35 && Math.abs(result.end[1]) <= .03);
    assert.deepEqual(p.logs, []);
    // iframe은 부모 페이지의 메모리 저장소 대신 같은 주소의 실제 브라우저 저장소를 본다.
    const keys = await p.evaluate(() => {
      const f = document.createElement('iframe'); document.body.append(f);
      const k = Object.keys(f.contentWindow!.localStorage); f.remove(); return k;
    });
    assert.deepEqual(keys, ['wizard-sandbox:gfx:v1']); // B.open이 미리 쓴 저사양 설정뿐
    await p.evaluate(() => FieldView.exit());
    assert.equal(await p.evaluate(() => physEngine.groundHeight(99, 130)), 0);
    await p.goto(server.root + '/');
    await p.waitForFunction(() => typeof physReady !== 'undefined' && physReady, null, { polling: 50 });
    const original = await p.evaluate(() => ({ edge: FieldRules.edge(99, 130), height: FieldRules.groundY(99,130),
      journal: !!document.getElementById('forest-journal'), keys: Object.keys(localStorage) }));
    console.log('본편 대조', original);
    assert.ok(original.edge > 0 && !original.journal);
    assert.deepEqual(original.keys.filter(key => !/^wizard-sandbox:gfx:v1(:last)?$/.test(key)), []);
  } finally { await p.context().close(); }
}
try { await walk(false); await walk(true); }
finally { await browser.close(); server.close(); }
