//! Browser-facing C ABI for wasm32-unknown-unknown (no wasm-bindgen).
//! Numbers only cross the boundary: no pointers, no strings, no JS objects.
//! ABI version 2 (v1 was the pilot's 12-block tower, no rotation).
pub mod physics;

use physics::World;
use std::cell::RefCell;

thread_local! {
    static WORLD: RefCell<World> = RefCell::new(World::new());
}
fn world<R>(f: impl FnOnce(&mut World) -> R) -> R {
    WORLD.with(|w| f(&mut w.borrow_mut()))
}

#[unsafe(no_mangle)]
pub extern "C" fn tw_abi_version() -> u32 {
    2
}
#[unsafe(no_mangle)]
pub extern "C" fn tw_init() {
    world(|w| *w = World::new());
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
#[unsafe(no_mangle)]
pub extern "C" fn tw_layout(kind: u32) {
    world(|w| w.layout(kind));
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
/// Used by the game integration to load its own 441-piece layout.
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
