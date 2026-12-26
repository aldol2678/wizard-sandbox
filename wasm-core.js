/* Hand-made Rust->WebAssembly facade, ABI version 8 (no wasm-bindgen).
 * Every physics rule runs inside house.wasm; only numbers cross the boundary.
 * One world per wasm instance. Failures carry a `code` so the page can say why the game cannot run.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HouseWasmCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ABI_VERSION = 8;
  const EXPECTED = ['tw_abi_version', 'tw_init', 'tw_step', 'tw_block_count', 'tw_block_get',
    'tw_impulse', 'tw_reset', 'tw_layout', 'tw_explode', 'tw_knockback', 'tw_erupt', 'tw_set_block',
    'tw_buf', 'tw_pieces_clear', 'tw_piece_set', 'tw_piece_hull', 'tw_piece_scale', 'tw_piece_place', 'tw_piece_disturb', 'tw_supports',
    'tw_pieces_step', 'tw_pieces_calm', 'tw_pieces_reset', 'tw_snapshot',
    'tw_chunk_new', 'tw_chunk_drop', 'tw_chunk_release', 'tw_chunks_step', 'tw_chunk_get',
    'tw_durability', 'tw_piece_tough', 'tw_piece_wear', 'tw_damage_sphere', 'tw_take_crush', 'tw_out',
    'tw_walls', 'tw_walk', 'tw_ray', 'tw_piece_hp',
    'tw_pillar_new', 'tw_pillar_soft', 'tw_pillar_push', 'tw_pillar_fall', 'tw_pillar_slow', 'tw_pillar_meets', 'tw_pillar_split', 'tw_pillar_drop', 'tw_pillar_release', 'tw_pillars_step',
    'tw_ground_base', 'tw_ground_height', 'tw_dig', 'tw_dig_height', 'tw_dig_look', 'tw_dig_dirty', 'tw_dig_draw', 'tw_dig_heal', 'tw_dig_clear', 'tw_dig_hash', 'tw_dig_steepest', 'tw_dig_count'];

  // code: unsupported (no WebAssembly) | load (could not fetch) | corrupt (not a valid module) | blocked (CSP) | version (wrong ABI)
  const fail = (code, message) => Object.assign(Error(message), { code });

  function makeFacade(wasm) {
    if (!wasm || typeof wasm.tw_abi_version !== 'function') throw fail('version', 'WASM missing: tw_abi_version');
    for (const name of EXPECTED) if (typeof wasm[name] !== 'function') throw fail('version', 'WASM missing: ' + name);
    const abi = wasm.tw_abi_version();
    if (abi !== ABI_VERSION) throw fail('version', 'Rust WASM ABI mismatch: got ' + abi + ', want ' + ABI_VERSION);
    if (!wasm.memory || !(wasm.memory.buffer instanceof ArrayBuffer)) throw fail('version', 'WASM missing: memory');
    wasm.tw_init();
    let memory = new Float64Array(wasm.memory.buffer);
    // Lists cross the boundary through one f64 scratch buffer
    const send = (nums) => { const at = wasm.tw_buf(nums.length); new Float64Array(wasm.memory.buffer, at, nums.length).set(nums); };
    const out = (n) => n ? Array.from(new Float64Array(wasm.memory.buffer, wasm.tw_out(), n)) : [];
    const NONE = [0, 0, 0];
    return {
      mode: 'RUST_WASM',
      abiVersion: () => wasm.tw_abi_version(),
      init: () => wasm.tw_init(),
      reset: () => wasm.tw_reset(),
      layout: (kind) => wasm.tw_layout(kind >>> 0),
      setBlock: (i, x, y, z, qw, qx, qy, qz, hx, hy, hz) =>
        wasm.tw_set_block(i >>> 0, x, y, z, qw, qx, qy, qz, hx, hy, hz),
      step: (dt) => wasm.tw_step(dt),
      blockCount: () => wasm.tw_block_count(),
      blockGet: (i, field) => wasm.tw_block_get(i >>> 0, field >>> 0),
      impulse: (i, vx, vy, vz) => wasm.tw_impulse(i >>> 0, vx, vy, vz),
      explode: (cx, cy, cz, radius, power) => wasm.tw_explode(cx, cy, cz, radius, power),
      knockback: (dx, dy, dz, power) => wasm.tw_knockback(dx, dy, dz, power),
      erupt: (cx, cz, radius, power) => wasm.tw_erupt(cx, cz, radius, power),

      // Pieces: what the page shows. Piece i is always block i.
      clearPieces: () => wasm.tw_pieces_clear(),
      /** nums: home 3, home quat xyzw 4, half 3, mass, scale 3, pos 3, quat xyzw 4, velocity 3, state, disturbed, lift */
      setPiece: (i, nums) => { send(nums); wasm.tw_piece_set(i >>> 0); },
      setHull: (i, points) => { send(points.flat()); wasm.tw_piece_hull(i >>> 0, points.length); },
      setScale: (i, x, y, z) => wasm.tw_piece_scale(i >>> 0, x, y, z),
      placePiece: (i) => wasm.tw_piece_place(i >>> 0),
      disturb: (i) => wasm.tw_piece_disturb(i >>> 0),
      /** lists[i]: the pieces that hold up piece i; -1 / -2 = a removed piece that had collapsed / was still standing */
      setSupports: (lists) => { send(lists.flatMap(l => [l.length, ...l])); wasm.tw_supports(lists.length); },
      stepPieces: (dt) => wasm.tw_pieces_step(dt),
      calmPieces: () => wasm.tw_pieces_calm(),
      resetPieces: () => wasm.tw_pieces_reset(),
      /** Calls fn(m, at) for each piece that changed since the last call. m[at]: piece number, then pos 3, quat xyzw 4,
       *  velocity 3, state, disturbed. One boundary crossing however many pieces changed. fn must not call the engine. */
      eachChanged: (fn) => {
        const at = wasm.tw_snapshot() / 8;
        if (memory.buffer !== wasm.memory.buffer) memory = new Float64Array(wasm.memory.buffer); // growing the memory detaches the old view
        for (let k = 0, n = memory[at]; k < n; k++) fn(memory, at + 1 + k * 13);
      },

      // Chunks: pieces cut loose by Cleave that move as one rigid body.
      /** pieces: piece numbers, corners: world points, sup: cut face { n, o, lower: [points], upper: [points] } or null. Returns the id. */
      newChunk: (pieces, corners, sup, V, W) => {
        const { n, o, lower, upper } = sup || { n: NONE, o: NONE, lower: [], upper: [] };
        send([V, W, n, o, pieces, ...corners, ...lower, ...upper].flat());
        return wasm.tw_chunk_new(pieces.length, corners.length, lower.length, upper.length);
      },
      dropChunk: (id) => wasm.tw_chunk_drop(id),
      /** random: called three times per piece */
      releaseChunk: (id, pieces, spread, random) => { send(Array.from({ length: pieces * 3 }, () => random())); wasm.tw_chunk_release(id, spread); },
      stepChunks: (dt) => wasm.tw_chunks_step(dt),
      chunkGet: (id, field) => wasm.tw_chunk_get(id, field >>> 0),

      // Durability and crush: off unless the page turns them on (invasion mode)
      setDurability: (on) => wasm.tw_durability(on ? 1 : 0),
      setTough: (i, tough, guard) => wasm.tw_piece_tough(i >>> 0, tough, guard),
      /** Wears one piece down. own: the player's own spell. Returns true when the piece is loose. */
      wear: (i, damage, own) => wasm.tw_piece_wear(i >>> 0, damage, own ? 1 : 0) === 1,
      /** Wears down the pieces in a sphere and blasts the loose ones. Returns the numbers of the pieces that broke. */
      damageSphere: (cx, cy, cz, radius, damage, power, own) => out(wasm.tw_damage_sphere(cx, cy, cz, radius, damage, power, own ? 1 : 0)),
      /** targets: [id, x, y, z (feet), radius, height] each. Returns the crush damage for each target. */
      takeCrush: (targets) => { if (!targets.length) return []; send(targets.flat()); wasm.tw_take_crush(targets.length); return out(targets.length); },

      // Fixed walls: none unless the page sets them (dungeon)
      /** boxes: [x0, y0, z0, x1, y1, z1] each. An empty list turns walls off. */
      setWalls: (boxes) => { send(boxes.flat()); wasm.tw_walls(boxes.length); },
      /** Walks an upright body from its feet. Returns [x, y, z, floor height, bumped]. */
      walk: (x, y, z, dx, dy, dz, r, h, step) => { wasm.tw_walk(x, y, z, dx, dy, dz, r, h, step); return out(5); },
      /** What a ball meets first between two points: [how far 0..1 or -1, piece number or -1 for a wall] */
      ray: (ax, ay, az, bx, by, bz, r) => { wasm.tw_ray(ax, ay, az, bx, by, bz, r); return out(2); },
      /** Durability left, for the cracks */
      toughLeft: (i) => wasm.tw_piece_hp(i >>> 0),

      // Pillars: upright stacks that lean and topple about the edge of their foot. None unless the page makes them (field)
      /** pieces: piece numbers. lean: direction x angle. up: 0 = rises out of the ground. Returns the id (0 = rejected). */
      newPillar: (pieces, round, lx, lz, ease, up) => { send(pieces); return wasm.tw_pillar_new(pieces.length, round ? 1 : 0, lx, lz, ease, up); },
      softPillar: (id, soft) => wasm.tw_pillar_soft(id, soft),
      pushPillar: (id, dx, dz, to, least) => wasm.tw_pillar_push(id, dx, dz, to, least),
      fallPillar: (id, dx, dz, spin) => wasm.tw_pillar_fall(id, dx, dz, spin) === 1,
      slowPillar: (id, k) => wasm.tw_pillar_slow(id, k),
      pillarMeets: (id, dx, dz) => wasm.tw_pillar_meets(id, dx, dz),
      /** Cuts a standing pillar above its k lowest pieces. Returns the id of the upper part (0 = rejected) */
      splitPillar: (id, k) => wasm.tw_pillar_split(id, k >>> 0),
      dropPillar: (id) => wasm.tw_pillar_drop(id),
      releasePillar: (id, pieces, spread, random) => { send(Array.from({ length: pieces * 3 }, () => random())); wasm.tw_pillar_release(id, spread); },
      /** Returns 14 numbers per pillar (see tw_pillars_step in lib.rs) in one flat list */
      stepPillars: (dt) => out(wasm.tw_pillars_step(dt) * 14),

      // Dug ground: flat until something digs (field). It outlives clearPieces and resetPieces; only clearDig and init forget it
      /** d: { ax, az, bx, bz, r, deep, most, rim, kind, soot, sootR, worn, wornR } in meters. keep: [x, z, radius] circles that stay as they are */
      dig: (d, keep) => { send([d.ax, d.az, d.bx, d.bz, d.r, d.deep, d.most, d.rim, d.kind, d.soot, d.sootR, d.worn, d.wornR].concat(...keep)); wasm.tw_dig(keep.length); },
      setGround: points => { send(points); wasm.tw_ground_base(); },
      groundHeight: (x, z) => wasm.tw_ground_height(x, z),
      digHeight: (x, z) => wasm.tw_dig_height(x, z),
      /** kind * 65536 + soot * 256 + worn grass of the nearest point */
      digLook: (x, z) => wasm.tw_dig_look(x, z),
      /** Chunks to draw again since the last call: [x, z] each, in one flat list */
      digDirty: () => out(wasm.tw_dig_dirty() * 2),
      /** 35 x 35 heights then 33 x 33 surfaces, or null for an untouched chunk. The view is only good until the next call */
      digDraw: (cx, cz) => wasm.tw_dig_draw(cx, cz) ? new Float64Array(wasm.memory.buffer, wasm.tw_out(), 35 * 35 + 33 * 33) : null,
      healDig: (by) => wasm.tw_dig_heal(by),
      clearDig: () => wasm.tw_dig_clear(),
      digHash: () => wasm.tw_dig_hash() >>> 0,
      digSteepest: () => wasm.tw_dig_steepest(),
      digCount: () => wasm.tw_dig_count(),
    };
  }

  /** Browser loader: fetch + WebAssembly.instantiate, no import object needed. Throws on any failure. */
  async function load(url) {
    if (typeof WebAssembly !== 'object') throw fail('unsupported', 'WebAssembly is not available');
    let bytes, instance;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw Error('HTTP ' + res.status);
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e) { throw fail('load', 'fetch ' + url.slice(0, 48) + ' -> ' + e.message); }
    if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
      throw fail('corrupt', url.slice(0, 48) + ' is not a WebAssembly binary');
    }
    // CSP and a broken module are both reported as CompileError; browsers name the policy in the message
    try { ({ instance } = await WebAssembly.instantiate(bytes, {})); }
    catch (e) { throw fail(/unsafe-eval|content security policy|\bCSP\b/i.test(e.message) ? 'blocked' : 'corrupt', e.message); }
    return makeFacade(instance.exports);
  }

  return { makeFacade, load, ABI_VERSION, EXPECTED };
});
