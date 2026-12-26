'use strict';
/* 가까운 쌍만 견주는 솔버가 옛 솔버와 비트까지 같은지 house.wasm으로 확인한다 (Node, 의존성 없음, 약 20초).
     node docs/broadphase.test.js [시험할.wasm]
   1) 게임이 기록한 붕괴 장면 600틱(가르기·바위·불꽃탄·증기 폭발, 475조각)의 자세가 매 틱 게임이 낸 값과 같은가
   2) 마을 100·441·1,000조각과 한곳에 몰린 장면, 던전처럼 벽이 있는 장면에서 블록의 모든 값이 옛 코어와 매 스텝 같은가
   옛 코어(커밋 2882024의 house.wasm)는 lab/physics-broadphase/before.wasm.br에 있다. 더 넓은 무작위 비교는 cargo test가 한다. */
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), crypto = require('node:crypto');
const ROOT = path.join(__dirname, '..'), LAB = path.join(ROOT, 'lab/physics-broadphase');
const S = require(path.join(LAB, 'src/scenes.js')), { makeFacade } = require(path.join(ROOT, 'wasm-core.js'));
const file = path.resolve(process.argv[2] || path.join(ROOT, 'house.wasm'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const unpack = (f) => zlib.brotliDecompressSync(fs.readFileSync(path.join(LAB, f)));
const oldBytes = unpack('before.wasm.br'), newBytes = fs.readFileSync(file), trace = JSON.parse(unpack('trace/collapse.json.br')), v = S.village(trace);
const inside = (bytes) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports, core = (bytes) => makeFacade(inside(bytes));
// 옛 코어에는 나중에 더한 기둥 함수(ABI v6), 땅 파임 함수(ABI v7), 지면 함수(ABI v8)가 없다. 이 비교는 그것을 부르지 않으므로 자리만 채우고, 부르면 바로 멈춘다
function older(bytes) { const a = inside(bytes), b = inside(newBytes), fill = {}; for (const k in b) if (typeof b[k] === 'function' && !a[k]) { if (!/^tw_(pillar|dig|ground_(base|height)$)/.test(k)) fail('옛 코어에 없는 함수: ' + k); fill[k] = () => fail('옛 코어에 없는 함수를 불렀다: ' + k); } return makeFacade({ ...fill, ...a, tw_abi_version: b.tw_abi_version }); }
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };
if (sha(oldBytes) !== '7cc4877659c21632dc878096e4f327b2499bfb99e9f26a958dd791e8172fe0c4') fail('옛 코어가 커밋 2882024의 것이 아님');
if (oldBytes.equals(newBytes)) fail('시험할 코어가 옛 코어와 같은 파일이라 비교할 것이 없음');

const game = S.replayer(core(newBytes), trace);
for (let t = 0; t < game.length; t++) { game.step(); if (S.poseHash(game.pose()) !== trace.hashes[t]) fail(`기록한 장면: ${t + 1}번째 틱의 자세가 게임과 다름`); }
console.log(`기록한 붕괴 장면: ${game.length}틱 모두 게임과 비트까지 같음`);

const A = older(oldBytes), B = core(newBytes);
function both(name, steps, make, dt = 1 / 60) {
  make(A); make(B);
  let most = 0;
  for (let k = 0; k < steps; k++) {
    A.stepPieces(dt); B.stepPieces(dt);
    if (S.hash(A) !== S.hash(B)) fail(`${name}: ${k + 1}번째 스텝의 블록 상태가 다름`);
    most = Math.max(most, S.moving(B));
  }
  if (!most) fail(name + ': 움직인 조각이 없어 비교가 비어 있음');
  console.log(`${name}: ${steps}스텝 같음 (움직인 조각 최대 ${most}개)`);
}
both('마을 100, 전부', 240, c => S.town(c, v, 100, 1));
both('마을 441, 1/4', 90, c => S.town(c, v, 441, 0.25));
both('마을 441, 전부, 30fps', 60, c => S.town(c, v, 441, 1), 1 / 30);
both('마을 441, 되돌린 뒤 다시', 60, c => { S.town(c, v, 441, 1); for (let k = 0; k < 20; k++) c.stepPieces(1 / 60); c.calmPieces(); c.resetPieces(); c.explode(0, 1, 0, 30, 14); for (let i = 0; i < 441; i++) c.disturb(i); });
both('마을 1,000, 전부', 40, c => S.town(c, v, 1000, 1));
both('한곳에 몰린 441', 40, c => S.pile(c, v, 441, 3));
both('벽 사이 441', 60, c => { S.town(c, v, 441, 1); c.setWalls([[-8, 0, -30, -7, 9, 30], [6, 0, -30, 7, 9, 30], [-30, 0, 4, 30, 9, 5]]); });
console.log(`모두 통과 (${path.relative(process.cwd(), file)} ${newBytes.length} B ${sha(newBytes).slice(0, 8)}…)`);
