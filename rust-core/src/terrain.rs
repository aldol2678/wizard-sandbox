//! 파이는 땅: 0.25 m마다 한 점씩 놓은 높이 지도.
//!
//! 본디 지면은 2 m 격자에서 0보다 높은 점만 적고, 파임은 **건드린 곳만** 8 m 묶음(32×32점)으로 적는다.
//! 본디 지면과 파임이 모두 비면 물리(physics.rs, body.rs, walls.rs)는 예전과 비트까지 같다.
//!
//! 파임의 높이는 1/64 m를 하나로 세는 **정수**다. 들어온 자리와 크기도 먼저 1/256 m 정수로 바꾸고 정수로만 셈하므로,
//! 같은 순서로 파면 어느 기계에서나 같은 땅이 된다(`hash`).
//!
//!   1) 파기       — 그릇 모양으로 낮추고(선분을 주면 홈), 파낸 흙의 일부를 가장자리에 쌓는다. 깊이가 음수면 그만큼 쌓인다(`most`까지. 0이면 구덩이만 메운다)
//!   2) 흘러내리기 — 이웃한 점의 높이 차가 `STEEP`을 넘으면 높은 쪽에서 낮은 쪽으로 옮긴다. 넘는 곳이 없을 때까지 한다
//!   3) 드러나기   — 풀이 사라지고 흙이, 더 깊으면 돌이 드러난다. 그을음과 눕거나 뽑힌 풀은 따로 센다
//!   4) 지키기     — 건물·나무·바위 밑(`keep`)은 파이지도 쌓이지도 않는다
use std::collections::{BTreeMap, BTreeSet};

/// 점 사이의 거리(m)
pub const CELL: f64 = 0.25;
/// 높이 1 m를 몇으로 세는가
pub const UNIT: i32 = 64;
/// 이웃한 두 점이 이보다 벌어지면 흙이 흘러내린다: 두 칸(0.5 m)
pub const STEEP: i32 = UNIT / 2;
/// 묶음 하나의 한 변(점). 8 m
pub const SIDE: i32 = 32;
const N: usize = (SIDE * SIDE) as usize;
/// 이보다 깊으면 흙 대신 돌이 드러난다
const ROCK: i32 = -52;
/// 쌓을 수 있는 한계. 얼마까지 쌓을지는 부르는 쪽이 `Dig::most`로 이보다 낮게 정한다
pub const HIGH: i32 = 2 * UNIT;
/// 파낸 흙이 만드는 둔덕의 한계
const RIM_TOP: i32 = 24;
const SWEEPS: usize = 20_000;
/// 들어온 길이를 셈하는 정수의 눈금: 1/256 m
const Q: f64 = 256.0;
const STEP: i64 = 64; // CELL을 1/256 m로 센 값

pub const GRASS: u8 = 0;
pub const DIRT: u8 = 1;
pub const STONE: u8 = 2;
pub const MUD: u8 = 3;
/// 식어서 굳은 용암
pub const LAVA: u8 = 4;

/// 점 하나: 높이, 겉면, 그을음, 사라지거나 누운 풀
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Dot {
    pub h: i16,
    pub kind: u8,
    pub soot: u8,
    pub worn: u8,
}
type Key = (i32, i32);

/// 한 번 파는 일. 길이는 m
#[derive(Clone, Copy, Debug, Default)]
pub struct Dig {
    pub a: [f64; 2],
    /// `a`와 같으면 둥근 구덩이, 다르면 두 점을 잇는 홈
    pub b: [f64; 2],
    pub r: f64,
    /// 가운데의 깊이. 음수면 솟는다
    pub deep: f64,
    /// 이보다 깊어지지 않는다. 쌓을 때는 이보다 높아지지 않는다
    pub most: f64,
    /// 파낸 흙에서 둔덕이 되는 몫 (0~1)
    pub rim: f64,
    /// 파인 자리의 겉면. `GRASS`면 깊이에 따라 흙이나 돌
    pub kind: u8,
    /// 그을음의 세기(0~1)와 반지름
    pub soot: f64,
    pub soot_r: f64,
    /// 풀이 눕거나 사라진 정도(0~1)와 반지름
    pub worn: f64,
    pub worn_r: f64,
}

/// 파지 않는 둥근 자리: 가운데 x, z와 반지름(m)
pub type Keep = [f64; 3];

#[derive(Clone, Default, Debug)]
pub struct Land {
    /// 걷는 지면의 2 m 꼭짓점. 파임과 달리 저장하거나 되메우지 않는다.
    base: BTreeMap<Key, f64>,
    peak: f64,
    chunks: BTreeMap<Key, Box<[Dot; N]>>,
    /// 다시 그려야 하는 묶음
    dirty: BTreeSet<Key>,
}

fn fix(v: f64) -> i64 {
    if v.is_finite() { (v.clamp(-1e6, 1e6) * Q).round() as i64 } else { 0 }
}
fn at(i: i32, j: i32) -> (Key, usize) {
    ((i.div_euclid(SIDE), j.div_euclid(SIDE)), (j.rem_euclid(SIDE) * SIDE + i.rem_euclid(SIDE)) as usize)
}
/// 점마다 늘 같은 0~255: 파인 자리가 자로 잰 듯 매끈하지 않게 한다
fn grain(i: i32, j: i32) -> i64 {
    let mut h = (i as u32).wrapping_mul(0x9E37_79B1) ^ (j as u32).wrapping_mul(0x85EB_CA77);
    h = (h ^ (h >> 15)).wrapping_mul(0x2C1B_3C6D);
    ((h ^ (h >> 13)) & 255) as i64
}

/// 선분에서 점까지 거리의 제곱 (1/256 m 단위의 제곱)
fn dist2(a: [i64; 2], b: [i64; 2], p: [i64; 2]) -> i64 {
    let (u, v) = ([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]]);
    let (l, t) = (u[0] * u[0] + u[1] * u[1], u[0] * v[0] + u[1] * v[1]);
    if l == 0 || t <= 0 {
        return v[0] * v[0] + v[1] * v[1];
    }
    if t >= l {
        let w = [p[0] - b[0], p[1] - b[1]];
        return w[0] * w[0] + w[1] * w[1];
    }
    let c = u[0] * v[1] - u[1] * v[0];
    c * c / l
}
/// 가운데 1024, 가장자리 0
fn bowl(d2: i64, r: i64) -> i64 {
    if d2 >= r * r { 0 } else { (r * r - d2) * 1024 / (r * r) }
}

/// 셈하는 동안만 펼쳐 놓는 네모난 땅
struct Patch {
    i0: i32,
    j0: i32,
    w: i32,
    d: i32,
    dots: Vec<Dot>,
    was: Vec<Dot>,
    lock: Vec<bool>,
}
impl Patch {
    fn spot(&self, k: usize) -> (i32, i32) {
        (self.i0 + k as i32 % self.w, self.j0 + k as i32 / self.w)
    }
    fn point(&self, k: usize) -> [i64; 2] {
        let (i, j) = self.spot(k);
        [i as i64 * STEP, j as i64 * STEP]
    }

    fn dig(&mut self, d: &Dig) {
        let (a, b, r) = ([fix(d.a[0]), fix(d.a[1])], [fix(d.b[0]), fix(d.b[1])], fix(d.r).max(1));
        let (sr, wr, outer) = (fix(d.soot_r).max(1), fix(d.worn_r).max(1), r * 3 / 2);
        let deep = (d.deep.clamp(-4.0, 4.0) * UNIT as f64).round() as i64;
        let most = (d.most.clamp(0.0, 8.0) * UNIT as f64).round() as i32;
        let level = |v: f64| (v.clamp(0.0, 1.0) * 255.0).round() as i64;
        let (soot, worn, share) = (level(d.soot), level(d.worn), level(d.rim));
        let (mut dug, mut ring, mut weight) = (0i64, Vec::new(), 0i64);
        for k in 0..self.dots.len() {
            let ((i, j), d2) = (self.spot(k), dist2(a, b, self.point(k)));
            let o = &mut self.dots[k];
            // 그을음과 누운 풀은 가장자리에서만 옅어진다
            if soot > 0 {
                o.soot = o.soot.max((soot * (bowl(d2, sr) * 2).min(1024) * (200 + grain(j, i) * 55 / 255) / 1024 / 255) as u8);
            }
            if worn > 0 {
                o.worn = o.worn.max((worn * (bowl(d2, wr) * 2).min(1024) / 1024) as u8);
            }
            if self.lock[k] {
                continue;
            }
            let (w, h) = (bowl(d2, r), o.h as i32);
            if w == 0 {
                if share > 0 && deep > 0 && d2 < outer * outer && h < RIM_TOP {
                    let q = (outer * outer - d2) * 1024 / (outer * outer - r * r);
                    ring.push((k, q));
                    weight += q;
                }
                continue;
            }
            let by = (deep * w * (920 + grain(i, j) * 208 / 255) / (1024 * 1024)) as i32;
            if by == 0 {
                continue;
            }
            let to = if by > 0 { h.min((h - by).max(-most)) } else { h.max((h - by).min(most.min(HIGH))) };
            dug += (h - to) as i64;
            o.h = to as i16;
            // 쌓을 때는 이미 찬 자리의 겉면을 바꾸지 않는다
            if by >= 2 || by <= -2 && (to > h || d.kind == LAVA) {
                o.kind = if d.kind != GRASS { d.kind } else if to < ROCK { STONE } else { DIRT };
                o.worn = 255;
                if d.kind == MUD || by < 0 && soot == 0 {
                    o.soot /= 3; // 진흙과 새로 덮인 흙은 그을음을 가린다
                }
            }
        }
        if weight > 0 && dug > 0 {
            for (k, q) in ring {
                let o = &mut self.dots[k];
                let up = (dug * share * q / weight / 255) as i32;
                let to = (o.h as i32 + up).min(RIM_TOP);
                (o.h, o.worn) = (to as i16, (o.worn as i32 + up * 90).min(255) as u8);
                if up >= 2 {
                    o.kind = if d.kind == MUD { MUD } else { DIRT };
                }
            }
        }
    }

    /// 넘치는 만큼의 절반을 낮은 쪽으로 옮긴다. 지키는 자리는 움직이지 않고, 이웃이 거기에 맞춘다
    fn flow(&mut self, hi: usize, lo: usize) {
        let over = self.dots[hi].h as i32 - self.dots[lo].h as i32 - STEEP;
        let (mut down, mut up) = ((over + 1) / 2, (over + 1) / 2);
        if self.lock[hi] {
            (down, up) = (0, over);
        } else if self.lock[lo] {
            (down, up) = (over, 0);
        }
        self.dots[hi].h -= down as i16;
        self.dots[lo].h += up as i16;
        for (k, by) in [(hi, down), (lo, up)] {
            let o = &mut self.dots[k];
            if by >= 2 && o.kind == GRASS {
                o.kind = DIRT;
            }
            o.worn = (o.worn as i32 + by * 90).min(255) as u8;
        }
    }
    /// 가파른 곳이 없어지면 true. 흙이 가장자리까지 갔으면 false: 더 넓게 펼쳐서 이어 간다
    fn settle(&mut self) -> bool {
        // 옮길 때마다 높이의 제곱의 합이 줄어 언젠가는 멈춘다. 그래도 게임이 멈춰 서는 일은 없게 횟수를 묶는다
        for _ in 0..SWEEPS {
            let mut moved = false;
            for j in 0..self.d {
                for i in 0..self.w {
                    let k = (j * self.w + i) as usize;
                    for (on, n) in [(i + 1 < self.w, k + 1), (j + 1 < self.d, k + self.w as usize)] {
                        if !on {
                            continue;
                        }
                        let gap = self.dots[k].h as i32 - self.dots[n].h as i32;
                        if gap.abs() <= STEEP {
                            continue;
                        }
                        let (hi, lo) = if gap > 0 { (k, n) } else { (n, k) };
                        self.flow(hi, lo);
                        moved = true;
                        if i == 0 || j == 0 || i + 2 >= self.w || j + 2 >= self.d {
                            return false;
                        }
                    }
                }
            }
            if !moved {
                return true;
            }
        }
        true
    }
}

impl Land {
    pub fn is_empty(&self) -> bool {
        self.base.is_empty() && self.chunks.is_empty()
    }
    pub fn set_base(&mut self, nodes: &[f64]) {
        self.base.clear();
        self.peak = 0.0;
        for p in nodes.chunks_exact(3) {
            let (x, z, y) = (p[0], p[1], p[2]);
            if x.abs() < 1e6 && z.abs() < 1e6 && y > 0.0 && y.is_finite() {
                self.base.insert(((x * 0.5) as i32, (z * 0.5) as i32), y);
                self.peak = self.peak.max(y);
            }
        }
    }
    pub fn peak(&self) -> f64 {
        self.peak
    }
    /// 판 묶음의 수
    pub fn len(&self) -> usize {
        self.chunks.len()
    }
    pub fn dot(&self, i: i32, j: i32) -> Dot {
        let (c, k) = at(i, j);
        self.chunks.get(&c).map_or(Dot::default(), |c| c[k])
    }

    /// 두 격자 모두 같은 대각선으로 나뉜다. 음수 좌표도 아래쪽 꼭짓점부터 잰다.
    fn sample(x: f64, z: f64, cell: f64, read: impl Fn(i32, i32) -> f64) -> f64 {
        let (u, v) = (x / cell, z / cell);
        let (i, j) = (u.floor(), v.floor());
        let (fx, fz, i, j) = (u - i, v - j, i as i32, j as i32);
        let (p, q) = (read(i + 1, j), read(i, j + 1));
        if fx + fz < 1.0 {
            let o = read(i, j);
            o + (p - o) * fx + (q - o) * fz
        } else {
            let o = read(i + 1, j + 1);
            o + (q - o) * (1.0 - fx) + (p - o) * (1.0 - fz)
        }
    }
    /// 발밑의 높이(m)는 본디 지면과 파임·쌓임의 합이다.
    pub fn height(&self, x: f64, z: f64) -> f64 {
        let d = self.delta(x, z);
        if self.base.is_empty() || !(x.abs() < 1e6 && z.abs() < 1e6) {
            return d;
        }
        Self::sample(x, z, 2.0, |i, j| self.base.get(&(i, j)).copied().unwrap_or(0.0)) + d
    }
    pub fn delta(&self, x: f64, z: f64) -> f64 {
        if self.chunks.is_empty() || !(x.abs() < 1e6 && z.abs() < 1e6) {
            return 0.0;
        }
        Self::sample(x, z, CELL, |i, j| self.dot(i, j).h as f64) / UNIT as f64
    }
    /// 가장 가까운 점의 겉면
    pub fn look(&self, x: f64, z: f64) -> Dot {
        if self.chunks.is_empty() || !(x.abs() < 1e6 && z.abs() < 1e6) {
            return Dot::default();
        }
        self.dot((x / CELL).round() as i32, (z / CELL).round() as i32)
    }

    fn open(&self, (i0, j0, i1, j1): (i32, i32, i32, i32), keep: &[Keep]) -> Patch {
        let (w, d) = (i1 - i0 + 1, j1 - j0 + 1);
        let mut dots = vec![Dot::default(); (w * d) as usize];
        for (&(cx, cz), c) in &self.chunks {
            let (x, z) = (cx * SIDE, cz * SIDE);
            for j in j0.max(z)..=j1.min(z + SIDE - 1) {
                for i in i0.max(x)..=i1.min(x + SIDE - 1) {
                    dots[((j - j0) * w + i - i0) as usize] = c[((j - z) * SIDE + i - x) as usize];
                }
            }
        }
        let mut lock = vec![false; dots.len()];
        for q in keep {
            let (x, z, r) = (fix(q[0]), fix(q[1]), fix(q[2]));
            if r <= 0 {
                continue;
            }
            let low = |v: i64, m: i32| ((v - r).div_euclid(STEP) as i32).max(m);
            let high = |v: i64, m: i32| ((v + r).div_euclid(STEP) as i32 + 1).min(m);
            for j in low(z, j0)..=high(z, j1) {
                for i in low(x, i0)..=high(x, i1) {
                    if dist2([x, z], [x, z], [i as i64 * STEP, j as i64 * STEP]) <= r * r {
                        lock[((j - j0) * w + i - i0) as usize] = true;
                    }
                }
            }
        }
        Patch { i0, j0, w, d, was: dots.clone(), dots, lock }
    }
    fn save(&mut self, p: &Patch) {
        for (k, (now, was)) in p.dots.iter().zip(&p.was).enumerate() {
            if now != was {
                let (i, j) = p.spot(k);
                let (c, n) = at(i, j);
                self.chunks.entry(c).or_insert_with(|| Box::new([Dot::default(); N]))[n] = *now;
                self.touch(i, j);
            }
        }
    }
    /// 이 점을 쓰는 묶음은 다시 그린다. 묶음의 가장자리 점은 이웃과 함께 쓰고, 빛은 옆 점의 높이까지 본다
    fn touch(&mut self, i: i32, j: i32) {
        let span = |v: i32| (v - 2).div_euclid(SIDE)..=(v + 1).div_euclid(SIDE);
        for z in span(j) {
            for x in span(i) {
                self.dirty.insert((x, z));
            }
        }
    }

    pub fn dig(&mut self, d: &Dig, keep: &[Keep]) {
        if ![d.a[0], d.a[1], d.b[0], d.b[1], d.r, d.deep].iter().all(|v| v.is_finite()) || !(d.r > 0.0) {
            return;
        }
        let reach = (d.r * 1.5).max(d.soot_r).max(d.worn_r).min(24.0);
        let mut more = 4;
        let span = |k: usize, more: i32| {
            let (lo, hi) = (d.a[k].min(d.b[k]).clamp(-1e5, 1e5) - reach, d.a[k].max(d.b[k]).clamp(-1e5, 1e5) + reach);
            ((lo / CELL).floor() as i32 - more, (hi / CELL).ceil() as i32 + more)
        };
        for first in [true, false].into_iter().chain(std::iter::repeat(false)) {
            let ((i0, i1), (j0, j1)) = (span(0, more), span(1, more));
            let mut p = self.open((i0, j0, i1, j1), keep);
            if first {
                p.dig(d);
            }
            let done = p.settle();
            self.save(&p);
            if done {
                break;
            }
            more += 12;
        }
    }

    /// 모든 땅을 처음의 평면 쪽으로 `by`(1/64 m)만큼 되돌린다. 차이가 늘지 않으므로 가팔라지지도 않는다
    pub fn heal(&mut self, by: i32) {
        let keys: Vec<Key> = self.chunks.keys().copied().collect();
        for c in keys {
            let list = self.chunks.get_mut(&c).unwrap();
            let mut left = false;
            for o in list.iter_mut() {
                let h = o.h as i32;
                o.h = (h - h.clamp(-by, by)) as i16;
                if o.h == 0 {
                    let less = (by * 4).clamp(0, 255) as u8;
                    (o.soot, o.worn) = (o.soot.saturating_sub(less), o.worn.saturating_sub(less));
                    if o.worn == 0 {
                        o.kind = GRASS;
                    }
                }
                left |= *o != Dot::default();
            }
            for z in -1..=1 {
                for x in -1..=1 {
                    self.dirty.insert((c.0 + x, c.1 + z));
                }
            }
            if !left {
                self.chunks.remove(&c);
            }
        }
    }
    pub fn clear(&mut self) {
        while let Some(&(x, z)) = self.chunks.keys().next() {
            self.chunks.remove(&(x, z));
            for j in -1..=1 {
                for i in -1..=1 {
                    self.dirty.insert((x + i, z + j));
                }
            }
        }
    }

    /// 다시 그릴 묶음들을 넘기고 비운다
    pub fn take_dirty(&mut self) -> Vec<Key> {
        std::mem::take(&mut self.dirty).into_iter().collect()
    }
    /// 그릴 것: 둘레 한 점씩을 더한 35×35의 높이(m), 그리고 33×33의 겉면(kind·65536 + soot·256 + worn).
    /// 건드린 점이 하나도 없으면 아무것도 적지 않고 false
    pub fn draw(&self, (cx, cz): Key, out: &mut Vec<f64>) -> bool {
        out.clear();
        let (x, z) = (cx * SIDE, cz * SIDE);
        let p = self.open((x - 1, z - 1, x + SIDE + 1, z + SIDE + 1), &[]);
        let inner = |k: usize| {
            let (i, j) = p.spot(k);
            i >= x && j >= z && i <= x + SIDE && j <= z + SIDE
        };
        if !p.dots.iter().enumerate().any(|(k, o)| inner(k) && *o != Dot::default()) {
            return false;
        }
        out.extend(p.dots.iter().map(|o| o.h as f64 / UNIT as f64));
        out.extend(p.dots.iter().enumerate().filter(|(k, _)| inner(*k)).map(|(_, o)| (o.kind as u32 * 65536 + o.soot as u32 * 256 + o.worn as u32) as f64));
        true
    }

    /// 땅 전체의 지문 (FNV-1a). 네이티브와 WASM이 같은 땅을 만들었는지 견준다
    pub fn hash(&self) -> u32 {
        let mut h = 0x811C_9DC5u32;
        let mut eat = |v: u32| {
            for b in v.to_le_bytes() {
                h = (h ^ b as u32).wrapping_mul(0x0100_0193);
            }
        };
        for (&(x, z), c) in &self.chunks {
            eat(x as u32);
            eat(z as u32);
            for o in c.iter() {
                eat(o.h as u16 as u32 | (o.kind as u32) << 16 | (o.soot as u32) << 24);
                eat(o.worn as u32);
            }
        }
        h
    }
    /// 이웃한 점 사이의 가장 큰 높이 차 (1/64 m)
    pub fn steepest(&self) -> i32 {
        let mut most = 0;
        for &(cx, cz) in self.chunks.keys() {
            for j in -1..SIDE {
                for i in -1..SIDE {
                    let (i, j) = (cx * SIDE + i, cz * SIDE + j);
                    let h = self.dot(i, j).h as i32;
                    most = most.max((h - self.dot(i + 1, j).h as i32).abs()).max((h - self.dot(i, j + 1).h as i32).abs());
                }
            }
        }
        most
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// docs/dig.test.mts와 같은 난수, 같은 차례: 두 곳의 지문이 같아야 한다
    pub struct Rng(u32);
    impl Rng {
        fn next(&mut self) -> f64 {
            self.0 = (self.0 as u64 * 48271 % 2147483647) as u32;
            self.0 as f64 / 2147483647.0
        }
    }
    fn hit(r: f64, deep: f64) -> Dig {
        Dig { r, deep, most: 1.25, rim: 0.4, ..Dig::default() }
    }
    fn storm(land: &mut Land, n: usize, seed: u32, wide: f64, keep: &[Keep]) {
        let mut g = Rng(seed);
        for _ in 0..n {
            let (x, z) = ((g.next() - 0.5) * wide, (g.next() - 0.5) * wide);
            let (r, deep) = (0.5 + g.next() * 4.5, g.next() * 1.6 - 0.35);
            let (lx, lz) = ((g.next() - 0.5) * 4.0, (g.next() - 0.5) * 4.0);
            let line = if g.next() < 0.3 { 1.0 } else { 0.0 };
            let kind = (g.next() * 5.0).floor() as u8;
            let d = Dig { a: [x, z], b: [x + lx * line, z + lz * line], r, deep, most: 1.25, rim: g.next(), kind, soot: g.next(), soot_r: r * 1.4, worn: g.next(), worn_r: r * 1.6 };
            land.dig(&d, keep);
        }
    }

    #[test]
    fn a_sparse_slope_survives_digging_and_clearing() {
        let mut l = Land::default();
        l.set_base(&[-2., -2., 30., 0., -2., 34., -2., 0., 32., 0., 0., 35.]);
        assert!(!l.is_empty());
        assert_eq!(l.peak(), 35.);
        assert_eq!(l.height(-1.5, -1.5), 31.5);
        assert_eq!(l.height(-0.5, -0.5), 34.);
        assert_eq!(l.height(-1., -1.), 33.);
        assert_eq!(l.delta(0., 0.), 0.);
        assert_eq!(l.hash(), Land::default().hash());
        l.dig(&hit(2.5, 1.), &[]);
        assert!(l.delta(0., 0.) < -0.85);
        assert_eq!(l.height(0., 0.), 35. + l.delta(0., 0.));
        l.clear();
        assert_eq!(l.height(0., 0.), 35.);
        assert_eq!(l.len(), 0);
        l.set_base(&[]);
        assert!(l.is_empty());
        assert_eq!(l.height(0., 0.), 0.);
    }

    #[test]
    fn untouched_land_is_exactly_flat() {
        let l = Land::default();
        assert!(l.is_empty() && l.height(3.3, -7.7).to_bits() == 0 && l.hash() == 0x811C_9DC5);
    }

    #[test]
    fn a_hole_is_deep_in_the_middle_with_a_raised_rim() {
        let mut l = Land::default();
        l.dig(&Dig { a: [-3.0, 5.0], b: [-3.0, 5.0], ..hit(2.5, 1.0) }, &[]);
        let y = |x: f64| l.height(-3.0 + x, 5.0);
        assert!(y(0.0) < -0.85 && y(0.0) > -1.2, "{}", y(0.0));
        assert!(y(1.25) < -0.5 && y(1.25) > y(0.0) && y(2.9) > 0.05, "{} {}", y(1.25), y(2.9));
        assert_eq!(y(4.5), 0.0);
        assert!(l.look(-3.0, 5.0).kind == STONE && l.look(-3.0 + 1.5, 5.0).kind == DIRT && l.look(1.5, 5.0).kind == GRASS);
        assert!(l.steepest() <= STEEP);
    }

    #[test]
    fn ten_thousand_blasts_never_leave_a_steep_wall_or_dig_too_deep() {
        let mut l = Land::default();
        for part in 0..10 {
            storm(&mut l, 1000, 77 + part, 60.0, &[]);
            assert!(l.steepest() <= STEEP, "{} > {STEEP}", l.steepest());
        }
        let (lo, hi) = l.chunks.values().flat_map(|c| c.iter()).fold((0, 0), |(a, b), o| (a.min(o.h), b.max(o.h)));
        assert!(lo == -80 && hi <= 80, "{lo}~{hi}");
    }

    #[test]
    fn kept_ground_stays_flat_and_its_banks_are_not_steep() {
        let keep = [[0.0, 0.0, 2.0], [6.0, 3.0, 0.9], [-9.0, -4.0, 3.5]];
        let mut l = Land::default();
        storm(&mut l, 1500, 5, 26.0, &keep);
        for k in keep {
            for a in 0..64 {
                for s in [0.0, 0.4, 0.8] {
                    let (x, z) = (k[0] + (a as f64 / 10.0).sin() * k[2] * s, k[1] + (a as f64 / 10.0).cos() * k[2] * s);
                    assert_eq!(l.look(x, z).h, 0);
                }
            }
        }
        assert!(l.steepest() <= STEEP);
    }

    #[test]
    fn lava_swells_instead_of_sinking_and_digging_order_is_repeatable() {
        let mut l = Land::default();
        l.dig(&Dig { kind: LAVA, ..hit(2.0, -0.35) }, &[]);
        assert!(l.height(0.0, 0.0) > 0.28 && l.look(0.0, 0.0).kind == LAVA);
        let run = |seed| {
            let mut l = Land::default();
            storm(&mut l, 300, seed, 40.0, &[[2.0, 2.0, 1.5]]);
            l.hash()
        };
        assert_eq!(run(9), run(9));
        assert_ne!(run(9), run(10));
        assert_eq!(run(2026), GOLDEN, "땅의 지문이 달라졌다: 0x{:08X}", run(2026));
    }
    #[test]
    fn heaping_fills_a_hole_level_then_piles_up_to_the_given_height() {
        let mut l = Land::default();
        for _ in 0..4 {
            l.dig(&hit(3.0, 0.8), &[]);
        }
        assert_eq!(l.height(0.0, 0.0), -1.25);
        let soil = |deep, most| Dig { r: 4.0, deep, most, kind: DIRT, ..Dig::default() };
        for _ in 0..4 {
            l.dig(&soil(-1.1, 0.0), &[]);
        }
        assert!(l.height(0.0, 0.0) == 0.0 && l.look(0.0, 0.0).kind == DIRT, "평평하게만 메운다: {}", l.height(0.0, 0.0));
        for _ in 0..12 {
            l.dig(&soil(-0.5, 1.25), &[[2.0, 0.0, 0.5]]);
        }
        assert!(l.height(-1.0, 0.0) == 1.25 && l.height(2.0, 0.0) == 0.0 && l.steepest() <= STEEP);
        l.dig(&soil(-9.0, 9.0), &[]);
        assert!(l.chunks.values().flat_map(|c| c.iter()).all(|o| o.h as i32 <= HIGH));
    }
    /// docs/dig.test.mts의 GOLDEN과 같은 값
    const GOLDEN: u32 = 0x1E39_BBE9;

    #[test]
    fn healing_goes_back_to_flat_without_getting_steeper() {
        let mut l = Land::default();
        storm(&mut l, 400, 3, 40.0, &[]);
        let mut n = 0;
        while !l.is_empty() {
            l.heal(1);
            n += 1;
            assert!(n < 400 && l.steepest() <= STEEP);
        }
        storm(&mut l, 5, 3, 40.0, &[]);
        l.take_dirty();
        l.clear();
        assert!(l.is_empty() && !l.take_dirty().is_empty());
    }

    #[test]
    fn every_chunk_that_shows_a_changed_point_is_redrawn() {
        let mut l = Land::default();
        storm(&mut l, 40, 11, 40.0, &[]);
        let dirty = l.take_dirty();
        let mut out = Vec::new();
        for z in -6..=6 {
            for x in -6..=6 {
                if l.draw((x, z), &mut out) {
                    assert!(dirty.contains(&(x, z)) && out.len() == 35 * 35 + 33 * 33);
                }
            }
        }
        // 빛은 한 점 바깥까지 본다: 그 점이 바뀌어도 다시 그린다
        let mut l = Land::default();
        l.touch(33, 5);
        assert!(l.dirty.contains(&(0, 0)) && l.dirty.contains(&(1, 0)));
        l.dirty.clear();
        l.touch(31, 5);
        assert!(l.dirty.contains(&(0, 0)) && l.dirty.contains(&(1, 0)));
    }

    fn pit(at: [f64; 2], r: f64) -> Dig {
        Dig { a: at, b: at, ..hit(r, 1.25) }
    }

    #[test]
    fn loose_blocks_and_chunks_come_to_rest_on_the_bottom_of_a_hole() {
        use crate::physics::World;
        let mut w = World::new();
        w.layout(2);
        for (i, b) in w.blocks.iter_mut().enumerate() {
            (b.x, b.z, b.y) = (i as f64 * 40.0, 0.0, 3.0);
        }
        let b = w.blocks[0].clone();
        w.blocks = vec![b];
        w.blocks[0].y = 2.0;
        w.explode(0.0, 1.0, 0.0, 3.0, 1.0);
        w.land.dig(&pit([0.0, 0.0], 5.0), &[]);
        for _ in 0..600 {
            w.step(1.0 / 60.0);
        }
        let b = &w.blocks[0];
        let floor = w.land.height(b.x, b.z);
        assert!(floor < -0.3 && b.y > floor && b.y < floor + 1.2, "{} {} {}", b.x, b.y, floor);
    }

    #[test]
    fn nobody_is_trapped_however_the_ground_was_dug() {
        use crate::walls::{Walker, walk};
        let mut l = Land::default();
        storm(&mut l, 3000, 21, 30.0, &[]);
        // 가장 깊은 곳들에서 여덟 방향 모두로 걸어 나온다
        let mut low: Vec<(i16, i32, i32)> = Vec::new();
        for i in -50..50 {
            for j in -50..50 {
                low.push((l.dot(i, j).h, i, j));
            }
        }
        low.sort();
        for &(h, i, j) in low.iter().take(40) {
            assert!(h <= -40);
            for k in 0..8 {
                let (s, c) = (k as f64 * std::f64::consts::FRAC_PI_4).sin_cos();
                let start = [i as f64 * CELL, l.height(i as f64 * CELL, j as f64 * CELL), j as f64 * CELL];
                let mut p = start;
                for _ in 0..600 {
                    let o = walk(&[], &l, p, [s * 0.1, -0.05, c * 0.1], Walker { r: 0.35, h: 1.8, step: 0.45 });
                    assert!(o.p[1] >= l.height(o.p[0], o.p[2]) - 1e-9 && o.p[1] - p[1] < 0.3);
                    p = o.p;
                }
                assert!((p[0] - start[0]).hypot(p[2] - start[2]) > 59.0);
            }
        }
    }
}
