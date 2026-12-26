/* 물레방앗간의 망령. 시간은 들판의 시간, 판정은 예고를 시작했을 때의 방향을 쓴다.
   기존 방앗간의 파편이나 물때 돌에는 의존하지 않는다. */
type Spot = { x: number; z: number };
type Wall = { pos: Spot; side: Spot; half: number; thick: number; grow(): number };
type Phase = 'rest' | 'spray' | 'sweep' | 'open';
export type Mill = {
  phase: Phase; left: number; face: number; sprays: number; sweep: boolean;
  broken: number; skips: number; diverted: boolean;
};
const NAME = '물레방앗간의 망령', KIND = 'isle-106', POST = 'mill-post';
const AXLE = { x: 9, z: 480 }, LEVER = { x: 9, z: 485 }, CANAL = { x: 12.4, z: 483.5 };
const HP = 410, REST = 1.05, OPEN = 3.2, WEAK = 2, RANGE = 18;
const SPRAY = { time: 1.45, radius: RANGE, damage: 14, arc: 0.31, gap: Math.PI / 3 };
const SWEEP = { time: 1.3, radius: 6.5, damage: 18 };
const KINDS = {
  [KIND]: { name: NAME, hp: HP, speed: 0, radius: 1.75, height: 4.3, firm: 0, gauge: 0 },
  [POST]: { name: '물레 받침', hp: 35, speed: 0, radius: 0.51, height: 2.7, firm: 0, gauge: 0 },
};
const distance = (at: Spot, to = AXLE) => Math.hypot(at.x - to.x, at.z - to.z);
function fresh(): Mill {
  return { phase: 'rest', left: REST, face: 0, sprays: 0, sweep: false, broken: 0, skips: 0, diverted: false };
}
function blocks(w: Wall) {
  const x = CANAL.x - w.pos.x, z = CANAL.z - w.pos.z;
  const d = Math.min(w.half, Math.max(-w.half, w.side.x * x + w.side.z * z));
  return w.grow() >= 0.95 && Math.hypot(x - d * w.side.x, z - d * w.side.z) <= 0.8 + w.thick;
}
function loosen(s: Mill) {
  if (s.broken >= 2) return;
  s.broken++;
  if (s.phase === 'sweep') { s.phase = 'rest'; s.left = REST; }
  else s.skips++;
}
function hit(s: Mill, me: Spot) {
  const r = distance(me), a = Math.atan2(me.x - AXLE.x, me.z - AXLE.z) - s.face;
  if (s.phase === 'sweep') return r <= SWEEP.radius && (r === 0 || Math.cos(a) >= 0);
  if (s.phase !== 'spray' || r > SPRAY.radius) return false;
  const angle = Math.acos(Math.min(1, Math.max(-1, Math.cos(a))));
  return r < 1 || angle <= SPRAY.arc || Math.abs(angle - SPRAY.gap) <= SPRAY.arc;
}
function expose(s: Mill, wall: boolean) {
  s.phase = 'open'; s.left = OPEN; s.sprays = 0; s.diverted ||= wall;
}
// 두 차례 분사 뒤에는 받침을 모두 썼어도 반드시 축이 열린다.
function step(s: Mill, dt: number, hp: number, me: Spot, blocked = false) {
  if (dt <= 0) return 0;
  if (blocked && s.phase !== 'open') { expose(s, true); return 0; }
  if ((s.left -= dt) > 0) return 0;
  const damage = hit(s, me) ? s.phase === 'spray' ? SPRAY.damage : SWEEP.damage : 0;
  if (s.phase === 'rest') {
    s.face = Math.atan2(me.x - AXLE.x, me.z - AXLE.z);
    if (s.sweep && hp <= HP * 0.6) {
      s.sweep = false;
      if (s.skips) { s.skips--; s.left = SWEEP.time; }
      else { s.phase = 'sweep'; s.left = SWEEP.time; }
    } else { s.phase = 'spray'; s.left = SPRAY.time; }
  } else {
    if (s.phase === 'spray') { s.sprays++; s.sweep = true; }
    if (s.sprays >= 2) expose(s, false);
    else { s.phase = 'rest'; s.left = REST; }
  }
  return damage;
}
const MillRules = { NAME, KIND, POST, KINDS, AXLE, LEVER, CANAL, HP, OPEN, WEAK, RANGE, SPRAY, SWEEP, fresh, distance, blocks, loosen, hit, step } as const;
export default MillRules;
