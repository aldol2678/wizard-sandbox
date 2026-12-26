// node docs/bestiary-balance.e2e.js — 기본 네 칸과 첫 타만 바꾼 연계 주문의 1:1 비교
const assert = require('node:assert/strict');
const B = require('./invasion.bot.js');

async function run() {
  const server = await B.serve(), browser = await B.launch();
  const errors = [], results = [];
  try {
    for (const combo of [false, true]) {
      const p = await B.open(browser,server.url,{vp:{width:1280,height:720},gfx:{v:1,preset:'low'}});
      p.on('pageerror',e=>errors.push(e.message));
      const ids = await p.evaluate(()=>{
        canvas.requestPointerLock=()=>{};
        __seed(11); enterField(); locked=true; playing=started=true;
        document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
        JourneyRules.skip(Journey.save()); __T.frames(6);
        return Bestiary.list.filter(b=>b.level).map(b=>b.id);
      });
      assert.equal(ids.length,24);
      for (const id of ids) {
        const row = await p.evaluate(({id,combo})=>{
          const V=FieldView, g=V.field, key='isle-'+id, b=Bestiary.byKind[key], kit=loadout.slice();
          __seed(11000+Number(id));
          if(!V.practice(key)) throw Error('모의전 시작 실패 '+key);
          const f=g.practice, P=player.pos;
          if(combo) {
            // 뒤영벌도 비교를 위해 같은 방식으로 직접 조합한다. 연계 보상은 없어야 한다.
            const q=Bestiary.combined(b);
            loadout[1]={...CR.compile(CR.recipe(q.prop,q.form,q.path,q.end)),id:-1};
          }
          let side=1, shots=0, paid=0, frames=0, minhp=g.hp, winds=0, opened=false;
          while(frames<3500 && g.practice && !f.dead && g.phase==='play') {
            const d=Math.hypot(f.x-P.x,f.z-P.z)||1;
            if(g.threat(.22)){
              __T.walk(-(f.z-P.z)/d*side,(f.x-P.x)/d*side);
              if(V.roll()) side=-side;
            } else __T.walk(0,0);
            if(!charging){
              const order=combo ? shots===0 ? [1] : [0,3,2] : [0,3,2,1];
              const slot=craftRest<=0 ? order.find(i=>loadout[i]&&loadout[i].mana<=mana) : undefined;
              if(slot!==undefined){pickCraft(slot); charging=true; charge=0;}
            } else if(charge>=1){
              const t=d/40, ground=['whirl','erupt'].includes(curPlan().form);
              __T.aim(f.x+(f.vx||0)*t,f.y+(ground ? .04 : b.height*.5),f.z+(f.vz||0)*t);
              __T.look(); charging=false; paid+=curPlan().mana; release(charge); charge=0; shots++;
            }
            __frame(); frames++; minhp=Math.min(minhp,g.hp); winds=Math.max(winds,f.n);
            if(f.openUntil>g.time) opened=true;
          }
          __T.walk(0,0); charging=false; charge=0; __T.frames(20);
          const won=f.hp<=0 && V.practiceResults[key]==='격파' && g.phase==='play';
          loadout.splice(0,4,...kit); V.goHome(); __T.frames(50);
          return {id,combo,won,shots,paid,frames,winds,opened,minhp};
        },{id,combo});
        console.log(JSON.stringify(row));
        assert.ok(row.won && row.shots>0,id);
        assert.equal(row.opened,combo && id!=='049',id);
        results.push(row);
      }
      await p.close();
    }
    assert.deepEqual(errors,[]);
    const basic=results.filter(x=>!x.combo), pair=results.filter(x=>x.combo);
    assert.deepEqual(basic.map(x=>x.id),pair.map(x=>x.id));
    console.log('공격 준비 시작',basic.filter(x=>x.winds>0).length,
      '시전 횟수 감소',pair.filter((x,i)=>x.shots<basic[i].shots).length,
      '회복 전 시전 MP 감소',pair.filter((x,i)=>x.paid<basic[i].paid).length);
  } finally { await browser.close(); server.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1});
