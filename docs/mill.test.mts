import assert from 'node:assert/strict';
import test from 'node:test';
import M from '../src/mill-rules.ts';

const at = (a = 0, r = 5) => ({ x: M.AXLE.x + Math.sin(a) * r, z: M.AXLE.z + Math.cos(a) * r });
test('분사 방향은 예고에 고정되고 줄무늬 사이와 뒤는 안전하다', () => {
  const s = M.fresh();
  M.step(s, s.left, 410, at(Math.PI));
  assert.equal(s.left, 1.45);
  for (const a of [-1, 0, 1]) assert.ok(M.hit(s, at(Math.PI + a * M.SPRAY.gap)));
  assert.ok(!M.hit(s, at()));
  assert.ok(!M.hit(s, at(Math.PI, M.RANGE + .1)));
  assert.equal(M.step(s, s.left, 410, at(Math.PI - M.SPRAY.gap / 2)), 0);
  M.step(s, s.left, 410, at());
  assert.equal(M.step(s, s.left, 410, at()), 14);
  assert.equal(s.phase, 'open'); assert.equal(s.left, 3.2);
});
test('체력 60%에서 안쪽 반원을 쓴다. 받침 하나는 쓸기 한 번만 막는다', () => {
  const s = M.fresh(), next = () => M.step(s, s.left, 246, at());
  next(); next(); next();
  assert.equal(s.phase, 'sweep'); assert.equal(s.left, 1.3);
  assert.ok(!M.hit(s, at(Math.PI))); assert.ok(!M.hit(s, at(0, 7))); assert.ok(M.hit(s, at(.8)));
  M.loosen(s); assert.equal(s.phase, 'rest');
  M.loosen(s); assert.equal(s.skips, 1);
  next(); next(); assert.equal(s.phase, 'open');
  next(); next(); assert.equal(s.skips, 0); assert.equal(s.phase, 'rest');
  next(); next(); next(); assert.equal(s.phase, 'sweep');
  M.loosen(s); assert.equal(next(), 18);
});
test('실제 벽의 선분, 성장과 거리를 확인하고 한 번 열린 축의 시간은 연장하지 않는다', () => {
  const w = { pos: { ...M.CANAL, x: M.CANAL.x - 1.8 }, side: { x: 1, z: 0 }, half: 2, thick: .2, grow: () => 1 };
  assert.ok(M.blocks(w));
  assert.ok(!M.blocks({ ...w, side: { x: 0, z: 1 } })); assert.ok(!M.blocks({ ...w, grow: () => .1 }));
  const s = M.fresh(); M.step(s, s.left, 410, at());
  assert.equal(M.step(s, s.left, 410, at(), true), 0);
  assert.equal(s.phase, 'open'); assert.equal(s.left, 3.2);
  M.step(s, 0, 410, at()); assert.equal(s.left, 3.2);
  M.step(s, 1, 410, at(), true); assert.equal(s.left, 2.2);
  M.step(s, s.left, 410, at()); assert.equal(s.phase, 'rest');
});
