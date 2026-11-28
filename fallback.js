/* Pure-JS fallback engine for the wizard sandbox destruction physics (v2).
 * Mirrors rust-core/src/physics.rs operation by operation: same constants,
 * same operations in the same order, so results match the WASM build.
 * Used only when house.wasm cannot be loaded; the page then shows JS_FALLBACK.
 * Rotating rigid bodies, support graph + fall delay, static/active/sleep.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HouseFallback = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const GRAV = 16.5;
  const DT = 1 / 60;
  const MAX_SUBSTEPS = 3;
  const MAX_DT = 0.05;
  const RESTITUTION = 0.2;
  const BLOCK_RESTITUTION = 0.1;
  const BOUNCE_MIN_SPEED = 1.0;
  const GROUND_FRICTION = 6.0;
  const ANG_DAMP = 0.2;
  const SPHERE_K = 0.72;
  const POS_SLOP = 0.001;
  const POS_CORRECTION = 0.8;
  const ITERATIONS = 4;
  const SLEEP_LIN = 0.08;
  const SLEEP_ANG = 0.35;
  const SLEEP_TIME = 0.5;
  const FALL_DELAY = 0.12;
  const SUPPORT_GAP = 0.06;
  const WAKE_SPEED = 0.5;
  const ST_STATIC = 0, ST_ACTIVE = 1, ST_SLEEP = 2;
  const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'qw', 'qx', 'qy', 'qz', 'wx', 'wy', 'wz', 'state', 'hx', 'hy', 'hz'];
  const abs = (v) => (v < 0 ? -v : v);

  function quatRows(qw, qx, qy, qz) {
    const r00 = 1 - 2 * (qy * qy + qz * qz);
    const r01 = 2 * (qx * qy - qz * qw);
    const r02 = 2 * (qx * qz + qy * qw);
    const r10 = 2 * (qx * qy + qz * qw);
    const r11 = 1 - 2 * (qx * qx + qz * qz);
    const r12 = 2 * (qy * qz - qx * qw);
    const r20 = 2 * (qx * qz - qy * qw);
    const r21 = 2 * (qy * qz + qx * qw);
    const r22 = 1 - 2 * (qx * qx + qy * qy);
    return [r00, r01, r02, r10, r11, r12, r20, r21, r22];
  }

  function rotate(qw, qx, qy, qz, vx, vy, vz) {
    const r = quatRows(qw, qx, qy, qz);
    return [
      r[0] * vx + r[1] * vy + r[2] * vz,
      r[3] * vx + r[4] * vy + r[5] * vz,
      r[6] * vx + r[7] * vy + r[8] * vz,
    ];
  }

  function rotateT(qw, qx, qy, qz, vx, vy, vz) {
    const r = quatRows(qw, qx, qy, qz);
    return [
      r[0] * vx + r[3] * vy + r[6] * vz,
      r[1] * vx + r[4] * vy + r[7] * vz,
      r[2] * vx + r[5] * vy + r[8] * vz,
    ];
  }

  function invInertiaApply(b, vx, vy, vz) {
    const ix = 12 / (b.hy * b.hy + b.hz * b.hz);
    const iy = 12 / (b.hx * b.hx + b.hz * b.hz);
    const iz = 12 / (b.hx * b.hx + b.hy * b.hy);
    const body = rotateT(b.qw, b.qx, b.qy, b.qz, vx, vy, vz);
    return rotate(b.qw, b.qx, b.qy, b.qz, body[0] * ix, body[1] * iy, body[2] * iz);
  }

  function aabbHalf(b) {
    const r = quatRows(b.qw, b.qx, b.qy, b.qz);
    return [
      abs(r[0]) * b.hx + abs(r[1]) * b.hy + abs(r[2]) * b.hz,
      abs(r[3]) * b.hx + abs(r[4]) * b.hy + abs(r[5]) * b.hz,
      abs(r[6]) * b.hx + abs(r[7]) * b.hy + abs(r[8]) * b.hz,
    ];
  }

  function lowestCorners(b) {
    const corners = [];
    let minY = Infinity;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const c = rotate(b.qw, b.qx, b.qy, b.qz, sx * b.hx, sy * b.hy, sz * b.hz);
          corners.push(c);
          if (c[1] < minY) minY = c[1];
        }
      }
    }
    let sxSum = 0, sySum = 0, szSum = 0, count = 0;
    for (const c of corners) {
      if (c[1] <= minY + 0.01) {
        sxSum += c[0];
        sySum += c[1];
        szSum += c[2];
        count += 1;
      }
    }
    return [minY, sxSum / count, sySum / count, szSum / count];
  }

  function closestPointOnBox(b, px, py, pz) {
    const l = rotateT(b.qw, b.qx, b.qy, b.qz, px - b.x, py - b.y, pz - b.z);
    let cx = l[0];
    if (cx > b.hx) cx = b.hx;
    if (cx < -b.hx) cx = -b.hx;
    let cy = l[1];
    if (cy > b.hy) cy = b.hy;
    if (cy < -b.hy) cy = -b.hy;
    let cz = l[2];
    if (cz > b.hz) cz = b.hz;
    if (cz < -b.hz) cz = -b.hz;
    const w = rotate(b.qw, b.qx, b.qy, b.qz, cx, cy, cz);
    return [b.x + w[0], b.y + w[1], b.z + w[2]];
  }

  function cross(ax, ay, az, bx, by, bz) {
    return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  }

  function radius(b) {
    return SPHERE_K * Math.sqrt(b.hx * b.hx + b.hy * b.hy + b.hz * b.hz);
  }

  function createEngine() {
    let blocks = [];

    function makeBlock(x, y, z, hx, hy, hz) {
      return {
        x, y, z, qw: 1, qx: 0, qy: 0, qz: 0,
        vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
        hx, hy, hz, state: ST_STATIC, fall_timer: 0, sleep_timer: 0,
        home_x: x, home_y: y, home_z: z, home_qw: 1, home_qx: 0, home_qy: 0, home_qz: 0,
      };
    }

    function add(x, y, z, hx, hy, hz) {
      blocks.push(makeBlock(x, y, z, hx, hy, hz));
    }

    function layout(kind) {
      blocks = [];
      if (kind === 0) {
        for (let i = 0; i < 12; i++) add(0, 0.25 + 0.5 * i, 0, 0.5, 0.25, 0.5);
      } else if (kind === 2) {
        for (let row = 0; row < 21; row++) {
          for (let col = 0; col < 21; col++) {
            add((col - 10) * 1.05, 0.25, (row - 10) * 1.05, 0.5, 0.25, 0.5);
          }
        }
      } else {
        for (let layer = 0; layer < 4; layer++) {
          const y = 0.25 + 0.5 * layer;
          for (let x = -3; x <= 2; x++) {
            add(x, y, -2, 0.5, 0.25, 0.5);
            if (!(layer < 2 && x === 0)) add(x, y, 1, 0.5, 0.25, 0.5);
          }
          for (let z = -1; z <= 0; z++) {
            add(-3, y, z, 0.5, 0.25, 0.5);
            add(2, y, z, 0.5, 0.25, 0.5);
          }
        }
        for (let x = -3; x <= 2; x++) {
          for (let z = -2; z <= 1; z++) add(x, 2.25, z, 0.5, 0.25, 0.5);
        }
        for (let layer = 0; layer < 6; layer++) {
          const y = 0.25 + 0.5 * layer;
          add(4, y, -1, 0.5, 0.25, 0.5);
          add(5, y, -1, 0.5, 0.25, 0.5);
          add(4, y, 0, 0.5, 0.25, 0.5);
          add(5, y, 0, 0.5, 0.25, 0.5);
        }
      }
    }

    function reset() {
      for (const b of blocks) {
        b.x = b.home_x;
        b.y = b.home_y;
        b.z = b.home_z;
        b.qw = b.home_qw;
        b.qx = b.home_qx;
        b.qy = b.home_qy;
        b.qz = b.home_qz;
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.wx = 0;
        b.wy = 0;
        b.wz = 0;
        b.state = ST_STATIC;
        b.fall_timer = 0;
        b.sleep_timer = 0;
      }
    }

    function setBlock(i, x, y, z, qw, qx, qy, qz, hx, hy, hz) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)
        || !Number.isFinite(qw) || !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz)
        || !Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)
        || hx <= 0 || hy <= 0 || hz <= 0) return;
      const b = makeBlock(x, y, z, hx, hy, hz);
      b.qw = qw;
      b.qx = qx;
      b.qy = qy;
      b.qz = qz;
      b.home_qw = qw;
      b.home_qx = qx;
      b.home_qy = qy;
      b.home_qz = qz;
      if (i === blocks.length) blocks.push(b);
      else if (i < blocks.length) blocks[i] = b;
    }

    function wake(i) {
      const b = blocks[i];
      if (b.state !== ST_ACTIVE) {
        b.state = ST_ACTIVE;
        b.sleep_timer = 0;
        b.fall_timer = 0;
      }
    }

    function impulse(i, vx, vy, vz) {
      if (i >= blocks.length || !Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) return;
      wake(i);
      const b = blocks[i];
      b.vx += vx;
      b.vy += vy;
      b.vz += vz;
    }

    function explode(cx, cy, cz, r, power) {
      if (r <= 0 || power === 0) return;
      const n = blocks.length;
      for (let i = 0; i < n; i++) {
        const b = blocks[i];
        const dx = b.x - cx, dy = b.y - cy, dz = b.z - cz;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < r) {
          const falloff = 1 - dist / r;
          let nx, ny, nz;
          if (dist > 0) { nx = dx / dist; ny = dy / dist; nz = dz / dist; }
          else { nx = 0; ny = 1; nz = 0; }
          wake(i);
          const bb = blocks[i];
          bb.vx += nx * power * falloff;
          bb.vy += ny * power * falloff + power * 0.35 * falloff;
          bb.vz += nz * power * falloff;
        }
      }
    }

    function knockback(dx, dy, dz, power) {
      if (power === 0) return;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len === 0 || !Number.isFinite(len)) return;
      const nx = dx / len, ny = dy / len, nz = dz / len;
      for (let i = 0; i < blocks.length; i++) {
        wake(i);
        const b = blocks[i];
        b.vx += nx * power;
        b.vy += ny * power;
        b.vz += nz * power;
      }
    }

    function erupt(cx, cz, r, power) {
      if (r <= 0 || power === 0) return;
      const n = blocks.length;
      for (let i = 0; i < n; i++) {
        const b = blocks[i];
        const dx = b.x - cx, dz = b.z - cz;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist < r) {
          const falloff = 1 - dist / r;
          let nx, nz;
          if (dist > 0) { nx = dx / dist; nz = dz / dist; }
          else { nx = 0; nz = 0; }
          wake(i);
          const bb = blocks[i];
          bb.vx += nx * power * 0.5 * falloff;
          bb.vy += power * falloff;
          bb.vz += nz * power * 0.5 * falloff;
        }
      }
    }

    function ground(i, h) {
      const b = blocks[i];
      const lc = lowestCorners(b);
      const minY = lc[0], cx = lc[1], cy = lc[2], cz = lc[3];
      const pen = -(b.y + minY);
      if (pen <= 0) return;
      blocks[i].y += pen * POS_CORRECTION;
      const c = cross(b.wx, b.wy, b.wz, cx, cy, cz);
      const vpy = b.vy + c[1];
      if (vpy < 0) {
        const e = vpy < -BOUNCE_MIN_SPEED ? RESTITUTION : 0;
        const t = invInertiaApply(b, -cz, 0, cx);
        const s = cross(t[0], t[1], t[2], cx, cy, cz);
        const denom = 1 + s[1];
        const jn = -(1 + e) * vpy / denom;
        blocks[i].vy += jn;
        blocks[i].wx += jn * t[0];
        blocks[i].wy += jn * t[1];
        blocks[i].wz += jn * t[2];
      }
      let k = GROUND_FRICTION * h;
      if (k > 1) k = 1;
      blocks[i].vx -= blocks[i].vx * k;
      blocks[i].vz -= blocks[i].vz * k;
      const ak = 1 - 8 * h;
      blocks[i].wx *= ak;
      blocks[i].wy *= ak;
      blocks[i].wz *= ak;
    }

    function collide(i, j) {
      const a = blocks[i], b = blocks[j];
      const aActive = a.state === ST_ACTIVE;
      const bActive = b.state === ST_ACTIVE;
      if (!aActive && !bActive) return;
      const ah = aabbHalf(a), bh = aabbHalf(b);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const ox = ah[0] + bh[0] - abs(dx);
      const oy = ah[1] + bh[1] - abs(dy);
      const oz = ah[2] + bh[2] - abs(dz);
      if (ox <= 0 || oy < 0 || oz <= 0) return;
      let nx, ny, nz, pen;
      if (oy <= ox && oy <= oz) {
        nx = 0; ny = dy >= 0 ? 1 : -1; nz = 0; pen = oy;
      } else if (ox <= oz) {
        nx = dx >= 0 ? 1 : -1; ny = 0; nz = 0; pen = ox;
      } else {
        nx = 0; ny = 0; nz = dz >= 0 ? 1 : -1; pen = oz;
      }
      if (pen <= POS_SLOP) return;
      const pa = closestPointOnBox(a, b.x, b.y, b.z);
      const pb = closestPointOnBox(b, a.x, a.y, a.z);
      const px = (pa[0] + pb[0]) * 0.5;
      const py = (pa[1] + pb[1]) * 0.5;
      const pz = (pa[2] + pb[2]) * 0.5;
      const rax = px - a.x, ray = py - a.y, raz = pz - a.z;
      const rbx = px - b.x, rby = py - b.y, rbz = pz - b.z;
      const ca = cross(a.wx, a.wy, a.wz, rax, ray, raz);
      const cb = cross(b.wx, b.wy, b.wz, rbx, rby, rbz);
      const vrx = (b.vx + cb[0]) - (a.vx + ca[0]);
      const vry = (b.vy + cb[1]) - (a.vy + ca[1]);
      const vrz = (b.vz + cb[2]) - (a.vz + ca[2]);
      const vn = vrx * nx + vry * ny + vrz * nz;
      if (vn < -WAKE_SPEED) {
        if (!aActive && bActive) wake(i);
        if (!bActive && aActive) wake(j);
      }
      if (vn >= 0) return;
      if (vn > -1 && ny !== 0) {
        const lo = dy >= 0 ? i : j;
        const up = dy >= 0 ? j : i;
        const lvy = blocks[lo].vy;
        const lvx = blocks[lo].vx;
        const lvz = blocks[lo].vz;
        if (blocks[up].state === ST_ACTIVE) {
          const u = blocks[up];
          if (u.vy < lvy) u.vy = lvy;
          u.vx += (lvx - u.vx) * 0.2;
          u.vz += (lvz - u.vz) * 0.2;
          const loAhy = aabbHalf(blocks[lo])[1];
          const upAhy = aabbHalf(blocks[up])[1];
          const target = dy >= 0
            ? blocks[lo].y + loAhy + upAhy
            : blocks[lo].y - loAhy - upAhy;
          blocks[up].y = target;
        } else if (blocks[lo].state === ST_ACTIVE) {
          const loAhy = aabbHalf(blocks[lo])[1];
          const upAhy = aabbHalf(blocks[up])[1];
          const target = dy >= 0
            ? blocks[up].y - loAhy - upAhy
            : blocks[up].y + loAhy + upAhy;
          blocks[lo].y = target;
        }
        return;
      }
      const ima = aActive ? 1 : 0;
      const imb = bActive ? 1 : 0;
      const tot = ima + imb;
      if (tot === 0) return;
      const pushA = pen * POS_CORRECTION * (ima / tot);
      const pushB = pen * POS_CORRECTION * (imb / tot);
      blocks[i].x -= nx * pushA;
      blocks[i].y -= ny * pushA;
      blocks[i].z -= nz * pushA;
      blocks[j].x += nx * pushB;
      blocks[j].y += ny * pushB;
      blocks[j].z += nz * pushB;
      const ta = cross(rax, ray, raz, nx, ny, nz);
      const tia = invInertiaApply(a, ta[0], ta[1], ta[2]);
      const sa = cross(tia[0], tia[1], tia[2], rax, ray, raz);
      const tb = cross(rbx, rby, rbz, nx, ny, nz);
      const tib = invInertiaApply(b, tb[0], tb[1], tb[2]);
      const sb = cross(tib[0], tib[1], tib[2], rbx, rby, rbz);
      const denom = ima + imb
        + ima * (sa[0] * nx + sa[1] * ny + sa[2] * nz)
        + imb * (sb[0] * nx + sb[1] * ny + sb[2] * nz);
      const jn = -(1 + BLOCK_RESTITUTION) * vn / denom;
      if (aActive) {
        blocks[i].vx -= nx * jn * ima;
        blocks[i].vy -= ny * jn * ima;
        blocks[i].vz -= nz * jn * ima;
        blocks[i].wx -= jn * tia[0] * ima;
        blocks[i].wy -= jn * tia[1] * ima;
        blocks[i].wz -= jn * tia[2] * ima;
      }
      if (bActive) {
        blocks[j].vx += nx * jn * imb;
        blocks[j].vy += ny * jn * imb;
        blocks[j].vz += nz * jn * imb;
        blocks[j].wx += jn * tib[0] * imb;
        blocks[j].wy += jn * tib[1] * imb;
        blocks[j].wz += jn * tib[2] * imb;
      }
    }

    function support(h) {
      const n = blocks.length;
      for (let i = 0; i < n; i++) {
        const b = blocks[i];
        const ah = aabbHalf(b);
        const bottom = b.y - ah[1];
        const grounded = bottom <= 0.002;
        let supported = grounded;
        if (!supported) {
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const o = blocks[j];
            if (o.y >= b.y) continue;
            const oh = aabbHalf(o);
            const top = o.y + oh[1];
            const gap = bottom - top;
            if (gap > SUPPORT_GAP || gap < -0.6) continue;
            if (abs(b.x - o.x) < (ah[0] + oh[0]) * 0.9 && abs(b.z - o.z) < (ah[2] + oh[2]) * 0.9) {
              supported = true;
              break;
            }
          }
        }
        if (supported) {
          blocks[i].fall_timer = 0;
          if (b.state === ST_ACTIVE) {
            const lin = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
            const ang = Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);
            if (lin < SLEEP_LIN && ang < SLEEP_ANG) {
              blocks[i].sleep_timer += h;
              if (blocks[i].sleep_timer > SLEEP_TIME) {
                blocks[i].state = ST_SLEEP;
                blocks[i].vx = 0;
                blocks[i].vy = 0;
                blocks[i].vz = 0;
                blocks[i].wx = 0;
                blocks[i].wy = 0;
                blocks[i].wz = 0;
                blocks[i].sleep_timer = 0;
              }
            } else {
              blocks[i].sleep_timer = 0;
            }
          }
        } else {
          blocks[i].sleep_timer = 0;
          if (b.state !== ST_ACTIVE) {
            blocks[i].fall_timer += h;
            if (blocks[i].fall_timer > FALL_DELAY) {
              blocks[i].state = ST_ACTIVE;
              blocks[i].fall_timer = 0;
            }
          }
        }
      }
    }

    function stepFixed(h) {
      for (const b of blocks) {
        if (b.state !== ST_ACTIVE) continue;
        b.vy -= GRAV * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z += b.vz * h;
        const qw = b.qw, qx = b.qx, qy = b.qy, qz = b.qz;
        const wx = b.wx, wy = b.wy, wz = b.wz;
        const dw = -wx * qx - wy * qy - wz * qz;
        const dx = wx * qw + wy * qz - wz * qy;
        const dy = wy * qw + wz * qx - wx * qz;
        const dz = wz * qw + wx * qy - wy * qx;
        b.qw += 0.5 * h * dw;
        b.qx += 0.5 * h * dx;
        b.qy += 0.5 * h * dy;
        b.qz += 0.5 * h * dz;
        const nrm = Math.sqrt(b.qw * b.qw + b.qx * b.qx + b.qy * b.qy + b.qz * b.qz);
        if (nrm > 0) {
          b.qw /= nrm;
          b.qx /= nrm;
          b.qy /= nrm;
          b.qz /= nrm;
        }
        const damp = 1 - ANG_DAMP * h;
        b.wx *= damp;
        b.wy *= damp;
        b.wz *= damp;
      }
      for (let iter = 0; iter < ITERATIONS; iter++) {
        const n = blocks.length;
        for (let i = 0; i < n; i++) ground(i, h);
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) collide(i, j);
        }
      }
      const n = blocks.length;
      for (let i = 0; i < n; i++) ground(i, h);
      support(h);
    }

    function step(dt) {
      if (!(dt > 0)) return;
      if (dt > MAX_DT) dt = MAX_DT;
      let n = Math.round(dt * 60);
      if (n < 1) n = 1;
      if (n > MAX_SUBSTEPS) n = MAX_SUBSTEPS;
      const h = dt / n;
      for (let k = 0; k < n; k++) stepFixed(h);
    }

    layout(1);
    return {
      mode: 'JS_FALLBACK',
      abiVersion: () => 2,
      init: () => layout(1),
      reset,
      layout,
      setBlock,
      step,
      blockCount: () => blocks.length,
      blockGet(i, field) {
        const b = blocks[i >>> 0];
        const f = FIELDS[field >>> 0];
        return b && f ? b[f] : 0;
      },
      impulse,
      explode,
      knockback,
      erupt,
    };
  }

  return { createEngine, DT };
});
