/* 의뢰와 첫 안내의 진행, 적 도감의 기록: 받기, 세기, 보상, 저장, 내보내기 코드에 담기. 화면은 모른다 (시험은 docs/journey.test.mts)
   무엇을 하는 의뢰인지는 quests.json, 안내의 차례는 guide.json, 보이는 글은 story.json에 있다. id는 저장에 남으니 한 번 붙이면 바꾸지 않고, 없앤 id를 다시 쓰지 않는다 */
export type Mats = Record<string, number>;
export type Goal = { type: string; or?: string; of?: string; n: number };
export type Quest = { id: string; goals: Goal[]; reward: Mats };
export type Step = { id: string; type: string; n: number; at?: string };
export type Data = { quests: Quest[]; steps: Step[] };
// got: 목표마다 센 수, made: 받은 뒤에 만든 마법의 id ("새 마법으로 맞히기"가 쓴다)
export type Taken = { state: 'on' | 'done'; got: number[]; made: number[] };
export type Guide = { state: 'new' | 'on' | 'done' | 'skip'; step: string; got: number };
// foes: 만난 적의 종류마다 쓰러뜨린 수 (만나기만 했으면 0)
export type Save = { v: 1; quests: Record<string, Taken>; track: string; guide: Guide; foes: Record<string, number>; research?: Record<string, true>; findings?: Record<string, number> };
export type Phase = 'open' | 'on' | 'ready' | 'done';
export type News = { type: 'count' | 'ready' | 'step' | 'end'; id: string };
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const JourneyRules = (() => {
  const KEY = 'wizard-sandbox:journey:v1', MOST = 64, MAX_FOES = 256, KIND = /^[a-z][a-z0-9-]{0,23}$/, ID = /^[a-z]+(\.[a-z0-9-]+)+$/;
  const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d);
  const whole = (n: unknown, most: number) => typeof n === 'number' && Number.isInteger(n) && n > 0 ? Math.min(n, most) : 0;

  const fresh = (): Save => ({ v: 1, quests: {}, track: '', guide: { state: 'new', step: '', got: 0 }, foes: {} });
  /* 저장본과 코드에서 읽은 것은 믿지 않고 하나씩 확인해 다시 쌓는다. 모양이 다르면 null.
     모르는 의뢰 id는 버리지 않는다: 새 버전에서 옮겨 온 진행이 옛 버전을 거치며 사라지지 않는다 */
  function clean(d: unknown): Save | null {
    if (!isObj(d) || d.v !== 1 || !isObj(d.quests) || !isObj(d.guide)) return null;
    const s = fresh();
    for (const id of Object.keys(d.quests).slice(0, MOST)) {
      const q = d.quests[id]; if (!ID.test(id) || !isObj(q) || q.state !== 'on' && q.state !== 'done') continue;
      s.quests[id] = { state: q.state, got: Array.isArray(q.got) ? q.got.slice(0, 8).map(n => whole(n, 9999)) : [], made: Array.isArray(q.made) ? q.made.slice(0, 12).map(n => whole(n, 1e9)).filter(Boolean) : [] };
    }
    if (typeof d.track === 'string' && s.quests[d.track]?.state === 'on') s.track = d.track;
    const g = d.guide; if (g.state === 'on' || g.state === 'done' || g.state === 'skip') s.guide = { state: g.state, step: typeof g.step === 'string' && ID.test(g.step) ? g.step : '', got: whole(g.got, 9999) };
    if (isObj(d.foes)) for (const k of Object.keys(d.foes).filter(k => KIND.test(k)).slice(0, MAX_FOES)) s.foes[k] = whole(d.foes[k], 99999); // 도감이 생기기 전의 저장에는 없다
    if (isObj(d.research)) for (const k of Object.keys(s.foes)) {
      if (d.research[k] === true && /^isle-[0-9]{3}$/.test(k)) (s.research ||= {})[k] = true;
    }
    if (isObj(d.findings)) for (const k of Object.keys(s.foes)) {
      const bits = d.findings[k];
      if (/^isle-[0-9]{3}$/.test(k) && typeof bits === 'number' &&
          Number.isInteger(bits) && bits > 0 && bits <= 3) (s.findings ||= {})[k] = bits;
    }
    return s;
  }
  const parse = (text: string): Save | null => { try { return clean(JSON.parse(text)); } catch (e) { return null; } };

  /* ---------------- 기기에 남기기 ----------------
     읽지 못한 저장본은 지우지 않고 옆자리(…:broken, …:broken2 …)로 옮긴다. 옮길 자리가 없으면 원본을 덮어쓰지 않도록 잠그고, 저장할 때마다 다시 옮겨 본다 */
  function aside(o: { locked: boolean }, store: Store | null) {
    try {
      const raw = store ? store.getItem(KEY) : null; if (!raw || parse(raw)) { o.locked = false; return; }
      for (let i = 1; i <= 99 && store; i++) { const k = KEY + ':broken' + (i > 1 ? i : ''), was = store.getItem(k); if (was === null) store.setItem(k, raw); if (was === null || was === raw) { o.locked = false; return; } }
    } catch (e) { /* 자리가 없다 */ }
  }
  function open(store: Store | null) {
    const o = { save: fresh(), broken: false, ok: !!store, locked: false };
    let raw: string | null = null; try { raw = store ? store.getItem(KEY) : null; } catch (e) { o.ok = false; }
    if (raw === null || raw === '') return o;
    const s = parse(raw); if (s) { o.save = s; return o; }
    o.broken = true; o.locked = true;
    aside(o, store); if (o.locked) o.ok = false; return o;
  }
  type Book = ReturnType<typeof open>;
  function keep(o: Book, store: Store | null) { if (o.locked) aside(o, store); if (o.locked || !store) return o.ok = false; try { store.setItem(KEY, JSON.stringify(o.save)); o.ok = true; } catch (e) { o.ok = false; } return o.ok; }

  /* ---------------- 의뢰 ---------------- */
  const gotOf = (s: Save, q: Quest, i: number) => Math.min(q.goals[i].n, s.quests[q.id]?.state === 'done' ? q.goals[i].n : s.quests[q.id]?.got[i] || 0);
  function phase(s: Save, q: Quest): Phase { const t = s.quests[q.id]; return !t ? 'open' : t.state === 'done' ? 'done' : q.goals.every((g, i) => (t.got[i] || 0) >= g.n) ? 'ready' : 'on'; }
  // 지금 하고 있는 목표. 앞의 것부터 하나씩
  const goalOf = (s: Save, q: Quest) => { const i = q.goals.findIndex((g, k) => gotOf(s, q, k) < g.n); return i < 0 ? q.goals.length - 1 : i; };
  function accept(s: Save, q: Quest) { if (phase(s, q) !== 'open') return false; s.quests[q.id] = { state: 'on', got: q.goals.map(() => 0), made: [] }; s.track = q.id; return true; }
  // 보상은 한 번만. 받을 것을 돌려주고, 재료에 더하는 것은 부르는 쪽이 한다
  function claim(s: Save, q: Quest, data: Data): Mats | null {
    if (phase(s, q) !== 'ready') return null; s.quests[q.id] = { state: 'done', got: q.goals.map(g => g.n), made: [] };
    if (s.track === q.id) s.track = data.quests.find(o => phase(s, o) === 'ready')?.id || data.quests.find(o => phase(s, o) === 'on')?.id || ''; return { ...q.reward };
  }
  function follow(s: Save, id: string) { if (s.quests[id]?.state !== 'on') return false; s.track = id; return true; }

  /* ---------------- 일어난 일을 알린다 ----------------
     or가 있으면 같은 대상에 두 방법 중 하나로 진행한다.
     type: kill(of 사냥감) · root(식물로 묶은 사냥감) · take(of 재료) · fell(기둥 하나) · make(of 마법 id) · hit(of 마법 id) · move(n 미터) · cast · dodge · break */
  function tell(s: Save, data: Data, type: string, of?: string | number, n = 1): News[] {
    const news: News[] = []; if (type === 'kill' && typeof of === 'string' && KIND.test(of)) s.foes[of] = whole((s.foes[of] || 0) + n, 99999);
    for (const q of data.quests) {
      const t = s.quests[q.id]; if (!t || phase(s, q) !== 'on') continue; let moved = false;
      if (type === 'make' && typeof of === 'number' && q.goals.some(g => g.of === 'made') && !t.made.includes(of)) t.made = [...t.made, of].slice(-12);
      q.goals.forEach((g, i) => { const had = t.got[i] || 0; if ((g.type !== type && g.or !== type) || had >= g.n || g.of !== undefined && (g.of === 'made' ? typeof of !== 'number' || !t.made.includes(of) : g.of !== of)) return; t.got[i] = Math.min(g.n, had + n); moved = true; });
      if (moved) news.push({ type: phase(s, q) === 'ready' ? 'ready' : 'count', id: q.id });
    }
    const step = stepOf(s, data); if (step && step.type === type) {
      s.guide.got += n; if (s.guide.got >= step.n) { const next = data.steps[data.steps.indexOf(step) + 1]; s.guide = { state: next ? 'on' : 'done', step: next ? next.id : '', got: 0 }; news.push({ type: next ? 'step' : 'end', id: step.id }); }
    }
    return news;
  }
  /* ---------------- 적 도감 ----------------
     처음 마주치면 모습과 이름, 한 마리 쓰러뜨리면 떨어뜨리는 것, 세 마리면 상대하는 법까지. 우두머리는 한 번 이기면 모두 안다 */
  const meet = (s: Save, kind: string) => { if (!KIND.test(kind) || kind in s.foes) return false; s.foes[kind] = 0; return true; };
  const KNOW = { drop: 1, how: 3 };
  function known(s: Save, kind: string, boss = false): { met: boolean; n: number; drop: boolean; how: boolean; left: number } { const met = kind in s.foes, n = s.foes[kind] || 0, how = boss ? 1 : KNOW.how; return { met, n, drop: n >= KNOW.drop, how: n >= how, left: Math.max(0, n < KNOW.drop ? KNOW.drop - n : how - n) }; }

  /* ---------------- 첫 안내 ---------------- */
  const stepOf = (s: Save, data: Data): Step | null => s.guide.state !== 'on' ? null : data.steps.find(o => o.id === s.guide.step) || data.steps[0] || null;
  const begin = (s: Save, data: Data) => { s.guide = { state: 'on', step: data.steps[0].id, got: 0 }; };
  const skip = (s: Save) => { s.guide = { state: 'skip', step: '', got: 0 }; };

  /* ---------------- 내보내기 코드 ----------------
     공방 코드(WS1)의 j 자리에 담는다. 코드로 옮기면 마법의 id가 차례대로 다시 붙으므로, 만든 마법은 몇 번째인지로 적는다. ids: 지금 마법의 id 차례 */
  function pack(s: Save, ids: number[]): unknown { return [1, Object.entries(s.quests).map(([id, t]) => t.state === 'done' ? [id, 1] : [id, 0, t.got, t.made.map(m => ids.indexOf(m)).filter(i => i >= 0)]), s.track, [s.guide.state, s.guide.step, s.guide.got], Object.entries(s.foes)]; }
  function unpack(d: unknown, ids: number[]): Save | null {
    if (!Array.isArray(d) || d[0] !== 1 || !Array.isArray(d[1]) || !Array.isArray(d[3])) return null; const quests: Record<string, unknown> = {};
    for (const q of d[1]) if (Array.isArray(q) && typeof q[0] === 'string' && ID.test(q[0])) quests[q[0]] = { state: q[1] ? 'done' : 'on', got: q[2] || [], made: Array.isArray(q[3]) ? q[3].map((i: unknown) => typeof i === 'number' ? ids[i] : 0) : [] };
    const foes: Record<string, unknown> = {}; if (Array.isArray(d[4])) for (const f of d[4]) if (Array.isArray(f) && typeof f[0] === 'string') foes[f[0]] = f[1];
    return clean({ v: 1, quests, track: d[2], guide: { state: d[3][0], step: d[3][1], got: d[3][2] }, foes, research: d[6], findings: d[7] });
  }

  // 진행이 담기지 않은 옛 코드로 공방만 바꾸면 마법의 id가 달라진다. 엉뚱한 마법을 새 마법으로 치지 않게 표시만 지운다
  const unlink = (s: Save) => { for (const t of Object.values(s.quests)) t.made = []; };

  /* ---------------- 자리: 들판 단추의 배치(HudRules.layout)에서 빈 곳을 받아 쓴다. 왼쪽 위 미니맵 자리는 비워 둔다 ---------------- */
  type Box = { x: number; y: number; w: number; h: number };
  type Seat = { w: number; h: number; wide: boolean; under: number; map: Box; boss: Box; top: { stat: Box; name: Box; menu: Box } };
  // card: 진행 한 줄, low: 우두머리 체력이 card 자리를 쓰는 동안 물러날 자리, bag: 메뉴 단추(폰. 예전 멈춤 단추의 자리다)
  function seats(L: Seat, touch: boolean): { card: Box; low: Box | null; bag: Box | null } {
    if (!touch) return { card: { x: L.w - 12 - 336, y: 64, w: 336, h: 46 }, low: { x: L.w - 12 - 336, y: 64, w: 336, h: 46 }, bag: null };
    const S = 44, card = { x: L.boss.x, y: L.boss.y, w: L.boss.w, h: S }; return { card, low: L.wide ? null : { ...card, y: card.y + S + 8 }, bag: { ...L.top.menu } };
  }
  return { KEY, fresh, clean, parse, open, keep, phase, gotOf, goalOf, accept, claim, follow, tell, stepOf, begin, skip, meet, known, pack, unpack, unlink, seats };
})();
export default JourneyRules;
