/* 섬의 첫 25종. 기획 번호는 문자열로 두고 저장 키는 바꾸지 않는다.
 * 원형(rig)은 자세와 부품만 공유하고 공격은 skill이 결정한다. */
import W from '../workshop-rules.js';
const beast = (id: string, name: string, region: string, habitat: string, rig: string, skill: string,
  level: number | null, firm: number, hp: number, speed: number, radius: number, height: number, damage: number, windup: number, rest: number,
  coat: string, trim: string, loot: 'A' | 'B' | 'C' | '0') => ({
  id, key: 'isle-' + id, name, region, habitat, rig, skill, level, circle: level ? Math.ceil(level / 10) : null, firm, hp, speed, radius, height, damage, windup, rest,
  coat, trim, loot, sight: id === '034' ? 9 : id === '101' ? 21 : 14, notice: .8, leash: id === '101' ? 25 : 19,
  gauge: .12, hits: skill === 'twin' ? 2 : skill === 'jet' ? 3 : 1,
});
// 서클은 권장치다. 체력을 조정해도 밀림 계수와 재료는 독립적으로 유지한다.
// 번호, 이름, 지역, 서식처, 원형, 공격, 위험 레벨, 밀림, HP, 속도, 반경, 키, 피해, 예고, 휴식, 색, 장식, 재료
const catalogue = [
  beast('002', '축대갑충', 'valley', 'valley.h01', 'shell', 'guard', 23, .45, 146, 2.8, .85, 1.45, 17, 1.05, 1.9, '#445b48', '#e6af51', 'B'),
  beast('001', '물꼬리 도롱뇽', 'valley', 'valley.h02', 'newt', 'weave', 12, .9, 78, 4.6, .58, 1, 10, .8, 1.4, '#187f85', '#8ce4cf', 'A'),
  beast('013', '진흙달팽이', 'valley', 'valley.h05', 'snail', 'hide', 14, .9, 98, 1.8, .72, 1.3, 12, 1.15, 1.6, '#846138', '#b4ce70', 'B'),
  beast('003', '갈대망령', 'valley', 'valley.h02', 'reed', 'ambush', 15, .9, 64, 3.9, .52, 1.8, 14, .85, 1.5, '#506928', '#d3c57b', 'C'),
  beast('014', '여울왜가리', 'valley', 'valley.h04', 'wader', 'stab', 18, .9, 85, 3.8, .51, 2.2, 15, .96, 1.45, '#35557b', '#f2b63a', 'A'),
  beast('015', '빗등해파리', 'valley', 'valley.h05', 'bell', 'soak', 17, .9, 70, 2.5, .61, 1.95, 8, 1.22, 2.1, '#289bab', '#b0ffe4', 'C'),
  beast('025', '솔방울꼬리다람쥐', 'forest', 'forest.h01', 'squirrel', 'fan', 13, .9, 72, 4.2, .49, 1.24, 9, .95, 1.6, '#a24721', '#f4bd61', 'A'),
  beast('026', '나이테딱따구리', 'forest', 'forest.h01', 'pecker', 'volley', 18, .9, 78, 2.5, .5, 1.8, 13, 1.32, 1.6, '#543322', '#e24a26', 'C'),
  beast('049', '꽃가루뒤영벌', 'forest', 'forest.h02', 'bee', 'pollen', 11, .9, 58, 3.2, .46, 1.52, 8, .95, 1.7, '#d9971b', '#ffe882', '0'),
  beast('028', '잎날사마귀', 'forest', 'forest.h02', 'mantis', 'twin', 26, .45, 150, 4.1, .66, 1.8, 14, .92, 2.1, '#3c872d', '#c5ed65', 'A'),
  beast('029', '수렁망둑', 'wetland', 'wetland.h01', 'goby', 'hop', 24, .9, 108, 3.9, .63, 1.05, 15, .85, 1.45, '#806343', '#c6bb75', 'A'),
  beast('057', '이끼빗새우', 'wetland', 'wetland.h02', 'shrimp', 'cover', 28, .9, 122, 3.3, .64, 1.22, 14, .98, 1.6, '#546b43', '#e67d55', 'B'),
  beast('031', '서판물나방', 'wetland', 'wetland.h04', 'moth', 'veil', 31, .9, 96, 3.2, .66, 1.83, 12, 1.22, 1.8, '#32576a', '#a5dbbc', 'C'),
  beast('058', '석환멍게', 'wetland', 'wetland.h02', 'siphon', 'jet', 38, .45, 182, 0, .92, 1.75, 12, 1.4, 2.25, '#916951', '#fddc8b', 'C'),
  beast('018', '볕무리정령', 'canyon', 'canyon.h02', 'halo', 'mirage', 32, .9, 116, 3.2, .66, 1.92, 14, 1.15, 1.75, '#d98c26', '#ffe891', 'C'),
  beast('034', '금맥박쥐', 'canyon', 'canyon.h02', 'bat', 'echo', 36, .9, 130, 3.5, .58, 1.82, 17, 1.1, 1.85, '#43303c', '#f3b834', 'A'),
  beast('064', '석굴망치새', 'canyon', 'canyon.h03', 'pecker', 'fall', 34, .9, 138, 2.8, .58, 1.93, 18, 1.28, 1.95, '#65574d', '#f07842', 'C'),
  beast('066', '녹동사마귀', 'canyon', 'canyon.h03', 'mantis', 'parry', 46, .45, 195, 3.2, .72, 1.85, 21, 1.1, 2, '#22615a', '#d59053', 'B'),
  beast('022', '풍차뿔산양', 'wind', 'wind.h02', 'goat', 'bound', 41, .45, 174, 4.2, .78, 1.85, 20, 1.18, 1.95, '#55778d', '#e5cf96', 'B'),
  beast('044', '별먼지박쥐', 'wind', 'wind.h05', 'bat', 'comet', 48, .9, 134, 4, .58, 1.81, 18, 1.14, 1.9, '#39335c', '#9be6ff', 'A'),
  beast('070', '얼음썰매물범', 'frost', 'frost.h04', 'seal', 'skid', 57, .45, 189, 3.6, .74, 1.16, 21, 1.2, 2.05, '#5c8cac', '#b9ebfa', 'A'),
  beast('074', '서리거울나방', 'frost', 'frost.h03', 'moth', 'mirror', 54, .9, 148, 3.9, .74, 1.98, 17, 1.2, 1.9, '#4870ae', '#bfeffe', 'C'),
  beast('045', '재망토나방', 'volcanic', 'volcanic.h01', 'moth', 'ash', 55, .9, 152, 4.1, .73, 1.84, 18, 1.1, 1.85, '#554543', '#f48a47', 'C'),
  beast('087', '탄뿔사슴', 'volcanic', 'volcanic.h01', 'stag', 'ember', 68, .45, 218, 4.35, .85, 2.15, 23, 1.35, 2.1, '#543224', '#ffa24d', 'B'),
  beast('101', '제방의 늪왕', 'valley', 'valley.h01', 'toad', 'breach', null, 0, 690, 3.25, 1.48, 2.9, 26, 1.5, 2.45, '#436353', '#f2c65d', '0'),
];
// 25종 전체는 별도 모드 프리뷰와 규칙 시험에서만 사용한다.
const practiceMode = typeof document === 'undefined' || !!document.querySelector('meta[name="surima-preview"][content="modes"]');
const list = practiceMode ? catalogue : catalogue.filter(b => b.region === 'valley');
export type Species = typeof list[number];
const byKind: Record<string, Species> = Object.fromEntries(list.map(b => [b.key, b]));
const eyes = Object.fromEntries(list.map(b => [b.key, { sight: b.sight, view: b.skill === 'echo' ? 240 : 130, eye: b.height * .7 }]));
const lootKind = { A: 'fox', B: 'horn', C: 'spore', '0': '' };
// 무리의 순서가 바뀌어도 좌표와 원래 재료가 일치하는 자리만 바꾼다.
const swaps: [number, number, number, string][] = [
  [-29,386,0,'002'], [26,408,0,'003'], [26,408,2,'001'],
  [-8,530,0,'013'],
];
function valley(x: number, z: number, original: string[], rain: boolean) {
  const kinds = original.slice();
  for (const [px,pz,slot,id] of swaps) {
    if (x !== px || z !== pz) continue;
    const b = byKind['isle-' + id];
    if (original[slot] === lootKind[b.loot]) kinds[slot] = b.key;
  }
  // 다리 물가의 C 한 자리와 못가의 A 한 자리를 교환한다. 두 무리 합계는 같다.
  if (x === 24 && z === 503 && original[1] === 'spore') kinds[1] = 'isle-014';
  if (x === -8 && z === 530 && original[2] === 'fox') kinds[2] = rain ? 'isle-015' : 'spore';
  return kinds;
}
// 융합은 성질만, 공방은 형태와 촉매의 자리만 본다. 두 조건을 함께 만족시켜도 된다.
const effects = {
  peel: ['방어 해제','4초 동안 방어를 풀어 정면에서도 빈틈을 노릴 수 있다.'],
  root: ['발 묶기','3초 동안 걷기와 돌진 속도를 35%로 낮춘다.'],
  interrupt: ['자세 붕괴','공격을 끊고 1.25초 동안 비틀거리게 한다.'],
  clear: ['흔적 봉쇄','주변 5m의 흔적을 걷고 5초 동안 새 흔적을 막는다.'],
  focus: ['본체 포착','4초 동안 가림과 허상을 걷고 피해 배율을 최소 1.35배로 올린다.'],
  silence: ['물결 차단','6초 동안 주변을 적시지 못하게 하고 발사도 막는다.'],
  narrow: ['한 줄로','5초 동안 부채꼴과 연속 분사를 가운데 한 발로 줄인다.'],
  jam: ['발사 봉쇄','4초 동안 새 탄을 쏘거나 돌을 떨어뜨리지 못한다.'],
  blunt: ['무딘 일격','5초 동안 몸으로 때리는 피해를 절반으로 줄인다.'],
  trip: ['돌진 차단','진행 중인 돌진을 끊고 4초 동안 새 돌진을 막는다.'],
  arc: ['두 번째 칼 봉인','5초 동안 연속 베기에서 두 번째 칼이 나오지 않는다.'],
  lock: ['추적 차단','5초 동안 돌진 준비 중 방향을 바꾸지 못한다.'],
  hush: ['꽃가루 진정','뒤영벌이 공격을 멈춘다. 다시 때리면 깨어난다.'],
  seal: ['파도 봉인','7초 동안 분노 돌진 끝의 충격파를 막는다.'],
  crack: ['서리 균열','5초 안에 흙 성분으로 맞히면 2.5초간 쓰러진다. 파쇄 후 9초간 균열에 저항한다.'],
} as const;
type Effect = keyof typeof effects;
type Plan = { prop: string; form: string; path?: string | null; end?: string | null };
type Form = 'bolt'|'blade'|'whirl'|'erupt';
type Cat = 'stone'|'wood'|'tile'|'tooth'|'horn'|'spore'|'moss'|'char';
function paths(prop: string, first: Effect, form: Form, cat: Cat, second: Effect, slot: 'path'|'end'='path') {
  // 대여 주문 예시. 공방 경로는 성질을 자유롭게 바꿀 수 있다.
  const sample = {blade:'ice', bolt:'dense-water', whirl:'ice-wind', erupt:'earth-wind'};
  const craft: Plan = { prop: sample[form], form, [slot]: cat };
  return [
    { bit: 1, effect: first, spell: {prop, form:'bolt'} as Plan },
    { bit: 2, effect: second, spell: craft },
  ] as const;
}
const counters: Record<string, ReturnType<typeof paths>> = {
  guard:  paths('magnet', 'peel', 'blade', 'horn', 'interrupt'),
  weave:  paths('plant', 'root', 'whirl', 'stone', 'clear'),
  hide:   paths('lava', 'clear', 'erupt', 'stone', 'peel'),
  ambush: paths('light', 'focus', 'bolt', 'tooth', 'trip'),
  stab:   paths('bubble', 'blunt', 'blade', 'moss', 'root', 'end'),
  soak:   paths('lightning-ice', 'silence', 'whirl', 'tile', 'interrupt', 'end'),
  fan:    paths('cloud', 'narrow', 'bolt', 'spore', 'jam', 'end'),
  volley: paths('sound', 'jam', 'blade', 'wood', 'interrupt'),
  pollen: paths('bubble', 'hush', 'whirl', 'wood', 'clear'),
  twin:   paths('magnet', 'arc', 'blade', 'tile', 'blunt', 'end'),
  hop:    paths('lava', 'clear', 'erupt', 'horn', 'interrupt', 'end'),
  cover:  paths('wind-earth', 'peel', 'blade', 'char', 'blunt'),
  veil:   paths('storm', 'focus', 'bolt', 'spore', 'jam', 'end'),
  jet:    paths('ice-water', 'narrow', 'erupt', 'stone', 'jam'),
  mirage: paths('cloud', 'focus', 'whirl', 'tooth', 'jam'),
  echo:   paths('sound', 'lock', 'bolt', 'moss', 'trip', 'end'),
  fall:   paths('magnet', 'jam', 'blade', 'tooth', 'interrupt'),
  parry:  paths('steam', 'peel', 'erupt', 'horn', 'blunt', 'end'),
  bound:  paths('plant', 'trip', 'whirl', 'moss', 'root', 'end'),
  comet:  paths('light', 'lock', 'bolt', 'tooth', 'focus'),
  skid:   paths('lava', 'root', 'erupt', 'wood', 'trip'),
  mirror: paths('steam', 'focus', 'blade', 'tile', 'trip'),
  ash:    paths('wind-ice', 'clear', 'whirl', 'stone', 'focus'),
  ember:  paths('water-ice', 'clear', 'bolt', 'char', 'trip', 'end'),
  breach: paths('ice-lightning', 'crack', 'erupt', 'stone', 'seal'),
};
const has = (prop: string | undefined, element: string) =>
  !!prop && !!(W.PROPS as Record<string, {els:string[]}>)[prop]?.els?.includes(element);
function matches(plan: Plan, route: ReturnType<typeof paths>[number]) {
  const q = route.spell;
  return route.bit === 1 ? plan.prop === q.prop :
    plan.form === q.form && (q.path ? plan.path === q.path : plan.end === q.end);
}

// 두 공략을 이어 맞히면 잠시 빈틈이 생긴다. 관찰종과 별도 파쇄 규칙이 있는 늪왕은 제외한다.
const link = { interval: 3, duration: 3, power: 1.6, mana: 8, cooldown: 6, radius: 8, flank: 1.35, charge: 1.5 } as const;
const canLink = (b: Species) => !!b.level && b.skill !== 'pollen';
function combined(b: Species) {
  const [fusion, craft] = counters[b.skill];
  return { ...craft.spell, prop: fusion.spell.prop };
}

// 분신은 대상 목록에 넣지 않는다. 엄폐·정면 방어는 직접 공격에도 최소 피해가 남는다.
function power(f: { kind: string; x: number; z: number; face: number; act: string; focus?: number; shell?: number; exposed?: number; covered?: boolean; openUntil?: number; flankUntil?: number }, x: number, z: number, prop?: string, now = Infinity) {
  const b = byKind[f.kind];
  const flank = (f.flankUntil || 0) > now ? link.flank : 1;
  if (!b) return flank;
  const a = b.skill, front = Math.cos(Math.atan2(x - f.x, z - f.z) - f.face) > .42;
  // 취약 배율끼리 곱하지 않는다. 비·엄폐 보정은 이 뒤에 별도로 적용된다.
  if ((f.openUntil || 0) > now) return link.power;
  if (f.act === 'stun') return 1.55;
  if (has(prop,'wind') && ['ambush','veil','ash'].includes(a) || has(prop,'water') && ['mirage','mirror','ember'].includes(a)) return 1.4;
  if (flank > 1) return flank;
  if (a === 'hide' && (f.shell || 0) > 0) return .28;
  if (a === 'cover' && !f.covered) return 1.35;
  if (a === 'guard' || a === 'parry' || a === 'cover' || a === 'breach') {
    if (f.act === 'rest' || !front || (f.exposed || 0) > 0) return 1.35;
    return a === 'breach' ? .76 : .32;
  }
  return (f.focus || 0) > 0 ? 1.35 : 1;
}
function center(b: Species) {
  return b.height * (['bee','pecker','bell','bat','halo','reed','moth'].includes(b.rig) ? .63 :
    ['snail','shell','toad','goby','seal','shrimp','newt'].includes(b.rig) ? .34 : .46);
}
const arena = { x:0, z:76, distance:8, radius:19 };
export default { practiceMode, link, canLink, combined, counters, effects, matches, has, arena, center, list, byKind, eyes, lootKind, valley, power };
