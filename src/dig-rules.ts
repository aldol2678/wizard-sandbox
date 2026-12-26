/* 땅 파임의 규칙: 어떤 주문이 땅을 파고, 메우고, 쌓는가, 어디는 파이지 않는가, 언제 메워지는가, 빠진 적은 얼마나 느려지는가.
 * 높이를 셈하고 적어 두는 일은 물리 코어(rust-core/src/terrain.rs)가 하고, 그리기는 dig-view.ts가 한다. 여기에는 화면도 난수도 없다.
 * 구역의 크기나 자리에 매이지 않는다. 파이지 않는 곳은 그 구역의 땅(Zone)에게 묻는다.
 */
export type Dig = { ax: number; az: number; bx: number; bz: number; r: number; deep: number; most: number; rim: number; kind: number; soot: number; sootR: number; worn: number; wornR: number };
/** 파이지 않는 둥근 자리: x, z, 반지름 */
export type Keep = [number, number, number];
/** 물리 코어에서 쓰는 것 */
export type Core = { dig(d: Dig, keep: Keep[]): void; digHeight(x: number, z: number): number; digLook(x: number, z: number): number; digDirty(): number[]; digDraw(cx: number, cz: number): Float64Array | null; healDig(by: number): void; clearDig(): void; digHash(): number; digSteepest(): number; digCount(): number };
/** 구역의 땅. closed: 파이지 않는 곳인가 (마을, 물가, 구역의 끝, 숨는 풀숲) */
export type Zone = { closed(x: number, z: number): boolean; solids(): { list: readonly (readonly number[])[] } };
type XZ = { x: number; z: number };
type Cast = { c: number; plan: { prop: string; look: string; form: string } };

const DigRules = (() => {
  /** 겉면. terrain.rs의 상수와 같다 */
  const KIND = { grass: 0, dirt: 1, stone: 2, mud: 3, lava: 4 } as const;
  const T = {
    /* ---- 알돌이 정한 둘 (PLAN_DECISIONS 21번, 22번, 2026-12-24). 바꿀 때는 이 값 하나만 바꾸면 된다 ---- */
    /** 21번. 'home': 마을에 돌아가면 한꺼번에 메워진다 (정한 것) / 'time': 시간이 지나며 저절로 메워진다 */
    fill: 'home' as 'home' | 'time',
    /** 22번. 가장 깊은 곳(m). 허리 깊이 */
    deep: 1.25,

    /** fill이 'time'일 때: 이만큼(초)마다 1/64 m씩 되돌아온다. 가장 깊은 구덩이가 1분쯤 걸린다 */
    heal: 0.75,
    cell: 0.25, chunk: 8,
    /** 빠진 적: from(m)보다 깊으면 느려지기 시작해, 가장 깊은 곳에서는 pit만큼만 빠르다. 진흙에서는 mud */
    slow: { from: 0.3, pit: 0.5, mud: 0.6 },
    /** 돌기둥은 이보다 고르지 않은 땅에는 세울 수 없다(m) */
    flat: 0.12,

    /* 메우고 쌓기. 아래 값은 제안이고 알돌이 정한 것이 아니다. high: 가장 높이 쌓이는 높이(m), rise: 한 번에 쌓이는 높이, fill: 한 번에 메우는 깊이, pit: 이보다 깊으면 쌓지 않고 메우기부터 한다
       arch: 이만큼 높이 떠 있는 돌 밑에는 쌓지 않는다(m). 그 위에 선 사람의 머리가 돌에 박힌다 */
    heap: { high: 1.25, rise: 0.5, fill: 1.2, pit: 0.06, arch: 3.3 },
  };

  /* 주문이 남기는 것. r: 맞은 반지름에 대한 구덩이의 몫, deep: 구덩이 반지름 1 m마다의 깊이(음수면 솟는다), rim: 둔덕이 되는 흙의 몫
     line: 날아온 쪽으로 이어지는 홈의 길이(구덩이 반지름의 배수), roll: 그 앞에 난 굴러온 자국 */
  type Way = { r: number; deep: number; rim: number; kind: number; soot: number; worn: number; line?: number; roll?: number; wide: number };
  const way = (o: Partial<Way>): Way => ({ r: 0.5, deep: 0, rim: 0.35, kind: KIND.grass, soot: 0, worn: 0, wide: 1.3, ...o });
  const FIRE = way({ r: 0.5, deep: 0.42, rim: 0.45, soot: 1, worn: 0.9, wide: 1.95 }), ROCK = way({ r: 0.3, deep: 0.85, rim: 0.5, worn: 0.6, line: 1.7, roll: 3.2 });
  const WATER = way({ r: 0.62, deep: 0.1, rim: 0.2, kind: KIND.mud, worn: 0.7, wide: 1.15 }), LAVA = way({ r: 0.62, deep: -0.17, kind: KIND.lava, soot: 0.9, worn: 1, wide: 1.35 });
  const BREEZE = way({ worn: 0.72, r: 0.9, wide: 1.1 }), FROST = { ...BREEZE, worn: 0.35 }; // 얼음은 그림만 흙의 것을 빌린다. 바위처럼 파지 않고 풀만 조금 눕힌다
  const WAYS: Record<string, Way> = {
    fire: FIRE, 'dense-fire': { ...FIRE, r: 0.6, deep: 0.46 }, earth: ROCK, 'dense-earth': { ...ROCK, r: 0.36 }, water: WATER, 'dense-water': { ...WATER, r: 0.75, deep: 0.11 }, lava: LAVA,
    wind: BREEZE, 'dense-wind': { ...BREEZE, worn: 0.85 }, storm: { ...BREEZE, soot: 0.75 }, steam: { ...BREEZE, worn: 0.35 }, cloud: { ...BREEZE, worn: 0.25 }, sound: { ...BREEZE, worn: 0.55 }, bubble: { ...WATER, r: 0.45, deep: 0.1 },
    lightning: { ...BREEZE, r: 0.45, soot: 0.8 }, 'dense-lightning': { ...BREEZE, r: 0.55, soot: 0.95 }, light: { ...BREEZE, r: 0.35, soot: 0.45 }, plant: { ...BREEZE, worn: 0 }, magnet: { ...ROCK, r: 0.4, deep: 0.25, line: 0, roll: 0 },
    'wind-earth': { ...ROCK, r: 0.45, deep: 0.22, line: 0, roll: 0 }, 'earth-wind': { ...ROCK, deep: 0.55, roll: 0 },
    ice: FROST, 'dense-ice': FROST, 'water-ice': WATER, 'ice-water': FROST, 'wind-ice': BREEZE, 'ice-wind': FROST, 'lightning-ice': FROST, 'ice-lightning': FROST,
  };
  /* 땅에서 일으키는 흙은 파지 않고 메우고 쌓는다. 던지는 흙(탄, 칼날)은 WAYS대로 판다. 한 번에 쌓이는 높이의 배수 */
  const HEAP: Record<string, number> = { earth: 1, 'dense-earth': 1.3, 'wind-earth': 0.7, 'earth-wind': 0.7 }, SHAPE: Record<string, { r: number; rise: number }> = { erupt: { r: 1.35, rise: 1 }, wall: { r: 0.9, rise: 1.25 }, whirl: { r: 1.2, rise: 0.6 } };
  /** 이 주문이 쌓는 높이의 배수. 0이면 쌓지 않는다 */
  const heapOf = (plan: Cast['plan']) => SHAPE[plan.form] ? (HEAP[plan.prop] || 0) * SHAPE[plan.form].rise : 0;
  const wayOf = (plan: Cast['plan']): Way => WAYS[plan.prop] || WAYS[plan.look] || BREEZE;

  const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
  /** 터진 순간 하나가 땅에 남기는 것. r: 맞은 반지름, size: 1이 본 타격이고 작은 조각은 그보다 작다, ground: 그 자리의 땅 높이 */
  function scars(cast: Cast, at: { x: number; y: number; z: number }, r: number, size: number, dir: XZ | null | undefined, ground = 0, delta = ground): Dig[] {
    const w = wayOf(cast.plan), form = cast.plan.form, R = clamp(r * w.r, 0.4, 5), spread = clamp(r * w.r * w.wide, 0.5, 7), low = form === 'erupt' || form === 'whirl' || form === 'wall';
    const near = low ? 1 : clamp(1 - Math.max(0, at.y - ground - 0.7) / (r * 0.7 + 0.2), 0, 1); // 적의 몸이나 벽 위쪽에 맞으면 땅에는 덜 남는다
    if (near < 0.05 || !(r > 0) || size <= 0) return [];
    const up = heapOf(cast.plan); if (up) {
      const s = SHAPE[form], q = Math.min(1, 0.5 + 0.5 * size), wall = form === 'wall', l = dir ? Math.hypot(dir.x, dir.z) : 0, half = wall && dir && l > 0.01 ? r : 0, nx = half ? dir!.z / l * half : 0, nz = half ? -dir!.x / l * half : 0, pit = delta < -T.heap.pit; // 벽은 나아가는 쪽과 직각으로 길게 쌓인다
      const R = clamp(wall ? s.r : r * s.r, 0.8, 4) * (pit ? 1.8 : 1); return [{ ax: at.x - nx, az: at.z - nz, bx: at.x + nx, bz: at.z + nz, r: R, deep: pit ? -T.heap.fill * q : -T.heap.rise * up * q, most: pit ? 0 : T.heap.high, rim: 0, kind: KIND.dirt, soot: 0, sootR: 0, worn: 0, wornR: 0 }];
    }
    const k = near * Math.min(1, 0.5 + 0.5 * size), one: Dig = { ax: at.x, az: at.z, bx: at.x, bz: at.z, r: R, deep: 0, most: w.deep < 0 ? T.heap.high : T.deep, rim: w.rim, kind: w.kind, soot: w.soot * k, sootR: spread, worn: w.worn * k, wornR: spread };
    if (w.deep && form !== 'wall') one.deep = Math.min(T.deep, R * w.deep * k); // 벽은 땅 위에 선다
    if (!one.deep && !one.soot && !one.worn) return [];
    const l = dir ? Math.hypot(dir.x, dir.z) : 0; if (!w.line || !dir || l < 0.01 || !one.deep || low) return [one];
    const ux = dir.x / l, uz = dir.z / l, out = [{ ...one, ax: at.x - ux * R * w.line, az: at.z - uz * R * w.line }];
    if (w.roll && size >= 1) out.push({ ...one, bx: at.x + ux * R * w.roll, bz: at.z + uz * R * w.roll, r: R * 0.7, deep: one.deep * 0.22, rim: 0.2 }); // 박히고 나서 조금 더 굴러간 자국
    return out;
  }

  /** 땅을 스쳐 지나간 자국: 파지 않고 풀만 눕히거나 그을린다 (바람칼, 회오리) */
  function skim(cast: Cast, from: XZ, to: XZ, r: number): Dig | null {
    const w = wayOf(cast.plan), R = clamp(r, 0.5, 3); if (!w.soot && !w.worn) return null;
    return { ax: from.x, az: from.z, bx: to.x, bz: to.z, r: R, deep: 0, most: T.deep, rim: 0, kind: KIND.grass, soot: w.soot * 0.8, sootR: R, worn: w.worn, wornR: R };
  }

  /** 이 파임이 닿을 수 있는 둘레에서 파이지 않을 자리. standing: 서 있는 건물과 물건의 밑 */
  function keeps(zone: Zone, d: Dig, standing: Keep[]): Keep[] {
    const far = Math.max(d.r * 1.5, d.sootR, d.wornR) + 3, x0 = Math.min(d.ax, d.bx) - far, x1 = Math.max(d.ax, d.bx) + far, z0 = Math.min(d.az, d.bz) - far, z1 = Math.max(d.az, d.bz) + far, out: Keep[] = [];
    const close = (x: number, z: number, r: number) => x + r > x0 && x - r < x1 && z + r > z0 && z - r < z1;
    for (let z = Math.floor(z0); z <= z1; z++) for (let x = Math.floor(x0); x <= x1; x++) if (zone.closed(x, z)) out.push([x, z, 0.75]); // 1 m마다 물어, 닫힌 곳은 원들로 덮는다
    for (const s of zone.solids().list) if (close(s[0], s[1], s[2] + 0.3)) out.push([s[0], s[1], s[2] + 0.3]);
    for (const s of standing) if (close(...s)) out.push(s);
    return out;
  }

  /** 이 높이와 겉면에서 적에게 남는 빠르기 (1이면 그대로) */
  function slow(height: number, look: number): number {
    const pit = height < -T.slow.from ? 1 - (1 - T.slow.pit) * clamp((-height - T.slow.from) / (T.deep - T.slow.from), 0, 1) : 1;
    return look >> 16 === KIND.mud ? Math.min(pit, T.slow.mud) : pit;
  }

  /** 겨누는 줄이 땅에 처음 닿는 거리(m). 파인 곳이 없으면 y인 평면과 만나는 곳 그대로 */
  function meet(high: ((x: number, z: number) => number) | null, o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, y: number, far: number, relief = false): number {
    const flat = (y - o.y) / d.y; if (!high) return flat;
    // 입체 지면은 수평이나 위를 향한 광선도 막는다. 높이 0 부근으로만 줄이지 않는다.
    if (relief) {
      const t = land(high, o.x, o.y, o.z, o.x + d.x * far, o.y + d.y * far, o.z + d.z * far, y);
      return t < 0 ? far : t * far;
    }
    let was = Math.max(0, (y + T.heap.high + 0.05 - o.y) / d.y); const end = Math.min(far, (y - T.deep - 0.1 - o.y) / d.y), over = (t: number) => o.y + d.y * t - y - high(o.x + d.x * t, o.z + d.z * t);
    for (let t = was; t < end + 0.25; t += 0.25) { if (over(t) <= 0) { let a = was, b = t; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (over(m) <= 0) b = m; else a = m; } return b; } was = t; }
    return Math.min(flat, far);
  }
  // a에서 b로 가는 굵은 것(r)이 땅에 처음 닿는 곳: 0~1, 닿지 않으면 -1. 둔덕은 폭이 0.5 m쯤이라 끝점만 보면 건너뛴다
  function land(high: (x: number, z: number) => number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): number {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2)), over = (t: number) => ay + (by - ay) * t - r - high(ax + (bx - ax) * t, az + (bz - az) * t);
    for (let i = 0; i <= n; i++) if (over(i / n) <= 0) { if (!i) return 0; let a = (i - 1) / n, b = i / n; for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (over(m) <= 0) b = m; else a = m; } return b; }
    return -1;
  }
  return { T, KIND, WAYS, HEAP, wayOf, heapOf, scars, skim, keeps, slow, meet, land };
})();
export default DigRules;
