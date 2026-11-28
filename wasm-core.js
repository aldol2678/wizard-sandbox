/* Hand-made Rust->WebAssembly facade, ABI version 2 (no wasm-bindgen).
 * Every physics rule runs inside house.wasm; only numbers cross the boundary.
 * Exposes the same API shape as fallback.js. One world per wasm instance.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HouseWasmCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ABI_VERSION = 2;
  const EXPECTED = ['tw_abi_version', 'tw_init', 'tw_step', 'tw_block_count', 'tw_block_get',
    'tw_impulse', 'tw_reset', 'tw_layout', 'tw_explode', 'tw_knockback', 'tw_erupt', 'tw_set_block'];

  function makeFacade(wasm) {
    if (!wasm || typeof wasm.tw_abi_version !== 'function') throw Error('WASM missing: tw_abi_version');
    for (const name of EXPECTED) if (typeof wasm[name] !== 'function') throw Error('WASM missing: ' + name);
    const abi = wasm.tw_abi_version();
    if (abi !== ABI_VERSION) throw Error('Rust WASM ABI mismatch: got ' + abi + ', want ' + ABI_VERSION);
    wasm.tw_init();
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
    };
  }

  /** Browser loader: fetch + WebAssembly.instantiate, no import object needed. Throws on any failure. */
  async function load(url) {
    if (typeof WebAssembly !== 'object') throw Error('WebAssembly is not available');
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw Error('fetch ' + url + ' -> HTTP ' + res.status);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
      throw Error(url + ' is not a WebAssembly binary');
    }
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return makeFacade(instance.exports);
  }

  return { makeFacade, load, ABI_VERSION, EXPECTED };
});
