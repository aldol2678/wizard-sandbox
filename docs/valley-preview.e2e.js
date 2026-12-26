// node docs/valley-preview.e2e.js
'use strict';
const assert = require('node:assert/strict');
const B = require('./invasion.bot.js'), build = require('../tools/preview-valley.js');
const html = require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
(async()=>{
  const b=await B.launch();
  try {
    const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const errors=[]; p.on('pageerror',e=>errors.push(e.message));
    const root='https://surima.test/', key='wizard-sandbox:journey:v1';
    p.setDefaultTimeout(45000);
    await p.route('**/*',r=>{
      const url=r.request().url();
      if(r.request().resourceType()!=='document') return r.abort();
      return r.fulfill({contentType:'text/html;charset=utf-8',body:url===root?'<body></body>':build(html,url.slice(root.length))});
    });
    await p.addInitScript(()=>{window.AudioContext=window.webkitAudioContext=undefined});
    await p.goto(root); await p.evaluate(k=>localStorage.setItem(k,'본편'),key);
    for (const stop of ['mill','valley']) {
      await p.goto(root+stop);
      await p.waitForFunction(()=>typeof physReady!=='undefined'&&physReady);
      await p.tap('#field-btn');
      await p.waitForFunction(()=>FieldView.on && FieldView.field.expanded && playing);
      if(stop==='mill') {
        await p.waitForFunction(()=>document.querySelector('#field-act.on')?.textContent.includes('물레'));
        assert.deepEqual(await p.evaluate(()=>[loadout[3].prop,loadout[3].form,loadout[3].path]),['plant','wall','wood']);
        await p.tap('#field-act'); await p.waitForFunction(()=>run.foes.some(f=>f.kind==='isle-106' && f.hp>0));
      } else {
        assert.ok(await p.evaluate(()=>FieldView.atHome() && !Journey.save().foes['isle-106'] && Evidence.book.save.solved));
      }
      assert.equal(await p.locator('#demo-route:visible,#sr-pick').count(),0);
      await p.goto(root); assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),'본편');
      console.log('PASS',stop,'모바일 터치 진입, 임시 저장 격리');
    }
    assert.deepEqual(errors,[]);
  } finally { await b.close(); }
})().catch(e=>{console.error(e); process.exitCode=1});
