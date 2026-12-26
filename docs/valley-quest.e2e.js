'use strict';
/* node docs/valley-quest.e2e.js — 실험일지를 마친 저장을 꾸미고 실제 골짜기 무리·지도·공방을 잇는다. */
const assert = require('node:assert/strict'), B = require('./invasion.bot.js');
async function play(p) {
  const gate = await p.evaluate(() => {
    canvas.requestPointerLock = () => { playing = true; document.body.classList.add('playing'); }; __seed(11); enterField(); locked = false; playing = started = true;
    document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
    JourneyRules.skip(Journey.save()); __T.frames(5);
    window.V = FieldView; window.qid = 'q.valley.tracks';
    window.quest = Journey.data.quests.find(q => q.id === qid);
    window.phase = () => JourneyRules.phase(Journey.save(), quest);
    window.look = () => document.querySelector('.jn-quest[data-id="' + qid + '"]');
    window.press = (name, val) => {
      const root = Journey.open ? '#jn-win' : '#ws-win';
      const btn = document.querySelector(root + ' [data-do="' + name + '"]' + (val === undefined ? '' : '[data-val="' + val + '"]'));
      if (!btn || btn.disabled) throw new Error(name + ' ' + val + ' · ' + document.querySelector(root).innerText.slice(0, 520));
      btn.scrollIntoView({ block: 'center' });
      const box = btn.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1 || box.height < 44) throw new Error(name + ' 단추 범위 ' + JSON.stringify(box));
      btn.click();
    };
    window.mats = () => JSON.stringify(shopSave().mats);
    Journey.show('quest'); const fresh = !!look(); Journey.close();
    Journey.tell('kill','giant'); FieldRules.unlock(true);
    Journey.show('quest'); const before = !!look(); Journey.close();
    const X = EvidenceRules, log = Evidence.book.save;
    const take = (id, me, mark, foe) => X.take(log, { me, open: true, zoneOf: FieldRules.zoneOf, clear: () => true }, { id, mark, foe });
    take(X.R, X.BOARD); take(X.E, X.BOARD, '', { kind: 'fox', ...X.BOARD });
    for (const k of X.MARKS) take(X.W, X.STONES[k], k);
    if (!X.check(log, true, { [X.R]: 'sky', [X.E]: 'life', [X.W]: 'land' }).ok) throw new Error('실험일지 풀이 실패');
    Journey.show('quest'); const after = !!look(), hint = Journey.plantHint();
    press('accept', qid); press('way', qid); __T.frames(4);
    for (const el of document.querySelectorAll('#jn-line b, #jn-line span')) {
      if (el.scrollWidth > el.clientWidth + 1) throw new Error(el.textContent + ' 잘림');
    }
    return [fresh, before, after, hint, phase(), V.field.expanded, V.map.goal?.x, V.map.goal?.z];
  });
  assert.deepEqual(gate, [false, false, true, false, 'on', true, 26, 408]);
  const found = await p.evaluate(() => {
    const foe = run.foes.find(f => f.kind === 'isle-001');
    Journey.study(foe.kind);
    if (!Journey.plantHint() || phase() !== 'on') throw new Error('관찰만으로 메모는 보이고 의뢰는 남아야 한다');
    V.field.react(foe, WorkshopRules.compile(WorkshopRules.recipe('plant','wall','wood')), {});
    __T.frames(2);
    const paid = mats(); Journey.show('quest'); press('claim', qid);
    const once = !look().querySelector('[data-do="claim"]') && mats() === paid;
    press('tab', 'foes');
    const note = !!document.querySelector('.jn-foe[data-id="isle-001"] [data-do="plant-plan"]');
    press('plant-plan');
    return [foe.root > 0, phase(), once, note, !Journey.open, shop.open, Workshop.mix.prop, Workshop.mix.form, Workshop.mix.path, mats() === paid];
  });
  assert.deepEqual(found, [true, 'done', true, true, true, true, 'plant', 'wall', 'wood', true]);
  const trace = await p.evaluate(() => {
    const s = shopSave();
    for (const k of WorkshopRules.MATS) s.mats[k] = 0;
    s.mats.stone = 4; s.mats.wood = 3;
    press('tobrew'); const label = document.querySelector('[data-do="trace-material"]')?.textContent;
    const before = mats();
    if (!document.getElementById('ws-note').textContent.includes('떠돌이 홀씨 1마리')) throw new Error('직접 잡기 안내가 없다');
    press('trace-material'); __T.frames(2);
    return [label, !shop.open, V.map.goal?.name, mats() === before];
  });
  assert.deepEqual(trace, ['목재 1개 부족 · 추적', true, '떠돌이 홀씨 · 목재', true]);
  const built = await p.evaluate(() => {
    const s = shopSave(); s.mats.wood = 6;
    openShop('field',true); press('part','prop'); press('plant-plan');
    const n = s.spells.length;
    press('tobrew'); press('brew'); press('tomagic'); press('make'); press('slot', '2'); press('equip');
    const spell = WorkshopRules.find(s,s.slots[2]);
    press('tab', 'make'); const label = document.querySelector('[data-do="trace-material"]')?.textContent;
    const foe = run.foes.find(f => f.kind === 'isle-001');
    foe.root = 0; V.field.react(foe, WorkshopRules.compile(spell), {});
    if (!(foe.root > 0)) throw new Error('새 식물 벽으로 다시 묶지 못했다');
    return [s.spells.length - n, spell.prop, spell.form, spell.path, s.mats.wood, s.mats.stone, label];
  });
  assert.deepEqual(built, [1, 'plant', 'wall', 'wood', 0, 4, '목재 4개 부족 · 추적']);
  assert.equal(await p.evaluate(() => document.getElementById('error-box').textContent), '');
  assert.deepEqual(p.logs, []);
}
// 실제 설정 창에서 가져오면 지도가 갱신되면서 필드 페이지가 다시 열린다.
async function restore(p) {
  const [code, old] = await p.evaluate(() => {
    closeShop(); Journey.show('set'); document.querySelector('[data-set="page"][data-val="save"]').click();
    return [document.getElementById('st-out').value, WorkshopRules.toCode(shopSave())];
  });
  assert.match(code, /^WS1\./);
  const enter = async () => {
    await B.wait(p, () => typeof physReady !== 'undefined' && physReady);
    await p.evaluate(() => {
      canvas.requestPointerLock = () => {}; enterField(); locked = false; playing = started = true;
      document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
      for (let i = 0; i < 5; i++) __frame();
    });
  };
  const stage = str => p.evaluate(str => {
    Journey.show('set'); document.querySelector('[data-set="page"][data-val="save"]').click();
    const i = document.getElementById('st-in'); i.value = str; i.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-set="load"]').click();
  }, str);
  await p.evaluate(() => localStorage.clear()); await p.reload(); await enter();
  const read = () => p.evaluate(() => {
    const j = Journey.save(), s = shopSave(), spell = WorkshopRules.find(s, s.slots[2]);
    return [j.quests['q.valley.tracks']?.state, j.research?.['isle-001'], j.findings?.['isle-001'], j.foes.giant, Evidence.book.save.solved,
      FieldView.field.expanded, Journey.plantHint(), spell?.prop, spell?.form, spell?.path, s.mats.wood];
  });
  await stage(code);
  assert.equal((await read())[0], undefined, '확인을 한 번만 눌렀는데 진행이 바뀌었다');
  await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.click('[data-set="load"]')]);
  await enter();
  const expected = ['done', true, 1, 1, true, true, true, 'plant', 'wall', 'wood', 0];
  assert.deepEqual(await read(), expected);
  await stage(old); await p.click('[data-set="load"]');
  assert.match(await p.locator('#jn-note').innerText(), /의뢰.*유지/);
  assert.deepEqual(await read(), expected, '옛 공방 전용 코드가 의뢰를 덮었다');
  assert.deepEqual(p.logs, []);
  console.log('확인  설정 WS1 내보내기와 가져오기, 재시작 후 의뢰·도감·실험일지·장착·골짜기 복원, 옛 코드 호환');
}
(async () => {
  const s = await B.serve({ fieldOnly: true }), b = await B.launch();
  try {
    for (const [width, height] of [[1280,720], [320,568], [568,320], [390,844]]) {
      const p = await B.open(b, s.url, { vp: { width, height }, touch: width < 800, gfx: { v: 1, preset: 'low' }, fieldOnly: true });
      try { await play(p); console.log('확인  골짜기 의뢰 → 도감 → 재료 추적 → 제작 및 장착', width, height); if (width === 1280) await restore(p); }
      finally { await p.context().close(); }
    }
  } finally { await b.close(); s.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
