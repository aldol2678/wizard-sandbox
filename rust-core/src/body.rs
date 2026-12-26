//! 가르기 덩어리 강체: 잘린 덩어리 하나를 통째로 움직인다.
//!
//! index.html에 있던 `makeBody`/`stepBody`를 연산 순서까지 그대로 옮겼다. 결과가 비트까지 같은지는
//! docs/regression.test.js(덩어리 강체 33개)와 docs/regression.e2e.js(가르기 장면)가 저장된 기준값으로 확인한다.
//! 그래서 여기 식은 정리하지 말 것: 더하는 순서만 바꿔도 마지막 자리가 달라지고, 붕괴 모양이 바뀐다.

use crate::terrain::Land;

pub type V3 = [f64; 3];
pub type Quat = [f64; 4]; // x y z w

const GRAV: f64 = 16.5;
pub const SUBSTEP: f64 = 1.0 / 120.0;
const MU_CUT: f64 = 0.05;
const MU_GROUND: f64 = 0.28;
const IMPACT: f64 = 3.2;

pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
/// V8의 `Math.hypot`과 같은 계산: 최댓값으로 나눈 뒤 카한 보정으로 더한다.
/// `sqrt(x*x + …)`로 바꾸면 마지막 자리가 달라져 기준값과 어긋난다.
fn hypot(v: &[f64]) -> f64 {
    let mut max = 0.0;
    for &x in v {
        if x.abs() > max {
            max = x.abs();
        }
    }
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut comp) = (0.0, 0.0);
    for &x in v {
        let n = x / max;
        let s = n * n - comp;
        let p = sum + s;
        comp = (p - sum) - s;
        sum = p;
    }
    sum.sqrt() * max
}
fn norm(a: V3) -> V3 {
    let l = hypot(&a);
    let l = if l == 0.0 { 1.0 } else { l };
    [a[0] / l, a[1] / l, a[2] / l]
}
/// 평면 위의 직교 기저 (u, v, n이 오른손 좌표계)
fn basis(n: V3) -> (V3, V3) {
    let up = if n[1].abs() < 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
    let u = norm(cross(up, n));
    (u, cross(n, u))
}
pub fn quat_mat(q: Quat) -> [f64; 9] {
    let [x, y, z, w] = q;
    [
        1.0 - 2.0 * (y * y + z * z),
        2.0 * (x * y - z * w),
        2.0 * (x * z + y * w),
        2.0 * (x * y + z * w),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z - x * w),
        2.0 * (x * z - y * w),
        2.0 * (y * z + x * w),
        1.0 - 2.0 * (x * x + y * y),
    ]
}
/// a * b (three.js의 multiplyQuaternions와 같은 순서)
pub fn quat_mul(a: Quat, b: Quat) -> Quat {
    [
        a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
        a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
        a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}
pub fn mul(m: &[f64; 9], v: V3) -> V3 {
    [
        m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
        m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
        m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
    ]
}
fn mul_t(m: &[f64; 9], v: V3) -> V3 {
    [
        m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
        m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
        m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
    ]
}
fn inv3(a: [f64; 9]) -> [f64; 9] {
    let c0 = a[4] * a[8] - a[5] * a[7];
    let c1 = a[5] * a[6] - a[3] * a[8];
    let c2 = a[3] * a[7] - a[4] * a[6];
    let d = 1.0 / (a[0] * c0 + a[1] * c1 + a[2] * c2);
    [
        c0 * d,
        (a[2] * a[7] - a[1] * a[8]) * d,
        (a[1] * a[5] - a[2] * a[4]) * d,
        c1 * d,
        (a[0] * a[8] - a[2] * a[6]) * d,
        (a[2] * a[3] - a[0] * a[5]) * d,
        c2 * d,
        (a[1] * a[6] - a[0] * a[7]) * d,
        (a[0] * a[4] - a[1] * a[3]) * d,
    ]
}

/* --- 2D 볼록 껍질·교집합 (절단면 위의 받침 영역) ---
점은 [가로, 세로, 딸린 값]이고 딸린 값은 계산에 쓰지 않는다. */
fn hull2d(pts: &[V3]) -> Vec<V3> {
    let mut p = pts.to_vec();
    p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    if p.len() < 3 {
        return p;
    }
    let half = |list: &[V3]| {
        let mut h: Vec<V3> = Vec::with_capacity(list.len());
        for &q in list {
            while h.len() > 1 {
                let (a, b) = (h[h.len() - 2], h[h.len() - 1]);
                if (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 1e-9 {
                    break;
                }
                h.pop();
            }
            h.push(q);
        }
        h.pop();
        h
    };
    let mut out = half(&p);
    p.reverse();
    out.extend(half(&p));
    out
}
fn clip_convex(subject: Vec<V3>, clip: &[V3]) -> Vec<V3> {
    let mut out = subject;
    for i in 0..clip.len() {
        if out.is_empty() {
            break;
        }
        let (a, b) = (clip[i], clip[(i + 1) % clip.len()]);
        let side = |q: V3| (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
        let inp = std::mem::take(&mut out);
        for k in 0..inp.len() {
            let (p, q) = (inp[k], inp[(k + 1) % inp.len()]);
            let (sp, sq) = (side(p), side(q));
            if sp >= 0.0 {
                out.push(p);
            }
            if sp * sq < 0.0 {
                let t = sp / (sp - sq);
                out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0.0]);
            }
        }
    }
    out
}

/// 덩어리를 이루는 조각 하나 (월드 중심·반치수)
pub struct Part {
    pub m: f64,
    pub c: V3,
    pub h: V3,
}
/// 절단면 받침: 아래 덩어리의 단면이 위 덩어리의 단면을 받친다
struct Support {
    n: V3,
    o: V3,
    u: V3,
    v: V3,
    lower: Vec<V3>, // 평면 좌표
    face: Vec<V3>,  // 덩어리 좌표
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Outcome {
    Fly,    // 계속 움직인다
    Impact, // 지면 충돌 → 산산조각
    Rest,   // 멈춤 → 조각 물리로 넘긴다
}
pub struct Body {
    pub x: V3,
    pub q: Quat,
    pub v: V3,
    pub w: V3,
    pub impact: f64,
    m: f64,
    inv_i: [f64; 9],
    verts: Vec<V3>,
    sup: Option<Support>,
    age: f64,
    rest: f64,
}
struct Contact {
    r: V3,
    n: V3,
    pen: f64,
    mu: f64,
    jn: f64,
    jt: V3,
    k: f64,
    bias: f64,
}

impl Body {
    /// `verts`: 월드 꼭짓점, `sup`: 절단면 (법선, 평면 위의 점, 아래쪽 단면 점들, 위쪽 단면 점들)
    pub fn new(parts: &[Part], verts: &[V3], sup: Option<(V3, V3, &[V3], &[V3])>, v: V3, w: V3) -> Self {
        let mut m = 0.0;
        let mut x = [0.0; 3];
        for p in parts {
            m += p.m;
            for k in 0..3 {
                x[k] += p.m * p.c[k];
            }
        }
        for k in 0..3 {
            x[k] /= m;
        }
        let mut inertia = [0.0; 9];
        for p in parts {
            let r = sub(p.c, x);
            let rr = dot(r, r) + (p.h[0] * p.h[0] + p.h[1] * p.h[1] + p.h[2] * p.h[2]) * 2.0 / 9.0;
            for a in 0..3 {
                for b in 0..3 {
                    inertia[a * 3 + b] += p.m * ((if a == b { rr } else { 0.0 }) - r[a] * r[b]);
                }
            }
        }
        let sup = sup.and_then(|(n, o, lower, upper)| {
            let (u, v) = basis(n);
            let to2 = |p: &V3| {
                let r = sub(*p, o);
                [dot(r, u), dot(r, v), 0.0]
            };
            let lower = hull2d(&lower.iter().map(to2).collect::<Vec<_>>());
            let upper = hull2d(&upper.iter().map(to2).collect::<Vec<_>>());
            if lower.len() < 3 || upper.len() < 3 {
                return None;
            }
            let at = |q: &V3| {
                sub(
                    [
                        o[0] + u[0] * q[0] + v[0] * q[1],
                        o[1] + u[1] * q[0] + v[1] * q[1],
                        o[2] + u[2] * q[0] + v[2] * q[1],
                    ],
                    x,
                )
            };
            Some(Support { n, o, u, v, face: upper.iter().map(at).collect(), lower })
        });
        Body {
            x,
            q: [0.0, 0.0, 0.0, 1.0],
            v,
            w,
            impact: 0.0,
            m,
            inv_i: inv3(inertia),
            verts: verts.iter().map(|&p| sub(p, x)).collect(),
            sup,
            age: 0.0,
            rest: 0.0,
        }
    }

    /// 한 서브스텝. `land`: 파인 땅 (비어 있으면 y = 0)
    pub fn step(&mut self, h: f64, land: &Land) -> Outcome {
        self.age += h;
        self.v[1] -= GRAV * h;
        let r = quat_mat(self.q);
        let mut con: Vec<Contact> = Vec::new();
        self.cut_contacts(&r, &mut con);
        if let Some(speed) = self.ground_contacts(&r, land, &mut con) {
            self.impact = speed;
            return Outcome::Impact;
        }
        self.solve(&r, &mut con, h);
        for k in 0..3 {
            self.x[k] += self.v[k] * h;
        }
        let ([x, y, z, w], o, g) = (self.q, self.w, 0.5 * h);
        let q = [
            x + g * (o[0] * w + o[1] * z - o[2] * y),
            y + g * (o[1] * w + o[2] * x - o[0] * z),
            z + g * (o[2] * w + o[0] * y - o[1] * x),
            w + g * (-o[0] * x - o[1] * y - o[2] * z),
        ];
        let l = hypot(&q);
        self.q = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
        let still = hypot(&self.v) < 0.14 && hypot(&self.w) < 0.07;
        self.rest = if still { self.rest + h } else { 0.0 };
        if self.rest > 0.25 || self.age > 8.0 {
            Outcome::Rest
        } else {
            Outcome::Fly
        }
    }

    /// 절단면 받침: 아래 덩어리의 단면 껍질과 위 덩어리의 단면 껍질이 겹치는 영역의 꼭짓점들이 접촉점이다.
    /// 무게중심이 받침 영역을 벗어나면 접촉력이 한쪽에만 남아 저절로 기울어 떨어진다.
    fn cut_contacts(&mut self, r: &[f64; 9], con: &mut Vec<Contact>) {
        let Some(s) = &self.sup else { return };
        let m = mul(r, s.n);
        let nm = dot(m, s.n);
        let face: Vec<V3> = s
            .face
            .iter()
            .map(|&p| {
                let w = mul(r, p);
                [w[0] + self.x[0], w[1] + self.x[1], w[2] + self.x[2]]
            })
            .collect();
        let over = if nm > 0.35 {
            let flat: Vec<V3> = face
                .iter()
                .map(|&p| {
                    let d = sub(p, s.o);
                    [dot(d, s.u), dot(d, s.v), 0.0]
                })
                .collect();
            clip_convex(hull2d(&flat), &s.lower)
        } else {
            Vec::new()
        };
        let mut lost = over.len() < 3;
        if !lost {
            let n = if nm < 0.98 { m } else { s.n };
            for q in &over {
                let p0 = [
                    s.o[0] + s.u[0] * q[0] + s.v[0] * q[1],
                    s.o[1] + s.u[1] * q[0] + s.v[1] * q[1],
                    s.o[2] + s.u[2] * q[0] + s.v[2] * q[1],
                ];
                let t = dot(sub(face[0], p0), m) / nm;
                if t < -0.6 {
                    lost = true;
                    con.clear();
                    break;
                }
                if t < 0.012 {
                    let at = [p0[0] + s.n[0] * t, p0[1] + s.n[1] * t, p0[2] + s.n[2] * t];
                    con.push(Contact::new(sub(at, self.x), n, -t, MU_CUT));
                }
            }
        }
        if lost {
            self.sup = None;
        }
    }

    /// 땅에 닿은 꼭짓점의 바깥 껍질만 쓴다. 충돌 속도가 한계를 넘으면 그 속도를 돌려준다.
    fn ground_contacts(&self, r: &[f64; 9], land: &Land, con: &mut Vec<Contact>) -> Option<f64> {
        let x = self.x;
        let mut low: Vec<V3> = Vec::new();
        for p in &self.verts {
            let y = x[1] + r[3] * p[0] + r[4] * p[1] + r[5] * p[2];
            let top = if land.is_empty() { 0.02 } else { 0.02 + land.peak() + f64::from(crate::terrain::HIGH) / f64::from(crate::terrain::UNIT) };
            if y < top {
                let q = [x[0] + r[0] * p[0] + r[1] * p[1] + r[2] * p[2], x[2] + r[6] * p[0] + r[7] * p[1] + r[8] * p[2], y];
                if land.is_empty() || y < 0.02 + land.height(q[0], q[1]) {
                    low.push(q);
                }
            }
        }
        let low = if low.len() > 3 { hull2d(&low) } else { low };
        let mut worst = 0.0;
        for q in &low {
            let at = [q[0] - x[0], q[2] - x[1], q[1] - x[2]];
            let vy = self.v[1] + self.w[2] * at[0] - self.w[0] * at[2];
            if vy < worst {
                worst = vy;
            }
            let pen = if land.is_empty() { -q[2] } else { land.height(q[0], q[1]) - q[2] };
            con.push(Contact::new(at, [0.0, 1.0, 0.0], pen, MU_GROUND));
        }
        (worst < -IMPACT).then_some(-worst)
    }

    /// 순차 임펄스
    fn solve(&mut self, r: &[f64; 9], con: &mut [Contact], h: f64) {
        let (m, inv_i) = (self.m, self.inv_i);
        let spin = |t: V3| mul(r, mul(&inv_i, mul_t(r, t)));
        let k_of = |c: &Contact, n: V3| 1.0 / m + dot(cross(spin(cross(c.r, n)), c.r), n);
        let velocity = |b: &Body, c: &Contact| {
            let w = cross(b.w, c.r);
            [b.v[0] + w[0], b.v[1] + w[1], b.v[2] + w[2]]
        };
        let apply = |b: &mut Body, c: &Contact, j: V3| {
            for k in 0..3 {
                b.v[k] += j[k] / m;
            }
            let dw = spin(cross(c.r, j));
            for k in 0..3 {
                b.w[k] += dw[k];
            }
        };
        for c in con.iter_mut() {
            c.k = k_of(c, c.n);
            c.bias = f64::min(1.5, f64::max(0.0, c.pen - 0.004) * 0.15 / h);
        }
        for _ in 0..10 {
            for c in con.iter_mut() {
                let v = velocity(self, c);
                // 아직 닿지 않은 점(pen < 0)은 그 틈만큼의 접근을 허용한다
                let slack = if c.pen < 0.0 { -c.pen / h } else { 0.0 };
                let j0 = c.jn;
                let jn = j0 + (c.bias - slack - dot(v, c.n)) / c.k;
                c.jn = if jn > 0.0 { jn } else { 0.0 };
                let dj = c.jn - j0;
                if dj != 0.0 {
                    apply(self, c, [c.n[0] * dj, c.n[1] * dj, c.n[2] * dj]);
                }
                let v = velocity(self, c);
                let vn = dot(v, c.n);
                let vt = [v[0] - c.n[0] * vn, v[1] - c.n[1] * vn, v[2] - c.n[2] * vn];
                let sp = hypot(&vt);
                if sp > 1e-6 {
                    let g = 1.0 / k_of(c, [vt[0] / sp, vt[1] / sp, vt[2] / sp]);
                    let old = c.jt;
                    let mut nt = [old[0] - vt[0] * g, old[1] - vt[1] * g, old[2] - vt[2] * g];
                    let (l, max) = (hypot(&nt), c.mu * c.jn);
                    if l > max {
                        nt = [nt[0] * max / l, nt[1] * max / l, nt[2] * max / l];
                    }
                    c.jt = nt;
                    apply(self, c, sub(nt, old));
                }
            }
        }
    }
}
impl Contact {
    fn new(r: V3, n: V3, pen: f64, mu: f64) -> Self {
        Contact { r, n, pen, mu, jn: 0.0, jt: [0.0; 3], k: 0.0, bias: 0.0 }
    }
}

/// docs/cleave.test.js에 있던 강체 시험 4개를 같은 입력·같은 문턱으로 옮겼다
#[cfg(test)]
mod tests {
    use super::*;

    fn col(y0: i32, y1: i32) -> (Vec<Part>, Vec<V3>) {
        let (mut parts, mut verts) = (Vec::new(), Vec::new());
        for y in y0..y1 {
            let y = y as f64;
            parts.push(Part { m: 1.0, c: [0.0, y + 0.5, 0.0], h: [1.0, 0.5, 1.0] });
            for x in [-1.0, 1.0] {
                for yy in [y, y + 1.0] {
                    for z in [-1.0, 1.0] {
                        verts.push([x, yy, z]);
                    }
                }
            }
        }
        (parts, verts)
    }
    fn face(y: f64) -> Vec<V3> {
        vec![[-1.0, y, -1.0], [1.0, y, -1.0], [1.0, y, 1.0], [-1.0, y, 1.0]]
    }
    fn top_of_five(v: V3) -> Body {
        let (parts, verts) = col(5, 9);
        let f = face(5.0);
        Body::new(&parts, &verts, Some(([0.0, 1.0, 0.0], [0.0, 5.0, 0.0], &f, &f)), v, [0.0; 3])
    }
    /// 최대 `t`초 동안 돌리고 (결과, 지나온 무게중심 높이의 최솟값)을 돌려준다
    fn run(b: &mut Body, t: f64) -> (Outcome, f64) {
        let (mut now, mut low) = (0.0, f64::INFINITY);
        while now < t {
            let r = b.step(SUBSTEP, &Land::default());
            now += SUBSTEP;
            assert!(b.x.iter().chain(&b.v).chain(&b.q).all(|v| v.is_finite()), "강체 상태가 유한하지 않음");
            low = low.min(b.x[1]);
            if r != Outcome::Fly {
                return (r, low);
            }
        }
        (Outcome::Fly, low)
    }

    #[test]
    fn resting_chunk_does_not_slide_or_sink() {
        let mut b = top_of_five([0.0; 3]);
        assert_eq!(run(&mut b, 3.0).0, Outcome::Rest);
        assert!(hypot(&[b.x[0], b.x[1] - 7.0, b.x[2]]) < 0.03, "정지 덩어리가 움직임 {:?}", b.x);
    }

    #[test]
    fn pushed_chunk_tips_over_the_edge_and_hits_the_ground() {
        let mut b = top_of_five([2.4, 0.0, 0.0]);
        let mut low = 9.0f64;
        while b.sup.is_some() && b.x[0] < 0.9 {
            b.step(SUBSTEP, &Land::default());
            low = low.min(b.x[1]);
        }
        assert!(low > 6.95, "받침을 뚫고 내려감 {low}");
        assert_eq!(run(&mut b, 6.0).0, Outcome::Impact);
        assert!(b.x[0] > 1.0, "밀린 방향으로 떨어지지 않음");
        assert!(b.q[2].abs() > 0.1, "기울지 않고 떨어짐");
    }

    #[test]
    fn chunk_slides_down_a_30_degree_cut_without_a_push() {
        // 상자(반치수 1×3×1, 중심 y=6)를 기울기 30°로 자른 위쪽 절반
        let tilt = std::f64::consts::PI / 6.0;
        let n = norm([tilt.sin(), tilt.cos(), 0.0]);
        let cut_y = |x: f64| 6.0 - x * n[0] / n[1];
        let section: Vec<V3> = [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]].iter().map(|p| [p[0], cut_y(p[0]), p[1]]).collect();
        let mut verts = section.clone();
        verts.extend(face(9.0));
        let (lo, hi) = (cut_y(1.0), 9.0);
        let c = [0.0, (lo + hi) / 2.0, 0.0];
        let part = Part { m: 1.0, c, h: [1.0, (hi - lo) / 2.0, 1.0] };
        let mut b = Body::new(&[part], &verts, Some((n, [0.0, 6.0, 0.0], &section, &section)), [0.0; 3], [0.0; 3]);
        assert_eq!(run(&mut b, 6.0).0, Outcome::Impact);
        assert!(b.x[0] > c[0] + 0.8, "비탈 미끄러짐 실패 {:?}", b.x);
    }

    #[test]
    fn chunk_spreading_on_the_ground_stops_without_falling_over() {
        let (parts, verts) = col(0, 2);
        let mut b = Body::new(&parts, &verts, None, [2.1, 0.0, 0.0], [0.0, 0.0, -0.55]);
        let (r, low) = run(&mut b, 4.0);
        assert_eq!(r, Outcome::Rest);
        assert!(b.x[0] > 0.15 && b.x[0] < 1.5, "이동 거리 {}", b.x[0]);
        assert!(low > 0.9, "땅에 파묻힘");
    }
}
