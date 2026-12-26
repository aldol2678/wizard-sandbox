// node docs/valley-field.e2e.js — 새로 시작한 본편과 실험일지를 마친 저장을 같은 화면에서 검사한다.
const assert = require('node:assert/strict');
const B = require('./invasion.bot.js');
async function main() {
  const server = await B.serve({fieldOnly:true}), browser = await B.launch();
  try {
    for (const touch of [true,false]) {
      const vp = touch ? {width:390,height:844} : {width:1280,height:720};
      const p = await B.open(browser,server.url,{fieldOnly:true,touch,vp});
      const errors=[]; p.on('pageerror',e=>errors.push(e.message));
      const clean=await p.evaluate(()=>{
        canvas.requestPointerLock=()=>{}; __seed(11); enterField(); playing=started=true; locked=!IS_TOUCH;
        document.body.classList.add('playing'); startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
        JourneyRules.skip(Journey.save()); __T.frames(6);
        const g=FieldView.field;
        Journey.show('foes');
        const safe = Bestiary.list.length===7 && !Bestiary.practiceMode && !FieldRules.world.open &&
          !document.querySelector('#sr-pick,#jn-win [data-do=shelf],#jn-win [data-do=loan],#jn-win [data-do=mill-go]') &&
          !FieldView.practice('isle-002') && !g.encounter('isle-002', true);
        Journey.close(); return safe;
      });
      assert.equal(clean,true);
      await valley(p);
      await p.reload();
      await p.waitForFunction(()=>typeof physReady!=='undefined' && physReady,null,{polling:100});
      const restored=await p.evaluate(()=>[Journey.save().foes.giant,Journey.save().foes['isle-101'],
        Journey.save().research?.['isle-002'],Journey.save().findings?.['isle-002'],Evidence.book.save.solved]);
      assert.deepEqual(restored,[1,1,true,3,true]);
      assert.deepEqual(errors,[]); await p.close(); console.log('PASS',touch?'터치':'PC','모드 분리, 선택전, WS1, 새로고침');
    }
  } finally { await browser.close(); server.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

// 이끼거인만 잡은 저장에서 시작해, 완성한 실험일지와 미완성 일지의 차이를 확인한다.
async function valley(p) {
  const r=await p.evaluate(()=>{
    const V=FieldView, F=FieldRules, E=EvidenceRules;
    const save=Journey.pack();
    save[4]=[['giant',1]];
    Journey.load(save); enterField(); playing=started=true; locked=!IS_TOUCH; __T.frames(10);
    const closed=F.world.open && !V.field.expanded && !run.foes.some(f=>f.kind.startsWith('isle-'));
    const notes=E.IDS.map(id=>{
      const t=E.TABLE[id];
      return [id,t.zone,t.kind,t.how,1,id===E.W?['high','low']:id===E.E?['fox']:[]];
    });
    save[5]=[1,notes,1]; Journey.load(save); __T.frames(4);
    const g=V.field;
    const live=run.foes.filter(f=>f.kind.startsWith('isle-'));
    const beetle=live.find(f=>f.kind==='isle-002');
    if (!beetle) throw Error('실험일지 완료 뒤 축대갑충이 없다');
    const at=(x,z,tx,tz)=>{
      player.pos.set(x,1.7+F.groundY(x,z),z); player.vel.set(0,0,0);
      player.yaw=Math.atan2(x-tx,z-tz); player.pitch=-.2; __T.frames(12);
    };
    const act=document.getElementById('field-act');
    at(beetle.x,beetle.z-6,beetle.x,beetle.z);
    act.click(); __T.frames(2);
    const study=Journey.pack()[6]?.['isle-002'];
    // 축대갑충에게 자력 칼날과 뿔을 한 번에 쓴다. 직접 조합한 주문으로 실제 시전 경로를 거친다.
    const plan=CR.compile(CR.recipe('magnet','blade','horn'));
    __T.aim(beetle.x,beetle.y+Bestiary.center(Bestiary.byKind[beetle.kind]),beetle.z);
    __T.look(); const shot=V.shot(plan,.12);
    castCraft(plan,.12,shot.from,shot.dir,shot.spot); __T.frames(42);
    const findings=Journey.pack()[7]?.['isle-002'];
    if(findings!==3) throw Error('축대갑충 연계 기록 '+findings);
    for(const f of g.packs[beetle.pack].foes) run.wound(f,5000,'craft',0,0,0);
    __T.frames(180); at(-37,398,-29,386); __T.frames(5);
    const label=act.textContent;
    act.click(); __T.frames(15);
    const lord=run.foes.find(f=>f.kind==='isle-101');
    if (!lord) throw Error('선택전 단추 '+label+' / '+g.calm);
    const before=JSON.stringify(Journey.pack()[5]);
    // 축대 무리만 시험용으로 정리한다. 늪왕은 기본 주문과 회피로 쓰러뜨린다.
    const P=player.pos;
    let side=1, shots=0;
    for(let i=0;i<4000 && !lord.dead && g.phase==='play';i++){
      const d=Math.hypot(lord.x-P.x,lord.z-P.z)||1;
      if(g.threat(.24)) {
        const x=-(lord.z-P.z)/d, z=(lord.x-P.x)/d;
        if(((-29-P.x)*x+(386-P.z)*z)*side<0) side=-side;
        __T.walk(x*side,z*side); V.roll();
      } else __T.walk(0,0);
      if(!charging) {
        const slot=craftRest<=0?[0,3,2,1].find(i=>loadout[i]&&loadout[i].mana<=mana):undefined;
        if(slot!==undefined){ pickCraft(slot); charging=true; charge=0; }
      } else if(charge>=1) {
        const t=d/40;
        __T.aim(lord.x+(lord.vx||0)*t,lord.y+Bestiary.center(Bestiary.byKind[lord.kind]),lord.z+(lord.vz||0)*t);
        __T.look(); charging=false; release(charge); charge=0; shots++;
      }
      __frame();
    }
    __T.walk(0,0); __T.frames(20);
    if(!shots || !lord.dead || g.phase!=='play') throw Error(JSON.stringify({shots,hp:g.hp,foe:lord.hp,x:P.x,z:P.z,act:lord.act}));

    const packed=Journey.pack();
    const code=CR.toCode(shopSave(),packed);
    if(!CR.fromCode(code) || !Journey.load(CR.moreOf(code))) throw Error('WS1');
    __T.frames(60);
    if(Journey.save().foes['isle-101']!==1) throw Error('중복 격파');
    return {closed, count:live.length, study, findings:Journey.save().findings?.['isle-002'], restored:Journey.save().research?.['isle-002'],
      gate:F.world.open, boss:g.stats.boss, killed:Journey.save().foes['isle-101'],
      giant:Journey.save().foes.giant, untouched:JSON.stringify(Journey.pack()[5])===before};
  });
  console.log('골짜기',r);
  assert.ok([5,6].includes(r.count));
  assert.deepEqual({...r,count:0},{closed:true,count:0,study:true,findings:3,restored:true,gate:true,boss:0,killed:1,giant:1,untouched:true});
}
