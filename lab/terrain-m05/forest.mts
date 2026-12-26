/* 본편 파일은 읽기만 한다. 이 서버의 /forest 응답 안에서만 금빛 큰나무 동쪽 길을 낸다. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { observation } from './observation.mts';

export const trail = [[62, 130], [82, 130], [99, 130], [105, 130]];
// 물리와 그림에 각각 지형을 주지 않는다. #48의 시험처럼 지면 원본만 고친다.
function ridge(x: number, z: number, edge: number) {
  return Math.max(0, Math.min(6, (x - 66) / 4, (116 - x) / 2, (24 - Math.abs(z - 130)) / 2, -edge * 0.7));
}

// 같은 주소에서 실행한 본편의 저장본도 만지지 않게 페이지 수명 동안 메모리만 쓴다.
function temporary() {
  const m = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', { value: {
    get length() { return m.size; }, key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k), clear: () => m.clear(),
  } });
}

export function forest(html: string) {
  function once(source: string, token: string, next: string) {
    assert.equal(source.split(token).length, 2, '내장본의 삽입 지점 확인 필요 ' + token);
    return source.replace(token, () => next);
  }
  let found = 0;
  const out = html.replace(/(<script src="data:application\/javascript;base64,)([A-Za-z0-9+/=]+)/g,
    (whole, prefix, data) => {
      let js = Buffer.from(data, 'base64').toString();
      if (!js.startsWith('/* 원본은 src/field-rules.ts.')) return whole;
      found++;
      js = once(js, 'const SHAPE =', 'MEADOW.push([76,130,12],[88,130,13],[101,130,15]); const SHAPE =');
      js = once(js, 'const PATHS = [', 'const PATHS = [' + JSON.stringify(trail) + ',');
      js = once(js, 'const GROVES = [', 'const GROVES = [[93,130,22],');
      js = once(js, 'function groundY(x, z) {', `function groundY(x, z) {
        if (x > 66 && x < 116 && Math.abs(z - 130) < 24) {
          const h = (${ridge})(x, z, edge(x, z)); if (h > 0) return h;
        }`);
      js = once(js, 'list = [[TREE.x,', 'list = [[102, 128, .76, landBase(102, 128) + 1.16], [102, 132, .76, landBase(102, 132) + 1.16], [TREE.x,');
      js = once(js, 'const START = { x: 1.2, z: 33, yaw: Math.PI, pitch: 0.045 };',
        'const START = { x: 62, z: 130, yaw: -Math.PI / 2, pitch: -0.08 };');
      return prefix + Buffer.from(js).toString('base64');
    });
  assert.equal(found, 1);
  const page = once(out, '<head>', `<head><script>(${temporary})();</script>`);
  return once(page, '</body>', `<script>(${observation})();</script></body>`);
}

export async function serve() {
  const original = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const preview = forest(original);
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/forest') res.end(preview);
    else if (req.url === '/') res.end(original);
    else { res.statusCode = 204; res.end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return { root: 'http://127.0.0.1:' + addr.port, close: () => server.close() };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.includes('--html')) {
    process.stdout.write(forest(readFileSync(new URL('../../index.html', import.meta.url), 'utf8')));
  } else {
    const { root } = await serve();
    console.log(`실험용 금빛 숲  ${root}/forest\n원본 대조  ${root}/\n종료  Ctrl+C`);
  }
}
