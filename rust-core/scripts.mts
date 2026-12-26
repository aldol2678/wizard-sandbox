/* index.html에 담는 스크립트의 차례와, 타입스크립트를 게임이 읽을 자바스크립트로 바꾸는 일. build.mts와 시험이 쓴다.
   타입스크립트 파일 하나가 <script> 하나가 된다. `export default`가 전역 이름(global)으로 나가고, `import`는 앞서 담긴 스크립트의 전역 이름을 읽는다. 묶어 주는 도구는 쓰지 않는다. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const ROOT = path.join(import.meta.dirname, '..');
type Script = { file: string; global: string };
// index.html에 들어가는 차례 그대로 (맨 앞의 three.js는 빼고). 쓰이는 것이 쓰는 것보다 앞에 온다
export const SCRIPTS: Script[] = [
  { file: 'wasm-core.js', global: 'HouseWasmCore' },
  { file: 'src/settings-rules.ts', global: 'SettingsRules' },
  { file: 'src/settings-view.ts', global: 'Settings' },
  { file: 'invasion-rules.js', global: 'InvasionRules' },
  { file: 'src/workshop-parts.ts', global: 'WorkshopParts' },
  { file: 'workshop-rules.js', global: 'WorkshopRules' },
  { file: 'src/vfx-rules.ts', global: 'VfxRules' },
  { file: 'src/vfx-parts.ts', global: 'VfxParts' },
  { file: 'src/vfx.ts', global: 'Vfx' },
  { file: 'src/spell-view.ts', global: 'SpellView' },
  { file: 'src/spell-sounds.ts', global: 'SpellSounds' },
  { file: 'src/spell-sfx.ts', global: 'SpellSfx' },
  { file: 'src/music.ts', global: 'Music' },
  { file: 'dungeon-rules.js', global: 'DungeonRules' },
  { file: 'dungeon-view.js', global: 'DungeonView' },
  { file: 'src/enemy-sense.ts', global: 'EnemySense' },
  { file: 'src/weather-rules.ts', global: 'WeatherRules' },
  { file: 'src/rain-rules.ts', global: 'RainRules' },
  { file: 'src/bolt-rules.ts', global: 'BoltRules' },
  { file: 'src/mage-tower-rules.ts', global: 'MageTowerRules' },
  { file: 'src/evidence-rules.ts', global: 'EvidenceRules' },
  { file: 'src/giant-rules.ts', global: 'GiantRules' },
  { file: 'src/bestiary.ts', global: 'Bestiary' },
  { file: 'src/field-rules.ts', global: 'FieldRules' },
  { file: 'src/tall-grass.ts', global: 'TallGrass' },
  { file: 'src/mage-tower.ts', global: 'MageTower' },
  { file: 'src/field-land.ts', global: 'FieldLand' },
  { file: 'src/dig-rules.ts', global: 'DigRules' },
  { file: 'src/dig-view.ts', global: 'DigView' },
  { file: 'src/rain-view.ts', global: 'RainView' },
  { file: 'src/bolt-view.ts', global: 'BoltView' },
  { file: 'src/weather-view.ts', global: 'WeatherView' },
  { file: 'hero-rules.js', global: 'HeroRules' },
  { file: 'hero-motion.js', global: 'HeroMotion' },
  { file: 'hero-view.js', global: 'HeroView' },
  { file: 'src/hud-rules.ts', global: 'HudRules' },
  { file: 'src/hud-view.ts', global: 'HUD' },
  { file: 'src/hud-seat.ts', global: 'HudSeat' },
  { file: 'src/world-rules.ts', global: 'WorldRules' },
  { file: 'src/route-rules.ts', global: 'RouteRules' },
  { file: 'src/minimap-rules.ts', global: 'MinimapRules' },
  { file: 'src/minimap-view.ts', global: 'MinimapView' },
  { file: 'src/portrait.ts', global: 'Portrait' },
  { file: 'src/journey-rules.ts', global: 'JourneyRules' },
  { file: 'src/evidence-view.ts', global: 'Evidence' },
  { file: 'src/mill-rules.ts', global: 'MillRules' },
  { file: 'src/mill-view.ts', global: 'MillView' },
  { file: 'src/journey-view.ts', global: 'Journey' },
  { file: 'src/giant-view.ts', global: 'GiantView' },
  { file: 'src/field-view.ts', global: 'FieldView' },
  { file: 'src/workshop-motion.ts', global: 'WorkshopMotion' },
  { file: 'src/workshop-brew.ts', global: 'WorkshopBrew' },
  { file: 'src/workshop-view.ts', global: 'Workshop' },
];

const at = (f: string) => path.join(ROOT, f), read = (f: string) => fs.readFileSync(f, 'utf8');
function tsc(...args: string[]) {
  const bin = at('node_modules/typescript/bin/tsc');
  if (!fs.existsSync(bin)) { console.error('타입스크립트가 없다. 먼저 npm ci를 돌린다 (docs/BUILD.md)'); process.exit(1); }
  const r = spawnSync(process.execPath, [bin, ...args], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) { console.error((r.stdout + r.stderr).trim() + '\n타입이 맞지 않아 멈췄다. index.html은 그대로다'); process.exit(1); }
}

// 타입을 검사하고, 담을 스크립트를 차례대로 돌려준다
export function buildScripts(): { file: string; js: Buffer }[] {
  if (!SCRIPTS.some(s => s.file.endsWith('.ts'))) return SCRIPTS.map(s => ({ file: s.file, js: fs.readFileSync(at(s.file)) }));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-ts-'));
  try {
    tsc('-p', 'tsconfig.json'); tsc('-p', 'tsconfig.tests.json'); tsc('-p', 'tsconfig.views.json', '--rootDir', '.', '--outDir', out);
    return SCRIPTS.map((s, i) => ({ file: s.file, js: s.file.endsWith('.ts') ? Buffer.from(wrap(s, i, read(path.join(out, s.file.replace(/\.ts$/, '.js'))))) : fs.readFileSync(at(s.file)) }));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
}
function wrap(s: Script, i: number, js: string): string {
  const body = js.replace(/require\("([^"]+)"\)/g, (_, name: string) => {
    const file = path.posix.join(path.posix.dirname(s.file), name);
    if (file.endsWith('.glsl')) return `{ __esModule: true, default: ${JSON.stringify(read(at(file)))} }`;
    if (file.endsWith('.woff2')) return `{ __esModule: true, default: ${JSON.stringify(fs.readFileSync(at(file)).toString('base64'))} }`; // 글꼴
    if (file.endsWith('.json')) return JSON.stringify(JSON.parse(read(at(file)))); // 정해진 데이터 (의뢰, 문구)
    const from = SCRIPTS.findIndex(o => o.file.replace(/\.ts$/, '.js') === file);
    if (from < 0 || from >= i) throw Error(`${s.file}: ${name}은(는) 앞서 담긴 스크립트가 아니다`);
    return 'globalThis.' + SCRIPTS[from].global;
  });
  return `/* 원본은 ${s.file}. node rust-core/build.mts가 만든 것이라 여기서 고치지 않는다 */\n(() => { const exports = {};\n${body}\nglobalThis.${s.global} = exports.default; })();\n`;
}
