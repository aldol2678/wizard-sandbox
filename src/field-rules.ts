/* 필드 사냥 첫 구역의 규칙: 땅의 모양과 끝, 나무와 바위, 길잡이, 부서지는 물건, 사냥감 무리와 우두머리의 판단, 체력·피하기·쓰러짐, 주울 것.
 * 화면(DOM·three.js)도 물리 코어도 모른다. 길이는 m, 시간은 초. 마을이 원점이고 구역은 남쪽(+z)으로 이어진다. 걷는 땅은 어디나 높이 0이다.
 * 바깥에는 `io`의 함수 넷으로만 말을 건다 (모두 없어도 된다):
 *   walk(x, y, z, dx, dz, r, h) → { x, z, floor, bump }  서 있는 조각 사이를 걷는다. 가까이에 깨어 있는 조각이 없으면 null
 *   smash(x, y, z, r, damage, power)                      우두머리의 공격이 조각을 부순다
 *   topple(x, z, dx, dz) → 넘어갔는가                       우두머리가 들이받은 선돌을 넘어뜨린다. 넘어갈 쪽은 0.6초 전에 보인다 (rain-rules.ts)
 *   ram(x, z, dx, dz, r), rain(x, z), mud(x, z)             들이받힌 기둥, 비가 오는가, 진흙에서 남는 빠르기
 *   air(), ice(x, z)                                      오늘의 날씨 (weather-rules.ts), 땅이 언 정도 0~1
 *   drop(kind, cause) → { 재료: 개수 }                      쓰러뜨린 적이 내놓는 재료
 *   rise(f), bow(f) → 온 판인가                            거인의 등장·승리 장면을 처음부터 다 보일지, 짧게 보일지 (bow가 없으면 승리 장면 없이 넘어간다)
 *   hide(ax, ay, az, bx, by, bz) → 가렸는가                 적의 눈과 주인공 사이를 조각이 가리는가
 * 적이 무엇을 보고 듣는지는 enemy-sense.ts가 정하고(field.sense), 여기서는 알아챈 뒤의 움직임을 정한다. 설명은 docs/SENSE_MAP.md
 */
import Rain from './rain-rules.ts';
import WeatherRules, { type Weather } from './weather-rules.ts';
import G, { type Scene, type Lane } from './giant-rules.ts'; // 거인의 예고 표와 장면의 시간표
import MageTowerRules from './mage-tower-rules.ts';
import EvidenceRules from './evidence-rules.ts';
import D from '../dungeon-rules.js';
import I from '../invasion-rules.js';
import B from './bestiary.ts';
import E, { type Eye, type Gait, type Foe, type Mind } from './enemy-sense.ts';

// 바깥에 부탁하는 일 (위의 설명). 모두 없어도 된다
type IO = {
  wetGround?(x: number, z: number): boolean;
  finishPractice?(): void;
  walk?(x: number, y: number, z: number, dx: number, dz: number, r: number, h: number): { x: number; z: number; floor: number; bump: boolean; land?: boolean } | null; // land: 파인 땅을 딛는다
  low?(x: number, z: number): number; // 파인 땅의 높이
  smash?(x: number, y: number, z: number, r: number, damage: number, power: number): void;
  topple?(x: number, z: number, dx: number, dz: number): boolean;
  stone?(x: number, z: number, dx: number, dz: number, far: number): { x: number; z: number } | null;
  wall?(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  drop?(kind: string, cause: string): Record<string, number>;
  hide?(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  rubble?(x: number, z: number): boolean;
  rain?(x: number, z: number): boolean; mud?(x: number, z: number): number; // 비가 내리는가, 무른 땅에서 남는 빠르기 (마르면 1)
  air?(): Weather | null; ice?(x: number, z: number): number; // 오늘의 날씨 (weather-rules.ts), 땅이 언 정도 0~1
  ram?(x: number, z: number, dx: number, dz: number, r: number): boolean; // 뿔멧이 들이받은 기둥
  rise?(f: any): boolean; bow?(f: any): boolean; // 거인의 등장·승리 장면을 온 판으로 보일까
};

// 주인공. gait 아래는 적의 눈과 귀에 쓴다. 넘기지 않으면 가만히 서 있고 화면에 다 보이는 것으로 친다
type Me = { x: number; y: number; z: number; gait?: Gait; eye?: Eye };

const FieldRules = (() => {
  const RAIN = Rain.T.rain;
  const TAU = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
  const S = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function rng(s) { return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const hash = (x, z) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  function noise(x, z) { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b); }

  /* ---------------- 땅 ----------------
     CELL: 나중에 구역을 붙이는 단위. 땅·나무·풀 지도를 모두 이 칸으로 나눠 만든다 */
  const CELL = 40, BOUNDS = { x0: -120, z0: -120, x1: 120, z1: 640 };
  /* 구역: 마을과 첫 들판, 그 남쪽의 골짜기. 이름은 임시다 (알돌이 정한다). from: 이 z부터 그 구역이다
     골짜기는 선돌 터 뒤의 목(PASS)으로 이어지고, 거인을 한 번 이기기 전에는 돌무더기가 목을 막는다 (unlock) */
  const ZONES = [{ id: 'meadow', small: '첫 번째 들판', name: '해 지는 들녘', from: -1e9 }, { id: 'valley', small: '두 번째 들판', name: '비 젖은 골짜기', from: 297 }];
  const zoneOf = (z: number) => ZONES[z >= ZONES[1].from ? 1 : 0];
  // 걸을 수 있는 땅: 원 여러 개를 매끄럽게 이은 모양 [x, z, 반지름]. 첫 원이 마을이다. VALLEY: 목, 윗들, 서쪽 비탈밭, 동쪽 물가, 가운데 여울, 서쪽 숲, 동쪽 둔덕, 아랫들, 못가
  const MEADOW = [[0, 0, 55], [4, 62, 21], [2, 100, 34], [-16, 142, 44], [30, 142, 42], [54, 150, 30], [-32, 166, 28], [10, 188, 40], [8, 226, 19], [8, 264, 30]];
  const VALLEY = [[8, 301, 7], [9, 324, 15], [-2, 358, 34], [-28, 398, 28], [26, 402, 30], [0, 444, 36], [-30, 486, 26], [30, 492, 30], [4, 532, 34], [2, 572, 22]];
  const SHAPE = [...MEADOW, ...VALLEY];
  const PASS = { x: 8, z: 303, rocks: [-4, 0, 4, 8, 12, 16, 20].map((x, i) => [x, 303 + (i % 2 ? 0.7 : -0.4), 2.4, 5 + (i * 7 % 3)]) }; // 목을 막은 돌무더기 [x, z, 반지름, 높이]
  const HAND = [[0, 307, 30, 4.2, 0.1], [15.5, 309.5, 24, 3.4, -0.12], [-8, 303, 20, 3.0, 0.2], [23, 303, 15, 2.6, -0.2]]; // 선돌 터 뒤의 큰 바위 손 [x, z, 높이, 굵기, 기울기]. 가운데 두 손가락 사이가 목이다
  const world = { open: false };
  function unlock(on: boolean) { world.open = !!on; }
  const VILLAGE = { x: 0, z: 0, r: 52 };
  function edge(x, z) { // 끝까지의 거리. 안쪽이 음수
    let d = 1e9;
    for (const [a, b, r] of MEADOW) { const e = Math.hypot(x - a, z - b) - r, h = clamp(0.5 + 0.5 * (e - d) / 9, 0, 1); d = mix(e, d, h) - 9 * h * (1 - h); }
    for (const [a, b, r] of VALLEY) { const e = Math.hypot(x - a, z - b) - r, h = clamp(0.5 + 0.5 * (e - d) / 9, 0, 1); if (h < 1) d = mix(e, d, h) - 9 * h * (1 - h); } // 닿지 않는 원은 셈에 넣지 않는다: 첫 들판의 값이 끝자리까지 전과 같다
    return d + (noise(x * 0.09 + 40, z * 0.09 + 90) - 0.5) * 6;
  }
  // 서쪽은 호수, 나머지는 바위 비탈과 숲이다
  // 골짜기의 남쪽 끝은 못이다
  const lakeAt = (x, z) => z < 560 ? S(-34, -52, x) * S(88, 106, z) * (1 - S(200, 222, z)) : S(586, 600, z) * (1 - S(44, 62, Math.abs(x - 2)));
  const WATER = -0.32;
  const STREAM = [[92, 96], [66, 108], [44, 105], [24, 113], [2, 118], [-18, 113], [-38, 120], [-62, 122]], STREAM_HALF = 2.1;
  // 골짜기를 따라 못으로 흘러드는 내. 개울보다 넓다
  const RIVER = [[86, 338], [62, 350], [42, 366], [24, 384], [10, 406], [2, 428], [-2, 446], [4, 468], [12, 490], [12, 512], [6, 532], [2, 556], [2, 580], [2, 606]], RIVER_HALF = 3.2;
  const PATHS = [[[0, 15], [2, 32], [3, 52], [6, 72], [3, 92], [2, 118], [6, 138], [14, 160], [10, 186], [6, 208], [8, 232], [8, 250]], [[4, 126], [-10, 132], [-24, 142], [-33, 148]], [[8, 142], [26, 146], [42, 143]], [[0, 15], [4, 11], [9, 10]], [[8, 292], [8, 304], [9, 322], [2, 342], [-10, 362], [-22, 384], [-26, 404], [-18, 426], [-8, 442], [6, 452], [20, 470], [28, 490], [26, 510], [23, 528], [19, 546], [15, 562], [13, 576]]];
  function toLine(list, x, z) {
    let best = 1e9;
    for (let i = 0; i + 1 < list.length; i++) { const [ax, az] = list[i], [bx, bz] = list[i + 1], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); }
    return best;
  }
  const pathD = (x, z) => Math.min(...PATHS.map(p => toLine(p, x, z)));
  // 물줄기까지의 거리. 내는 개울의 폭으로 고쳐 잰다 (내의 가장자리가 개울의 가장자리와 같은 값이 된다)
  const streamD = (x, z) => z < 300 ? toLine(STREAM, x, z) : Math.min(toLine(STREAM, x, z), toLine(RIVER, x, z) * STREAM_HALF / RIVER_HALF);
  // 보이는 땅의 높이. 걷는 땅은 0이고 개울 바닥만 조금 파여 있다
  function groundY(x, z) {
    const d = edge(x, z), s = streamD(x, z); let y = 0;
    if (d > 0) {
      const n = noise(x * 0.05 + 7, z * 0.05 + 3), m = noise(x * 0.16, z * 0.16), low = 1 - 0.62 * Math.exp(-((x + 34) ** 2 + (z - 78) ** 2) / 900);
      const hill = (S(0, 5, d) * (3.4 + 3.2 * m) + Math.min(34, Math.max(0, d - 3) * (0.32 + 0.5 * n)) + S(4, 20, d) * (n - 0.4) * 9) * low;
      y = mix(Math.max(0, hill), -2.6 * S(0, 11, d), lakeAt(x, z));
    }
    const k = 1 - S(STREAM_HALF * 0.45, STREAM_HALF * 1.35, s); return k > 0 && y < 3 ? mix(y, -0.55, k) : y;
  }

  /* ---------------- 길잡이와 부서지는 물건 ----------------
     무리(cell)는 물리에 함께 들어가는 단위다. 한 번에 하나만 깨어 있다 (비용은 조각 수의 제곱으로 는다) */
  const MARKS = { ruin: { name: '무너진 망루', x: -38, z: 152 }, tree: { name: '금빛 큰나무', x: 52, z: 142 }, ring: { name: '선돌 터', x: 8, z: 264 }, trial: { name: '기우는 기둥 터', x: -13, z: 189 } };
  const SPOTS = [
    { id: 'camp', x: 13, z: 91, r: 9 }, { id: 'ruin', x: MARKS.ruin.x, z: MARKS.ruin.z, r: 15 },
    { id: 'tree', x: 47, z: 139, r: 16 }, { id: 'ring', x: MARKS.ring.x, z: MARKS.ring.z, r: 27 },
    { id: 'trial', x: MARKS.trial.x, z: MARKS.trial.z, r: 11.5 }, // 비와 무너짐을 시험하는 들판: 여섯째 무리가 기둥 사이에 산다
    /* 골짜기에만 있는 것 셋 (이름은 임시). 축대: 비탈밭을 받친 돌담과 버팀 기둥, 다리: 내를 건너는 통나무 다리, 방앗간: 냇가의 돌집과 물레 */
    { id: 'terrace', x: -37, z: 398, r: 10 }, { id: 'bridge', x: 12, z: 501, r: 6.5 }, { id: 'mill', x: -1, z: 479, r: 6.5 },
  ];
  /* 골짜기의 잦은 비 (구역마다 다른 오늘의 날씨가 들어오기 전의 임시 규칙). first초 뒤 첫 줄기, 그 뒤로 every~every+more초마다 한 줄기.
     무너뜨릴 것이 spot m 안에 있으면 그 위로 지나가고, 없으면 주인공 둘레 4~4+near m에 내린다 */
  const SHOWER = { first: 14, every: 34, more: 22, spot: 36, near: 15 };
  function showerAt(R, x, z) { let best = null, d = SHOWER.spot; for (const s of SPOTS) if (zoneOf(s.z).id === 'valley') { const l = Math.hypot(s.x - x, s.z - z); if (l < d) { d = l; best = s; } } const a = R() * TAU, l = best ? R() * 3 : 4 + R() * SHOWER.near; return { x: (best ? best.x : x) + Math.sin(a) * l, z: (best ? best.z : z) + Math.cos(a) * l, spot: best ? best.id : '' }; }
  const WAKE = 34, REST = 46, MAX_PIECES = 120; // 이만큼 가까우면 깨우고, 이만큼 멀어지면 재운다 (물건 무리의 가장자리에서 잰 거리)
  const TREE = { x: 52, z: 142, r: 3.1 };
  const TOWER = { x: -44.5, z: 146, r: 2.95, h: 17 }; // 무너지지 않고 남은 망루 몸통
  const STONES = [0.35, 1.2, 2.05, 3.0, 4.2, 5.15].map((a, i) => ({ x: MARKS.ring.x + Math.sin(a) * 18.5, z: MARKS.ring.z + Math.cos(a) * 18.5, ry: a, tall: 4 + (i % 2) }));
  function pieces(id) {
    const out = [], R = rng(id.charCodeAt(0) * 977 + id.length), add = (kind, x, y, z, half, o) => out.push({ kind, x, y, z, half, mass: 1, tough: 60, ry: 0, tag: 0, floor: 0, ...o });
    const at = SPOTS.find(s => s.id === id), crate = (x, z, s, y?) => add('crate', x, (y || 0) + s, z, [s, s, s], { mass: 0.6, tough: 12, ry: R() * 0.5, floor: y ? 1 : 0 });
    const gem = (x, z) => add('gem', x, 0.55, z, [0.32, 0.55, 0.32], { mass: 0.4, tough: 6, ry: R() * 3 });
    if (id === 'camp') { // 버려진 짐마차: 처음 만나는 부서지는 물건
      crate(at.x - 1, at.z, 0.5); crate(at.x + 0.2, at.z + 0.3, 0.45); crate(at.x - 0.5, at.z + 0.15, 0.4, 1.0); crate(at.x + 2.6, at.z - 1.4, 0.48); crate(at.x - 3.2, at.z + 1.6, 0.42); gem(at.x + 1.6, at.z + 1.7);
      for (let i = 0; i < 6; i++) add('log', at.x + 4 + (i < 3 ? i : i < 5 ? i - 2.5 : 1) * 0.62, 0.3 + (i < 3 ? 0 : i < 5 ? 0.54 : 1.08), at.z + 2, [0.29, 0.29, 1.3], { mass: 1.2, tough: 40, floor: i < 3 ? 0 : i < 5 ? 1 : 2 });
    } else if (id === 'ruin') { // 두 벽만 남은 망루와 무너진 기둥 셋
      const rows = 11, h = 0.42, w = 0.62;
      for (let r = 0; r < rows; r++) for (const side of [0, 1]) for (let c = 0; c < 6; c++) {
        const fall = side ? rows - c * 1.75 : rows - c * 1.25; if (r >= fall || side && c === 0 || !side && r > 1 && r < 5 && c === 3 || side && r > 5 && r < 8 && c === 2) continue;
        const u = (c + (r % 2 ? 0.5 : 0)) * w * 2; if (side) add('brick', at.x, h + r * h * 2, at.z + u, [0.46, h - 0.004, w - 0.006], { tough: 55, mass: 1.3, floor: r }); else add('brick', at.x + u, h + r * h * 2, at.z, [w - 0.006, h - 0.004, 0.46], { tough: 55, mass: 1.3, floor: r });
      }
      [[-5, 6, 5], [-1.5, 9.5, 6], [8, 7, 4]].forEach(([x, z, n], k) => { for (let i = 0; i < n; i++) add('drum', at.x + x, 0.6 + i * 1.2, at.z + z, [0.62, 0.596, 0.62], { tag: 1 + k, floor: i, mass: 1.4, tough: i < 2 ? 34 : 90 }); });
      crate(at.x + 2.4, at.z + 1.8, 0.45); crate(at.x + 3.4, at.z + 2.4, 0.4); gem(at.x + 1.6, at.z + 3.4); gem(at.x - 3.6, at.z - 2.6);
    } else if (id === 'tree') { // 큰나무 둘레의 그루터기 제단과 통나무
      for (let i = 0; i < 6; i++) add('log', at.x - 3 + (i < 3 ? i : i < 5 ? i - 2.5 : 1) * 0.62, 0.3 + (i < 3 ? 0 : i < 5 ? 0.54 : 1.08), at.z + 9, [0.29, 0.29, 1.5], { mass: 1.2, tough: 40, floor: i < 3 ? 0 : i < 5 ? 1 : 2 });
      gem(at.x + 1, at.z - 2.5); gem(at.x + 10, at.z + 14); gem(at.x + 12.5, at.z - 1); crate(at.x - 4.5, at.z + 3, 0.48); crate(at.x - 5.2, at.z + 4.1, 0.42); crate(at.x - 4.6, at.z + 3.1, 0.38, 0.96);
    } else if (id === 'ring') { // 우두머리가 들이받으면 넘어가는 선돌 여섯
      STONES.forEach((s, k) => { for (let i = 0; i < s.tall; i++) add('slab', s.x, 0.7 + i * 1.4, s.z, [0.98 - i * 0.07, 0.697, 0.6 - i * 0.03], { tag: 1 + k, floor: i, ry: s.ry, mass: 2, tough: i < 2 ? 60 : 110 }); });
      for (const a of [0.8, 2.5, 3.7, 5.7]) gem(at.x + Math.sin(a) * 21.5, at.z + Math.cos(a) * 21.5);
    } else if (id === 'trial') { // 무너진 회랑의 기둥 여덟. 한 줄 넷은 서로 닿는 사이라 이어서 넘어간다
      [[-8.4, 6.4, 5], [-4.2, 6.9, 5], [0, 7, 4], [4.2, 6.6, 5], [-9.2, -1.2, 4], [-5.4, -7.2, 5], [1.6, -5.6, 4], [7.4, 0.6, 5]].forEach(([x, z, n], k) => { for (let i = 0; i < n; i++) add('drum', at.x + x, 0.6 + i * 1.2, at.z + z, [0.62, 0.596, 0.62], { tag: 1 + k, floor: i, mass: 1.4, tough: i < 2 ? 34 : 90 }); });
      gem(at.x + 7.6, at.z + 6.2); gem(at.x - 9.6, at.z + 2.6); crate(at.x + 5.6, at.z - 6.8, 0.45);
    }
    else if (id === 'terrace') { // 돌 축대: 비탈을 받친 돌담 한 줄과 그 앞의 버팀 기둥 다섯. 기둥은 서로 닿는 사이라 이어서 넘어간다
      const h = 0.42, w = 0.62; for (let r = 0; r < 5; r++) for (let c = 0; c < 11; c++) { if (r === 4 && (c < 2 || c > 8) || r > 2 && c === 5) continue; add('brick', at.x - 3.4, h + r * h * 2, at.z - 6.8 + (c + (r % 2 ? 0.5 : 0)) * w * 2, [0.46, h - 0.004, w - 0.006], { tough: 55, mass: 1.3, floor: r }); }
      for (let k = 0; k < 5; k++) for (let i = 0; i < 5; i++) add('drum', at.x - 0.6 + (k % 2) * 0.5, 0.6 + i * 1.2, at.z - 8 + k * 4.1, [0.62, 0.596, 0.62], { tag: 1 + k, floor: i, mass: 1.4, tough: i < 2 ? 34 : 90 });
      gem(at.x + 3.2, at.z - 5); gem(at.x + 4, at.z + 6.4); crate(at.x + 2.2, at.z + 1, 0.45);
    } else if (id === 'bridge') { // 나무다리: 내를 가로지른 통나무 열 개와 네 귀의 말뚝
      for (let r = 0; r < 5; r++) for (const s of [-1, 1]) add('log', at.x + s * 1.72, 0.29, at.z - 1.3 + r * 0.65, [0.29, 0.29, 1.7], { mass: 1.2, tough: 40, ry: Math.PI / 2 });
      [[-3.9, -2.1], [3.9, -2.1], [-3.9, 2.1], [3.9, 2.1]].forEach(([x, z], k) => { for (let i = 0; i < 3; i++) add('drum', at.x + x, 0.5 + i, at.z + z, [0.4, 0.496, 0.4], { tag: 1 + k, floor: i, mass: 1, tough: i < 1 ? 30 : 70 }); });
      crate(at.x + 5.2, at.z + 0.6, 0.42); gem(at.x - 5.2, at.z - 0.4);
    } else if (id === 'mill') { // 물레방앗간: 두 벽이 남은 돌집, 네 귀 기둥, 냇가 쪽에 쌓인 물레 통나무
      const h = 0.42, w = 0.62; for (let r = 0; r < 7; r++) for (const side of [0, 1]) for (let c = 0; c < 4; c++) { if (r > 4 - side && c === 3 - side * 3 || !side && r > 0 && r < 4 && c === 1) continue; const u = -1.9 + (c + (r % 2 ? 0.5 : 0)) * w * 2; if (side) add('brick', at.x - 2.6, h + r * h * 2, at.z + u, [0.46, h - 0.004, w - 0.006], { tough: 55, mass: 1.3, floor: r }); else add('brick', at.x + u, h + r * h * 2, at.z - 2.6, [w - 0.006, h - 0.004, 0.46], { tough: 55, mass: 1.3, floor: r }); }
      [[-2.7, -2.7], [2.9, -2.7], [-2.7, 2.9], [2.9, 2.9]].forEach(([x, z], k) => { for (let i = 0; i < 5; i++) add('drum', at.x + x, 0.6 + i * 1.2, at.z + z, [0.62, 0.596, 0.62], { tag: 1 + k, floor: i, mass: 1.4, tough: i < 2 ? 34 : 90 }); });
      for (let i = 0; i < 6; i++) add('log', at.x + 4.6 + (i < 3 ? i : i < 5 ? i - 2.5 : 1) * 0.62, 0.3 + (i < 3 ? 0 : i < 5 ? 0.54 : 1.08), at.z + 0.4, [0.29, 0.29, 1.4], { mass: 1.2, tough: 40, floor: i < 3 ? 0 : i < 5 ? 1 : 2 });
      crate(at.x + 0.4, at.z + 0.6, 0.48); crate(at.x + 1.3, at.z - 0.5, 0.42); gem(at.x - 0.8, at.z - 1); gem(at.x + 1.2, at.z + 4.4);
    }
    return out;
  }

  /* ---------------- 나무·바위 (늘 같은 자리) ---------------- */
  const PACKS = [ // 두세 마리씩 흩어져 있다
    { x: 19, z: 106, kinds: ['fox', 'fox'] }, { x: -24, z: 104, kinds: ['horn', 'horn'] }, { x: 38, z: 122, kinds: ['spore', 'spore'] },
    { x: -34, z: 142, kinds: ['fox', 'fox', 'fox'] }, { x: 22, z: 164, kinds: ['horn', 'horn'] }, { x: 60, z: 158, kinds: ['spore', 'spore', 'fox'] }, { x: -12, z: 186, kinds: ['horn', 'fox', 'spore'] },
    { x: MARKS.ring.x, z: MARKS.ring.z + 4, kinds: ['giant'], boss: true },
    /* 골짜기의 기본 편성. 실험일지를 마치고 마을에서 expand로 교체한다 */
    { x: -29, z: 386, kinds: ['horn', 'horn', 'fox'] }, { x: 26, z: 408, kinds: ['spore', 'spore', 'fox'] }, { x: -14, z: 462, kinds: ['fox', 'fox', 'fox'] }, { x: 24, z: 503, kinds: ['horn', 'spore', 'spore'] }, { x: -8, z: 530, kinds: ['horn', 'horn', 'fox'] },
  ];
  const VALLEY_GROVES = [[-16, 368, 9], [34, 428, 9], [-30, 456, 8], [-20, 516, 8], [24, 552, 8], [16, 340, 6]];
  const GROVES = [[-6, 160, 11], [38, 172, 10], [20, 128, 7], [-40, 118, 8], [32, 98, 8], [-24, 84, 8], [-24, 198, 9], [34, 200, 9], [66, 138, 7]];
  /* 숨을 곳: 무리마다 큰 바위 둘과 풀숲. 바위 [x, z, 크기]는 높이가 1.8 m를 넘어 거인 말고는 넘겨다보지 못한다 (높이 = 0.9 × 크기, 반지름 = 0.82 × 크기).
     무리의 가운데에서 12~15 m라 걷는 소리(4 m)도 뛰는 소리(8 m)도 닿지 않는다. 풀숲 [x, z, 반지름]은 바위 곁, 무리에서 12~14 m에 있다. 그 안에서는 적이 반만큼 가까워야 본다.
     적은 제자리에서 4.5 m까지 돌아다닌다. 더 가까이 두면 앉아 있다가 들킨다 (8.5 m에서는 20초 안에 열에 일고여덟) */
  const HIDES = [
    [10.2, 97.1, 2.2], [30.8, 102.4, 2], [-14.5, 95.8, 2.3], [-18.5, 118.2, 2], [34.8, 134.1, 2.2], [25.8, 119.4, 2.4], [-23.5, 135.3, 2.3], [-22.5, 146.8, 2.1],
    [29.3, 153.8, 2.3], [26.1, 175.8, 2.2], [49.3, 151.5, 2.4], [61.5, 145.6, 2.1], [0, 182.7, 2.3], [-5.5, 175.4, 2.1],
    /* 골짜기 */ [-18.2, 394, 2.3], [-41.1, 380, 2.1], [36.3, 416.7, 2.1], [18.2, 419, 2.3], [-27.4, 463.8, 2.1], [-17, 448.8, 2.3], [36.9, 507, 2.2], [35, 495.2, 2.2], [-21.4, 528, 2.1], [-7.2, 516.5, 2.3],
  ];
  const GRASS = [
    [8.3, 100.6, 3.2], [29.4, 100, 3.2], [-13.2, 98.9, 3.2], [38.5, 134.5, 3.2], [24.5, 122.4, 3.4], [-25.6, 132.7, 3], [-24.2, 152, 3],
    [31.3, 156.4, 3.2], [22.7, 176, 3.2], [47, 154.3, 3.4], [65.1, 146.6, 3.2], [-0.2, 179.4, 3.2], [-8.1, 174.1, 3.2],
    /* 골짜기 */ [-17.2, 390.8, 3.2], [37.5, 413.6, 3.2], [-25.9, 466.8, 3.2], [38, 504.4, 3.2], [-20.7, 531.3, 3.2],
  ];
  // 풀숲의 가장자리는 들쭉날쭉하다. 규칙과 그림이 같은 셈을 쓴다. 안쪽이 양수(m)
  function grassIn(x, z) { let d = -9; for (const [a, b, r] of GRASS) { const l = Math.hypot(x - a, z - b); if (l < r + 1) d = Math.max(d, r * (0.86 + 0.28 * noise(x * 0.7 + 11, z * 0.7 + 5)) - l); } return d; }
  let made = null;
  function scenery() {
    if (made) return made;
    const R = rng(3131), trees = [], rocks = [], grid = new Map(), key = (x, z) => Math.floor(x / 4) + ',' + Math.floor(z / 4);
    const free = (x, z, gap) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of grid.get(key(x + a * 4, z + b * 4)) || []) if (Math.hypot(o.x - x, o.z - z) < gap) return false; return true; };
    const put = (list, o) => { list.push(o); const k = key(o.x, o.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); };
    // 처음 보는 자리에서 길잡이 셋이 가리지 않게 비워 둔다
    const eye = [2, 34], seen = (x, z) => Object.values(MARKS).some(m => toLine([eye, [m.x, m.z]], x, z) < 5.5 + Math.hypot(x - eye[0], z - eye[1]) * 0.028);
    const clear = (x, z) => pathD(x, z) < 4.2 || streamD(x, z) < 4 || SPOTS.some(s => Math.hypot(x - s.x, z - s.z) < s.r) || PACKS.some(p => Math.hypot(x - p.x, z - p.z) < 6) || Math.hypot(x - TREE.x, z - TREE.z) < 15 || Math.hypot(x, z) < 38;
    for (let i = 0; i < 9000; i++) {
      const x = mix(-112, 112, R()), z = mix(-100, 314, R()), pick = R(), kind = R(), size = R(), d = edge(x, z), wood = GROVES.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);
      if (d > 46 || lakeAt(x, z) > 0.12 && d > -1 || clear(x, z) || d < 8 && seen(x, z)) continue;
      const want = d > 3 ? 0.5 * (1 - S(26, 46, d) * 0.6) : d > -1.5 ? 0 : wood ? 0.9 : d > -9 ? 0.2 : 0.012;
      if (pick > want || !free(x, z, d > 3 ? 4 : 3.3)) continue;
      const south = z > 90, k = kind < (d > 3 ? 0.62 : south ? 0.25 : 0.5) ? 'pine' : kind < 0.88 ? 'oak' : 'birch';
      put(trees, { x, z, y: d > 0 ? groundY(x, z) - 0.25 : 0, kind: k, s: 0.8 + size * 0.55, ry: kind * 40, solid: d < 3 });
    }
    for (let i = 0; i < 1400; i++) {
      const x = mix(-100, 100, R()), z = mix(-80, 304, R()), pick = R(), size = R(), d = edge(x, z), near = d > -5;
      if (d > 7 || clear(x, z) || pick > (near ? 0.42 : 0.02) || !free(x, z, 2.6)) continue;
      const s = near ? 0.6 + size * 1.5 : 0.35 + size * 0.8; put(rocks, { x, z, y: d > 0 ? groundY(x, z) - 0.2 : 0, s, ry: pick * 60, solid: d < 2 && s > 0.6 });
    }
    HIDES.forEach(([x, z, s], i) => rocks.push({ x, z, y: 0, s, ry: i * 2.4, solid: true }));
    /* 골짜기: 첫 들판의 난수를 건드리지 않게 씨앗을 따로 쓴다. 소나무가 많고, 물가와 들 안에도 바위가 흩어져 있다 */
    const V = rng(5151), hand = (x, z) => HAND.some(h => Math.hypot(x - h[0], z - h[1]) < h[3] + 3) || Math.abs(z - PASS.z) < 5 && Math.abs(x - PASS.x) < 16;
    for (let i = 0; i < 7200; i++) {
      const x = mix(-112, 112, V()), z = mix(314, 634, V()), pick = V(), kind = V(), size = V(), d = edge(x, z), wood = VALLEY_GROVES.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);
      if (d > 46 || lakeAt(x, z) > 0.12 && d > -1 || clear(x, z) || hand(x, z)) continue;
      const want = d > 3 ? 0.55 * (1 - S(26, 46, d) * 0.6) : d > -1.5 ? 0 : wood ? 0.9 : d > -9 ? 0.24 : 0.02;
      if (pick > want || !free(x, z, d > 3 ? 4 : 3.3)) continue;
      put(trees, { x, z, y: d > 0 ? groundY(x, z) - 0.25 : 0, kind: kind < (d > 3 ? 0.72 : 0.5) ? 'pine' : kind < 0.84 ? 'oak' : 'birch', s: 0.85 + size * 0.6, ry: kind * 40, solid: d < 3 });
    }
    for (let i = 0; i < 1500; i++) {
      const x = mix(-100, 100, V()), z = mix(304, 628, V()), pick = V(), size = V(), d = edge(x, z), near = d > -5, wet = streamD(x, z) < 9;
      if (d > 7 || clear(x, z) || hand(x, z) || pick > (near ? 0.46 : wet ? 0.16 : 0.035) || !free(x, z, 2.6)) continue;
      const s = near ? 0.6 + size * 1.6 : 0.35 + size * 0.9; put(rocks, { x, z, y: d > 0 ? groundY(x, z) - 0.2 : 0, s, ry: pick * 60, solid: d < 2 && s > 0.6 });
    }
    return made = { trees, rocks };
  }
  /* 부딪히는 둥근 것: 나무줄기, 바위, 큰나무, 마을 문기둥 [x, z, 반지름, 높이] */
  const GATE = { x: 3, z: 47, half: 3.2 };
  let solid = null;
  function solids() {
    if (solid) return solid;
    const { trees, rocks } = scenery(), list = [[TREE.x, TREE.z, TREE.r, 14], [TOWER.x, TOWER.z, TOWER.r, TOWER.h], [GATE.x - GATE.half, GATE.z, 0.45, 5], [GATE.x + GATE.half, GATE.z, 0.45, 5], [STALL.x, STALL.z, 1.5, 2.6], ...MageTowerRules.posts(), ...HAND.map(h => [h[0], h[1], h[3] * 0.8, h[2]]), ...EvidenceRules.solids()]; // 마탑 층계 문의 기둥, 바위 손, 실험일지의 기록판과 물때 돌
    for (const t of trees) if (t.solid && !MageTowerRules.hides(t.x, t.z)) list.push([t.x, t.z, 0.36 * t.s, 6 * t.s]); for (const r of rocks) if (r.solid) list.push([r.x, r.z, 0.82 * r.s, 0.9 * r.s]);
    const grid = new Map(); for (const c of list) for (let a = Math.floor((c[0] - c[2] - 1.6) / 8); a <= Math.floor((c[0] + c[2] + 1.6) / 8); a++) for (let b = Math.floor((c[1] - c[2] - 1.6) / 8); b <= Math.floor((c[1] + c[2] + 1.6) / 8); b++) { const k = a * 4096 + b; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); }
    // 목의 돌무더기는 길이 열리면 없다. 적의 눈을 가리는 것(list)에는 넣지 않는다
    return solid = { list, near: (x, z) => { const l = grid.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) || []; return !world.open && Math.abs(z - PASS.z) < 9 && Math.abs(x - PASS.x) < 22 ? l.concat(PASS.rocks) : l; } };
  }
  const STALL = { x: 10.5, z: 11.5, r: 4.2 }; // 마을 공방
  // 몸을 나무·바위 밖으로, 구역 안으로 밀어 넣는다
  function slide(x, z, r, feet?) {
    let bump = null;
    for (let n = 0; n < 3; n++) {
      let moved = false;
      for (const c of solids().near(x, z)) { const dx = x - c[0], dz = z - c[1], l = Math.hypot(dx, dz), m = c[2] + r; if (l >= m || (feet || 0) > c[3]) continue; const k = l > 1e-4 ? m / l : 0; x = k ? c[0] + dx * k : c[0] + m; z = k ? c[1] + dz * k : c[1]; bump = 'solid'; moved = true; }
      const d = edge(x, z) + r; if (d > 0) { const e = 0.25, gx = edge(x + e, z) - edge(x - e, z), gz = edge(x, z + e) - edge(x, z - e), l = Math.hypot(gx, gz) || 1; x -= gx / l * (d + 0.01); z -= gz / l * (d + 0.01); bump = bump || 'edge'; moved = true; }
      if (!moved) break;
    }
    return { x, z, bump };
  }
  // 카메라가 a에서 b까지 물러날 수 있는 만큼 (0~1). 가는 줄기(반지름 thin 미만)는 막지 않고 비쳐 보인다
  function sight(ax, ay, az, bx, by, bz, r, thin?) {
    const l = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(1, Math.ceil(l / 0.3)), shut = (t) => { const x = mix(ax, bx, t), y = mix(ay, by, t), z = mix(az, bz, t); for (const c of solids().near(x, z)) if (c[2] >= (thin || 0) && y < c[3] && Math.hypot(x - c[0], z - c[1]) < c[2] + r) return true; return edge(x, z) > 0 && y - r < groundY(x, z); };
    for (let i = 1; i <= n; i++) if (shut(i / n)) { let a = (i - 1) / n, b = i / n; for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (shut(m)) b = m; else a = m; } return a; }
    return 1;
  }
  /* 블링크로 닿을 곳. at: { x, y 발, z, ground }, (ux, uz): 길이 1인 방향
     벽은 뚫지 않는다: 몸에서 낮은 잔해보다 높은 부분이 지나갈 수 있는 데까지만 간다. 그 안에서 설 수 있는 가장 먼 자리를 back씩 당겨 가며 찾는다.
     가는 나무처럼 살짝 비키면 멀리 가는 것에 막히면 방향을 조금 튼다. probe: 조각에게 묻는 함수 { pass(x, y, z, dx, dz, step) → 지나가는가, stand(x, y, z, step) → 발 높이 또는 null } */
  function blinkTo(at, ux, uz, probe) {
    const lift = at.ground ? BLINK.low : Math.max(BODY.step, BLINK.low - at.y), n = 40, h = BLINK.dist / n, r = BODY.r - 0.03, lo = at.y + lift;
    const open = (x, z) => { if (edge(x, z) + BODY.r > 0) return false; for (const c of solids().near(x, z)) if (c[3] > lo && Math.hypot(x - c[0], z - c[1]) < c[2] + r) return false; return true; };
    const reach = (dx, dz) => {
      let i = 0; for (; i < n; i++) { const x = at.x + dx * h * i, z = at.z + dz * h * i; if (!open(x + dx * h, z + dz * h) || probe && !probe.pass(x, at.y, z, dx * h, dz * h, lift)) break; }
      for (let d = Math.floor(i * h / BLINK.back + 1e-6) * BLINK.back; d > 0; d -= BLINK.back) { const x = at.x + dx * d, z = at.z + dz * d; if (slide(x, z, BODY.r, at.y).bump) continue; const y = probe ? probe.stand(x, at.y, z, lift) : at.y; if (y !== null) return { x, y, z, d }; }
      return { x: at.x, y: at.y, z: at.z, d: 0 };
    };
    let best = reach(ux, uz); if (best.d < BLINK.dist - 1) for (const a of [0.16, -0.16, 0.32, -0.32, 0.46, -0.46]) { const s = Math.sin(a), c = Math.cos(a), o = reach(ux * c - uz * s, ux * s + uz * c); if (o.d > best.d + 1.4) best = o; }
    return best;
  }
  // 날아가는 것이 a→b에서 처음 닿는 나무·바위·비탈: 0~1 또는 -1
  function trace(ax, ay, az, bx, by, bz, r) {
    const l = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(1, Math.ceil(l / 0.3));
    for (let i = 0; i <= n; i++) { const t = i / n, x = mix(ax, bx, t), y = mix(ay, by, t), z = mix(az, bz, t); for (const c of solids().near(x, z)) if (y < c[3] && Math.hypot(x - c[0], z - c[1]) < c[2] + r) return t; if (y < 34 && edge(x, z) > 0 && y - r < groundY(x, z)) return t; }
    return -1;
  }

  /* ---------------- 플레이어 ---------------- */
  const { BODY } = D;
  /* 피하기는 단추 하나다. 마력이 되면 블링크, 모자라면 짧은 회피가 나간다
     safe: 맞지 않는 시간, rest: 다시 쓰기까지, back: 막히면 이만큼씩 앞으로 당긴다, low: 이보다 낮은 잔해는 넘어간다 */
  const BLINK = { dist: 6, safe: 0.25, rest: 2.5, mana: 12, back: 0.5, low: 0.9 }, STEP = { dist: 2, time: 0.2, safe: 0.15, rest: 1.2 };
  const SLOW = { within: 0.2, time: 0.4, rate: 0.4, rest: 5, charge: 2 }; // 딱 맞춘 회피: 공격이 닿기 within초 안에 쓰면 time초 동안 세계가 rate배로 흐르고, 마법은 charge배로 빨리 모인다. rest초에 한 번. 그때 닿으려던 공격은 모두 빗나간다(swing.missed)
  const HERO = { hp: 100, hurtRest: 0.35, calm: 5, heal: 2.5, home: 30, down: 2.2 }; // calm: 싸움이 끝나고 체력이 차기 시작할 때까지, heal·home: 들판·마을에서 초당 회복
  const START = { x: 1.2, z: 33, yaw: Math.PI, pitch: 0.045 };
  const MANA = { fight: 4, calm: 6, home: 40, kill: 6, gem: 30 };

  /* ---------------- 사냥감 ----------------
     sight: 알아채는 거리, notice: 알아채고 덤비기까지, leash: 자기 자리에서 이만큼 벗어나면 돌아간다 */
  const LEASH = 36, LOSE = 44, ATTACKERS = 2, FIRST_GAP = .7; // 사냥감에 leash가 따로 있으면 그것을 쓴다
  const KINDS = {
    ...B.byKind,
    fox: { name: '덤불여우', hp: 45, speed: 5.4, radius: 0.42, height: 1, reach: 1.25, windup: 0.55, rest: 1, damage: 9, gauge: 0.12, sight: 15, notice: 0.75, leash: 28, leap: 6.2, air: 0.5 },
    horn: { name: '뿔멧', hp: 130, speed: 3.6, radius: 0.72, height: 1.45, reach: 1.15, windup: 1, rest: 1.3, damage: 18, gauge: 0.2, sight: 14, notice: 0.95, from: 11, dash: 14, run: 1.15, stun: 1.9, firm: 0.5 },
    spore: { name: '떠돌이 홀씨', hp: 38, speed: 3.2, radius: 0.55, height: 1.9, reach: 0, windup: 0.9, rest: 2, damage: 11, gauge: 0.12, sight: 18, notice: 0.8, near: 7, far: 12.5, shot: 9.5 },
    giant: { name: '이끼거인', hp: 950, speed: 2.7, radius: 1.7, height: 5.2, reach: 0, windup: G.MOVES.slam.wind[0], rest: 1.3, damage: 26, gauge: 0.5, sight: 23, notice: 2.4, firm: 0, slam: G.MOVES.slam.r, dash: G.MOVES.charge.speed, run: G.MOVES.charge.run, stun: 4.4, boulder: G.MOVES.throw.r }, // 예고의 시간과 범위는 giant-rules.ts의 표에서 온다
  };
  Object.assign(I.KINDS, KINDS);
  const WEAK = 1.6; // 어질어질한 우두머리가 받는 피해 배율
  // 원소마다의 반응: 불은 타고, 물은 느려지고, 바람은 떠밀리고, 흙은 비틀거리고, 증기는 앞을 못 본다
  const REACT = { fire: { burn: 2.4 }, water: { wet: 3 }, wind: { daze: 0.25 }, earth: { daze: 0.7 }, steam: { blind: 1.8 }, storm: { burn: 1.4, daze: 0.25 }, lava: { burn: 3.6 },
    /* 새 속성(F4): 번개는 멈칫, 식물은 발이 묶여 비틀, 구름은 적시고 가리고, 빛은 눈부시고, 거품은 적시고, 소리는 공격 준비를 끊고(0.5초 넘는 비틀거림), 자력은 끌려와 멈칫 */
    lightning: { daze: 0.4 }, plant: { daze: 0.5 }, cloud: { wet: 3, blind: 1.2 }, light: { blind: 1.5 }, bubble: { wet: 2 }, sound: { daze: 0.9 }, magnet: { daze: 0.3 },
    'dense-fire': { burn: 3.4 }, 'dense-water': { wet: 4 }, 'dense-wind': { daze: 0.35 }, 'dense-earth': { daze: 0.9 }, 'dense-lightning': { daze: 0.6 }, 'wind-earth': { daze: 0.7 }, 'earth-wind': { daze: 0.7 },
    /* 얼음(F5): 맞으면 느려지고(chill), 느려진 채 다시 맞거나 젖어 있으면 언다 */
    ice: { chill: 3 }, 'dense-ice': { chill: 4 }, 'water-ice': { wet: 2, chill: 3 }, 'ice-water': { wet: 2, chill: 3 }, 'wind-ice': { chill: 3, daze: 0.25 }, 'ice-wind': { chill: 3, daze: 0.25 }, 'lightning-ice': { chill: 3, daze: 0.4 }, 'ice-lightning': { chill: 3, daze: 0.4 } } as Record<string, { burn?: number, wet?: number, daze?: number, blind?: number, chill?: number }>;
  const NIP = 0.5; // 얼음에 처음 맞고 이만큼(초) 지나야 다시 맞았을 때 언다. 회오리처럼 잇달아 맞는 것이 단번에 얼리지 않게 한다
  const BURN = 5, WET = 0.55;

  function createField() {
    const field = {
      hp: HERO.hp, phase: 'play', down: 0, time: 0, calm: 9, inVillage: true, falls: 0,
      dash: 0, dashX: 0, dashZ: 0, safe: 0, dodgeRest: 0, dodgeFull: 1, slow: 0, slowRest: 0, hurtRest: 0, killer: null,
      expanded: false, practice: null, quickUntil: 0, trails: [], drag: 1, expand, encounter, clearPractice,
      shots: [], drops: [], events: [], boss: null, rested: null /* 이긴 뒤 앉아 쉬는 거인 */, scene: null as Scene | null, packs: PACKS.map((p, i) => ({ ...p, single: '', i, foes: [], gone: 0 })), sense: null as unknown as ReturnType<typeof E.createSense>, hidden: false, stats: { hits: 0, blinks: 0, steps: 0, perfect: 0, boss: 0 },
      fill, step, tick, mind, move, knocked, hurt, dodge, threat, pushOf, struck, react, sweep, killed, dazed, trapped, washed, manaRate, take, noiseAt, skip, leave: () => { if (field.scene) leaveScene(); }, aside, course, io: {} as IO,
    };
    let me: Me = { x: START.x, y: 0, z: START.z }, run = null, lastDrop = 0;
    const say = (type, more?) => field.events.push({ type, ...more });
    // 적의 눈을 가리는 것: 나무와 바위, 구역 끝의 비탈, 깨어 있는 조각(io.hide)
    const hill = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2); for (let i = 1; i < n; i++) { const t = i / n, x = mix(ax, bx, t), z = mix(az, bz, t); if (edge(x, z) > 0 && groundY(x, z) > mix(ay, by, t)) return true; } return false; };
    const sense = E.createSense({ seed: 1, rules: { kinds: B.eyes }, cover: E.createCover({ rounds: solids().list }), wall: (...a) => hill(...a) || !!field.io.hide && field.io.hide(...a) });
    field.sense = sense;
    const turn = (f, act) => {
      f.act = act; f.t = 0;
      if (act === 'back' || act === 'idle') {
        f.mark = f.openUntil = f.flankUntil = 0;
        f.startedAttack = false;
      }
    };
    const awake = (f) => f.act !== 'idle' && f.act !== 'back';
    const R = Math.random, W = WeatherRules.T, sky = () => field.io.air ? field.io.air() : null, iced = (f) => field.io.ice && f.kind !== 'spore' ? field.io.ice(f.x, f.z) : 0;

    // 빈 무리를 채운다. 마을에 있을 때와 쓰러졌다 일어날 때 부른다
    // 살아 있는 무리를 늘리지 않는다. M0를 마친 뒤 마을에서 한 번만 새 편성으로 교체한다.
    function populate(p, r, trial = false) {
      p.gone = 0;
      // 한 번에 나온 무리끼리만 공유한다. 이미 날아간 탄도 발사 당시의 무리를 기억한다.
      const rhythm = p.kinds.length > 1 ? { next: 0, hit: -Infinity, by: -1 } : null;
      p.kinds.forEach((kind, k) => {
        const a = k * TAU / p.kinds.length + p.i, l = p.boss || p.single ? 0 : 2 + k * .4;
        const s = slide(p.x + Math.sin(a) * l, p.z + Math.cos(a) * l, KINDS[kind].radius), f = r.place(kind, s.x, s.z);
        Object.assign(f, { act: 'idle', pack: p.i, hx: s.x, hz: s.z, face: p.boss || p.single ? Math.PI : a * 2.3,
          wander: p.single ? 999 : 1 + k * 1.7, tx: s.x, tz: s.z, burn: 0, wet: 0, blind: 0, daze: 0,
          mark: 0, markUntil: 0, linkReady: 0, openUntil: 0, flankUntil: 0, rhythm, startedAttack: false,
          covered: kind === 'isle-057' && trial, max: KINDS[kind].hp, side: k % 2 ? 1 : -1, n: 0, rage: false, trial });
        fresh(f); p.foes.push(f); sense.add(f, { pack: p.i, home: { x: s.x, z: s.z } });
        if (p.boss) { field.boss = f; field.rested = null; }
      });
    }
    function fill(r, wait?) {
      run = r;
      for (const p of field.packs) {
        if (p.single || p.foes.length || p.gone > 0 && p.gone < (wait || 0)) continue;
        if (field.expanded && p.z > 300) p.kinds = B.valley(p.x, p.z, PACKS[p.i].kinds, raining(p));
        populate(p, r);
      }
    }
    // 마을의 날씨와 골짜기 날씨는 다르다. 못가의 온전한 무리만 날이 바뀔 때 한 번 교체한다.
    let lastDay = -1;
    function refreshPond() {
      const day = sky()?.day;
      if (!field.expanded || day === undefined || day === lastDay) return;
      lastDay = day;
      const p = field.packs.find(p => p.x === -8 && p.z === 530);
      if (!p || p.foes.length !== p.kinds.length || !p.foes.every(f => f.act === 'idle' && f.hp === f.max)) return;
      const kinds = B.valley(p.x, p.z, PACKS[p.i].kinds, raining(p));
      if (kinds[2] !== p.kinds[2]) { removePack(p); p.kinds = kinds; populate(p, run); }
    }
    function raining(p) {
      const a = sky();
      const local = a && p.z > 300 && a.zone !== 'valley' ? WeatherRules.today('valley',a.day) : a?.sky;
      return !!field.io.rain?.(p.x, p.z) || local === 'rain';
    }
    function removePack(p) {
      for (const f of p.foes) { sense.remove(f); f.dead = true; }
      run.foes = run.foes.filter(f => f.pack !== p.i); p.foes.length = 0;
    }
    function expand() {
      if (field.expanded || !field.inVillage || !world.open || !run) return false;
      field.expanded = true;
      for (const p of field.packs) if (!p.single && p.z > 300 && p.foes.length === p.kinds.length && p.foes.every(f => !f.dead && f.act === 'idle')) {
        const kinds = B.valley(p.x, p.z, PACKS[p.i].kinds, raining(p));
        if (kinds.some((k,i) => k !== p.kinds[i])) { removePack(p); p.kinds = kinds; populate(p, run); }
      }
      return true;
    }
    // 모의전과 축대 선택전은 서로 다른 임시 무리다. 거인 참조, 관문, 기본 부활 목록에서 분리한다.
    function encounter(key: string, trial: boolean) {
      if (trial && !B.practiceMode) return false;
      if (!Object.prototype.hasOwnProperty.call(B.byKind,key) || !run || field.practice || field.phase !== 'play') return false;
      if (trial ? !field.inVillage : key !== 'isle-101' || !field.expanded || !world.open ||
        Math.hypot(me.x + 37, me.z - 398) > 18 || field.calm < 2.5 ||
        field.packs.some(p => p.x === -29 && p.z === 386 && p.foes.some(f => !f.dead))) return false;
      let p = field.packs.find(q => q.single === (trial ? 'trial' : 'lord'));
      if (p && !trial && p.foes.some(f => !f.dead)) return false;
      if (!p) {
        p = { x: trial ? B.arena.x : -29, z: trial ? B.arena.z : 386, kinds: [], i: field.packs.length,
          single: trial ? 'trial' : 'lord', foes: [], gone: 0 };
        field.packs.push(p);
      }
      if (!trial && Math.hypot(me.x - p.x, me.z - p.z) < 4) return false;
      removePack(p); p.kinds = [key]; populate(p, run, trial);
      if (trial) {
        field.practice = p.foes[0];
        field.practice.before = { gauge: run.gauge, hp: field.hp, stats: {...field.stats}, runStats:{...run.stats}, falls: field.falls };
        field.hp = HERO.hp;
      }
      else p.foes[0].face = Math.atan2(me.x - p.x, me.z - p.z);
      return true;
    }
    function clearPractice() {
      if (!field.practice) return;
      run.gauge = field.practice.before.gauge;
      field.hp = field.practice.before.hp;
      field.stats = field.practice.before.stats;
      Object.assign(run.stats,field.practice.before.runStats);
      field.falls = field.practice.before.falls;
      field.drag = 1;
      removePack(field.packs[field.practice.pack]);
      field.shots = field.shots.filter(s => !s.trial);
      field.trails = field.trails.filter(t => !t.trial);
      field.practice = null;
      field.io.finishPractice?.();
    }

    // 흔적은 영역별 지형 데이터에 쓰지 않고 전투 중에만 유지한다.
    function trail(f, type, r, life, x = f.x, z = f.z) {
      if (f.clean > 0) return;
      if (field.trails.length >= 40) field.trails.shift();
      field.trails.push({ type, x, z, r, life, trial: f.trial });
    }
    function stepTrails(dt) {
      field.drag = 1;
      if (!field.trails.length) return;
      field.trails = field.trails.filter(t => {
        if ((t.life -= dt) <= 0) return false;
        if (t.type === 'fire' && raining(t)) return false;
        if (!field.inVillage && up() < .5 && Math.hypot(me.x - t.x, me.z - t.z) < t.r) {
          if (t.type === 'fire') hurt(5, '잔불', t);
          else field.drag = Math.min(field.drag, t.type === 'mud' ? .56 : t.type === 'water' ? .86 : .78);
        }
        if (t.type === 'water') for (const o of run.foes)
          if (!o.dead && Math.hypot(o.x - t.x, o.z - t.z) < t.r) o.wet = Math.max(o.wet, .55);
        return true;
      });
    }
    function splash(f, k, offset = 0, speed = 11) {
      const a = f.face + offset, y = f.y + k.height * .62;
      field.shots.push({ kind: 'spore', x: f.x, y, z: f.z, vx: Math.sin(a) * speed, vz: Math.cos(a) * speed,
        vy: (me.y + 1 - y) * speed / Math.max(2, toMe(f)), r: .39, damage: k.damage, life: 2.4,
        who: k.name, trial: f.trial, swing: f.swing, tint: k.trim });
      say('shoot', { foe: f });
    }
    function islandMind(f, k, d, dt) {
      const a = k.skill, t = f.t, yaw = () => Math.atan2(me.x - f.x, me.z - f.z);
      const shoot = ['fan','volley','soak','mirage','veil','jet','fall'].includes(a);
      const rush = ['echo','comet','skid','mirror','ash','ember','breach','bound','ambush','pollen','weave'].includes(a);
      const impact = f.blunt > 0 ? k.damage*.5 : k.damage;
      const reach = a === 'stab' ? 4.8 : a === 'guard' ? 2.6 : a === 'twin' ? 3.1 : 2.5;
      if (a === 'breach') f.rage = f.hp < k.hp/2;
      if (a === 'hide' && f.shell > 0) return;
      if (a === 'soak' && !(f.pulse > 0)) {
        for (const o of run.foes) if (!o.dead && o !== f && Math.hypot(o.x-f.x,o.z-f.z) < 5) o.wet = Math.max(o.wet, 1.6);
        f.pulse = 1.2;
      }
      if (a === 'cover' && !f.covered && !(f.exposed > 0) && field.io.rubble?.(f.x,f.z)) f.covered = true;
      if (a === 'hide' && f.act==='chase' && !(f.paint > 0)) { trail(f,'mud',1.55,3); f.paint = .7; }
      if (f.act === 'chase') {
        const far = shoot ? 15 : rush ? 10 : a === 'hop' ? 7 : reach;
        face(f, me.x, me.z, a === 'guard' ? 1.3 : 6, dt);
        if (a === 'bound' && d < far && t < .45) {
          walk(f,f.x + f.side*Math.cos(f.face),f.z - f.side*Math.sin(f.face),5,dt);
        } else if (d > far || shoot && d < 5) {
          const dir = d > far ? 1 : -1;
          walk(f,f.x + dir * (me.x-f.x),f.z + dir * (me.z-f.z),k.speed,dt);
        }
        if (d <= far && t >= .55 && !lost(f) && mayAttack(f) && (!shoot || sense.mayShoot(f))) {
          f.face = yaw(); f.n++; f.travel = 0; f.burst = 0; f.bit = false;
          const length = rush ? Math.min(13,d + 2.8) : shoot ? 16 : a === 'hop' ? d : reach;
          wind(f, { ax: me.x, az: me.z, len: length, move: a });
        }
        return;
      }
      if (f.act === 'windup') {
        if (!(f.fixed > 0) && (a === 'comet' || a === 'echo' && me.gait === 'run') && t < k.windup*.6) f.face = yaw();
        if (t < k.windup) return;
        if (a === 'hop') { f.sx = f.x; f.sz = f.z; turn(f,'leap'); return; }
        if (rush && f.trip > 0 || shoot && f.jam > 0 || a === 'twin' && f.burst && f.singleCut > 0) {
          sense.cancel(f.swing); turn(f,'rest'); return;
        }
        if (rush) { turn(f,'dash'); say('dash',{foe:f}); return; }
        if (a === 'fall') {
          field.shots.push({kind:'rock', x:f.ax,y:6,z:f.az,vx:0,vy:-4,vz:0,g:16,life:.65,full:.65,
            tx:f.ax,tz:f.az,boom:2.1,r:.55,damage:k.damage,who:k.name,swing:f.swing,trial:f.trial});
        } else if (shoot) {
          if (f.narrow > 0) { if (!f.burst) splash(f,k,0); }
          else if (a === 'fan') for (const ang of [-.46,0,.46]) splash(f,k,ang);
          else if (a === 'jet') {
            if (t >= k.windup + f.burst*.36) splash(f,k,[-.4,0,.4][f.burst++],13);
            if (f.burst < 3) return;
          } else splash(f,k,0,a === 'volley' ? 16 : 10);
        } else {
          const on = Math.cos(yaw()-f.face);
          if (d <= reach + BODY.r && on > (a === 'stab' ? .95 : .3) && Math.abs(me.y-f.y)<1.55 &&
              !field.io.hide?.(f.x,f.y+.8,f.z,me.x,me.y+1,me.z)) hurt(impact,k.name,f);
          if (a === 'twin' && !f.burst && !(f.singleCut > 0)) { f.burst = 1; f.t = k.windup-.62; f.face = yaw(); return; }
        }
        turn(f,'rest'); return;
      }
      if (f.act === 'leap') {
        const u = Math.min(t/.58,1);
        shift(f,(f.ax-f.sx)*dt/.58,(f.az-f.sz)*dt/.58);
        f.y = (f.floor||0) + Math.sin(Math.PI*u)*1.4; f.ky = 0;
        if (u >= 1) { trail(f,'mud',2,3.2); if (Math.hypot(me.x - f.x, me.z - f.z) < 1.55 + BODY.r && up() < 1.2) hurt(k.damage,k.name,f); turn(f,'rest'); }
        return;
      }
      if (f.act === 'dash') {
        if (k.level && slips(f)) return;
        const speed = a === 'weave' ? 8 : a === 'breach' ? 12 : a === 'skid' ? 16 : 14;
        const speedNow = speed*slow(f), dir = f.face + (a === 'weave' ? Math.sin(t*7)*.55 : 0);
        f.vx = Math.sin(dir)*speedNow; f.vz = Math.cos(dir)*speedNow;
        const bump = shift(f,f.vx*dt,f.vz*dt);
        f.travel = (f.travel || 0) + speedNow*dt;
        if (!(f.paint > 0) && ['weave','ember','ash','pollen'].includes(a)) {
          const type = a === 'weave' ? 'water' : a === 'ember' ? 'fire' : 'cloud';
          if (type !== 'fire' || !raining(f) && streamD(f.x,f.z) > 3) trail(f,type,1.15,type === 'fire' ? 1.8 : 2.6);
          f.paint = .16;
        }
        if (!f.bit && toMe(f) < k.radius+BODY.r+.36 && Math.abs(me.y-f.y)<1.55) { f.bit = true; hurt(impact,k.name,f); }
        if (bump || f.travel >= f.len || t > 1.8 || beyond(f)) {
          f.travel = 0;
          if (a === 'breach' && bump) {
            if (!f.trial) { field.io.ram?.(f.x,f.z,Math.sin(dir),Math.cos(dir),2.1); field.io.smash?.(f.x,1,f.z,2.6,85,8); }
            stun(f,3,'wall');
          } else {
            if (a === 'breach' && f.rage && !(f.seal > 0)) field.shots.push({kind:'ring',x:f.x,z:f.z,y:0,r:1,grow:5,end:8,damage:12,life:2,who:k.name,swing:f.swing,trial:f.trial});
            turn(f,'rest');
          }
        }
        return;
      }
      if (f.act === 'rest') {
        if (t < .45 && ['stab','fan','pollen','cover'].includes(a)) walk(f,2*f.x-me.x,2*f.z-me.z,k.speed*1.65,dt);
        if (t >= k.rest) { f.side *= -1; turn(f,'chase'); }
      }
    }
    function step(dt: number, r, at: Me) {
      run = r; me = at; field.time += dt;
      field.safe = Math.max(0, field.safe - dt); field.hurtRest = Math.max(0, field.hurtRest - dt);
      for (const p of field.packs) { p.foes = p.foes.filter(f => !f.dead); if (!p.foes.length) p.gone += dt; }
      if (field.boss && field.boss.dead) field.boss = null;
      if (field.scene) { const kind = field.scene.kind; stepScene(dt); if (kind === 'bow') stepDrops(dt); return; } // 장면 동안 들판은 멈춰 있다. 재료만 떨어지고 주워진다
      if (field.phase === 'down') {
        if ((field.down -= dt) > 0) return;
        if (field.practice) {
          clearPractice(); field.phase = 'play'; field.hurtRest = 1.5; field.calm = 9; say('wake'); return;
        }
        field.trails.length = 0; field.drag = 1; field.phase = 'play'; field.hp = HERO.hp; field.hurtRest = 1.5; field.shots.length = 0; field.calm = 9;
        for (const p of field.packs) for (const f of p.foes) { f.x = f.hx; f.z = f.hz; f.hp = f.max; f.burn = f.wet = f.blind = f.daze = 0; f.rage = false; fresh(f); turn(f, 'idle'); }
        sense.calm(); fill(run); say('wake'); return;
      }
      const home = Math.hypot(me.x - VILLAGE.x, me.z - VILLAGE.z) < VILLAGE.r;
      if (home) field.quickUntil = 0;
      if (home !== field.inVillage) { field.inVillage = home; say(home ? 'home' : 'out'); }
      if (home) {
        clearPractice();
        if (field.expanded) {
          const lord = field.packs.find(p => p.single === 'lord');
          if (lord?.foes.length) removePack(lord);
          refreshPond();
        }
        fill(run, 25);
      }
      else if (field.practice && Math.hypot(me.x-B.arena.x,me.z-B.arena.z)>B.arena.radius) {
        clearPractice(); say('practiceEnd');
      }
      stepTrails(dt);
      const fight = field.packs.some(p => p.foes.some(awake)); field.calm = fight ? 0 : field.calm + dt;
      if (home) field.hp = Math.min(HERO.hp, field.hp + HERO.home * dt); else if (field.calm > HERO.calm) field.hp = Math.min(HERO.hp, field.hp + HERO.heal * dt);
      stepShots(dt); warnShots(); stepDrops(dt);
      field.hidden = me.y < 0.6 && grassIn(me.x, me.z) > 0; listen();
      sense.update(dt, { x: me.x, y: me.y, z: me.z, gait: field.dash > 0 ? 'run' : me.gait, grass: field.hidden, dim: field.io.rain && field.io.rain(me.x, me.z) ? RAIN.sight : sky() ? (f) => sky().sight(f.x, f.z, me) : 1, away: field.phase !== 'play' || field.inVillage }, me.eye); listen();
    }
    // 눈과 귀의 소식을 움직임으로 옮긴다. 알아챈 적은 놀라는 동작부터 하고, 놓쳤다가 다시 찾은 적은 바로 쫓는다
    function listen() {
      for (const e of sense.events.splice(0)) {
        const { type, ...more } = e, f = more.foe as any; if (type === 'warn') { const w = more.key as any; if (w.warned) continue; w.warned = true; } // 휘어 오는 포자는 지나쳤다가 다시 다가온다. 소리는 한 번만 낸다
        if (f?.kind === 'isle-049' && !f.provoked) continue;
        if (type !== 'alert') { say(type === 'lose' ? 'miss' : type, more); continue; }
        if (f.act !== 'idle' && f.act !== 'back') continue; if ((sense.of(f) as Mind).hunt) { turn(f, 'chase'); say('refind', more); } else { turn(f, 'notice'); say('notice', more); if (f.kind === 'giant') rises(f); }
      }
    }
    /* --- 거인의 장면. 끝까지 본 것과 건너뛴 것이 같은 finish로 끝난다 --- */
    // 싸움이 새로 시작되면 처음 보는 공격도 다시 처음이다
    function fresh(f) { if (f.kind === 'giant') Object.assign(f, { rage: false, n: G.START, known: {}, cue: undefined, move: undefined, wait: 0, hold: false, frozen: f.frozen || 0 }); }
    // 등장. 자기 자리에 웅크려 있을 때만 일어나는 장면이 있다. 돌아가던 길이면 잠깐 노려보고 덤빈다
    function rises(f) {
      if (field.scene || Math.hypot(f.x - f.hx, f.z - f.hz) > 1.5) { f.t = KINDS.giant.notice - 1.2; return; }
      for (const s of field.shots.splice(0)) if (s.kind === 'spore') say('pop', { shot: s }); fresh(f); f.hold = true; field.calm = 0; field.dash = field.slow = 0; field.scene = G.scene('rise', !!field.io.rise && !!field.io.rise(f), f, me);
    }
    function stepScene(dt) { const s = field.scene!; s.t += dt; if (field.phase !== 'play' || Math.hypot(me.x - s.x, me.z - s.z) > G.AWAY) { leaveScene(); return; } s.x = me.x; s.z = me.z; if (s.t >= s.len) finish(); }
    // 장면이 끝난 모습. 거인은 있던 자리에서 주인공을 보고, 주인공은 0.6초 동안 다치지 않는다
    function finish() {
      const s = field.scene!, f = s.foe; field.scene = null; if (s.kind === 'bow') { say('rested', { foe: f }); return; }
      Object.assign(f, { hold: false, x: f.hx, z: f.hz, kx: 0, ky: 0, kz: 0, vx: 0, vz: 0, face: Math.atan2(me.x - f.hx, me.z - f.hz) }); turn(f, 'chase'); sense.hit(f, me); field.calm = 0; field.hurtRest = Math.max(field.hurtRest, 0.6); say('engage', { foe: f });
    }
    // 마을로 돌아갔거나 쓰러졌다. 거인은 다시 웅크린다
    function leaveScene() { const s = field.scene!, f = s.foe; if (s.kind === 'bow') { finish(); return; } field.scene = null; fresh(f); f.x = f.hx; f.z = f.hz; f.kx = f.ky = f.kz = 0; turn(f, 'idle'); sense.giveUp(f); say('lose', { foe: f }); }
    function skip() { if (!field.scene || field.scene.t < G.SKIP) return false; finish(); return true; }
    // 앉아 쉬는 거인의 몸을 지나가지 않는다
    function aside(x: number, z: number) { const f = field.rested; if (!f) return null; const dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz), m = KINDS.giant.radius + BODY.r + 0.2; if (l >= m) return null; return l > 0.01 ? { x: f.x + dx / l * m, z: f.z + dz / l * m } : { x: f.x, z: f.z - m }; }
    // 소리가 났다. kind: 'walk' | 'run' | 'crash' 또는 들리는 거리(m)
    function noiseAt(x: number, z: number, kind) { sense.noise(x, z, kind); }
    // 주인공의 시간: 세계가 느려져도 그대로 흐른다. 맞지 않는 시간(safe)만은 적과 함께 느려진다
    function tick(dt) { for (const k of ['dash', 'dodgeRest', 'slow', 'slowRest']) field[k] = Math.max(0, field[k] - dt); }
    function manaRate() { return field.scene ? 0 : field.inVillage ? MANA.home : field.calm > 1.5 ? MANA.calm : MANA.fight; }

    const low = (x, z) => field.io.low ? field.io.low(x, z) : 0, up = () => me.y - low(me.x, me.z); // 파이거나 쌓인 땅의 높이, 주인공이 발밑의 땅에서 뜬 높이
    /* --- 움직임 --- */
    function shift(f, dx, dz) {
      if (f.kind === 'isle-058') return null;
      const k = KINDS[f.kind], stood = f.y <= (f.floor || 0); let x = f.x + dx, z = f.z + dz, bump = null;
      const o = field.io.walk && field.io.walk(f.x, f.y, f.z, dx, dz, k.radius * 0.95, k.height);
      if (o) { x = o.x; z = o.z; f.floor = o.land ? o.floor : Math.min(o.floor, 1.2); if (o.bump) bump = 'piece'; if (o.land && stood && f.y > f.floor && f.y - f.floor < 0.5) f.y = f.floor; } else f.floor = 0;
      const s = slide(x, z, k.radius); f.x = s.x; f.z = s.z; return bump || s.bump;
    }
    // 주문에 밀려날 때 본편 규칙이 부른다
    function move(f, dx, dy, dz) { if (f.mill) return; f.y += dy; shift(f, dx, dz); }
    function knocked(f) {
      if (f.mill) return false;
      // 준비 동작을 저장했다가 되살리지 않는다. 빙결·기절 등으로 상태가 바뀌면 그 상태가 우선한다.
      if (B.byKind[f.kind]?.level && (f.act === 'notice' || f.act === 'chase' || f.act === 'windup')) return true;
      if (awake(f) && f.act !== 'stun') { turn(f, 'rest'); sense.cancel(f.swing); }
      return false;
    }
    const toMe = (f) => Math.hypot(me.x - f.x, me.z - f.z);
    function face(f, x, z, rate, dt) { const a = Math.atan2(x - f.x, z - f.z); let d = a - f.face; d = Math.atan2(Math.sin(d), Math.cos(d)); f.face += clamp(d, -rate * dt, rate * dt); return Math.abs(d); }
    function walk(f, x, z, speed, dt) { const dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz) || 1; let s = speed * slow(f); const vx = dx / l * s, vz = dz / l * s; let ox = 0, oz = 0; for (const p of field.packs[f.pack].foes) { if (p === f) continue; const ex = f.x - p.x, ez = f.z - p.z, e = Math.hypot(ex, ez), m = KINDS[f.kind].radius + KINDS[p.kind].radius + 0.25; if (e < m && e > 0.01) { ox += ex / e * (m - e) * 4; oz += ez / e * (m - e) * 4; } } f.vx = vx; f.vz = vz; return shift(f, (vx + ox) * dt, (vz + oz) * dt); }
    function slow(f) { let s = f.root > 0 ? .35 : f.wet > 0 ? WET : 1; for (const z of run ? run.zones : []) if (Math.hypot(f.x - z.x, f.z - z.z) < z.r + KINDS[f.kind].radius) s = Math.min(s, z.slow); if (f.chill > 0) s = Math.min(s, W.cold.chill.slow); s = Math.min(s, mix(1, W.cold.foe, iced(f))); return field.io.mud ? Math.min(s, field.io.mud(f.x, f.z)) : s; }
    // 적은 주인공 몸 안으로 파고들지 못한다
    function apart(f) { const k = KINDS[f.kind], dx = f.x - me.x, dz = f.z - me.z, l = Math.hypot(dx, dz), m = BODY.r + k.radius + 0.45; if (l < m && l > 0.01 && Math.abs(me.y - f.y) < k.height) shift(f, dx / l * Math.min(0.15, m - l), dz / l * Math.min(0.15, m - l)); }
    // 덤비는 수를 둘로 묶는다. 나머지는 둘레를 돈다
    // 첫 동작은 먼저 준비한 동료의 예상 도착 시각과 간격을 둔다. 대기 중에는 계속 추격한다.
    function firstArrival(f) {
      const k = KINDS[f.kind], d = toMe(f), skill = B.byKind[f.kind]?.skill;
      let travel = 0;
      if (f.kind === 'fox') travel = k.air * Math.max(0, d - k.reach) / Math.min(k.leap, Math.max(2,d+.5));
      else if (f.kind === 'horn') travel = Math.max(0, d - k.reach - BODY.r) / k.dash + .04;
      else if (f.kind === 'spore') travel = Math.max(0, d - .55 - BODY.r) / k.shot;
      else if (skill === 'soak') travel = Math.max(0,d - .39 - BODY.r) / 10;
      else if (skill === 'ambush' || skill === 'weave') travel = Math.max(0,d-k.radius-BODY.r-.36) / (skill === 'weave' ? 8 : 14);
      return field.time + k.windup + travel;
    }
    function mayAttack(f) {
      if (f.rhythm && !f.startedAttack && firstArrival(f) < f.rhythm.next) return false;
      let n = 0;
      for (const p of field.packs) for (const o of p.foes) {
        if (!o.dead && (o.act === 'windup' || o.act === 'dash' || o.act === 'leap') && ++n >= ATTACKERS) return false;
      }
      return true;
    }

    // 그만두고 돌아간다. 무리가 함께 간다 (뛰어드는 중인 동료는 내려앉은 다음 저마다 정한다)
    function quit(f) { for (const o of field.packs[f.pack].foes) if (awake(o) && (o === f || o.act === 'chase' || o.act === 'rest' || o.act === 'notice')) { if (o.act === 'windup') sense.cancel(o.swing); turn(o, 'back'); sense.giveUp(o); say('lose', { foe: o }); } }
    // leash가 있는 적: 주인공이 그 금 밖에 섰는가. 밖이면 덤비지 않고, 뛰어들던 것도 물지 못한다
    const beyond = (f) => { const l = KINDS[f.kind].leash; return !!l && Math.hypot(me.x - f.hx, me.z - f.hz) > l; };
    // 보는 쪽으로 l m 뛸 때, 자기 자리에서 leash 안에 내려앉도록 줄인 길이
    function within(f, l) { const r = KINDS[f.kind].leash, x = f.x - f.hx, z = f.z - f.hz, on = x * Math.sin(f.face) + z * Math.cos(f.face); return Math.min(l, Math.max(0, Math.sqrt(Math.max(0, on * on - x * x - z * z + r * r)) - on)); }

    // 언다. 녹은 뒤 얼마 동안은 다시 얼지 않는다. 우두머리는 느려지기만 한다
    function freeze(f) { const C = W.cold; f.wet = 0; f.thaw = C.freeze + C.thaw; f.chill = C.freeze + C.chill.t; if (dazed(f, C.freeze)) f.frozen = C.freeze; say('freeze', { foe: f, whole: f.frozen > 0 }); }
    // 추위가 풀린다. nip: 얼마 동안 느려져 있었는가
    function thaws(f, dt) { f.nip = f.chill > 0 ? (f.nip || 0) + dt : 0; f.frozen = Math.max(0, (f.frozen || 0) - dt); f.thaw = Math.max(0, (f.thaw || 0) - dt); f.chill = Math.max(0, (f.chill || 0) - dt); }
    // 날씨가 적에게 하는 일. 체력은 줄이지 않는다: 가뭄의 들불은 주인공이 낸 불이 옮겨붙은 것이고, 젖은 적은 한파에 얼고, 가벼운 적은 바람에 밀린다
    function weather(f, air: Weather, dt) {
      const r = KINDS[f.kind].radius;
      if (air.flames.length && air.ablaze(f.x, f.z, r)) { f.burn = Math.max(f.burn, W.fire.burn); f.wet = 0; }
      if (f.wet > 0 && !f.thaw && air.frost() > 0.5) freeze(f);
      const p = W.gale.push[f.kind], g = p && awake(f) && f.act !== 'back' && f.act !== 'leap' ? air.gust() : 0; if (g > 0) shift(f, air.wind.x * p * g * dt, air.wind.z * p * g * dt);
    }
    // 내달리다 얼음을 밟으면 미끄러져 넘어진다
    const slips = (f) => f.t > 0.2 && iced(f) > 0.5 && (stun(f, W.cold.trip, 'ice'), sense.cancel(f.swing), say('slip', { foe: f }), true);

    /* --- 판단. 본편 규칙이 적마다 매 프레임 부른다 --- */
    function mind(f, dt) {
      if (f.mill) return;
      if (field.scene) { f.t -= dt; f.vx = f.vz = 0; const air = f.wet > 0 && !f.thaw && sky(); if (air && air.frost() > 0.5) freeze(f); return; } // 장면 동안에는 불·물기·추위의 시간도 멈춘다
      const k = KINDS[f.kind], m = sense.of(f) as Mind, d = toMe(f), away = Math.hypot(f.x - f.hx, f.z - f.hz); f.vx = f.vz = 0;
      const species = B.byKind[f.kind];
      if (species) {
        for (const timer of ['paint','shell','exposed','pulse','root','grounded','clean','focus','jam','narrow',
          'blunt','trip','singleCut','fixed','hush','seal','crack','harden','spark']) if (f[timer] > 0) f[timer] -= dt;
        if (species.skill === 'pollen' && !f.provoked) { f.act = 'idle'; f.wander = 999; sense.giveUp(f); }
      }
      thaws(f, dt); const air = sky(); if (air) weather(f, air, dt); const rain = !!field.io.rain && field.io.rain(f.x, f.z); if (rain) f.wet = Math.max(f.wet, 0.4); f.sunk = Math.max(0, (f.sunk || 0) - dt);
      if (f.burn > 0) { f.burn -= rain ? dt / RAIN.burn : air ? dt / air.rate('burn') : dt; f.tick = (f.tick || 0) + dt; if (f.tick > 0.5) { f.tick = 0; run.wound(f, BURN * 0.5, 'burn', 0, 0, 0); if (f.dead) return; } }
      f.wet = Math.max(0, f.wet - (rain ? dt / RAIN.wet : air ? dt / air.rate('wet') : dt)); f.blind = Math.max(0, f.blind - dt);
      if (f.daze > 0 && f.act !== 'stun') { f.daze -= dt; f.t -= dt; return; }
      if (field.phase !== 'play' && awake(f)) { turn(f, 'back'); sense.giveUp(f); say('lose', { foe: f }); }
      if (f.act === 'idle') {
        if (f.hp < f.max && (m.state === 'calm' || m.state === 'back')) f.hp = Math.min(f.max, f.hp + f.max * 0.25 * dt); // 다 잊고 나면 아문다
        if (m.go) { face(f, m.go.x, m.go.z, 5, dt); walk(f, m.go.x, m.go.z, k.speed * (m.state === 'back' ? 1.25 : m.hunt ? 0.9 : 0.6), dt); return; } // 찾아 나섰거나 돌아간다
        if (m.look) { face(f, m.look.x, m.look.z, 5, dt); return; } // 돌아보거나 의심한다
        if (k === KINDS.giant) { face(f, f.hx, f.hz - 9, 1, dt); return; }
        if ((f.wander -= dt) <= 0) { f.wander = 2.5 + R() * 3.5; const a = R() * TAU, l = R() * 4.5; f.tx = f.hx + Math.sin(a) * l; f.tz = f.hz + Math.cos(a) * l; }
        if (Math.hypot(f.tx - f.x, f.tz - f.z) > 0.5) { face(f, f.tx, f.tz, 3, dt); if (walk(f, f.tx, f.tz, k.speed * 0.28, dt)) f.tx = f.x, f.tz = f.z; }
        return;
      }
      if (f.act === 'notice') { face(f, m.spot.x, m.spot.z, 9, dt); if (f.t >= k.notice) { turn(f, 'chase'); say('engage', { foe: f }); } return; }
      if (f.act === 'back') {
        f.hp = Math.min(f.max, f.hp + f.max * 0.25 * dt); face(f, f.hx, f.hz, 6, dt);
        if (away < 1.2 || f.t > 14) { f.x = f.hx; f.z = f.hz; f.hp = f.max; f.rage = false; fresh(f); turn(f, 'idle'); } else walk(f, f.hx, f.hz, k.speed * 1.25, dt);
        return;
      }
      if ((away > (k.leash || LEASH) || Math.hypot(me.x - f.hx, me.z - f.hz) > LOSE || field.inVillage) && (f.act === 'chase' || f.act === 'rest') || (f.act === 'windup' || f.act === 'rest') && beyond(f)) { quit(f); return; }
      if (m.state !== 'alert' && (f.act === 'chase' || f.act === 'rest')) { turn(f, 'idle'); return; } // 놓쳤다. 마지막으로 본 자리를 찾아간다
      // 거인은 싸우는 동안 놓치지 않는다. 선돌 뒤에 숨어 돌진을 끌어들이는 싸움이기 때문이다. 다른 적은 못 보면 마지막으로 본 자리로 간다
      if (k === KINDS.giant) sense.hit(f, me); else if (!m.sees && f.act === 'chase') { face(f, m.spot.x, m.spot.z, 5, dt); walk(f, m.spot.x, m.spot.z, k.speed, dt); return; }
      if (f.act === 'stun') { if (f.t >= f.stun) turn(f, 'chase'); return; }
      if (species) islandMind(f,k,d,dt);
      else MIND[f.kind](f,k,d,dt);
      aimed(f); if (f.act !== 'dash' && f.act !== 'leap' && f.act !== 'stun') apart(f);
    }
    // swing: 준비 동작 하나에서 나온 공격. 몸, 던진 것, 퍼지는 물결이 함께 가리킨다
    /* 이 공격이 빨라야 언제 닿는가(초). 준비가 남은 시간 + 닿는 거리까지 달려드는 시간. 주인공이 마주 달려와도 늦지 않게 조금 이르게 잡는다.
       준비하는 동안과 달려드는 동안 매 프레임 다시 센다. 처음 한 번만 세면 그 사이 움직인 만큼 화살표가 늦는다 */
    const MEET = 6, EARLY = 0.04, SOON = 0.12; // SOON보다 작게 적으면 닿기 전에 잊히고, 다음 프레임에 새 공격으로 두 번 알린다
    const fullOf = (f) => f.kind === 'giant' ? G.fullOf(f) : KINDS[f.kind].windup; // 이번 준비가 다 차는 시간
    function due(f) {
      const k = KINDS[f.kind], d = toMe(f), rush = (gap, v) => Math.max(0, d - gap) / (v + MEET), left = f.act === 'windup' ? Math.max(0, fullOf(f) - f.t) : 0;
      if (B.byKind[f.kind]) return Math.max(SOON,Math.max(0,k.windup-f.t)-EARLY+Math.max(0,d-k.radius-1)/21);
      return Math.max(SOON, left - EARLY + (f.kind === 'fox' ? rush(k.reach, k.leap / k.air) : f.kind === 'horn' ? rush(k.reach + BODY.r, k.dash) : f.kind === 'spore' ? rush(0.55 + BODY.r, k.shot) : f.move === 'slam' ? 0 : f.move === 'throw' ? G.MOVES.throw.air : rush(G.reach, k.dash)));
    }
    const wind = (f, more?) => {
      turn(f, 'windup');
      const first = f.startedAttack ? null : f.rhythm;
      f.startedAttack = true;
      f.swing = { missed: false, first, owner: f.id };
      f.move = undefined; Object.assign(f, more);
      f.t = -sense.attack({ key: f.swing, foe: f, in: due(f) });
      if (first) first.next = firstArrival(f) - f.t + FIRST_GAP;
      say('windup', { foe: f });
    };
    // 매 프레임: 준비하는 동안 화면 밖이면 0.5초를 채울 만큼 늦춘다. 달려들기 시작하면 늦추지 못하고 알리기만 한다. 물었거나 지나쳤으면 그친다
    function aimed(f) {
      if (f.act === 'windup') { f.t -= sense.attack({ key: f.swing, foe: f, in: due(f) }); return; } if (f.act !== 'dash' && f.act !== 'leap') return;
      if (f.bit || missed(f) || beyond(f) || (me.x - f.x) * Math.sin(f.face) + (me.z - f.z) * Math.cos(f.face) < 0) sense.cancel(f.swing); else sense.attack({ key: f.swing, foe: f, in: due(f), sent: true });
    }
    const stun = (f, s, by) => { turn(f, 'stun'); f.stun = s; f.daze = 0; say('stun', { foe: f, by }); };
    const missed = (o) => !!(o && o.swing && o.swing.missed); // 딱 맞춰 피한 공격이다: 맞지 않고, 더 따라오지도 않는다
    // 딱 맞춰 피한 돌진은 주인공을 뚫지 않고 피한 쪽의 반대편으로 스쳐 지나간다. 이미 비켜 있으면 곧게 간다
    // ram: 이번 돌진으로 닿을 선돌. 거인은 주인공을 돌아 그 선돌에 어깨를 부딪힌다 (끌어들인 것이 헛되지 않게)
    function brush(f, dt) {
      const w = f.swing, s = Math.sin(f.face), c = Math.cos(f.face), to = (x, z) => [x * s + z * c, x * c - z * s], [on, off] = to(me.x - f.x, me.z - f.z), k = KINDS[f.kind];
      if (w.ram === undefined) w.ram = f.kind === 'giant' && field.io.stone && field.io.stone(f.x, f.z, s, c, k.dash * (k.run - f.t) + k.radius) || null;
      const gap = k.radius + BODY.r + (w.ram ? 0.25 : 0.45);
      if (on < 0 && w.ram) return face(f, w.ram.x, w.ram.z, 5, dt); if (on < 0 || Math.abs(off) >= gap) return;
      if (!w.side) { const go = to(w.ux || 0, w.uz || 0)[1], u = field.dash / STEP.time, end = f.kind === 'giant' ? off + go * STEP.dist * (u + u * u) / 2 : 0, st = w.ram ? to(w.ram.x - f.x, w.ram.z - f.z)[1] : 0; w.side = Math.abs(end) > 0.3 ? -Math.sign(end) /* 거인은 곧게 달려오니 주인공이 길의 한쪽에 치우쳐 있을 수 있다. 피하고 난 자리의 반대편으로 비켜 간다 */ : Math.abs(go) > 0.2 ? -Math.sign(go) : Math.abs(off) > 0.3 ? -Math.sign(off) : Math.sign(st) || f.side; }
      if (f.act === 'dash') face(f, me.x + c * gap * w.side, me.z - s * gap * w.side, 3.2, dt);
      const big = f.kind === 'giant'; if ((w.ram || w.near || big) && Math.hypot(on, off) < gap + 1.4) { const v = Math.min((gap - Math.abs(off)) / Math.max(dt, 0.08), big ? 12 : 7) * w.side * dt; shift(f, c * v, -s * v); } // 등 뒤의 선돌에 막혀 물러나지 못했거나 마주 파고든 주인공 앞에서는 옆으로도 미끄러진다
    }
    // 덤비는 적 쪽으로 딱 맞춰 파고들 때 나아갈 방향. 짧은 회피는 몸을 뚫지 않고 옆구리를 돌아 나간다. 블링크는 지나쳐 가되 몸속에 내려서지 않는다 (dist: 블링크로 가는 거리, 짧은 회피는 0)
    function around(f, ux, uz, dist) {
      const k = KINDS[f.kind], gap = k.radius + BODY.r + 0.2, x = f.x - me.x, z = f.z - me.z, v = f.kind === 'fox' ? k.leap / k.air : k.dash, l = Math.max(0.01, Math.hypot(x, z) - (dist ? 0 : v * SLOW.rate * STEP.time / 2));
      const to = Math.atan2(x, z), a = Math.atan2(Math.sin(Math.atan2(ux, uz) - to), Math.cos(Math.atan2(ux, uz) - to)), least = dist ? Math.acos(clamp((dist * dist + l * l - gap * gap) / (2 * dist * l), -1, 1)) : l > gap ? Math.asin(gap / l) : Math.PI / 2; if (Math.abs(a) >= least) return [ux, uz];
      const off = (me.x - f.x) * Math.cos(f.face) - (me.z - f.z) * Math.sin(f.face), side = Math.abs(a) > 0.05 ? Math.sign(a) : -Math.sign(off) || f.side; return [Math.sin(to + side * least), Math.cos(to + side * least)];
    }
    const lost = (f) => f.blind > 0; // 증기에 눈이 가린 동안에는 겨누지 못한다
    const MIND = {
      // 덤불여우: 둘레를 돌다가 몸을 낮추고, 보고 있던 자리로 뛰어든다
      fox(f, k, d, dt) {
        if (f.act === 'chase') {
          face(f, me.x, me.z, 8, dt); const want = 4.6, a = Math.atan2(f.x - me.x, f.z - me.z) + f.side * 0.75;
          if (d > 8) walk(f, me.x, me.z, k.speed, dt); else if (walk(f, me.x + Math.sin(a) * want, me.z + Math.cos(a) * want, k.speed * 0.78, dt)) f.side = -f.side;
          if (d < 6 && f.t > 0.7 + 0.35 * (f.id % 4) && !lost(f)) { if (beyond(f)) quit(f); else if (mayAttack(f)) wind(f); }
        } else if (f.act === 'windup') {
          if (f.t < k.windup * 0.7) { face(f, me.x, me.z, 7, dt); const l = within(f, Math.min(k.leap, Math.max(2, d + 0.5))); f.ax = f.x + Math.sin(f.face) * l; f.az = f.z + Math.cos(f.face) * l; }
          if (f.t >= k.windup) { turn(f, 'leap'); f.bit = false; f.sx = f.x; f.sz = f.z; say('leap', { foe: f }); }
        } else if (f.act === 'leap') {
          if (missed(f)) brush(f, dt); const s = clamp(f.t / k.air, 0, 1); shift(f, (f.ax - f.sx) * dt / k.air, (f.az - f.sz) * dt / k.air); f.y = (f.floor || 0) + Math.sin(Math.PI * s) * 1.25; f.ky = 0;
          if (!f.bit && !beyond(f) && toMe(f) < k.reach && Math.abs(me.y - f.y) < 1.5) { f.bit = true; hurt(k.damage, k.name, f); }
          if (s >= 1) { f.y = f.floor || 0; turn(f, 'rest'); say('land', { foe: f }); }
        } else if (f.t >= k.rest) { f.side = R() < 0.5 ? 1 : -1; turn(f, 'chase'); } else if (f.t > 0.35) { const a = Math.atan2(f.x - me.x, f.z - me.z); walk(f, me.x + Math.sin(a) * 6, me.z + Math.cos(a) * 6, k.speed * 0.5, dt); face(f, me.x, me.z, 6, dt); }
      },
      // 뿔멧: 멀찍이서 땅을 긁다가 한 줄로 내달린다. 나무나 바위를 들이받으면 어질어질하다
      horn(f, k, d, dt) {
        if (f.act === 'chase') {
          face(f, me.x, me.z, 4, dt);
          if (d > k.from) walk(f, me.x, me.z, k.speed, dt); else if (d < 5 && f.t < 2.2) { const a = Math.atan2(f.x - me.x, f.z - me.z) + f.side * 0.5; walk(f, me.x + Math.sin(a) * 9, me.z + Math.cos(a) * 9, k.speed, dt); } else if (!lost(f) && f.t > 0.4 && mayAttack(f)) wind(f, { len: k.dash * k.run });
        } else if (f.act === 'windup') { if (f.t < k.windup * 0.75) face(f, me.x, me.z, 3.2, dt); if (f.t >= k.windup) { turn(f, 'dash'); f.bit = false; say('dash', { foe: f }); } }
        else if (f.act === 'dash') {
          if (slips(f)) return; if (missed(f)) brush(f, dt); else face(f, me.x, me.z, 0.55, dt); const v = k.dash * slow(f) * Math.min(1, 0.5 + f.t * 4), bump = shift(f, Math.sin(f.face) * v * dt, Math.cos(f.face) * v * dt); f.vx = Math.sin(f.face) * v; f.vz = Math.cos(f.face) * v;
          if (!f.bit && toMe(f) < k.reach + BODY.r && me.y - f.y < 1.3) { f.bit = true; hurt(k.damage, k.name, f); }
          if (bump && f.t > 0.12) { if (field.io.ram) field.io.ram(f.x, f.z, Math.sin(f.face), Math.cos(f.face), k.radius + 0.7); if (field.io.smash) field.io.smash(f.x + Math.sin(f.face) * 0.9, 0.8, f.z + Math.cos(f.face) * 0.9, 1.1, 60, 7); say('ram', { foe: f, x: f.x, z: f.z }); stun(f, k.stun, bump); } else if (f.t >= k.run) turn(f, 'rest');
        } else { const m = sense.of(f) as Mind; face(f, m.spot.x, m.spot.z, 4, dt); if (f.t >= k.rest) turn(f, 'chase'); }
      },
      // 떠돌이 홀씨: 거리를 두고 떠다니며 느린 포자를 쏜다. 다가가면 뒤로 물러난다
      spore(f, k, d, dt) {
        face(f, me.x, me.z, 5, dt);
        if (f.act === 'chase') {
          const a = Math.atan2(f.x - me.x, f.z - me.z) + f.side * 0.35, want = d < k.near ? k.far : d > k.far ? k.near + 2 : d; if (walk(f, me.x + Math.sin(a) * want, me.z + Math.cos(a) * want, d < k.near ? k.speed * 1.5 : k.speed, dt)) f.side = -f.side;
          if (d < k.far + 4 && f.t > 0.9 + 0.5 * (f.id % 3) && !lost(f) && sense.mayShoot(f) && mayAttack(f)) wind(f);
        } else if (f.act === 'windup') { if (f.t >= k.windup) { const y = 1.5 + low(f.x, f.z), l = d || 1, v = k.shot, t = l / v; field.shots.push({ kind: 'spore', x: f.x, y, z: f.z, vx: (me.x - f.x) / t, vy: (me.y + 1.1 - y) / t, vz: (me.z - f.z) / t, r: 0.55, damage: k.damage, life: 3.2, who: k.name, turn: 0.9, swing: f.swing }); say('shoot', { foe: f }); turn(f, 'rest'); } }
        else { const a = Math.atan2(f.x - me.x, f.z - me.z) + f.side; walk(f, me.x + Math.sin(a) * 11, me.z + Math.cos(a) * 11, k.speed * 0.6, dt); if (f.t >= k.rest) { f.side = R() < 0.5 ? 1 : -1; turn(f, 'chase'); } }
      },
      // 이끼거인: 내려치기 · 바위 던지기 · 돌진. 돌진이 선돌에 부딪히면 선돌이 넘어지고 거인은 한동안 어질어질하다. 시간과 범위는 giant-rules.ts의 표
      giant(f, k, d, dt) {
        if (!f.rage && f.hp < f.max * 0.5) { f.rage = true; say('rage', { foe: f }); }
        const M = G.MOVES, known = f.known || (f.known = {}); f.wait = Math.max(0, (f.wait || 0) - dt);
        if (f.act === 'chase') {
          const off = face(f, me.x, me.z, 2.4, dt); if (d > 5) walk(f, me.x, me.z, k.speed * (f.rage ? 1.35 : 1), dt);
          if (f.t < 0.5 || off > 0.5 || lost(f) || !mayAttack(f)) return;
          const turnTo = (f.n + 1) % M.charge.every === 0, charge = (turnTo || d >= M.slam.near && !sense.onScreen(f.x, 4, f.z)) && d > M.charge.least; if (charge && f.wait > 0) return; // 바위가 막 떨어졌다. 비킬 틈을 주고 돌진한다
          const mv = charge ? 'charge' : d < M.slam.near ? 'slam' : d < M.throw.far ? 'throw' : null; if (!mv) return;
          if (!turnTo || charge || known.charge) f.n++; // 붙어 있어 첫 돌진을 못 했으면 차례를 남겨 둔다
          const [ax, az] = mv === 'slam' ? G.aim(f) : [me.x, me.z]; wind(f, { move: mv, cue: G.cue(mv, f.rage, !known[mv]), ax, az, len: G.far + G.reach });
        } else if (f.act === 'windup') {
          if (!f.cue || f.cue.move !== f.move) f.cue = G.cue(f.move, f.rage, false); const q = f.cue, lock = G.lockOf(f);
          if (f.t < lock) { if (f.move === 'charge') { face(f, me.x, me.z, 1.9, dt); q.look = (q.look || 0) - dt; if (q.look <= 0 || !q.lane) { q.look = 0.12; q.lane = course(f, 0.6); } else q.lane = G.lane(f.x, f.z, f.face, q.lane.len - G.reach, q.lane.ram); } else if (f.move === 'throw') { face(f, me.x, me.z, 3, dt); f.ax = me.x; f.az = me.z; } }
          else if (!q.locked) { q.locked = true; if (f.move === 'charge') q.lane = course(f); say('lock', { foe: f, move: f.move, ram: q.lane && q.lane.ram }); } // 조준이 굳었다. 이제 바닥에 그린 곳만 맞는다
          if (f.t < q.full) return; known[f.move] = true;
          if (f.move === 'charge') { turn(f, 'dash'); f.bit = false; say('dash', { foe: f }); return; }
          if (f.move === 'slam') { if (up() < 1.2 && G.within(G.zones(f)[0], me.x, me.z)) hurt(k.damage, k.name, f); if (field.io.smash) field.io.smash(f.ax, 0.8, f.az, k.slam * 0.8, 70, 8); say('slam', { foe: f, x: f.ax, z: f.az, r: k.slam }); if (f.rage) field.shots.push({ kind: 'ring', x: f.ax, y: 0, z: f.az, r: k.slam, grow: M.ring.grow, end: M.ring.end, damage: 14, life: 2, who: k.name, swing: f.swing }); }
          else { const all = G.rocks(f), last = M.throw.air + (all.length - 1) * M.throw.gap; all.forEach(({ x, z, r }, i) => { const t = M.throw.air + i * M.throw.gap, y = 5.4; field.shots.push({ kind: 'rock', x: f.x, y, z: f.z, vx: (x - f.x) / t, vy: 11 * t - (y - low(x, z)) / t, vz: (z - f.z) / t, g: 22, r: 0.8, damage: 22, life: t, full: t, tx: x, tz: z, boom: r, blast: k.boulder, by: f, who: k.name, swing: f.swing }); }); f.wait = last + M.throw.breath; say('throw', { foe: f }); }
          turn(f, 'rest');
        } else if (f.act === 'dash') {
          if (slips(f)) return; const was = Math.max(0, f.t - dt), q = f.cue || (f.cue = G.cue('charge', f.rage, false)); if (!q.lane || was < 1e-6 && (Math.hypot(q.lane.x - f.x, q.lane.z - f.z) > 0.05 || Math.abs(q.lane.face - f.face) > 1e-3)) q.lane = course(f);
          if (missed(f)) brush(f, dt); const go = G.travel(f.t) - G.travel(was), v = go / Math.max(dt, 1e-6), ram = missed(f) && f.swing.ram, bump = shift(f, Math.sin(f.face) * go, Math.cos(f.face) * go) || ram && Math.hypot(ram.x - f.x, ram.z - f.z) < k.radius + 1.3; f.vx = Math.sin(f.face) * v; f.vz = Math.cos(f.face) * v;
          if (!f.bit && G.rams(q.lane, f, me.x, me.z)) { f.bit = true; hurt(k.damage, k.name, f); }
          if (bump && f.t > 0.25) {
            const a = ram && Math.hypot(ram.x - f.x, ram.z - f.z) < 3.4 ? Math.atan2(ram.x - f.x, ram.z - f.z) : f.face, stone = field.io.topple ? field.io.topple(f.x + Math.sin(a) * 1.6, f.z + Math.cos(a) * 1.6, Math.sin(a), Math.cos(a)) : false; say('ram', { foe: f, x: f.x + Math.sin(f.face) * 1.8, z: f.z + Math.cos(f.face) * 1.8, big: true });
            stun(f, stone ? k.stun : k.stun * 0.5, stone ? 'stone' : bump); if (stone) run.wound(f, 70, 'crush', 0, 0, 0);
          } else if (f.t >= k.run) turn(f, 'rest');
        } else { const m = sense.of(f) as Mind; face(f, m.spot.x, m.spot.z, 2.4, dt); if (f.t >= k.rest * (f.rage ? 0.78 : 1)) turn(f, 'chase'); }
      },
    };
    // 거인이 지금 보는 쪽으로 달리면 어디까지 가는가. 실제로 달릴 때와 같은 벽과 조각에 대어 본다. ram: 들이받을 선돌
    function course(f, step = 0.25): Lane {
      const k = KINDS.giant, s = Math.sin(f.face), c = Math.cos(f.face), io = field.io; let x = f.x, z = f.z, y = f.y, hit = false;
      for (let go = 0; go < G.far - 1e-6;) { const l = Math.min(step, G.far - go), o = io.walk && io.walk(x, y, z, s * l, c * l, k.radius * 0.95, k.height), q = slide(o ? o.x : x + s * l, o ? o.z : z + c * l, k.radius); x = q.x; z = q.z; if (o && o.land) y = o.floor; go += l; if ((o && o.bump || q.bump) && go > G.travel(0.25)) { hit = true; break; } }
      const on = Math.min(G.far, Math.max(0, (x - f.x) * s + (z - f.z) * c)), p = hit && io.stone ? io.stone(f.x, f.z, s, c, on + k.radius + 1.6) : null; return G.lane(f.x, f.z, f.face, on, p && Math.hypot(p.x - x, p.z - z) < 3.4 ? p : null);
    }

    /* --- 날아오는 것 --- */
    // 날아오는 것도 화면 밖이면 알린다. 한 공격(swing)에서 나온 것은 가장 먼저 닿을 하나로 묶는다
    function warnShots() {
      const first = new Map<any, any>();
      for (const s of field.shots) {
        const dx = me.x - s.x, dz = me.z - s.z, d = Math.hypot(dx, dz), v = Math.hypot(s.vx || 0, s.vz || 0), key = s.kind === 'ring' ? s : s.swing || s; let left = -1;
        if (s.kind === 'ring') left = s.hit || d < s.r - 0.3 || d > s.end + 1 ? -1 : Math.max(0, d - s.r) / (s.grow + 6); else if (s.kind === 'rock') left = Math.hypot(me.x - s.tx, me.z - s.tz) < s.boom + 2 ? s.life : -1; else if (dx * s.vx + dz * s.vz > 0) left = Math.max(0, d - s.r - BODY.r) / (v + 3);
        if (missed(s)) left = -1; const o = first.get(key); if (!o || left >= 0 && (o.left < 0 || left < o.left)) first.set(key, { s, left });
      }
      for (const [key, { s, left }] of first) if (left < 0) sense.cancel(key); else sense.attack({ key, foe: undefined, x: s.x, y: s.y || 1, z: s.z, in: Math.max(SOON, left), sent: true });
    }
    function stepShots(dt) {
      field.shots = field.shots.filter(s => {
        s.life -= dt;
        if (s.kind === 'ring') { const was = s.r; s.r += s.grow * dt; const d = Math.hypot(me.x - s.x, me.z - s.z); if (!s.hit && d >= was - G.MOVES.ring.thick && d <= s.r + G.MOVES.ring.thick) { if (up() < 0.45) { s.hit = true; hurt(s.damage, s.who, s); } } return s.r < s.end; }
        const ax = s.x, ay = s.y, az = s.z; if (s.g) s.vy -= s.g * dt;
        if (s.turn && !missed(s)) { const l = Math.hypot(me.x - s.x, me.y + 1.1 - s.y, me.z - s.z) || 1, v = Math.hypot(s.vx, s.vy, s.vz), k = s.turn * dt; if (l > 2.5) { s.vx += ((me.x - s.x) / l * v - s.vx) * k; s.vy += ((me.y + 1.1 - s.y) / l * v - s.vy) * k; s.vz += ((me.z - s.z) / l * v - s.vz) * k; } }
        if (s.kind === 'spore' && sky()) { const a = sky(), g = a.gust() * W.gale.spore * dt; s.vx += a.wind.x * g; s.vz += a.wind.z * g; } // 가벼운 포자는 바람에 휜다
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        if (s.kind === 'rock') { if (s.life > 0) return true; const r = s.blast || s.boom; if (Math.hypot(me.x - s.tx, me.z - s.tz) < s.boom && up() < 1.2 && hurt(s.damage, s.who, { x: s.tx, z: s.tz, swing: s.swing }) && s.by) s.by.wait += G.MOVES.throw.sore - G.MOVES.throw.breath; if (field.io.smash) field.io.smash(s.tx, 0.6 + low(s.tx, s.tz), s.tz, r, 26, 9); say('boom', { shot: s, x: s.tx, z: s.tz, r }); return false; } // boom: 발 가운데가 이 안이면 맞는다. 바닥 표시도 이 크기다
        const dy = clamp(s.y, me.y, me.y + BODY.h) - s.y, near = Math.hypot(me.x - s.x, dy, me.z - s.z) < s.r + BODY.r;
        if (near && (crowded(s.swing) || hurt(s.damage, s.who, s))) { say('pop', { shot: s }); return false; }
        if (s.y < 0.15 + low(s.x, s.z) || s.life <= 0 || trace(ax, ay, az, s.x, s.y, s.z, 0.1) >= 0 || field.io.wall && field.io.wall(ax, ay, az, s.x, s.y, s.z)) { say('pop', { shot: s }); return false; }
        return true;
      });
    }

    /* --- 주울 것: 가까이 가면 빨려 온다 --- */
    function spill(x, z, bag) { for (const c of Object.keys(bag)) for (let i = 0; i < bag[c]; i++) { const a = R() * TAU, v = 1.4 + R() * 2; field.drops.push({ id: ++lastDrop, cat: c, x, y: 0.9, z, vx: Math.sin(a) * v, vy: 4 + R() * 2.4, vz: Math.cos(a) * v, t: 0 }); } }
    function take(d) { field.drops.splice(field.drops.indexOf(d), 1); say('take', { cat: d.cat, drop: d }); }
    function stepDrops(dt) {
      for (const d of field.drops.slice()) {
        d.t += dt; const dx = me.x - d.x, dy = me.y + 1 - d.y, dz = me.z - d.z, l = Math.hypot(dx, dy, dz);
        if (d.t > 0.7 && (l < 7 || d.t > 45)) { const v = d.t > 45 ? 40 : 6 + Math.min(16, d.pull = (d.pull || 0) + dt * 22); if (l < 0.9 + v * dt) { take(d); continue; } d.x += dx / l * v * dt; d.y += dy / l * v * dt; d.z += dz / l * v * dt; continue; }
        d.vy -= 15 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; const low = 0.35 + (field.io.low ? field.io.low(d.x, d.z) : 0); if (d.y < low) { d.y = low; d.vy = Math.abs(d.vy) > 1.5 ? -d.vy * 0.4 : 0; d.vx *= 0.7; d.vz *= 0.7; } const s = slide(d.x, d.z, 0.2, 0); d.x = s.x; d.z = s.z;
      }
    }

    /* --- 맞고 맞히기 --- */
    // 직접 맞지 않아도 바닥에 닿은 주문으로 길을 열 수 있다.
    function sweep(prop, x, z, radius) {
      if (!field.trails.length) return;
      const water = B.has(prop,'water'), wind = B.has(prop,'wind'), earth = B.has(prop,'earth');
      field.trails = field.trails.filter(t =>
        !(water && t.type==='fire' || wind && t.type==='cloud' || earth && t.type==='mud') ||
        Math.hypot(t.x-x,t.z-z) > radius + t.r);
    }
    // 여러 조각이 같은 생물에 닿아도 공략과 연계는 시전 한 번에 한 번만 처리한다.
    const contacts = new WeakMap<object, Set<object>>();
    const refunded = new WeakSet<object>();
    function linkHit(f, bits: number, cast: object) {
      // 실전 도감 발견 기록과 별개다. 같은 개체에 서로 다른 두 조건을 맞혀야 한다.
      const now = field.time, link = B.link;
      if (!bits || !B.canLink(B.byKind[f.kind]) || now < f.linkReady) return;
      const pair = bits | (now <= f.markUntil ? f.mark : 0);
      if (pair !== 3) {
        f.mark = bits;
        f.markUntil = now + link.interval;
        return;
      }
      f.mark = 0;
      f.linkReady = now + link.cooldown;
      f.openUntil = now + link.duration;
      // 광역과 연쇄로 여러 적에게 빈틈은 열되 마력은 그 시전에 한 번만 돌려준다.
      const mana = refunded.has(cast) ? 0 : link.mana;
      refunded.add(cast);
      // 실전 무리에서만 동료에게 짧은 빈틈을 준다. 재발동·마력 환급·도감 기록은 전파하지 않는다.
      let allies = 0;
      if (f.rhythm && !f.trial && !field.inVillage) {
        for (const o of field.packs[f.pack].foes) {
          if (o === f || o.dead || o.act === 'back' || Math.hypot(o.x-f.x,o.z-f.z) > link.radius) continue;
          o.flankUntil = now + link.duration;
          allies++;
        }
        if (allies) field.quickUntil = now + link.duration;
      }
      say('opening', { foe: f, mana, allies });
    }
    function react(f, plan, cast, wasWet = f.wet > 0) {
      const b = B.byKind[f.kind];
      if (!b || f.dead || field.practice && !f.trial) return;
      let seen = contacts.get(cast);
      if (!seen) contacts.set(cast, seen = new Set());
      if (seen.has(f)) return;
      seen.add(f);
      const prop = plan.prop;
      const cue = (text, bit = 0) => {
        f.spark = .8;
        say('reaction',{foe:f, text, bit});
      };
      // 번개를 물 위에서 쓰면 젖은 대상의 발이 묶인다. 우두머리와 연속 경직은 제외한다.
      if (b.firm && B.has(prop,'lightning') && !(f.grounded > 0) &&
          (wasWet || raining(f) || field.io.wetGround?.(f.x,f.z))) {
        f.root = Math.max(f.root || 0, 1.8);
        f.grounded = 5;
        cue('젖은 발에 전류');
      }
      if (f.crack > 0 && B.has(prop,'earth')) {
        f.crack = 0;
        f.harden = 9;
        sense.cancel(f.swing);
        stun(f,2.5,'crack');
        cue('균열 파쇄');
      }
      let bits = 0;
      for (const route of B.counters[b.skill]) {
        if (!B.matches(plan,route)) continue;
        switch (route.effect) {
          case 'peel': f.covered = false; f.shell = 0; f.exposed = 4; break;
          case 'root': f.root = 3; break;
          case 'interrupt': dazed(f,1.25); break;
          case 'clear':
            field.trails = field.trails.filter(t => Math.hypot(t.x-f.x,t.z-f.z)>5+t.r);
            f.clean = 5;
            break;
          case 'focus': f.focus = f.exposed = 4; break;
          case 'silence': f.pulse = f.jam = 6; break;
          case 'narrow': f.narrow = 5; break;
          case 'jam': f.jam = 4; break;
          case 'blunt': f.blunt = 5; break;
          case 'trip':
            if (f.act==='dash') { sense.cancel(f.swing); turn(f,'rest'); }
            f.trip = 4;
            break;
          case 'arc': f.singleCut = 5; break;
          case 'lock': f.fixed = 5; break;
          case 'hush':
            sense.cancel(f.swing); sense.giveUp(f); turn(f,'idle');
            f.provoked = false; f.hush = .15;
            break;
          case 'seal': f.seal = 7; break;
          case 'crack':
            if (f.harden > 0) { cue('갑각이 굳어 균열을 버틴다'); continue; }
            f.crack = 5;
            break;
        }
        bits |= route.bit;
        cue(B.effects[route.effect][0], route.bit);
      }
      linkHit(f, bits, cast);
    }

    // 적이 맞았다. prop: 마법의 성질 (깔림·불길이면 없음)
    function struck(f, prop) {
      if (f.mill) return;
      if (f.kind === 'isle-049') {
        if (f.hush > 0 && !prop) return; // 같은 타격에서 온 후속 hurt 통지
        f.provoked = true;
      }
      const calm = !awake(f); sense.hit(f, me); listen(); if (calm && f.act === 'notice' && !field.scene) f.t = KINDS[f.kind].notice * 0.5;
      const a = B.byKind[f.kind]?.skill;
      if (a) {
        if (a === 'hide' && !(f.shell > 0) && !(f.exposed > 0)) { f.shell = 1.1; f.exposed = 3.6; turn(f,'rest'); sense.cancel(f.swing); }
        if (B.has(prop,'water') && ['cover','mirror','mirage','ambush'].includes(a) || B.has(prop,'wind') && ['ambush','veil','ash','cover'].includes(a)) {
          f.exposed = Math.max(f.exposed || 0, 2.4); f.covered = false; dazed(f,.45);
        }
        if (prop) sweep(prop,f.x,f.z,3);
      }
      const r = REACT[prop]; if (!r) return; const cold = r.chill && !f.thaw && (f.wet > 0 || f.nip > NIP);
      if (r.burn) { f.burn = Math.max(f.burn, r.burn); f.wet = 0; if (f.frozen > 0) f.frozen = f.daze = 0; } if (r.wet) { f.wet = r.wet; f.burn = 0; } if (r.blind) f.blind = r.blind;
      if (r.daze && KINDS[f.kind].firm !== 0) { f.daze = Math.max(f.daze, r.daze); if (f.act === 'windup' && r.daze > 0.5) { turn(f, 'rest'); sense.cancel(f.swing); } }
      if (cold) freeze(f); else if (r.chill) f.chill = Math.max(f.chill || 0, r.chill);
    }
    // 비틀거리게 한다. s초 동안 아무것도 하지 못한다. 우두머리는 버틴다
    function dazed(f, s) { if (f.dead || KINDS[f.kind].firm === 0 || f.act === 'stun') return false; f.daze = Math.max(f.daze, s); if (f.act !== 'idle' && f.act !== 'back' && f.act !== 'notice') { turn(f, 'rest'); sense.cancel(f.swing); } return true; }
    // 땅에 낸 틈에 빠졌다
    function trapped(f, s) { if (dazed(f, s)) f.sunk = s; }
    // 비가 냄새를 씻는다: 그 안에서 주인공을 못 보고 찾아다니던 적은 놓친다
    function washed(x, z, r) { for (const p of field.packs) for (const f of p.foes) { const m = sense.of(f) as Mind; if (f.dead || KINDS[f.kind].firm === 0 || !m || m.sees || m.state === 'calm' || m.state === 'back' || Math.hypot(f.x - x, f.z - z) > r) continue; if (awake(f)) turn(f, 'back'); sense.giveUp(f); say('lose', { foe: f }); } }
    // 이겼다: 재료를 흘리고 마력을 돌려준다. 거인은 죽지 않는다. 그 자리에 앉아 쉬다가, 전과 같은 때(마을에 있고 25초 뒤)에 자기 자리에서 다시 웅크린다
    function killed(f, cause) {
      const species = B.byKind[f.kind], source = species ? B.lootKind[species.loot] : f.kind;
      const bag = field.practice || f.trial || !source ? {} : field.io.drop ? field.io.drop(source, cause) : { tooth: 1 }; spill(f.x, f.z, bag);
      if (f.kind === 'giant') { field.stats.boss++; field.shots.length = 0; if (f.hx !== undefined) { field.rested = f; Object.assign(f, { vx: 0, vz: 0, flash: 0, burn: 0, wet: 0, chill: 0, frozen: 0, daze: 0, blind: 0, sunk: 0 }); } say('victory', { foe: f }); if (field.io.bow && f.hx !== undefined && field.phase === 'play' && toMe(f) < LOSE) { field.dash = field.slow = 0; field.scene = G.scene('bow', !!field.io.bow(f), f, me); } }
      return MANA.kill;
    }
    // 돌진 중 이동이나 투사체의 비행으로 순서가 바뀌어도 한 무리의 서로 다른 첫 타만 보호한다.
    // 같은 공격의 연타, 일반 피격 보호, 보스, 다른 무리에는 추가 시간을 적용하지 않는다.
    function crowded(swing) {
      const first = swing?.first;
      return first && !swing.landed && first.by !== swing.owner && field.time - first.hit < FIRST_GAP - 1e-9;
    }
    function hurt(damage, who, from?) {
      if (field.scene || field.phase !== 'play' || field.hurtRest > 0 || field.safe > 0 || missed(from) || crowded(from?.swing)) return false;
      const first = from?.swing?.first;
      if (first && !from.swing.landed) {
        from.swing.landed = true;
        first.hit = field.time;
        first.by = from.swing.owner;
        first.next = Math.max(first.next, field.time + FIRST_GAP);
      }
      field.hp = Math.max(0, field.hp - damage); field.hurtRest = HERO.hurtRest; field.stats.hits++; field.calm = 0;
      if (field.hp > 0) { say('hurt', { damage, who, from }); return true; }
      field.quickUntil = 0; field.phase = 'down'; field.down = HERO.down; field.falls++; field.killer = who; field.dash = field.slow = 0; say('down', { who }); return true;
    }
    // 피하기. rich: 블링크를 쓸 마력이 있는가, to(ux, uz): 건너갈 곳을 찾는 함수
    function dodge(dx, dz, rich, to?) {
      const l = Math.hypot(dx, dz); if (!l || field.scene || field.dodgeRest > 0 || field.phase !== 'play') return null;
      let ux = dx / l, uz = dz / l, go = rich ? to(ux, uz) : null; const K = rich ? BLINK : STEP, all = field.slowRest > 0 ? [] : threats(SLOW.within), by = all[0] || null;
      const body = all.find(a => a.kind === 'fox' || a.kind === 'horn' || a.kind === 'giant' && a.move === 'charge'), near = !!body && ux * (body.x - me.x) + uz * (body.z - me.z) > 0;
      if (near) { const [x, z] = around(body, ux, uz, rich ? go && go.d || BLINK.dist : 0); if (x !== ux || z !== uz) { const g2 = rich ? to(x, z) : null; if (!g2 || !(g2.d < 1)) { ux = x; uz = z; go = g2; } } }
      const out = { kind: rich ? 'blink' : 'step', ux, uz, perfect: !!by, by, to: go };
      field.safe = K.safe; field.dodgeRest = field.dodgeFull = K.rest; field.stats[rich ? 'blinks' : 'steps']++; if (!rich) { field.dash = STEP.time; field.dashX = ux; field.dashZ = uz; }
      for (const a of all) Object.assign(a.swing = a.swing || {}, { missed: true, near: near && a === body, ux, uz });
      if (by) { field.slow = SLOW.time; field.slowRest = SLOW.rest; field.stats.perfect++; }
      say('dodge', out); return out;
    }
    // 짧은 회피로 이번 dt 동안 움직일 빠르기. 처음이 빠르고, 어떤 간격으로 나눠도 모두 더하면 STEP.dist이다
    function pushOf(dt) { if (field.dash <= 0) return null; const at = (t) => { const u = Math.max(0, t) / STEP.time; return STEP.dist * (u + u * u) / 2; }, v = dt > 0 ? (at(field.dash) - at(field.dash - dt)) / dt : STEP.dist / STEP.time; return [field.dashX * v, field.dashZ * v]; }
    function threat(within) { return threats(within)[0] || null; }
    // within초 안에 나에게 닿을 공격들. 지금의 움직임을 그대로 앞당겨 본다
    function threats(within) {
      const out = [];
      const far = (x, z) => Math.hypot(me.x - x, me.z - z), soon = (test) => { for (let i = 0; i <= 12; i++) { const t = within * i / 12; if (t >= field.hurtRest && test(t)) return true; } return false; };
      const run1 = (f, v0, up, t) => { const v = KINDS[f.kind].dash * slow(f), k = Math.min(t, (1 - v0) / up), d = v * (v0 * k + up * k * k / 2 + Math.max(0, t - k)); return far(f.x + Math.sin(f.face) * d, f.z + Math.cos(f.face) * d); };
      for (const p of field.packs) for (const f of p.foes) {
        if (f.dead || f.daze > 0 || missed(f)) continue; const k = KINDS[f.kind], wait = f.act === 'windup' ? fullOf(f) - f.t : 0; let hit = null;
        if (B.byKind[f.kind] && (f.act === 'dash' || f.act === 'windup' || f.act === 'leap')) {
          const a = B.byKind[f.kind].skill;
          if (a === 'hop' || a === 'fall') hit = t => t >= wait && far(f.ax,f.az)<2.1;
          else if (f.len) hit = t => t >= wait && Math.abs((me.x-f.x)*Math.cos(f.face)-(me.z-f.z)*Math.sin(f.face)) < k.radius+BODY.r+.35 &&
            far(f.x,f.z)<f.len+BODY.r && Math.cos(Math.atan2(me.x-f.x,me.z-f.z)-f.face)>0;
        } else if (f.kind === 'fox' && (f.act === 'leap' && !f.bit || f.act === 'windup' && f.ax !== undefined)) { const sx = f.act === 'leap' ? f.sx : f.x, sz = f.act === 'leap' ? f.sz : f.z, was = f.act === 'leap' ? f.t : -wait; hit = (t) => { const s = (was + t) / k.air; return s >= 0 && s < 1 && far(mix(sx, f.ax, s), mix(sz, f.az, s)) < k.reach && Math.abs(me.y - (f.floor || 0) - Math.sin(Math.PI * s) * 1.25) < 1.5; }; }
        else if (f.kind === 'horn' && (f.act === 'dash' && !f.bit || f.act === 'windup')) { const v0 = f.act === 'dash' ? Math.min(1, 0.5 + f.t * 4) : 0.5; hit = (t) => t >= wait && me.y - f.y < 1.3 && run1(f, v0, 4, t - wait) < k.reach + BODY.r; }
        else if (f.kind === 'giant' && f.act === 'windup' && f.move === 'slam') { const q = G.zones(f)[0]; hit = (t) => t >= wait && up() < 1.2 && G.within(q, me.x, me.z); }
        else if (f.kind === 'giant' && (f.act === 'dash' && !f.bit || f.act === 'windup' && f.move === 'charge')) { const l = G.zones(f)[0] as Lane, was = f.act === 'dash' ? f.t : 0, s = Math.sin(l.face), c = Math.cos(l.face); hit = (t) => { if (t < wait) return false; const go = G.travel(was + t - wait) - G.travel(was); return G.rams(l, { x: f.x + s * go, z: f.z + c * go }, me.x, me.z); }; }
        if (hit && soon(hit)) out.push(f);
      }
      for (const s of field.shots) {
        if (missed(s)) continue;
        if (s.kind === 'ring') { if (!s.hit && up() < 0.45 && s.r - 0.3 <= far(s.x, s.z) && soon((t) => s.r + s.grow * t + 0.3 >= far(s.x, s.z) && s.r + s.grow * t < s.end)) out.push(s); }
        else if (s.kind === 'rock') { if (s.life <= within && s.life >= field.hurtRest && up() < 1.2 && far(s.tx, s.tz) < s.boom) out.push(s); }
        else if (soon((t) => { const y = s.y + s.vy * t; return Math.hypot(far(s.x + s.vx * t, s.z + s.vz * t), clamp(y, me.y, me.y + BODY.h) - y) < s.r + BODY.r; })) out.push(s);
      }
      return out;
    }
    return field;
  }

  return { CELL, BOUNDS, ZONES, zoneOf, MEADOW, VALLEY, PASS, HAND, world, unlock, RIVER, RIVER_HALF, streamD, SHAPE, VILLAGE, WATER, STREAM, STREAM_HALF, PATHS, MARKS, SPOTS, SHOWER, showerAt, WAKE, REST, MAX_PIECES, TREE, TOWER, STONES, GATE, STALL, PACKS, HIDES, GRASS, grassIn, KINDS, REACT, WEAK, BURN, WET, LEASH, LOSE, ATTACKERS, FIRST_GAP, BODY, BLINK, STEP, SLOW, HERO, START, MANA,
    rng, noise, edge, lakeAt, groundY, toLine, pathD, pieces, scenery, solids, slide, blinkTo, trace, sight, createField };
})();
export default FieldRules;
