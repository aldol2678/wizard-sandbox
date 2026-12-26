/* 마법 그림을 본체에 잇는 자리: 자유 모드, 침략, 사격장. 그리는 것은 모두 공용 엔진(vfx.ts)이고, 여기서는 게임의 값(속성, 형태, 모은 정도, 자리, 판정 범위)을 엔진에 옮겨 적기만 한다.
   방(던전, 들판)은 dungeon-view.js가 같은 엔진에 잇는다. 그쪽과 이름을 맞춘 것(splash, dress, bolt, pool, trail, castFlash)은 본체가 어느 쪽인지 가리지 않고 부른다.
   게임의 난수(Math.random)를 쓰지 않는다 */
import Vfx from './vfx.ts';
import type { Craft, CraftInfo, V3 } from './vfx.ts';

type Fx = InstanceType<typeof Vfx.SpellFx>;
type Cast = { plan: { prop: string; form: string; count: number }; c: number };
const REST: V3 = { x: 0, y: 0, z: 0 }, DAY = { amb: { x: 0.6, y: 0.64, z: 0.7 }, sun: { x: 0.72, y: 0.67, z: 0.56 } }; // 한낮의 하늘빛과 햇빛 (화면 색의 배수)
/* 옛 주문 일곱이 엔진의 어느 속성, 어느 형태인가. 새 주문이 생기면 한 줄 더한다 */
const OLD: Record<string, [string, string]> = { fire: ['fire', 'bolt'], water: ['water', 'bolt'], wind: ['wind', 'blade'], earth: ['earth', 'bolt'], steam: ['steam', 'bolt'], firestorm: ['storm', 'whirl'], lava: ['lava', 'erupt'] };

let fx: Fx | null = null, home: any = null, painted = false; // home: 엔진이 돌아올 자리. 장면에 늘 있어서, 방에 다녀와도 장면의 차례가 그대로다
const cell = (): number => Vfx.cell(IS_TOUCH), tier = (): number => Vfx.tier(gfx.particles, IS_TOUCH);
/* 언덕은 세로로 눌린 구다. 비탈에 맞은 마법의 파편이 비탈에 떨어진다 */
function ground(x: number, z: number): number { let y = 0; for (const h of hillMeshes) { const c = h.position, r = h.geometry.parameters.radius, q = r * r - (x - c.x) ** 2 - (z - c.z) ** 2; if (q > 0) y = Math.max(y, c.y + 0.78 * Math.sqrt(q)); } return y; }
/* 엔진을 이 장면에 둔다. 방에 들어가면 방이 가져가고, 나오면 여기서 다시 데려온다 */
function open(): Fx {
  if (!fx) fx = Vfx.make({ tier: tier(), cell: cell() }); if (home && fx.group.parent === home) return fx;
  if (!home) scene.add(home = Vfx.quiet(() => new THREE.Group())); home.add(fx.group); fx.reset(); fx.world({ ground, light: { amb: DAY.amb, dir: sun.position, sun: DAY.sun }, first: true }); return fx;
}
const engine = (): Fx => (rule.room ? fx = Vfx.make({ tier: tier(), cell: cell() }) : open());
const handK = (): number => (shop.open ? 1 : 0.4 * wandBase.s); // 1인칭의 손끝은 눈앞이라 작게 그린다
/* 지금 고른 마법. 가르기와 빈 칸은 없음 */
function picked(): [string, string] | null { const p = curPlan(); if (p) return [p.prop, p.form]; const s = rule.crafted ? null : SPELLS[curSpell]; return s && OLD[s.id] || null; }
const both = (a: Craft, b: Craft): { stop(): void } => ({ stop() { a.stop(); b.stop(); } });

/* 매 프레임. dt는 느리게 보기까지 곱한 시간, wall은 진짜 시간 */
const at0 = { x: 0, y: 0, z: 0 };
function step(dt: number, wall: number): void {
  if (!painted) { painted = Vfx.paint(cell()); if (painted) renderer.initTexture(open().atlas.tex); } // 시작 화면이 떠 있는 동안 입자 그림을 한 칸씩 미리 그린다
  const f = open(), mine = charging && playing ? picked() : null; f.setTier(tier()); f.opts.flash = !Settings.get('eyes.flash'); f.opts.shake = Settings.get('eyes.shake'); f.opts.freeze = false; f.hero(0, -99, 0, shop.open ? 0.55 : 0);
  if (mine) { const m = craftKit && craftKit.mark, aim = m && m.visible; if (aim) { at0.x = m.position.x; at0.z = m.position.z; } f.gather({ prop: mine[0], form: mine[1], c: charge, tip: wandTipWorld(), dir: aimDir(), aim: aim ? at0 : null, r: aim ? m.scale.x : 2.4, k: handK() }); } else f.gather(null);
  if (f.busy) f.update(dt, wall);
}
/* 처음 쏠 때 끊기지 않게 셰이더를 미리 번역한다. 본체의 warmShaders가 부른다. 그리기는 첫 화면이 나오기 전에 한 번만 (뒤에 하면 화면이 한 번 빈다) */
let warmed = false;
function warm(): void { if (rule.room) return; const f = open(); if (warmed) return; warmed = true; f.layers.warm(() => renderer.render(f.group, camera)); }
/* 되돌리기: 남은 그림을 모두 지운다 */
function clear(): void { if (fx && home && fx.group.parent === home) fx.reset(); }

/* ---- 시전 ---- */
function castFlash(c: number): void { const q = picked(); if (q) engine().launch({ prop: q[0], form: q[1], c, tip: wandTipWorld(), dir: aimDir(), k: handK() }); }
/* 손이 아닌 데서 나가는 것: 공방의 시험 사격, 사격장의 시범 */
function muzzle(plan: Cast['plan'], tip: V3, dir: V3): void { engine().launch({ prop: plan.prop, form: plan.form, c: 1, tip, dir, k: 1 }); }

/* ---- 옛 주문 일곱 (자유 모드와 첫 침략) ---- */
const as = (id: string): [string, string] => OLD[id] || ['fire', 'bolt'];
const fly = (id: string, o: Omit<CraftInfo, 'prop' | 'form'>): Craft => engine().craft({ prop: as(id)[0], form: as(id)[1], ...o });
function hit(id: string, c: number, at: V3, r: number, dir?: V3, size = 1): void { const [prop, form] = as(id); engine().impact({ prop, form: size >= 1 ? form : 'bolt', c, at, r, dir, size, grass: at.y < 0.6 }); }

/* ---- 공방 마법: 방의 것(dungeon-view.js)과 이름이 같다 ---- */
function splash(cast: Cast, at: V3, r: number, size: number, dir?: V3): void { const { prop, form, count } = cast.plan; engine().impact({ prop, form: size >= 1 || form === 'wall' && dir ? form : 'bolt', c: cast.c, at, r, dir, size, grass: (!rule.room || !!rule.field) && at.y < 1.6, share: count > 1 ? 0.6 : 1 }); }
/* u가 살아 있는 동안 그 자리의 그림을 맡는다. u가 사라질 때 본체의 dropCraft가 멈춘다 */
function dress<T extends { fx?: { stop(): void } | null }>(u: T, kind: string, cast: Cast, o: Omit<CraftInfo, 'prop' | 'form' | 'c' | 'vel'> & { vel?: V3 }): T { if (rule.field && kind === 'wall' && cast.plan.prop === 'plant') Object.assign(u, { millWall: { cast, o } }); u.fx = engine().craft({ prop: cast.plan.prop, form: kind, c: cast.c, vel: REST, ...o }); return u; }
function bolt(from: V3, to: V3, prop: string, w = 0.16): void { engine().beam(from, to, prop, w, 0.3); }
const trail = (at: V3, r: number, prop: string, life: number): { stop(): void } => engine().zone(prop, at, r, life);
const pool = (at: V3, r: number, life: number = WorkshopRules.LAVA_POOL.life): { stop(): void } => trail(at, r, 'lava', life);
/* 덫: 떠 있는 알 하나와, 걸리는 자리를 도는 테두리. ring()은 테두리의 짙음 */
function trap(cast: Cast, kind: string, o: { pos: V3; vel: V3; size: number; at: V3; r: number; ring: () => number }): { stop(): void } { const f = engine(), base = { prop: cast.plan.prop, c: 0.4, vel: REST, quiet: true }; return both(f.craft({ ...base, form: kind, pos: o.pos, vel: o.vel, size: o.size }), f.craft({ ...base, form: 'erupt', pos: o.at, size: o.r, wait: o.ring })); }
/* 옮아가는 줄기: 번개는 꺾인 줄로, 나머지는 속성의 빛살로 */
function zap(from: V3, to: V3, prop: string): void { const f = engine(); f.beam(from, to, prop, 0.1, 0.18); f.impact({ prop, form: 'bolt', c: 0.3, at: to, r: 0.9, size: 0.35 }); }
/* 밀쳐 내는 고리 하나 */
function shove(prop: string, at: V3, r: number): void { const f = engine(), row = Vfx.R.recipe(prop).skin.row; f.stamp('ring', row, at.x, at.z, r, r, 0, 0.42, 0.95); f.puffs([{ at: 'low', art: 'smoke', row: 'dust', n: 12, v: [0.8, 1.3], size: [0.4, 0.8], grow: 1.7, life: [0.4, 0.9], drag: 3.4, alpha: 0.4, heat: [0.8, 0.5] }], at, r); }
/* 눈을 가리는 구름 (홀씨주머니): 자리에 머무는 뿌연 것과 떠도는 홀씨 */
function haze(at: V3, r: number, life: number): void { engine().puffs([{ at: 'mote', art: 'smoke', row: 'leaf', n: 16, v: [0.1, 0.35], size: [1, 1.6], grow: 1.5, life: [life * 0.5, life * 0.9], drag: 1.6, alpha: 0.5, heat: [0.7, 0.45] }, { at: 'mote', art: 'glow', row: 'leaf', n: 14, v: [0.1, 0.4], size: [0.05, 0.1], life: [life * 0.4, life * 0.9], g: 0.1, drag: 1.2, alpha: 0.9, heat: [0.95, 0.7] }], { x: at.x, y: at.y + 0.6, z: at.z }, r); }

/* ---- 가르기 ----
   겨누는 동안 색이 빠지고 벨 자리만 빛난다. 벤 뒤에는 0.3초의 정적이 지나고 단면이 빛난다. 벨 자리의 한가운데와 길이는 게임의 절단선(cleavePreview)에서 얻는다 */
let seam: { at: V3; half: number } | null = null; const N = { x: 0, y: 0, z: 0 };
function measure(): void {
  const g = cleavePreview.geometry, a = g.attributes.position.array, n = g.drawRange.count, k = Math.max(3, Math.ceil(n / 240) * 3); let m = 0, x = 0, y = 0, z = 0, far = 0;
  for (let i = 0; i < n * 3; i += k) { x += a[i]; y += a[i + 1]; z += a[i + 2]; m++; } if (!m) { seam = null; return; } x /= m; y /= m; z /= m;
  for (let i = 0; i < n * 3; i += k) far = Math.max(far, Math.hypot(a[i] - x, a[i + 1] - y, a[i + 2] - z)); seam = { at: { x, y, z }, half: Math.min(9, Math.max(1.4, far)) };
}
const across = (n: number[]): V3 => { N.x = n[0]; N.y = n[1]; N.z = n[2]; return { ...N }; };
/* 매 프레임: 선을 긋는 동안 그 자리를 보여 준다 */
function cleaving(): void {
  if (!cleave.on || !cleave.plan || !cleavePreview.visible) { if (fx && fx.aiming) fx.cleaveAim(null); return; } measure(); if (!seam) return;
  const c = Math.min(1, Math.hypot(cleave.bx - cleave.ax, cleave.by - cleave.ay) / (0.55 * Math.min(innerWidth, innerHeight))); engine().cleaveAim({ at: seam.at, n: across(cleave.plan.plane.n), from: camera.position, half: seam.half, c });
}
/* 벤 순간. secs: 단면들(점의 줄) */
function cut(plan: { plane: { n: number[] }; secs: number[][][] }): void {
  measure(); if (!seam) return; const f = engine(), step2 = Math.max(1, Math.ceil(plan.secs.length / 24)); f.cleaveCut({ at: seam.at, n: across(plan.plane.n), from: { ...camera.position }, half: seam.half, c: 1 });
  for (let i = 0; i < plan.secs.length; i += step2) { const s = plan.secs[i], v = s[s.length >> 1]; f.puffs([{ at: 'core', art: 'spark', row: 'cut', n: 3, v: [0.3, 1], size: [0.03, 0.06], life: [0.5, 1], wait: [0.02, 0.32], g: -3, drag: 1, stretch: 1.4, heat: [1, 0.6] }], { x: v[0], y: v[1], z: v[2] }, 0.9); }
}

export default {
  step, warm, clear, castFlash, muzzle, fly, hit, splash, dress, bolt, trail, pool, trap, zap, shove, haze, cleaving, cut, OLD,
  get fx(): Fx | null { return fx; },
  /* 마지막 착탄이 번쩍여도 됐는가: 게임의 진짜 빛도 1초에 세 번을 넘기지 않는다 */
  get flashed(): boolean { return !fx || fx.flashed; },
};
