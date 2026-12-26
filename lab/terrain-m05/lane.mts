/* 원본과 경사 입력을 각각 새 브라우저 컨텍스트에서 연다. 바꾸는 곳은 응답 메모리 안의 groundY 한 곳뿐이다. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import B from '../../docs/invasion.bot.js';

// 주행선 x=-14. 양옆과 시험 구간 뒤는 원래 지면으로 이어 붙인다. 이 함수는 외부 변수를 쓰지 않는다.
function ramp(x: number, z: number) {
  return Math.max(0, Math.min(4, (z - 348) / 4, (388 - z) / 4, (x + 30) / 2, (2 - x) / 2));
}

function withRamp(html: string) {
  let changes = 0;
  const result = html.replace(/(<script src="data:application\/javascript;base64,)([A-Za-z0-9+/=]+)/g,
    (whole, prefix, data) => {
      const js = Buffer.from(data, 'base64').toString();
      if (!js.startsWith('/* 원본은 src/field-rules.ts.')) return whole;
      // 바깥의 F.groundY만 바꾸면 scenery, sight, trace가 닫아 둔 함수에는 경사가 들어가지 않는다.
      const source = js.replace(/function groundY\(x, z\) \{/g, start => {
        changes++;
        return start + `\nconst rise = (${ramp})(x, z); if (rise > 0) return rise;\n`;
      });
      return prefix + Buffer.from(source).toString('base64');
    });
  assert.equal(changes, 1, '내장 FieldRules가 바뀌었다. 경사 입력 지점을 다시 확인한다.');
  return result;
}

export async function withGame(fn: (browser: any, url: string) => Promise<void>) {
  const original = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const slope = withRamp(original);
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(req.url === '/slope' ? slope : original);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const browser = await B.launch();
    try { await fn(browser, `http://127.0.0.1:${addr.port}`); }
    finally { await browser.close(); }
  } finally { server.close(); }
}

export async function field(browser, url: string, phone: boolean, probe: (p: any) => Promise<void>) {
  const vp = phone ? { width: 390, height: 844 } : { width: 1280, height: 720 };
  const p = await B.open(browser, url, { vp, touch: phone, fieldOnly: true });
  try {
    await p.evaluate(() => {
      const s = JourneyRules.fresh();
      s.foes = { giant: 1, horn: 3 }; JourneyRules.skip(s);
      Journey.load(JourneyRules.pack(s, [])); // 연구일지가 없는 옛 진행, 열린 목
      canvas.requestPointerLock = () => {};
      __seed(11); enterField(); locked = !IS_TOUCH; playing = started = true;
      document.body.classList.add('playing');
      startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
      window.F = FieldRules; window.V = FieldView; window.E = V.earth;
      V.air.hold('clear'); __T.frames(5);
      window.at = (x, z, yaw = Math.PI, pitch = -0.12) => {
        __T.walk(0, 0);
        player.vel.set(0, 0, 0); player.pos.set(x, F.groundY(x, z) + E.at(x, z) + F.BODY.eye, z);
        player.yaw = yaw; player.pitch = pitch;
        __T.frames(35);
      };
      window.only = (kind) => {
        const one = run.foes.find(f => f.kind === kind);
        for (const f of run.foes) if (f !== one) { f.dead = true; V.dropFoe(f.id); }
        run.foes = one ? [one] : [];
        return one;
      };
      window.heap = (up = true) => {
        const plan = CR.compile(CR.recipe(up ? 'earth' : 'fire', up ? 'erupt' : 'bolt'));
        for (let i = 0; i < 6; i++) {
          const y = F.groundY(-14, 360) + E.at(-14, 360) + (up ? 0.5 : 0.05);
          V.splash({ plan, c: 1 }, new THREE.Vector3(-14, y, 360), up ? 1.7 : 5, 1, new THREE.Vector3(0, 0, 1));
        }
        __T.frames(20);
        return E.at(-14, 360);
      };
      // 실제 바닥 메시를 위에서 쏜다. 겉과 속이 어긋나면 물리 쿼리를 기댓값으로 쓰지 않는다.
      window.surface = (x, z) => {
        const tiles = V.set.group.children.filter(m => m.isMesh && m.visible && m.renderOrder === 0.5);
        const ray = new THREE.Raycaster(new THREE.Vector3(x, 120, z), new THREE.Vector3(0, -1, 0));
        const hits = ray.intersectObjects(tiles, false);
        if (!hits.length || hits.some(q => Math.abs(q.point.y - hits[0].point.y) > 0.001))
          throw Error(`지면 누락 또는 겹침 (${x}, ${z})`);
        return hits[0].point.y;
      };
      at(-14, 344);
    });
    assert.equal(await p.evaluate(() => F.world.open && !V.field.inVillage), true);
    await probe(p);
    assert.equal(await p.evaluate(() => document.getElementById('error-box')!.textContent), '');
    assert.deepEqual(p.logs, []);
  } finally { await p.context().close(); }
}
