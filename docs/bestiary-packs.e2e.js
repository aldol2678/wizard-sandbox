// node docs/bestiary-packs.e2e.js [--no-dodge]
// 같은 골짜기 세 마리를 두 번 상대한다. 첫 주문만 바꾸고 두 번째부터는 불꽃탄을 쓴다.
const assert = require('node:assert/strict');
const B = require('./invasion.bot.js');
const dodge = !process.argv.includes('--no-dodge');

async function check() {
  const server = await B.serve({fieldOnly:true}), browser = await B.launch(), errors = [], rows = [];
  try {
    const page = await B.open(browser,server.url,{fieldOnly:true,vp:{width:390,height:844},touch:true});
    page.on('pageerror',e=>errors.push(e.message));
    await page.evaluate(()=>{
      canvas.requestPointerLock=()=>{};
      __seed(11); enterField(); playing=started=true; locked=!IS_TOUCH;
      document.body.classList.add('playing');
      startOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
      JourneyRules.skip(Journey.save()); __T.frames(6);
      const E=EvidenceRules, save=Journey.pack();
      save[4]=[['giant',1]];
      save[5]=[1,E.IDS.map(id=>{
        const t=E.TABLE[id];
        return [id,t.zone,t.kind,t.how,1,id===E.W?['high','low']:id===E.E?['fox']:[]];
      }),1];
      Journey.load(save);
    });
    // z, 비, 기준 방향, 먼저 공략할 도감 번호. 덤불여우는 기존 편성 대조군이다.
    const cases=[[408,false,2,'001'],[408,false,2,'003'],[503,true,6,'014'],[386,false,3,'002'],
      [530,false,4,'013'],[530,true,4,'015'],[462,false,6,null]];
    for(const [z,wet,a,id] of cases) for(const [dist,offset] of [[6,0],[6,4],[8,2],[8,6]]) {
      for(const combo of id?[false,true]:[false]) {
        const r=await page.evaluate(({z,wet,angle,dist,id,combo,dodge})=>{
          const F=FieldRules, V=FieldView;
          const seed=3001+F.PACKS.findIndex(o=>o.z===z)*100+dist*10+angle;
          localStorage.setItem('wizard-sandbox:weather:v1',JSON.stringify({v:1,day:wet?3:0}));
          __seed(seed); enterField(); playing=started=true; locked=!IS_TOUCH; __T.frames(6);
          const g=V.field, pack=g.packs.find(o=>o.z===z), group=pack.foes.slice();
          const first=id?group.find(f=>f.kind==='isle-'+id):group[0], kit=loadout.slice();
          if(!g.expanded || !first || group.length!==3 || mana!==100 || craftRest>0) throw Error('검사 준비 실패 '+id);
          const a=angle*Math.PI/4, x=pack.x+Math.sin(a)*dist, zz=z-Math.cos(a)*dist;
          player.pos.set(x,F.groundY(x,zz)+1.7,zz); player.vel.set(0,0,0);
          player.yaw=Math.atan2(x-pack.x,zz-z); player.pitch=-.2;
          if(combo) {
            const q=Bestiary.combined(Bestiary.byKind[first.kind]);
            loadout[1]={...CR.compile(CR.recipe(q.prop,q.form,q.path,q.end)),id:-1};
          }
          let side=1, frames=0, shots=0, rolls=0, paid=0, minHP=g.hp, peak=0;
          let opened=false, quick=false, spread=0;
          const P=player.pos, distance=f=>Math.hypot(f.x-P.x,f.z-P.z);
          while(frames<1800 && g.phase==='play') {
            const alive=group.filter(f=>!f.dead && f.hp>0).sort((a,b)=>distance(a)-distance(b));
            if(!alive.length) break;
            const f=alive.includes(first)?first:alive[0], d=distance(f)||1;
            if(dodge && g.threat(.22)){
              __T.walk(-(f.z-P.z)/d*side,(f.x-P.x)/d*side);
              if(V.roll()){side=-side; rolls++;}
            } else if(d>12) __T.walk(f.x-P.x,f.z-P.z);
            else __T.walk(0,0);
            if(!charging){
              const slot=combo && !shots?1:0;
              if(craftRest<=0 && loadout[slot].mana<=mana) {pickCraft(slot); charging=true; charge=0;}
            } else if(charge>=1){
              const dt=d/40, ground=['whirl','erupt'].includes(curPlan().form);
              __T.aim(f.x+(f.vx||0)*dt,f.y+(ground?.04:F.KINDS[f.kind].height*.5),f.z+(f.vz||0)*dt);
              __T.look(); charging=false; paid+=curPlan().mana; shots++; release(charge); charge=0;
            }
            __frame(); frames++; minHP=Math.min(minHP,g.hp);
            if(first.openUntil>g.time) opened=true;
            if(g.quickUntil>g.time && V.chargeRate()===Bestiary.link.charge) quick=true;
            spread=Math.max(spread,group.filter(o=>o.flankUntil>g.time).length);
            peak=Math.max(peak,group.filter(o=>!o.dead && ['windup','dash','leap'].includes(o.act)).length);
          }
          __T.walk(0,0); charging=false; charge=0; loadout.splice(0,4,...kit);
          const won=g.phase==='play' && group.every(f=>f.hp<=0);
          return {id,combo,dodge,seed,wet,won,frames,shots,paid,rolls,minHP,peak,opened,quick,spread};
        },{z,wet,angle:(a+offset)%8,dist,id,combo,dodge});
        console.log(JSON.stringify(r));
        assert.ok(r.won && r.shots>0 && r.peak<=2);
        assert.equal(r.opened,combo);
        assert.equal(r.quick,combo);
        assert.equal(r.spread>0,combo);
        if(!dodge) assert.equal(r.rolls,0);
        rows.push(r);
      }
    }
    assert.deepEqual(errors,[]);
    assert.equal(rows.length,52);
    for(const combo of [false,true]) {
      const group=rows.filter(r=>r.id && r.combo===combo);
      const sum=key=>group.reduce((n,r)=>n+r[key],0);
      console.log(combo?'연계':'기본',group.length,'전 · 평균 초',(sum('frames')/60/group.length).toFixed(2),
        '시전 합계',sum('shots'),'피격 전투',group.filter(r=>r.minHP<100).length);
    }
  } finally { server.close(); await browser.close(); }
}
check().catch(e=>{console.error(e);process.exitCode=1;});
