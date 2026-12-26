//! Browser-facing C ABI for wasm32-unknown-unknown (no wasm-bindgen).
//! Only numbers cross the boundary: no strings, no JS objects. Lists go through
//! one f64 scratch buffer that the caller fills right before the call (`tw_buf`),
//! and the shown state comes back as one f64 block (`tw_snapshot`).
//!
//! Two layers share one world. The block functions drive the bare solver and are
//! what the stored baselines pin down. The piece/chunk functions are what the
//! game runs on; piece `i` is always block `i`.
//!
//! ABI version 8: sparse 2 m ground grid, independent of digging.
//! (v7: digging, v6: pillars that lean, topple the way they were told and knock each other over (nothing happens while there are none), v5: fixed walls, walking bodies and segment tests, v4: piece durability and crush damage (off until `tw_durability(1)`), v3: pieces and chunks moved here from index.html, v2: blocks only, v1: the pilot's 12-block tower without rotation.)
#[cfg(test)]
mod all_pairs;
pub mod body;
pub mod game;
mod near;
pub mod physics;
pub mod pillar;
pub mod terrain;
pub mod walls;

use body::{Outcome, V3};
use game::{Game, Piece, Support, Target};
use physics::World;
use terrain::{Dig, Keep};
use std::cell::RefCell;
use walls::{Aabb, Walker};

thread_local! {
    static GAME: RefCell<Game> = RefCell::new(Game::new());
    static BUF: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static OUT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static SNAPSHOT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}
fn game<R>(f: impl FnOnce(&mut Game) -> R) -> R {
    GAME.with(|g| f(&mut g.borrow_mut()))
}
fn world<R>(f: impl FnOnce(&mut World) -> R) -> R {
    game(|g| f(&mut g.world))
}

#[unsafe(no_mangle)]
pub extern "C" fn tw_abi_version() -> u32 {
    8
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_init() {
    game(|g| *g = Game::new());
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_step(dt: f64) {
    world(|w| w.step(dt));
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_block_count() -> u32 {
    world(|w| w.blocks.len() as u32)
}
/// field: 0=x 1=y 2=z 3=vx 4=vy 5=vz 6=qw 7=qx 8=qy 9=qz 10=wx 11=wy 12=wz
/// 13=state (0 static, 1 active, 2 sleep) 14=hx 15=hy 16=hz. Unknown index/field returns 0.
#[unsafe(no_mangle)]
pub extern "C" fn tw_block_get(i: u32, field: u32) -> f64 {
    world(|w| match w.blocks.get(i as usize) {
        Some(b) => match field {
            0 => b.x,
            1 => b.y,
            2 => b.z,
            3 => b.vx,
            4 => b.vy,
            5 => b.vz,
            6 => b.qw,
            7 => b.qx,
            8 => b.qy,
            9 => b.qz,
            10 => b.wx,
            11 => b.wy,
            12 => b.wz,
            13 => b.state as f64,
            14 => b.hx,
            15 => b.hy,
            16 => b.hz,
            _ => 0.0,
        },
        None => 0.0,
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_impulse(i: u32, vx: f64, vy: f64, vz: f64) {
    world(|w| w.impulse(i as usize, vx, vy, vz));
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_reset() {
    world(|w| w.reset());
}
/// kind: 0 = 12-block tower (pilot baseline), 1 = house + tower (110 blocks),
/// 2 = flat 21x21 field (441 blocks, game scale). Unknown kind rebuilds the house.
/// These are bare blocks, so any pieces and chunks are dropped.
#[unsafe(no_mangle)]
pub extern "C" fn tw_layout(kind: u32) {
    game(|g| {
        g.clear();
        g.world.layout(kind);
    });
}
/// Radial explosion: blocks within radius of (cx,cy,cz) are pushed away + up.
#[unsafe(no_mangle)]
pub extern "C" fn tw_explode(cx: f64, cy: f64, cz: f64, radius: f64, power: f64) {
    world(|w| w.explode(cx, cy, cz, radius, power));
}
/// Uniform directional knockback (wind blade): every block gets dir * power.
#[unsafe(no_mangle)]
pub extern "C" fn tw_knockback(dx: f64, dy: f64, dz: f64, power: f64) {
    world(|w| w.knockback(dx, dy, dz, power));
}
/// Upward eruption (lava): blocks within radius of (cx,cz) are thrown upward + outward.
#[unsafe(no_mangle)]
pub extern "C" fn tw_erupt(cx: f64, cz: f64, radius: f64, power: f64) {
    world(|w| w.erupt(cx, cz, radius, power));
}
/// Set (or append, when i == block count) one block with its home pose.
#[unsafe(no_mangle)]
pub extern "C" fn tw_set_block(
    i: u32,
    x: f64,
    y: f64,
    z: f64,
    qw: f64,
    qx: f64,
    qy: f64,
    qz: f64,
    hx: f64,
    hy: f64,
    hz: f64,
) {
    world(|w| w.set_block(i as usize, x, y, z, qw, qx, qy, qz, hx, hy, hz));
}

/* ---- pieces and chunks ---- */

/// Reads the scratch buffer front to back. Reading past the end yields zeros.
struct Reader<'a>(&'a [f64]);
impl Reader<'_> {
    fn num(&mut self) -> f64 {
        match self.0.split_first() {
            Some((v, rest)) => {
                self.0 = rest;
                *v
            }
            None => 0.0,
        }
    }
    fn arr<const N: usize>(&mut self) -> [f64; N] {
        std::array::from_fn(|_| self.num())
    }
    fn points(&mut self, n: u32) -> Vec<V3> {
        (0..n).map(|_| self.arr()).collect()
    }
}
fn with_buf<R>(f: impl FnOnce(&mut Game, Reader) -> R) -> R {
    BUF.with(|b| game(|g| f(g, Reader(&b.borrow()))))
}

/// Make the scratch buffer hold `len` numbers and return its address. The address
/// is only good until the next `tw_*` call that takes data or grows the memory.
#[unsafe(no_mangle)]
pub extern "C" fn tw_buf(len: u32) -> *mut f64 {
    BUF.with(|b| {
        let mut b = b.borrow_mut();
        b.clear();
        b.resize(len as usize, 0.0);
        b.as_mut_ptr()
    })
}
/// Remove every piece, chunk and block.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pieces_clear() {
    game(|g| g.clear());
}
/// Set (or append, when i == piece count) one piece and put its block where the piece is shown.
/// buf: home 3, home quat xyzw 4, half 3, mass, scale 3, shown pos 3, shown quat xyzw 4, velocity 3,
/// state, disturbed, lift = 27 numbers. Hull and supports start empty.
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_set(i: u32) {
    with_buf(|g, mut r| {
        let p = Piece {
            home: r.arr(),
            home_q: r.arr(),
            half: r.arr(),
            mass: r.num(),
            scale: r.arr(),
            pos: r.arr(),
            q: r.arr(),
            vel: r.arr(),
            state: r.num() as u32,
            disturbed: r.num() != 0.0,
            lift: r.num() != 0.0,
            ..Piece::default()
        };
        g.set_piece(i as usize, p);
    });
}
/// Corners of the shown shape before scaling. buf: n points.
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_hull(i: u32, n: u32) {
    with_buf(|g, mut r| {
        if let Some(p) = g.pieces.get_mut(i as usize) {
            p.hull = r.points(n);
        }
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_scale(i: u32, x: f64, y: f64, z: f64) {
    game(|g| {
        if let Some(p) = g.pieces.get_mut(i as usize) {
            p.scale = [x, y, z];
        }
    });
}
/// Put the block back where the piece is shown, full size and at rest.
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_place(i: u32) {
    game(|g| {
        if (i as usize) < g.pieces.len() {
            g.place(i as usize, 1.0);
        }
    });
}
/// Mark a piece as touched by a spell, so it is no longer pinned to its home.
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_disturb(i: u32) {
    game(|g| {
        if let Some(p) = g.pieces.get_mut(i as usize) {
            p.disturbed = true;
        }
    });
}
/// Which pieces hold up which. buf, for pieces 0..n: count, then that many piece numbers;
/// -1 = a removed piece that had collapsed, -2 = a removed piece that was still standing.
#[unsafe(no_mangle)]
pub extern "C" fn tw_supports(n: u32) {
    with_buf(|g, mut r| {
        for p in g.pieces.iter_mut().take(n as usize) {
            let count = r.num() as usize;
            p.supports = (0..count)
                .map(|_| match r.num() {
                    -1.0 => Support::Removed(true),
                    -2.0 => Support::Removed(false),
                    j => Support::Piece(j as usize),
                })
                .collect();
        }
    });
}
/// One frame: solver, then shown poses, then pinning untouched pieces.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pieces_step(dt: f64) {
    game(|g| g.step(dt));
}
/// Clear every disturbed mark (the page starts to rewind the world).
#[unsafe(no_mangle)]
pub extern "C" fn tw_pieces_calm() {
    game(|g| g.calm());
}
/// Put every piece back home and drop the chunks (the rewind is over). Disturbed marks stay.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pieces_reset() {
    game(|g| g.reset());
}
/// Everything the page has to redraw: the pieces that changed since the last snapshot, in order.
/// Returns the address of [count, then count records of 13 numbers]: piece number, pos 3,
/// quat xyzw 4, velocity 3, state, disturbed. Good until the next `tw_*` call.
#[unsafe(no_mangle)]
pub extern "C" fn tw_snapshot() -> *const f64 {
    SNAPSHOT.with(|s| {
        let mut s = s.borrow_mut();
        game(|g| g.snapshot(&mut s));
        s.as_ptr()
    })
}

/// Turn pieces into one rigid chunk and return its id (0 = rejected).
/// buf: velocity 3, spin 3, cut normal 3, point on the cut 3, then the piece numbers, then the
/// world-space points: all corners, lower cut section, upper cut section.
/// Without a lower and an upper section the chunk has no cut face to rest on.
#[unsafe(no_mangle)]
pub extern "C" fn tw_chunk_new(pieces: u32, corners: u32, lower: u32, upper: u32) -> u32 {
    with_buf(|g, mut r| {
        let (v, w, n, o) = (r.arr(), r.arr(), r.arr(), r.arr());
        let list: Vec<usize> = (0..pieces).map(|_| r.num() as usize).collect();
        let (corners, lower, upper) = (r.points(corners), r.points(lower), r.points(upper));
        let sup = (!lower.is_empty() && !upper.is_empty()).then_some((n, o, &lower[..], &upper[..]));
        g.new_chunk(&list, &corners, sup, v, w)
    })
}
/// Forget a chunk; its pieces stay where they are.
#[unsafe(no_mangle)]
pub extern "C" fn tw_chunk_drop(id: u32) {
    game(|g| {
        g.drop_chunk(id);
    });
}
/// Break a chunk up into moving pieces. buf: 3 random numbers in 0..1 per piece.
#[unsafe(no_mangle)]
pub extern "C" fn tw_chunk_release(id: u32, spread: f64) {
    with_buf(|g, r| g.release_chunk(id, spread, r.0));
}
/// Move every chunk by one frame. Returns how many hit the ground or came to rest and must be released.
#[unsafe(no_mangle)]
pub extern "C" fn tw_chunks_step(dt: f64) -> u32 {
    game(|g| g.step_chunks(dt) as u32)
}
/// field: 0-2 centre of mass, 3-6 quat xyzw, 7-9 velocity, 10-12 spin, 13 impact speed,
/// 14 outcome of the last step (0 flying, 1 hit the ground, 2 at rest). Unknown id/field returns 0.
#[unsafe(no_mangle)]
pub extern "C" fn tw_chunk_get(id: u32, field: u32) -> f64 {
    game(|g| {
        let Some(c) = g.chunk(id) else { return 0.0 };
        match field {
            0..=2 => c.body.x[field as usize],
            3..=6 => c.body.q[field as usize - 3],
            7..=9 => c.body.v[field as usize - 7],
            10..=12 => c.body.w[field as usize - 10],
            13 => c.body.impact,
            14 => match c.outcome {
                Outcome::Fly => 0.0,
                Outcome::Impact => 1.0,
                Outcome::Rest => 2.0,
            },
            _ => 0.0,
        }
    })
}

/* ---- durability and crush (invasion mode) ---- */

/// Turn durability on (non-zero) or off. While off, every hard hit knocks a piece loose at once (free mode).
#[unsafe(no_mangle)]
pub extern "C" fn tw_durability(on: u32) {
    game(|g| g.durable = on != 0);
}
/// Give a piece fresh durability. `guard`: how much of the player's own spell damage gets through (1 = all).
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_tough(i: u32, tough: f64, guard: f64) {
    game(|g| g.set_tough(i as usize, tough, guard));
}
/// Wear one piece down. `own`: non-zero for the player's spells. Returns 1 when the piece is loose (now or already).
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_wear(i: u32, damage: f64, own: u32) -> u32 {
    game(|g| g.wear(i as usize, damage, own != 0) as u32)
}
/// Wear down every piece that touches a sphere and blast the loose ones with `power`.
/// The player's own damage (`own`) fades toward the edge; an enemy's does not.
/// Returns how many pieces broke; their numbers are at the address `tw_out` returns.
#[unsafe(no_mangle)]
pub extern "C" fn tw_damage_sphere(cx: f64, cy: f64, cz: f64, radius: f64, damage: f64, power: f64, own: u32) -> u32 {
    OUT.with(|o| {
        let mut o = o.borrow_mut();
        game(|g| g.damage_sphere([cx, cy, cz], radius, damage, power, own != 0, &mut o));
        o.len() as u32
    })
}
/// Damage that fast pieces deal to what they overlap. buf: n targets of id, foot 3, radius, height.
/// The n damages are at the address `tw_out` returns. One piece hits one target once per flight.
#[unsafe(no_mangle)]
pub extern "C" fn tw_take_crush(n: u32) {
    OUT.with(|o| {
        with_buf(|g, mut r| {
            let targets: Vec<Target> = (0..n).map(|_| Target { id: r.num() as u32, foot: r.arr(), radius: r.num(), height: r.num() }).collect();
            g.take_crush(&targets, &mut o.borrow_mut());
        })
    });
}
/// Where the last list result lives. Good until the next `tw_*` call.
#[unsafe(no_mangle)]
pub extern "C" fn tw_out() -> *const f64 {
    OUT.with(|o| o.borrow().as_ptr())
}

/* ---- fixed walls (dungeon) ---- */

/// Replace the fixed walls. buf: n boxes of low corner 3, high corner 3. No walls (n = 0) switches all of this off.
#[unsafe(no_mangle)]
pub extern "C" fn tw_walls(n: u32) {
    with_buf(|g, mut r| g.walls = (0..n).map(|_| Aabb { lo: r.arr(), hi: r.arr() }).collect());
}
/// Walk an upright body (feet x y z, radius, height, highest step it can climb) by (dx, dy, dz) past the walls and
/// the pieces that still stand. At `tw_out`: feet 3, floor height, 1 if it bumped into something.
#[unsafe(no_mangle)]
pub extern "C" fn tw_walk(x: f64, y: f64, z: f64, dx: f64, dy: f64, dz: f64, r: f64, h: f64, step: f64) {
    let w = game(|g| g.walk([x, y, z], [dx, dy, dz], Walker { r, h, step }));
    OUT.with(|o| *o.borrow_mut() = vec![w.p[0], w.p[1], w.p[2], w.floor, w.bumped as u32 as f64]);
}
/// First wall or standing piece a ball of radius r meets on the way from a to b.
/// At `tw_out`: how far along the way (0..1, or -1 for nothing), piece number (-1 = a wall).
#[unsafe(no_mangle)]
pub extern "C" fn tw_ray(ax: f64, ay: f64, az: f64, bx: f64, by: f64, bz: f64, r: f64) {
    let hit = game(|g| g.ray([ax, ay, az], [bx, by, bz], r));
    OUT.with(|o| *o.borrow_mut() = hit.map_or(vec![-1.0, -1.0], |(t, i)| vec![t, i.map_or(-1.0, |i| i as f64)]));
}
/// Durability a piece has left (what the cracks show). Unknown piece returns 0.
#[unsafe(no_mangle)]
pub extern "C" fn tw_piece_hp(i: u32) -> f64 {
    game(|g| g.pieces.get(i as usize).map_or(0.0, |p| p.hp))
}

/* ---- pillars (field) ---- */

/// Bind upright stacked pieces into one pillar and return its id (0 = rejected). buf: n piece numbers.
/// `round`: non-zero for a round foot. (lx, lz): starting lean as a vector (direction x angle).
/// `ease`: how fast soft ground tilts it. `up`: 1 = standing already, 0 = rises out of the ground.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_new(n: u32, round: u32, lx: f64, lz: f64, ease: f64, up: f64) -> u32 {
    with_buf(|g, mut r| {
        let list: Vec<usize> = (0..n).map(|_| r.num() as usize).collect();
        g.new_pillar(&list, round != 0, [lx, lz], ease, up)
    })
}
/// How soft the ground under a pillar is (0..1).
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_soft(id: u32, soft: f64) {
    game(|g| {
        if let Some(p) = g.pillar(id) {
            p.soft = soft;
        }
    });
}
/// Lean a standing pillar toward (dx, dz) up to `to` x its balance angle, but by `least` radians at least.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_push(id: u32, dx: f64, dz: f64, to: f64, least: f64) {
    game(|g| g.push_pillar(id, [dx, dz], to, least));
}
/// Topple a standing pillar toward (dx, dz) with a starting spin. Returns 1 when it starts to fall.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_fall(id: u32, dx: f64, dz: f64, spin: f64) -> u32 {
    game(|g| g.fall_pillar(id, [dx, dz], spin) as u32)
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_slow(id: u32, k: f64) {
    game(|g| g.slow_pillar(id, k));
}
/// The pillar this one would hit first if it fell toward (dx, dz), or 0.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_meets(id: u32, dx: f64, dz: f64) -> u32 {
    game(|g| g.pillar_meets(id, [dx, dz]))
}
/// Forget a pillar; its pieces stay where they are.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_drop(id: u32) {
    game(|g| {
        g.drop_pillar(id);
    });
}
/// Make the pieces from number `k` (0 = lowest) up a pillar of their own, leaning just as they are. Returns its id (0 = rejected).
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_split(id: u32, k: usize) -> u32 {
    game(|g| g.split_pillar(id, k))
}
/// Break a pillar up into moving pieces. buf: 3 random numbers in 0..1 per piece.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillar_release(id: u32, spread: f64) {
    with_buf(|g, r| g.release_pillar(id, spread, r.0));
}
/// Move every pillar by one frame. Returns how many there are; 14 numbers each are at `tw_out`:
/// id, state (0 rising, 1 standing, 2 falling), lean 2, angle, spin, heading 2, balance angle, being pushed,
/// outcome (0 none, 1 on the ground, 2 slipping off a stump, 3 stopped by something, 4 touching a pillar), that pillar, risen 0..1, height.
#[unsafe(no_mangle)]
pub extern "C" fn tw_pillars_step(dt: f64) -> u32 {
    OUT.with(|o| {
        let mut o = o.borrow_mut();
        o.clear();
        game(|g| {
            g.step_pillars(dt);
            g.pillars.iter().for_each(|p| p.report(&mut o));
            g.pillars.len() as u32
        })
    })
}

/* ---- dug ground (field) ---- */

/// Dig once. buf: ax az bx bz radius depth(negative piles up) deepest(or highest) rim kind soot soot_radius worn worn_radius, then `keep` circles
/// (x z radius) that must stay as they are. kind: 0 by depth, 1 dirt, 2 stone, 3 mud, 4 cooled lava.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig(keep: u32) {
    with_buf(|g, mut r| {
        let (a, b) = ([r.num(), r.num()], [r.num(), r.num()]);
        let (radius, deep, most, rim, kind) = (r.num(), r.num(), r.num(), r.num(), r.num() as u8);
        let d = Dig { a, b, r: radius, deep, most, rim, kind, soot: r.num(), soot_r: r.num(), worn: r.num(), worn_r: r.num() };
        let keep: Vec<Keep> = (0..keep).map(|_| [r.num(), r.num(), r.num()]).collect();
        g.world.land.dig(&d, &keep);
    });
}
/// Replace the base mesh using [x, z, y] triples. Empty input restores the flat map.
#[unsafe(no_mangle)]
pub extern "C" fn tw_ground_base() {
    with_buf(|g, r| g.world.land.set_base(r.0));
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_ground_height(x: f64, z: f64) -> f64 {
    world(|w| w.land.height(x, z))
}
/// Ground delta at (x, z), 0 where nothing was dug.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_height(x: f64, z: f64) -> f64 {
    world(|w| w.land.delta(x, z))
}
/// Surface of the nearest point: kind * 65536 + soot * 256 + worn grass.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_look(x: f64, z: f64) -> u32 {
    let o = world(|w| w.land.look(x, z));
    o.kind as u32 * 65536 + o.soot as u32 * 256 + o.worn as u32
}
/// Chunks (8 m) to draw again since the last call. Returns how many; their numbers (x, z) are at `tw_out`.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_dirty() -> u32 {
    let list = world(|w| w.land.take_dirty());
    OUT.with(|o| *o.borrow_mut() = list.iter().flat_map(|c| [c.0 as f64, c.1 as f64]).collect());
    list.len() as u32
}
/// What to draw for one chunk: 35 x 35 heights (one point more on every side) and 33 x 33 surfaces. Returns 1, or 0 when it is untouched.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_draw(cx: i32, cz: i32) -> u32 {
    OUT.with(|o| world(|w| w.land.draw((cx, cz), &mut o.borrow_mut()) as u32))
}
/// Move all dug ground back toward flat by `by` / 64 m.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_heal(by: u32) {
    world(|w| w.land.heal(by.min(1024) as i32));
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_clear() {
    world(|w| w.land.clear());
}
/// Fingerprint of the ground: the same digs in the same order give the same number everywhere.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_hash() -> u32 {
    world(|w| w.land.hash())
}
/// Largest height difference between neighbours, in 1/64 m.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_steepest() -> u32 {
    world(|w| w.land.steepest() as u32)
}
/// How many chunks hold dug ground.
#[unsafe(no_mangle)]
pub extern "C" fn tw_dig_count() -> u32 {
    world(|w| w.land.len() as u32)
}
