/* 파인 땅의 그림. 건드린 8 m 묶음만 0.25 m 간격의 메시로 바꿔 그리고, 본디 땅에서는 그 자리를 비운다 (field-land.ts의 land.hole).
 * 큰 폭발은 묶음 여럿을 건드리므로 한 프레임에 PER개까지만 만든다. 땅의 높이는 코어에서 바로 읽으므로 그림이 늦어도 걷기와 맞히기는 늦지 않는다.
 * 무엇이 얼마나 파이는지는 dig-rules.ts, 높이 셈은 rust-core/src/terrain.rs, 겉면의 색은 shaders/dig-ground.glsl에 있다.
 */
import DigRules, { type Core, type Dig, type Keep, type Zone } from './dig-rules.ts';

type P = { x: number; z: number };
type Tile = { mesh: any; geo: any; pos: Float32Array; nor: Float32Array; soil: Uint8Array; mark: Uint8Array; h: Float32Array };
const { T, KIND } = DigRules, C = T.chunk, SIDE = 32, W = SIDE + 1, PAD = SIDE + 3; // 한 변의 점: 그리는 것 33, 빛을 셈하려고 둘레를 더한 것 35
const NEAR = 144, STEP = 0.5; // 풀이 읽는 지도: 눈앞의 땅을 따라다니는 72 m. 0.5 m가 한 점

function makeView(land: any, zone: Zone, o: { group: any; phone: boolean; core: () => Core }) {
  const PER = o.phone ? 1 : 2, tiles = new Map<string, Tile>(), spare: Tile[] = [], touched = new Set<string>(), queue = new Map<string, [number, number]>(), bases = new Map<string, Float32Array>(), key = (x: number, z: number) => x + ',' + z;
  const seen = { tiles: 0, waiting: 0, built: 0 }; let healT = 0, nearAt = '', stale = false;
  // three.js는 물체를 만들 때마다 Math.random을 쓴다. 땅을 팠다고 적과 재료의 난수가 밀리지 않게 한다
  function quiet<R>(make: () => R): R { const real = Math.random; let q = (performance.now() * 1000 | 0) % 2147483646 + 1; Math.random = () => (q = q * 48271 % 2147483647) / 2147483647; try { return make(); } finally { Math.random = real; } }
  const px = new Uint8Array(NEAR * NEAR * 4), blank = () => { for (let i = 0; i < px.length; i += 4) { px[i] = 0; px[i + 1] = 128; px[i + 2] = 0; px[i + 3] = 255; } }; blank();
  const { tex, mat, index } = quiet(() => {
    const tex = new THREE.DataTexture(px, NEAR, NEAR, THREE.RGBAFormat); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const idx = new Uint16Array(SIDE * SIDE * 6); let n = 0; for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) { const a = j * W + i; for (const k of [a, a + W, a + 1, a + 1, a + W, a + W + 1]) idx[n++] = k; } // 코어의 높이와 같은 쪽으로 가른 삼각형
    return { tex, mat: land.dugMaterial(), index: new THREE.BufferAttribute(idx, 1) };
  });
  land.U.uDug.value = tex; land.U.uDugAt.value.set(1e6, 1e6);

  // 본디 땅의 높이와 기울기: 2 m마다의 점을 본디 메시와 똑같이 잇는다. 이어진 자리에 틈이 없다
  function baseOf(cx: number, cz: number): Float32Array {
    const k = key(cx, cz), old = bases.get(k); if (old) return old; const out = new Float32Array(W * W * 4), q: number[][] = [];
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) q.push(land.groundPoint(cx * C + i * 2, cz * C + j * 2));
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const a = Math.min(3, i >> 3), b = Math.min(3, j >> 3), u = i / 8 - a, v = j / 8 - b, p = q[b * 5 + a], r = q[b * 5 + a + 1], s = q[(b + 1) * 5 + a], t = q[(b + 1) * 5 + a + 1];
      for (let e = 0; e < 4; e++) out[(j * W + i) * 4 + e] = u + v < 1 ? p[e] + (r[e] - p[e]) * u + (s[e] - p[e]) * v : t[e] + (s[e] - t[e]) * (1 - u) + (r[e] - t[e]) * (1 - v);
    }
    bases.set(k, out); return out;
  }
  function tileNew(): Tile {
    return quiet(() => {
      const geo = new THREE.BufferGeometry(), at = (name: string, a: Float32Array | Uint8Array, n: number, unit = false) => { const b = new THREE.BufferAttribute(a, n, unit); b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, b); };
      const t: Tile = { mesh: null, geo, pos: new Float32Array(W * W * 3), nor: new Float32Array(W * W * 3), soil: new Uint8Array(W * W * 4), mark: new Uint8Array(W * W * 2), h: new Float32Array(W * W) };
      at('position', t.pos, 3); at('normal', t.nor, 3); at('aSoil', t.soil, 4, true); at('aMark', t.mark, 2, true); at('aLow', t.h, 1); geo.setIndex(index); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6.2);
      t.mesh = new THREE.Mesh(geo, mat); t.mesh.matrixAutoUpdate = false; t.mesh.renderOrder = 0.5; o.group.add(t.mesh); return t;
    });
  }
  function drop(cx: number, cz: number) { const k = key(cx, cz), t = tiles.get(k); if (!t) return; tiles.delete(k); t.mesh.visible = false; spare.push(t); land.hole(cx, cz, false); }
  function build(cx: number, cz: number) {
    const d = o.core().digDraw(cx, cz); stale = true; if (!d) { drop(cx, cz); return; }
    const k = key(cx, cz), base = baseOf(cx, cz); let t = tiles.get(k); if (!t) { t = spare.pop() || tileNew(); tiles.set(k, t); t.mesh.visible = true; land.hole(cx, cz, true); }
    for (let j = 0, n = 0; j < W; j++) for (let i = 0; i < W; i++, n++) {
      const a = (j + 1) * PAD + i + 1, h = d[a], s = d[PAD * PAD + n], kind = s >> 16, y = base[n * 4 + 3], ny = base[n * 4 + 1] || 1;
      const nx = base[n * 4] / ny - (d[a + 1] - d[a - 1]) / (2 * T.cell), nz = base[n * 4 + 2] / ny - (d[a + PAD] - d[a - PAD]) / (2 * T.cell), l = Math.hypot(nx, 1, nz);
      t.pos[n * 3] = cx * C + i * T.cell; t.pos[n * 3 + 1] = y + h; t.pos[n * 3 + 2] = cz * C + j * T.cell; t.nor[n * 3] = nx / l; t.nor[n * 3 + 1] = 1 / l; t.nor[n * 3 + 2] = nz / l; t.h[n] = h;
      for (let e = 0; e < 4; e++) t.soil[n * 4 + e] = kind === e + 1 ? 255 : 0; t.mark[n * 2] = s >> 8 & 255; t.mark[n * 2 + 1] = s & 255;
    }
    for (const a of ['position', 'normal', 'aSoil', 'aMark', 'aLow']) t.geo.attributes[a].needsUpdate = true; if (land.relief?.length) t.geo.computeBoundingSphere(); else t.geo.boundingSphere.center.set(cx * C + C / 2, 0, cz * C + C / 2); seen.built++;
  }
  // 코어가 알려 준 묶음을 줄에 세운다
  function gather() { const l = o.core().digDirty(); for (let i = 0; i < l.length; i += 2) { const k = key(l[i], l[i + 1]); touched.add(k); queue.set(k, [l[i], l[i + 1]]); } }

  /** 주인공 둘레의 파인 땅을 풀이 읽을 지도에 옮긴다: 사라진 풀, 높이, 그을음 */
  function nearMap(me: P) {
    const x0 = Math.round(me.x / 4) * 4 - NEAR * STEP / 2, z0 = Math.round(me.z / 4) * 4 - NEAR * STEP / 2, at = key(x0, z0); if (!stale && at === nearAt) return; stale = false; nearAt = at; blank();
    for (const [k, t] of tiles) {
      const [cx, cz] = k.split(',').map(Number), i0 = (cx * C - x0) / STEP, j0 = (cz * C - z0) / STEP; if (i0 + 16 < 1 || j0 + 16 < 1 || i0 >= NEAR - 1 || j0 >= NEAR - 1) continue;
      for (let j = Math.max(1, j0); j <= Math.min(NEAR - 2, j0 + 15); j++) for (let i = Math.max(1, i0); i <= Math.min(NEAR - 2, i0 + 15); i++) {
        const n = (j - j0) * 2 * W + (i - i0) * 2, q = (j * NEAR + i) * 4, w = (m: number) => Math.max(t.mark[m * 2 + 1], t.soil[m * 4], t.soil[m * 4 + 1], t.soil[m * 4 + 2], t.soil[m * 4 + 3]); // 한 점이 0.5 m를 맡으므로 이웃 셋까지 보고 가장 많이 사라진 쪽을 쓴다
        px[q] = Math.max(w(n), w(n + 1), w(n + W), w(n + W + 1)); px[q + 1] = Math.max(0, Math.min(255, Math.round(128 + t.h[n] * 80))); px[q + 2] = Math.max(t.mark[n * 2], t.mark[(n + W + 1) * 2]);
      }
    }
    land.U.uDugAt.value.set(x0 - STEP / 2, z0 - STEP / 2); tex.needsUpdate = true;
  }

  /** 땅의 높이. 파인 곳이 없으면 언제나 0 */
  const near = (x: number, z: number) => touched.size > 0 && touched.has(key(Math.floor(x / C), Math.floor(z / C)));
  const at = (x: number, z: number) => near(x, z) ? o.core().digHeight(x, z) : 0;
  const look = (x: number, z: number) => near(x, z) ? o.core().digLook(x, z) : 0;
  function dig(list: Dig[], standing: Keep[]) { for (const d of list) o.core().dig(d, DigRules.keeps(zone, d, standing)); if (list.length) gather(); }
  /** 모두 메운다. 메운 것이 있으면 true */
  function fill(): boolean { const any = touched.size > 0; o.core().clearDig(); gather(); touched.clear(); return any; }
  function frame(dt: number, me: P): boolean {
    let healed = false;
    if (T.fill === 'time' && touched.size && (healT += dt) >= T.heal) { healT = 0; o.core().healDig(1); gather(); healed = true; if (!o.core().digCount()) touched.clear(); }
    if (queue.size) { const d = (c: [number, number]) => Math.hypot(c[0] * C + 4 - me.x, c[1] * C + 4 - me.z), list = [...queue.values()].sort((a, b) => d(a) - d(b)); for (const [x, z] of list.slice(0, PER)) { queue.delete(key(x, z)); build(x, z); } }
    if (tiles.size || stale) nearMap(me); seen.tiles = tiles.size; seen.waiting = queue.size; return healed;
  }
  /** 들판을 나갈 때: 코어의 땅도 평평하게 되돌려 다른 모드에 남기지 않는다 */
  function off() { fill(); o.core().digDirty(); queue.clear(); touched.clear(); for (const k of [...tiles.keys()]) { const [x, z] = k.split(',').map(Number); drop(x, z); } blank(); stale = false; nearAt = ''; tex.needsUpdate = true; healT = 0; }
  land.dug = at;
  return { T, KIND, seen, near, at, look, dig, fill, frame, off, slow: (x: number, z: number) => near(x, z) ? DigRules.slow(at(x, z), look(x, z)) : 1, get any() { return touched.size > 0; }, flush: () => { while (queue.size) { const [x, z] = queue.values().next().value!; queue.delete(key(x, z)); build(x, z); } } };
}
export default { makeView };
