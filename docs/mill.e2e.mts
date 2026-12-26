/* 물레방앗간의 망령. node docs/mill.e2e.mts (SHOT=폴더 로 화면 저장) */
import assert from 'node:assert';
import B from './invasion.bot.js';
const which = process.argv[2] || '', SHOT = process.env.SHOT || '', PHONE = { v: 1, preset: 'low' }, tests: any[] = [], test = (name: string, opt: any, f: (p: any) => Promise<void>) => tests.push([name, opt, f]);
const TALL = { vp: { width: 390, height: 844 }, touch: true, gfx: PHONE }, PC = { vp: { width: 1280, height: 720 }, gfx: PHONE };
const enter = (p, skip = true) => p.evaluate((skip) => {
  canvas.requestPointerLock = () => {}; __seed(11); enterField(); locked = !IS_TOUCH; playing = started = true; document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
  window.F = FieldRules; window.V = FieldView; window.X = EvidenceRules; if (skip) JourneyRules.skip(Journey.save()); __T.frames(5);
  window.at = (x, z, tx, tz, pitch = 0) => { player.pos.set(x, F.groundY(x, z) + 1.7, z); player.vel.set(0, 0, 0); if (tx !== undefined) { player.yaw = Math.atan2(x - tx, z - tz); player.pitch = pitch; } __T.frames(14); };
  window.act = () => { const e = document.getElementById('field-act')!; return e.classList.contains('on') ? e.textContent!.replace(' (E)', '') : ''; }; window.press = () => { document.getElementById('field-act')!.click(); __T.frames(2); };
},skip);
const shot = async (p, name) => { if (!SHOT) return; await p.evaluate(() => { __draw(); }); await p.screenshot({ path: `${SHOT}/${name}.png` }); };
const prepare = async p => {
  await p.evaluate(() => { Journey.save().foes.giant = 1; });
  await enter(p);
  return p.evaluate(() => {
    at(9, 485, 9, 480, -.12);
    const before = act();
    for (const id of X.IDS) Evidence.book.save.notes[id] = { ...X.TABLE[id], got: true, seen: id === X.E ? ['fox'] : id === X.W ? X.MARKS : [] };
    Evidence.book.save.solved = true;
    __T.frames(10);
    return [before, act(), run.foes.filter(f => f.mill).length];
  });
};

test('실험일지를 맞춘 뒤 직접 도전, 두 차례 분사와 축 노출, 승리 기록과 재도전', PC, async p => {
  assert.deepEqual(await prepare(p), ['', '물레 돌리기', 0]);
  await shot(p, 'mill-idle');
  const name = await p.evaluate(() => {
    press(); __T.frames(80);
    return [run.foes.filter(f => f.mill).map(f => f.hp), document.querySelector('#field-boss em')!.textContent];
  });
  await shot(p, 'mill-spray');
  assert.deepEqual(name, [[410, 35, 35], '분사 · 줄 사이로']);
  const r = await p.evaluate(() => {
    const boss = run.foes.find(f => f.kind === 'isle-106'), hp = V.field.hp;
    for (let i = 0; i < 500 && V.weak(boss) === 1; i++) __frame();
    return [V.weak(boss), hp - V.field.hp];
  });
  assert.deepEqual(r, [2, 28]); await shot(p, 'mill-open');
  const win = await p.evaluate(() => {
    const boss = run.foes.find(f => f.kind === 'isle-106');
    run.wound(boss, 410, 'fire'); __T.frames(135); Journey.show('foes');
    return [Journey.save().foes['isle-106'], JSON.parse(localStorage.getItem(X.KEY)!).notes['exp.valley.mill'].seen, run.foes.some(f => f.mill), document.querySelector('[data-id="isle-106"]')?.textContent];
  });
  assert.deepEqual(win.slice(0, 3), [1, ['plain'], false]);
  assert.ok(win[3].includes('역회전 탁본')); await shot(p, 'mill-card');
  assert.equal(await p.evaluate(() => { Journey.close(); playing = true; __T.frames(5); press(); return run.foes.find(f => f.kind === 'isle-106')?.hp; }), 410);
});

test('폰에서 식물 벽으로 수로를 막고 받침을 부순 뒤 이탈하거나 쓰러져도 다시 싸운다', TALL, async p => {
  assert.deepEqual(await prepare(p), ['', '물레 돌리기', 0]);
  await shot(p, 'mill-tall');
  const button = await p.locator('#field-act').boundingBox();
  await p.touchscreen.tap(button.x + button.width / 2, button.y + button.height / 2);
  await p.evaluate(() => __T.frames(90)); await shot(p, 'mill-tall-spray');
  const exposed = await p.evaluate(() => {
    const boss = run.foes.find(f => f.kind === 'isle-106'), post = run.foes.find(f => f.kind === 'mill-post');
    run.wound(post, 36, 'earth'); __T.frames(4);
    const from = player.pos.clone(), to = new THREE.Vector3(12.4, 0, 483.5);
    castCraft(CR.compile(CR.recipe('plant', 'wall', 'wood')), 1, from, to.clone().sub(from).normalize(), to);
    __T.frames(45);
    return [run.foes.filter(f => f.mill).length, V.weak(boss), Journey.save().foes['mill-post']];
  });
  await shot(p, 'mill-tall-open'); assert.deepEqual(exposed, [2, 2, undefined]);
  const reset = await p.evaluate(() => {
    at(9, 501, 9, 480); const left = run.foes.some(f => f.mill);
    at(9, 485, 9, 480); press();
    const again = run.foes.filter(f => f.mill).length;
    V.field.hp = 1; V.field.safe = 0; V.field.hurtRest = 0;
    for (let i = 0; i < 500 && V.field.phase === 'play'; i++) __frame();
    return [left, again, V.field.phase, run.foes.some(f => f.mill), F.world.open, Evidence.book.save.solved];
  });
  assert.deepEqual(reset, [false, 3, 'down', false, true, true]);
});

test('도감 길찾기, 실제 기본 주문 처치, 재입장 뒤에도 탁본과 승리 수를 보존한다', PC, async p => {
  await prepare(p);
  const result = await p.evaluate(() => {
    at(10.5, 15, 9, 480);
    Journey.show('foes'); document.querySelector<HTMLButtonElement>('[data-do=mill-go]')!.click();
    const way = V.map.goal?.name;
    locked = playing = true; at(9, 485, 9, 480, -.12);
    press(); const boss = run.foes.find(f => f.kind === 'isle-106');
    let count = 0;
    while (!boss.dead && count < 20) {
      const from = player.pos.clone(), to = new THREE.Vector3(9, 2.1, 480);
      castCraft(CR.compile(CR.recipe('fire', 'bolt')), 1, from, to.clone().sub(from).normalize(), to);
      __T.frames(30); count++;
    }
    const alive = run.foes.some(f => f.mill);
    leaveInvasion();
    const save = JSON.parse(localStorage.getItem(JourneyRules.KEY)!);
    const log = X.parse(localStorage.getItem(X.KEY)!);
    return [way, alive, boss.dead, count, save.foes['isle-106'], log];
  });
  assert.deepEqual(result.slice(0, 3), ['방앗간 옆 물레', false, true]);
  assert.ok(result[3] > 1 && result[3] <= 20);
  assert.equal(result[4], 1);
  assert.ok(result[5].solved); assert.ok(result[5].notes['exp.valley.mill'].got);
  await p.reload(); await B.wait(p, () => typeof physReady !== 'undefined' && physReady);
  await p.evaluate(() => { if (!(window as any).__T) (window as any).__T = { frames(n) { while (n--) __frame(); } }; });
  await enter(p);
  const back = await p.evaluate(() => {
    const rows: string[] = [];
    for (const mark of ['low', 'high']) {
      const stone = X.STONES[mark]; at(stone.x - 1.6, stone.z, stone.x, stone.z); rows.push(act()); press();
    }
    at(9, 485, 9, 480);
    return [F.world.open, Evidence.book.save.solved, !!Evidence.book.save.notes['exp.valley.mill']?.got, Journey.save().foes['isle-106'], rows, act()];
  });
  assert.deepEqual(back, [true, true, true, 1, ['물때 살피기', '물때 살피기'], '물레 돌리기']);
});

test('두 건물을 부순 뒤 수로 차단, 승리, 마을 귀환과 재도전, WS1 탁본 복원', PC, async p => {
  assert.deepEqual(await prepare(p), ['', '물레 돌리기', 0]);
  const r = await p.evaluate(() => {
    // 실험일지 시험과 같은 붕괴를 일으킨다. 물레와 축은 기존 건물 조각에 종속되지 않는다.
    const counts: number[][] = [];
    for (const id of ['bridge', 'mill']) {
      const q = F.SPOTS.find(q => q.id === id), n = () => pieces.filter(q => q.cell === id && !q.disturbed).length;
      at(q.x - 6, q.z + (id === 'bridge' ? 4 : -5), q.x, q.z);
      for (let k = 0; k < 600 && !n(); k++) { V.field.hp = 100; __frame(); }
      const a = n();
      for (let k = 0; k < 6; k++) {
        V.field.hp = 100;
        V.field.io.smash(q.x + Math.sin(k) * 2, 1, q.z + Math.cos(k) * 2, 7, 900, 30); __T.frames(20);
      }
      __T.frames(100); counts.push([a, n()]);
    }
    V.field.hp = 100;
    at(9, 485, 9, 480, -.12); press();
    const boss = run.foes.find(f => f.kind === 'isle-106');
    if (!boss) throw Error('물레가 사라짐');
    const from = player.pos.clone(), to = new THREE.Vector3(12.4, 0, 483.5);
    castCraft(CR.compile(CR.recipe('plant', 'wall', 'wood')), 1, from, to.clone().sub(from).normalize(), to);
    __T.frames(45);
    const weak = V.weak(boss);
    run.wound(boss, 500, 'craft'); __T.frames(135);
    V.goHome(); __T.frames(35);
    const home = V.atHome() && !run.foes.some(f => f.mill);
    const code = CR.toCode(shopSave(), Journey.pack());
    Journey.load(CR.moreOf(code));
    at(9, 485, 9, 480, -.12); press();
    return { counts, weak, home, won: Journey.save().foes['isle-106'], seen: Evidence.book.save.notes['exp.valley.mill']?.seen,
      active: run.foes.filter(f => f.mill).length, giant: Journey.save().foes.giant };
  });
  assert.ok(r.counts.every(([a, b]) => a > 5 && b < a / 2), JSON.stringify(r));
  assert.deepEqual({ ...r, counts: [] }, { counts: [], weak: 2, home: true, won: 1, seen: ['water'], active: 3, giant: 1 });
});

(async () => {
  const s = await B.serve({ fieldOnly: true }), list = tests.filter(t => t[0].includes(which)), bad: string[] = []; let ok = 0;
  const lane = async () => { const b = await B.launch(); for (let t; (t = list.shift());) { const [name, o, f] = t, at = Date.now(); let p; try { p = await B.open(b, s.url, { ...o, fieldOnly: true }); await f(p); assert.equal(await p.evaluate(() => document.querySelector<any>('#error-box').textContent), ''); assert.deepEqual(p.logs, []); ok++; console.log(`확인  ${name}  (${Math.round((Date.now() - at) / 1000)}초)`); } catch (e: any) { bad.push(name); console.log(`실패  ${name}\n      ${String(e.stack).slice(0, 1800)}\n      ${p ? p.logs.join('\n      ') : ''}`); } finally { if (p) await p.context().close(); } } await b.close(); };
  await Promise.all([lane(), lane()]); s.close(); console.log(`${ok}가지 확인${bad.length ? `, ${bad.length}가지 실패` : ''}`); process.exit(bad.length ? 1 : 0);
})();
