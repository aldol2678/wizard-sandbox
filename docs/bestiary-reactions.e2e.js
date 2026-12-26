// node docs/bestiary-reactions.e2e.js — 대여 주문 두 개와 연계 주문을 각각 새 상대에게 직접 시전한다.
const assert = require('node:assert/strict');
const B = require('./invasion.bot.js');
async function check() {
  const server = await B.serve(), browser = await B.launch();
  try {
    const p = await B.open(browser,server.url,{vp:{width:390,height:844},touch:true});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.evaluate(()=>{
      canvas.requestPointerLock=()=>{};
      __seed(11); enterField(); locked=!IS_TOUCH; playing=started=true;
      document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
      JourneyRules.skip(Journey.save()); __T.frames(8);
      window.press=(doIt,val='')=>{
        const el=document.querySelector('#jn-win [data-do="'+doIt+'"]'+(val?'[data-val="'+val+'"]':''));
        if(!el) throw Error('버튼 없음 '+doIt+' '+val);
        el.click();
      };
      Journey.show('foes'); press('shelf','trial'); __draw();
    });
    if (process.env.SHOT) await p.screenshot({path:process.env.SHOT+'/loan.png'});
    const ids=new Set(), misses=[];
    let opened=0;
    for(let i=0;i<7;i++) {
      const keys=await p.evaluate(()=>Array.from(document.querySelectorAll('[data-do=loan]'),el=>el.dataset.val));
      assert.ok(keys.length);
      for(const key of keys) {
        assert.ok(!ids.has(key)); ids.add(key);
        const link=key!=='isle-049' && key!=='isle-101';
        for(const slot of link?[0,1,2]:[0,1]) {
          const out=await p.evaluate(({key,slot})=>{
            const V=FieldView, g=V.field;
            const state=()=>JSON.stringify([Journey.pack(),shopSave(),loadout,craftSel]);
            const before=state();
            const b=Bestiary.byKind[key], row=document.querySelector('[data-do=loan][data-val="'+key+'"]').closest('article');
            const stats=row.querySelector('.isle-stats');
            if(key==='isle-101' ? stats : !stats || !stats.textContent.includes('위험 Lv.'+b.level) ||
              !stats.textContent.includes('추천 '+b.circle+'서클') || !stats.textContent.includes('체력 '+b.hp)) throw Error('도감 수치 '+key);
            press('loan',key); __T.frames(4);
            const f=g.practice;
            if(!playing || f?.kind!==key || loadout.some(q=>!q||q.id>=0)) throw Error('대여 실패 '+key);
            if(b.level && !document.querySelector('#jn-line').textContent.includes(b.circle+'서클 · Lv.'+b.level))
              throw Error('모의전 서클·레벨 '+key);
            if(!Bestiary.canLink(b) && loadout[2].prop!=='water') throw Error('물 탄 누락 '+key);
            pickCraft(slot);
            const q=curPlan(), ground=['erupt','whirl'].includes(q.form);
            __T.aim(f.x, f.y+(ground ? .04 : Bestiary.center(Bestiary.byKind[key])), f.z);
            __T.look(); release(.12);
            __T.frames(102);
            const bits=V.practiceFindings[key]||0, hp=f.hp, opened=f.openUntil>g.time;
            if(slot===2 && (!document.querySelector('#jn-line').textContent.includes('빈틈') || V.weak(f)!==Bestiary.link.power))
              throw Error('연계 피드백 '+key+' / '+f.act+' / '+hp+' / '+bits);
            Journey.show('foes'); press('stop-trial'); __T.frames(16);
            const clean=!g.practice && state()===before && !g.drops.length;
            Journey.show('foes');
            const count=document.querySelector('[data-do=loan][data-val="'+key+'"]').closest('article').querySelectorAll('.noted').length;
            return {key,slot,prop:q.prop,form:q.form,hp,bits,count,clean,opened};
          },{key,slot});
          if(out.opened) opened++;
          if(!out.clean || out.bits!==(slot===0?1:3) || out.count!==Math.min(slot+1,2) || out.opened!==(slot===2)) {
            console.error('미확인',out); misses.push(out);
          }
        }
        console.log('시전 완료',key);
      }
      await p.evaluate(()=>press('region','1'));
    }
    // 숫자키 3을 고른 상태에서 대여하고 세 가지 종료 경로에서도 원래 칸을 돌려받는다.
    const restored=await p.evaluate(()=>{
      Journey.close(); __T.frames(6); pickCraft(2);
      const V=FieldView, state=()=>JSON.stringify([shopSave(),loadout,craftSel]), before=state();
      const result=[];
      for(const end of ['down','away','quit']){
        if(!V.practice('isle-101',true)) throw Error('대여 실패 '+end);
        __T.frames(5); pickCraft(1);
        if(end==='down') { V.field.hurt(200,'시험'); __T.frames(260); }
        if(end==='away') { player.pos.z=48; __T.frames(8); }
        if(end==='quit') { leaveInvasion(); }
        result.push(state()===before && !V.field?.practice);
        if(end!=='quit'){ V.goHome(); __T.frames(20); }
      }
      return result;
    });
    assert.deepEqual(restored,[true,true,true]);
    assert.equal(ids.size,25);
    assert.deepEqual(errors,[]);
    assert.deepEqual(misses,[]);
    assert.equal(opened,23);
    console.log('25종 × 대여 2종 + 연계 23종 · 시전, 반응, 기록 분리, 원상 복구 확인');
  } finally {await browser.close();server.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
