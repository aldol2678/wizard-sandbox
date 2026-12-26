/* 실험일지(M0)의 화면: 들판의 단추 하나(공방 열기와 같은 자리)와 의뢰 창 안의 '연구일지' 카드. 규칙과 저장은 evidence-rules.ts, 글은 evidence.json
   field-view.ts가 매 프레임 offer로 묻고 누르면 use를 부른다. journey-view.ts가 카드를 의뢰 창에 넣는다 */
import E from './evidence-rules.ts';
import type { Here, Kind, Offer } from './evidence-rules.ts';
import TEXT from './evidence.json';

const Evidence = (() => {
  const store = (() => { try { return window.localStorage; } catch (e) { return null; } })(), book = E.open(store), F = FieldRules, words = (o: object) => o as Record<string, string>;
  const names: Record<string, string> = { ruin: F.MARKS.ruin.name }; for (const k of E.BEASTS) names[k] = F.KINDS[k].name; const fill = (t: string) => t.replace(/\{(\w+)\}/g, (_, k) => names[k] || k);
  const ICON: Record<Kind, string> = { R: 'scroll', E: 'foe', W: 'w_rain' }, found = words(TEXT.found);
  let picks: Record<string, string> = {}, hint = '', wait = 0, now: Offer | null = null, hit = false;

  /* ---------------- 들판의 단추 ---------------- */
  // 단추에 쓸 글. 할 것이 없으면 ''. 여섯 프레임에 한 번만 살핀다
  function offer(here: () => Here): string { if (--wait <= 0) { wait = 6; now = E.offer(book.save, here()); } return now ? words(TEXT.acts)[now.id] : ''; }
  const rest = () => { now = null; wait = 0; };
  // 눌렀다. 그 순간의 자리로 다시 확인한 뒤에만 적고, 그때마다 곧바로 저장한다
  function use(here: Here): boolean {
    const s = book.save, o = E.offer(s, here); if (!o) { if (now) FieldView.tell(TEXT.tell.lost, 2.4); rest(); return false; } const no = E.take(s, here, o), T = TEXT.tell; rest();
    if (no === 'shut') { FieldView.tell(T.shut, 3.2); return false; } if (no && no !== 'had') return false; if (!no) E.keep(book, store);
    const both = o.id === E.W && E.has(s, E.W), said = o.id === E.E ? found[o.foe!.kind] : both ? found[E.W] : found[o.mark || o.id], tail = no ? '' : o.id === E.W && !both ? T.one : E.all(s) ? T.all : T.kept;
    FieldView.tell(said + (tail ? ' ' + tail : ''), 5.5, true); if (!no) for (const [i, f] of (E.has(s, o.id) ? [659, 988] : [659]).entries()) DungeonView.kit.bell(f, 0.07, i * 0.11); return !no;
  }

  /* ---------------- 의뢰 창의 카드 ---------------- */
  type Look = { home: boolean; open: boolean; px(k: string, z?: number): string };
  function card(o: Look): string {
    const s = book.save, all = E.all(s), ask = all && !s.solved && o.home, btn = (what: string, val: string, text: string, cls = '', more = '') => `<button type="button" class="jn-btn${cls}" data-do="${what}" data-val="${val}"${more}>${text}</button>`;
    const rows = s.solved ? '' : E.IDS.map(id => {
      const t = E.TABLE[id], n = s.notes[id], got = E.has(s, id), shut = id === E.W && !o.open && !got, half = !got && n ? n.seen.map(k => found[k]).join(' ') + ' ' + TEXT.tell.one + '.' : '', text = got ? found[id === E.E ? n.seen[0] : id] : shut ? TEXT.shut : half || fill(words(TEXT.where)[id]);
      return `<div class="jn-clue${got ? ' got' : ''}" data-id="${id}"><span>${o.px(ICON[t.kind], 2)}</span><div><h5>${TEXT.kinds[t.kind]}${got ? ' <em>적었다</em>' : ''}</h5><p>${text}</p>${ask ? `<div class="jn-pick" role="group" aria-label="${TEXT.kinds[t.kind]}: ${TEXT.ask}">${Object.entries(TEXT.about3).map(([k, name]) => btn('log-pick', id + ':' + k, name, picks[id] === k ? ' on' : '', ` aria-pressed="${picks[id] === k}"`)).join('')}</div>` : ''}</div>${got || shut || all ? '' : btn('log-way', id, '길 찾기')}</div>`;
    }).join('');
    const mill = s.notes['exp.valley.mill']?.got ? '역회전 탁본 · 물이 멎은 뒤에도 축의 물금이 거꾸로 찼다.' : '도감에서 물레방앗간의 망령을 찾아보자.';
    const foot = s.solved ? '<p class="jn-hint">' + mill + '</p>' : ask ? `<footer><p class="jn-hint${hint ? ' say' : ''}" role="status">${hint || TEXT.ask}</p>${btn('log-check', '', '맞춰 보기', ' go')}</footer>` : all ? `<p class="jn-hint">${TEXT.away}</p>` : '';
    const lost = book.locked ? TEXT.locked : book.broken ? TEXT.broken : '', stamp = hit ? ' hit' : ''; hit = false;
    return `<article class="jn-log${s.solved ? ' done' : ''}"><i class="px px-pin"></i><div class="jn-who"><span class="jn-face">${o.px('book', 4)}</span><div><h4>${TEXT.title} <small>${E.count(s)}/${E.IDS.length}</small></h4><p>${s.solved ? TEXT.end : TEXT.text}</p></div></div>${rows}${foot}${lost ? `<p class="jn-hint">${lost}</p>` : ''}${s.solved ? `<strong class="jn-stamp${stamp}">완료</strong>` : ''}</article>`;
  }
  /* 첫 안내: 아직 하나도 적지 않았으면 의뢰 창 맨 위의 띠가 아래쪽 카드로 데려간다. 하나라도 적으면 카드가 맨 앞으로 오므로 사라진다
     낮은 가로 폰(low)에는 띠를 둘 자리가 없어 아래(옆) 단추 줄에 같은 단추를 둔다(px 없이 부르면 그 단추). 둘 가운데 하나만 만든다. 폰을 돌리면 journey-view.ts가 다시 그린다 */
  const low = window.matchMedia('(orientation: landscape) and (max-height: 430px)');
  function lead(px?: (k: string, z?: number) => string): string {
    if (book.save.solved || going() || !px !== (IS_TOUCH && low.matches)) return ''; const go = 'type="button" data-do="log-go" data-val=""';
    return px ? `<button ${go} class="jn-lead">${px('book', 2)}<span><b>${TEXT.title} ${E.count(book.save)}/${E.IDS.length}</b>${TEXT.lead}</span><em>보기</em></button>` : `<button ${go} class="jn-btn go">${TEXT.leadGo}</button>`;
  }
  // 카드를 창의 맨 위로 올리고 초점을 준다
  function show() {
    const e = document.querySelector<HTMLElement>('#jn-win .jn-log'), roll = e && e.closest<HTMLElement>('.jn-roll'); if (!e || !roll) return;
    roll.scrollTop += e.getBoundingClientRect().top - roll.getBoundingClientRect().top - 24; e.classList.add('look'); e.querySelector('button')?.focus({ preventScroll: true });
  }
  function pick(val: string) { const [id, k] = val.split(':'); if (!E.TABLE[id] || !(k in TEXT.about3)) return; picks[id] = k; hint = ''; }
  // 맞으면 true. 틀리면 귀띔 한 줄만 남는다
  function check(home: boolean): boolean {
    const r = E.check(book.save, home, picks); hint = r.why === 'wrong' ? words(TEXT.hints)[r.id] : r.why === 'pick' ? TEXT.pick : ''; if (!r.ok) return false;
    E.keep(book, store); picks = {}; hit = true; for (const [i, f] of [523, 659, 784, 1047].entries()) DungeonView.kit.bell(f, 0.08, i * 0.1); return true;
  }
  // 길 찾기가 갈 곳. 기록판과 물때 돌은 손이 닿는 거리 안까지 데려가야 단추가 보인다(near). 관찰은 들녘에 살아 있는 가장 가까운 무리다
  function wayTo(id: string): { id: string; name: string; x: number; z: number; near?: number } | null {
    const P = player.pos, near = <T extends { x: number; z: number }>(l: T[]): T | undefined => l.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0], go = (name: string, at?: { x: number; z: number }, by?: number) => at ? { id: '', name, x: at.x, z: at.z, near: by } : null, by = E.REACH - 0.4, place = words(TEXT.places)[id];
    if (id === E.R) return go(place, E.BOARD, by); if (id === E.W) return F.world.open ? go(place, near(E.MARKS.filter(k => !book.save.notes[E.W]?.seen.includes(k)).map(k => E.STONES[k])), by) : null; if (id !== E.E) return null;
    const live = (p: { foes: { dead?: boolean; kind: string }[] }) => p.foes.find(f => !f.dead && E.BEASTS.includes(f.kind)), p = near((FieldView.field.packs as { x: number; z: number; foes: { dead?: boolean; kind: string }[] }[]).filter(q => F.zoneOf(q.z).id === E.TABLE[E.E].zone && live(q))); return p ? go(names[live(p)!.kind] + ' 무리', p) : null;
  }

  /* ---------------- 내보내기 코드 ---------------- */
  const pack = () => E.pack(book.save);
  // 코드에 연구일지가 없으면(옛 코드) 지금 것을 그대로 둔다
  function load(more: unknown): boolean { const s = E.unpack(more); if (!s) return false; book.save = s; book.broken = false; picks = {}; hint = ''; E.keep(book, store); return true; }

  const CSS = `
  .jn-log { position: relative; min-width: 0; padding: 4px 6px 3px; color: #3b2110; -webkit-text-stroke: .35px; } .jn-log > .px-pin { position: absolute; left: calc(50% - 10px); top: -21px; width: 21px; height: 21px; } .jn-log .jn-who { align-items: flex-start; } .jn-log .jn-who p { padding-top: 3px; } .jn-log h4 small { font-size: 15px; color: #5b3516; }
  .jn-clue { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1.5px solid #c79b58; } .jn-clue > span { flex: none; width: 26px; height: 26px; opacity: .5; } .jn-clue.got > span { opacity: 1; } .jn-clue > div { flex: 1; min-width: 0; } .jn-clue h5 { margin: 0; font: 700 15px/18px JnTitle, sans-serif; color: #3b1d0a; -webkit-text-stroke: 0; } .jn-clue h5 em { font-style: normal; color: #2f6b22; } .jn-clue p { color: #5b3516; } .jn-clue.got p { color: #3b2110; } #jn-win .jn-clue > .jn-btn { flex: none; font-size: 15px; padding: 2px 8px; }
  .jn-pick { display: grid; grid-template-columns: repeat(3, minmax(44px, 1fr)); gap: 5px; padding-top: 5px; } #jn-win .jn-pick .jn-btn { min-height: 44px; padding: 2px 0; font-size: 15px; } .jn-log footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; } .jn-log footer .jn-hint { flex: 1; min-width: 0; padding: 0; } .jn-log .jn-hint.say { color: #a32018; } .jn-log footer .jn-btn { flex: none; }
  #jn-win .jn-lead { grid-column: 1 / -1; order: -1; display: flex; align-items: center; gap: 10px; min-width: 0; min-height: 48px; margin: -4px 0 0; padding: 4px 10px; text-align: left; font: inherit; color: #ffeccb; background: #1f2a5c; border: 2px solid #e3ac4e; border-radius: 0; box-shadow: 0 0 0 2px #1c0f0a; cursor: pointer; -webkit-tap-highlight-color: transparent; } .jn-lead .px { flex: none; } #jn-win .jn-lead span { flex: 1; min-width: 0; font-size: 14px; line-height: 17px; } .jn-lead b { display: block; font: 700 15px/18px JnTitle, sans-serif; color: #ffd98a; } .jn-lead em { flex: none; font: 700 15px/18px JnTitle, sans-serif; color: #ffd98a; }
  /* 짧은 세로 폰(320×568): 띠와 첫 의뢰가 단추까지 보이는 것이 먼저다. 예보는 띠가 있는 동안만 그 바로 아래로 간다 */ @media (orientation: portrait) and (max-height: 600px) { #jn-win .jn-lead { order: -3; } .jn-lead + .wt-board { order: -1; margin: 0; } .jn-lead + .wt-board + .jn-quest { order: -2; } }
  .jn-log.look { animation: jn-look .9s ease-out; } @keyframes jn-look { 0%, 45% { filter: brightness(1.22); } 100% { filter: none; } } @media (prefers-reduced-motion: reduce) { .jn-log.look { animation: none; } }
  .jn-log.done { align-self: start; } .jn-log.done .jn-who { padding-right: 86px; } @media (max-width: 359px) { .jn-log > .jn-who .jn-face { display: none; } .jn-clue { flex-wrap: wrap; } .jn-clue > div { flex-basis: calc(100% - 34px); } .jn-clue > .jn-btn { margin-left: auto; } .jn-log footer { display: block; } .jn-log footer .jn-btn { display: block; margin: 6px 0 0 auto; } }
  `;
  const going = () => !book.save.solved && Object.keys(book.save.notes).length > 0;
  return { book, keep: () => E.keep(book, store), rules: E, going, offer, rest, use, card, lead, low, show, pick, check, wayTo, pack, load, CSS, stored: () => book.ok };
})();
export default Evidence;
