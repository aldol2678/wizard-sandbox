// node tools/preview-valley.js mill|valley <새 HTML 경로>
// 필드 PR 점검용 진입점. 본편 HTML에는 시험 저장이나 지름길을 넣지 않는다.
'use strict';
function buildValley(html, stop) {
  if (!['valley','mill'].includes(stop)) throw Error('valley 또는 mill을 고르세요.');
  function replace(anchor, content) {
    if (html.split(anchor).length !== 2) throw Error('시험판 경계 확인 필요 ' + anchor);
    html = html.replace(anchor, () => content);
  }
  // 로컬 저장을 읽기 전에 이 문서 안에서만 쓰는 저장소로 바꾼다. 실패하면 시험 진행을 심지 않는다.
  replace('<head>', `<head>
    <meta name="robots" content="noindex,nofollow">
    <meta name="surima-preview" content="valley-${stop}">
    <script>
    (() => {
      const rows = new Map(), store = { getItem:k=>rows.get(k)??null, setItem:(k,v)=>rows.set(k,String(v)), removeItem:k=>rows.delete(k),
        get length(){return rows.size}, key:i=>Array.from(rows.keys())[i]??null, clear:()=>rows.clear() };
      Object.defineProperty(window,'localStorage',{value:store});
      window.valleyDemo = store;
    })();
    </script>
    <style>#sr-transfer { display:none!important }
      #demo-route { position:fixed; z-index:2000; top:max(8px,env(safe-area-inset-top)); left:50%; transform:translateX(-50%);
        font:700 13px/1.35 sans-serif; padding:7px 13px; border:1px solid #edc578; border-radius:9px;
        background:#241920f2; color:#ffedc3; pointer-events:none; white-space:nowrap }
    </style>`);
  const entry = 'function enterField() { audio(); if (FieldView.enter()) beginPlay(); }';
  replace(entry, `function enterField() {
      audio();
      if (!physReady || !window.valleyDemo || window.valleyDemo !== localStorage) return;
      if (!window.valleySeeded) {
        const e=EvidenceRules, book=Journey.pack();
        book[3]=['skip','',0]; book[4]=[['giant',1]];
        book[5]=[1,e.IDS.map(id=>{const t=e.TABLE[id]; return [id,t.zone,t.kind,t.how,1,id===e.W?e.MARKS:id===e.E?['fox']:[]]}),1];
        Journey.load(book);
        const bag=shopSave(); bag.mats.wood+=12;
        if ('${stop}'==='mill') {
          const q=CR.make(bag,CR.recipe('plant','wall','wood'),'식물 벽',true);
          if (q.spell) CR.equip(bag,3,q.spell.id);
        }
        syncLoadout(); window.valleySeeded=true;
      }
      if (FieldView.enter()) {
        beginPlay();
        if ('${stop}'==='mill') {
          FieldView.field.expand();
          placeAt({x:9,z:485,yaw:0,pitch:-.12});
          player.pos.y=1.7+FieldRules.groundY(9,485); FieldView.camera(0);
        }
      }
    }`);
  replace('</body>', `<div id="demo-route">${stop==='mill'?'물레 체험 · 4번 식물 벽':'골짜기 체험 · 마을 의뢰부터'} · 임시 저장</div>
    <style>body.playing #demo-route, body.field #demo-route { display:none }</style></body>`);
  return html;
}
module.exports = buildValley;
if (require.main === module) {
  const fs = require('node:fs');
  fs.writeFileSync(process.argv[3], buildValley(fs.readFileSync(require.resolve('../index.html'),'utf8'),process.argv[2]),{flag:'wx'});
}
