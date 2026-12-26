// node docs/bestiary.test.mts
import assert from 'node:assert/strict';
import B from '../src/bestiary.ts';
import F from '../src/field-rules.ts';
import I from '../invasion-rules.js';
import W from '../workshop-rules.js';
import J from '../src/journey-rules.ts';
import E from '../src/evidence-rules.ts';
import A from '../src/weather-rules.ts';
import story from '../src/story.json' with { type:'json' };
let count=0;
function test(name:string, fn:()=>void) {
  F.unlock(false);
  try { fn(); count++; console.log('확인  '+name); } finally { F.unlock(false); }
}
function scene() {
  const run=I.createRun(11,{range:true}), field=F.createField();
  field.io.drop=W.drop;
  field.fill(run);
  const step=(x=0,z=0)=>field.step(1/60,run,{x,z,y:0});
  return {run,field,step};
}
const native=(a)=>a.filter(p=>p.z>300 && !p.single).flatMap(p=>p.kinds);
const economy=(kinds,by)=>{
  const out={};
  for(const kind of kinds) {
    const b=B.byKind[kind];
    const source=b?B.lootKind[b.loot]:kind;
    for (const [k,n] of Object.entries(W.drop(source,by))) out[k]=(out[k]||0)+Number(n);
  }
  return out;
};

test('고정 번호, 서식처, 공격, 도감 문구가 25종에 모두 있다',()=>{
  const ids='002 001 013 003 014 015 025 026 049 028 029 057 031 058 018 034 064 066 022 044 070 074 045 087 101';
  assert.equal(B.list.map(b=>b.id).join(' '),ids);
  assert.equal(new Set(B.list.map(b=>b.skill)).size,25);
  assert.equal(new Set(B.list.map(b=>b.region)).size,7);
  for(const b of B.list){
    assert.equal(F.KINDS[b.key].name,b.name);
    assert.ok(b.habitat.startsWith(b.region+'.h'));
    assert.ok(story.foes[b.key].how[0] && story.foes[b.key].live);
    assert.ok(!E.BEASTS.includes(b.key));
  }
});
test('잠긴 들판과 기존 무리는 그대로이고 마을에서 한 번만 바뀐다',()=>{
  const {field,run,step}=scene(), size=run.foes.length, boss=field.boss;
  assert.equal(field.expand(),false); F.unlock(true); step(0,100);
  assert.equal(field.expand(),false); step();
  assert.equal(field.expand(),true); assert.equal(field.expand(),false);
  assert.equal(run.foes.length,size); assert.equal(field.sense.minds.length,size);
  assert.equal(field.boss,boss);
  assert.deepEqual(field.packs.slice(0,8).map(p=>p.kinds),F.PACKS.slice(0,8).map(p=>p.kinds));
  assert.equal(native(field.packs).filter(k=>B.byKind[k]).length,5);
});
test('골짜기 15마리의 맑음·비·불·압사별 재료 합계와 공방 원본을 보존한다',()=>{
  const old=native(F.PACKS);
  assert.deepEqual(economy(old,null),{horn:10,tile:5,tooth:12,spore:8,wood:4});
  for(const rain of [false,true]){
    const {field}=scene(); F.unlock(true); field.io.rain=()=>rain; field.expand();
    const now=native(field.packs);
    assert.equal(now.length,15); assert.equal(now.includes('isle-015'),rain);
    for (const by of [null,'burn','stone','wood']) assert.deepEqual(economy(now,by),economy(old,by));
    for(const b of B.list) {
      field.drops.length=0;
      field.killed({kind:b.key},'burn');
      assert.deepEqual(field.drops.map(d=>d.cat).sort(),Object.entries(economy([b.key],'burn')).flatMap(([k,n])=>Array(Number(n)).fill(k)).sort());
    }
    assert.deepEqual(native(F.PACKS),old);
  }
});
test('골짜기의 날씨로 못가를 바꾸되 일부 처치한 무리는 되살리지 않는다',()=>{
  const {field,step,run}=scene(); F.unlock(true);
  const air=A.createWeather({zone:'dusk',day:0});
  field.io.air=()=>air; field.expand(); step();
  const pond=field.packs.find(p=>p.z===530);
  for(let i=0;i<8;i++){
    step(); assert.equal(pond.kinds.includes('isle-015'),A.today('valley',air.day)==='rain');
    assert.equal(field.sense.minds.length,run.foes.length); air.pass();
  }
  pond.foes[1].dead=true; step(); air.pass(); step(); assert.equal(pond.foes.length,2);
});
test('모의전은 중복 시작·파밍을 막고 체력과 게이지를 돌려준다',()=>{
  const {field,run}=scene(), size=run.foes.length;
  field.hp=61; run.gauge=.2;
  assert.equal(field.encounter('constructor',true),false);
  for(const b of B.list) {
    assert.ok(field.encounter(b.key,true)); assert.equal(field.encounter(b.key,true),false);
    assert.equal(run.foes.length,size+1); assert.equal(field.hp,100);
    run.wound(field.practice,5000,'craft',0,0,0); field.killed(field.practice,null);
    field.clearPractice();
    assert.equal(run.foes.length,size); assert.equal(field.sense.minds.length,size);
    assert.equal(field.drops.length,0); assert.equal(run.gauge,.2); assert.equal(run.stats.kills,0); assert.equal(field.hp,61);
  }
});
test('늪왕은 축대 무리를 치우고 선택해야만 나타나며 거인 처리를 타지 않는다',()=>{
  const {field,step}=scene(), key='isle-101';
  F.unlock(true); field.expand(); assert.equal(field.encounter(key,false),false);
  step(-37,398); assert.equal(field.encounter(key,false),false);
  for(const f of field.packs.find(p=>p.z===386).foes) f.dead=true;
  step(-37,398); assert.ok(field.encounter(key,false)); assert.equal(field.encounter(key,false),false);
  field.killed({kind:key},null); assert.equal(field.stats.boss,0);
  assert.equal(field.drops.length,0); assert.ok(F.world.open);
  assert.equal(field.events.some(e=>e.type==='victory'),false);
});
test('정면 방어·측면 공략·숨기·엄폐 해제·허상 노출·불 끄기',()=>{
  const {field}=scene();
  for (const id of ['002','066','101','057']){
    field.encounter('isle-'+id,true); const f=field.practice;
    assert.ok(B.power(f,f.x,f.z-1)<B.power(f,f.x,f.z+1));
    if(id==='057') { field.struck(f,'water'); assert.ok(!f.covered && B.power(f,f.x,f.z-1)>1); }
    field.clearPractice();
  }
  field.encounter('isle-013',true); const snail=field.practice;
  field.struck(snail,'earth'); assert.ok(B.power(snail,0,68)<.5); field.clearPractice();
  for(const id of ['018','074','087']){
    field.encounter('isle-'+id,true); const f=field.practice;
    field.trails.push({x:f.x,z:f.z,type:'fire',life:1,r:1}); field.struck(f,'water');
    if(id!=='087') assert.ok(f.exposed>0);
    assert.equal(field.trails.length,0); field.clearPractice();
  }
});
test('예전 저장과 120개 시험 키를 공방 코드로 왕복하고 6번째 실험일지 칸을 보존한다',()=>{
  const s=J.fresh(), log=E.fresh(); s.foes={fox:9,horn:4,spore:2,giant:1};
  const old=J.pack(s,[]) as unknown[];
  assert.deepEqual(J.unpack(old,[]),s);
  for(let i=1;i<=120;i++){
    const key='isle-'+String(i).padStart(3,'0');
    s.foes[key]=i; (s.research||={})[key]=true;
  }
  const code=W.toCode(W.fresh(),[...J.pack(s,[]) as unknown[],E.pack(log),s.research]);
  const data=W.moreOf(code);
  assert.deepEqual(E.unpack(data),log); assert.deepEqual(J.unpack(data,[]),s);
});
test('배회 반경을 포함해도 기록판과 물때 돌에서 새 무리가 먼저 공격하지 않는다',()=>{
  for (const wet of [false,true]) {
    const {field,run}=scene(); F.unlock(true); field.io.rain=()=>wet; field.expand();
    for (const spot of [E.BOARD,...Object.values(E.STONES)]) {
      for (const f of run.foes) {
        const clearance=Math.hypot(spot.x-f.hx,spot.z-f.hz)-4.5-F.KINDS[f.kind].sight;
        assert.ok(clearance>0,f.kind+' '+clearance);
      }
    }
  }
});
test('융합 15종, 형태 4종과 재료 8종으로 50가지 공략이 실제 조합되고 중복 타격은 한 번만 발동한다',()=>{
  const {field}=scene(), props=new Set(), forms=new Set(), cats=new Set();
  assert.equal(Object.keys(B.counters).length,25);
  for(const b of B.list) {
    const pair=B.counters[b.skill];
    assert.notEqual(pair[0].effect,pair[1].effect);
    for(const r of pair) {
      const q=r.spell, recipe=W.recipe(q.prop,q.form,q.path,q.end), plan=W.compile(recipe);
      assert.equal(W.mixOf(W.PROPS[q.prop].els),q.prop);
      assert.ok(!W.PROPS[q.prop].unlock && !W.FORMS[q.form].unlock && plan.mana<=W.MANA.max);
      assert.ok(B.matches(plan,r));
      if (r.bit===1) {
        props.add(q.prop);
        assert.equal(W.PROPS[q.prop].els.length,2);
        assert.ok(B.matches({...plan,form:'wall'},r));
      } else {
        forms.add(q.form); cats.add(q.path||q.end);
        assert.ok(W.catValid({path:recipe.path,end:recipe.end,heat:null}));
        assert.ok(!B.matches({...plan,path:plan.end,end:plan.path},r));
        assert.ok(!B.matches({...plan,form:'wall'},r));
        assert.ok(B.matches({...plan,prop:'fire'},r));
      }
      assert.ok(field.encounter(b.key,true));
      const f=field.practice, cast={};
      field.events.length=0;
      field.react(f,plan,cast); field.react(f,plan,cast);
      const found=field.events.filter(e=>e.type==='reaction' && e.bit);
      assert.deepEqual(found.map(e=>[e.bit,e.text]),[[r.bit,B.effects[r.effect][0]]],b.name);
      field.clearPractice();
    }
  }
  assert.deepEqual([props.size,forms.size,cats.size],[15,4,8]);
});
function fight(id:string,d=2) {
  const {field,step}=scene();
  assert.ok(field.encounter('isle-'+id,true));
  const f=field.practice;
  step(f.x,f.z-d);
  field.struck(f,null);
  Object.assign(f,{face:Math.PI,act:'windup',swing:{missed:false},t:B.byKind[f.kind].windup+.01,burst:0});
  const use=(slot:number)=>field.react(f,B.counters[B.byKind[f.kind].skill][slot].spell,{});
  const tick=()=>field.mind(f,1/60);
  return {field,f,use,tick};
}
test('물·바람의 성분 판정과 비·젖음·바닥 흔적을 확인한다',()=>{
  const {field,f}=fight('074');
  field.struck(f,'dense-water'); assert.ok(f.exposed>0 && f.wet>0);
  assert.equal(B.power(f,0,0,'ice-water'),1.4);
  const a=fight('003');
  a.field.struck(a.f,'wind-ice'); assert.ok(a.f.exposed>0);
  assert.equal(B.power(a.f,0,0,'sound'),1.4);
  field.trails=['fire','cloud','mud','fire'].map((type,i)=>({x:i===3?8:0,z:0,r:1,type}));
  for(const prop of ['bubble','wind-ice','dense-earth']) field.sweep(prop,0,0,2);
  assert.deepEqual(field.trails.map(t=>t.x),[8]);
  for(const condition of ['dry','wet','rain','ground']) {
    const b=fight('001');
    b.f.wet=condition==='wet'?2:0;
    b.field.io.rain=()=>condition==='rain';
    b.field.io.wetGround=()=>condition==='ground';
    b.field.react(b.f,{prop:'lightning'},{});
    assert.equal(b.f.root>0,condition!=='dry');
    if(condition!=='dry') {
      b.f.root=0; b.field.react(b.f,{prop:'lightning'},{});
      assert.equal(b.f.root,0);
    }
  }
});
test('세 갈래에서 한 발로, 두 번 베기에서 한 번으로 줄고 발사를 막을 수 있다',()=>{
  for(const [slot,n] of [[-1,3],[0,1],[1,0]]) {
    const g=fight('025',8);
    if(slot>=0) g.use(slot);
    g.tick(); assert.equal(g.field.shots.length,n);
  }
  for(const slot of [-1,0,1]) {
    const g=fight('028');
    if(slot>=0) g.use(slot);
    g.tick(); assert.equal(g.f.act,slot===0?'rest':'windup');
    assert.equal(100-g.field.hp,slot===1?7:14);
  }
  const jet=fight('058',8);
  jet.use(0); jet.tick();
  assert.equal(jet.field.shots.length,1); assert.equal(jet.f.act,'rest');
});
test('갑각·진흙·돌진·꽃가루가 서로 다르게 반응하고 공략 두 개가 함께 성립한다',()=>{
  const guard=fight('002');
  assert.equal(B.power(guard.f,0,68),.32);
  guard.field.react(guard.f,W.compile(W.recipe('magnet','blade','horn')),{});
  assert.equal(B.power(guard.f,0,68),1.35); assert.ok(guard.f.daze>1);
  const snail=fight('013');
  assert.ok(snail.f.shell>0); snail.use(1); assert.equal(snail.f.shell,0);
  snail.use(0); snail.f.act='chase'; snail.tick(); assert.equal(snail.field.trails.length,0);
  const ram=fight('022');
  ram.f.act='dash'; ram.use(0); assert.equal(ram.f.act,'rest');
  const bee=fight('049');
  bee.use(0); bee.field.struck(bee.f,null); bee.tick();
  assert.equal(bee.f.provoked,false); assert.equal(bee.f.act,'idle');
  bee.field.struck(bee.f,'water'); assert.equal(bee.f.provoked,true);
});
test('늪왕의 서리 균열은 흙으로만 부서지고 9초 동안 연속 파쇄를 막는다. 봉인은 충격파만 막는다',()=>{
  const g=fight('101');
  g.use(0); g.field.react(g.f,{prop:'water'},{}); assert.ok(g.f.crack>0);
  g.field.react(g.f,{prop:'dense-earth'},{}); assert.equal(g.f.act,'stun');
  assert.equal(g.f.stun,2.5); g.use(0); assert.equal(g.f.crack,0);
  const expired=fight('101');
  expired.use(0); expired.f.act='stun'; expired.f.stun=6; expired.f.t=0;
  for(let i=0;i<310;i++) expired.tick();
  expired.field.react(expired.f,{prop:'earth'},{}); assert.equal(expired.f.stun,6);
  for(const seal of [false,true]) {
    const lord=fight('101',8);
    Object.assign(lord.f,{act:'dash',hp:90,travel:1,len:1,bit:false});
    if(seal) lord.use(1);
    lord.tick(); assert.equal(lord.f.act,'rest');
    assert.equal(lord.field.shots.filter(s=>s.kind==='ring').length,seal?0:1);
  }
});
test('실전 발견은 관찰 여부와 무관하게 공방 코드에서 복원하고 손상된 비트는 버린다',()=>{
  const s=J.fresh(),key='isle-002';
  J.meet(s,key);
  const parts=[...J.pack(s,[]) as unknown[],E.pack(E.fresh()),{}];
  for(const value of [1,2,3,-1,4,1.3,'1',null]){
    const code=W.toCode(W.fresh(),[...parts,{[key]:value,'isle-001':1}]);
    const next=J.unpack(W.moreOf(code),[]);
    assert.deepEqual(next?.findings,[1,2,3].includes(Number(value)) && typeof value==='number'?{[key]:value}:undefined);
    assert.equal(next?.research,undefined);
  }
});
test('비보스 24종은 10레벨마다 권장 서클이 바뀐다. 체력 조정과 밀림은 독립적이다',()=>{
  const levels=[23,12,14,15,18,17,13,18,11,26,24,28,31,38,32,36,34,46,41,48,57,54,55,68,null];
  assert.deepEqual(B.list.map(b=>b.level),levels);
  assert.deepEqual(B.list.filter(b=>b.firm===.45).map(b=>b.id),['002','028','058','066','022','070','087']);
  for (const b of B.list) {
    assert.equal(b.circle,b.level ? Math.ceil(b.level/10) : null);
    assert.equal(b.hits,b.id==='028'?2:b.id==='058'?3:1);
    assert.ok(b.damage>0 && b.hp>0 && b.windup>0 && b.rest>0);
    const {field}=scene();
    assert.ok(field.encounter(b.key,true));
    assert.equal(field.practice.hp,b.hp);
  }
});
test('일반 밀림은 경계·추격·예고 시간을 멈춘다. 착지 후 남은 예고를 끝내야 한 발 나간다',()=>{
  for (const act of ['notice','chase','windup']) {
    const {field,run,step}=scene();
    field.encounter('isle-026',true);
    const f=field.practice, dt=1/60;
    step(f.x,f.z-8); field.struck(f,null);
    const swing={missed:false}, start=act==='windup'?B.byKind[f.kind].windup-.08:.3;
    Object.assign(f,{act,swing,t:start,face:Math.PI,kx:7});
    const frame=()=>run.step(dt,{mind:field.mind,move:field.move,knocked:field.knocked,crush:()=>[]});
    for(let i=0;i<5;i++) frame();
    assert.equal(f.act,act); assert.equal(f.t,start); assert.equal(f.swing,swing);
    assert.equal(field.shots.length,0);
    if(act!=='windup') continue;
    f.kx=0; f.ky=1; f.y=.5; frame();
    assert.equal(f.t,start); f.ky=0; f.y=0;
    frame(); assert.ok(f.t>start); assert.equal(field.shots.length,0);
    for(let i=0;i<8;i++) frame();
    assert.equal(field.shots.length,1); assert.equal(f.act,'rest');
  }
});
test('빙결·자세 붕괴·빙판 전도는 실제로 끊는다. 기존 여우와 우두머리는 밀림 규칙을 유지한다',()=>{
  for (const cold of [true,false]) {
    const g=fight('026',8); assert.ok(g.field.knocked(g.f));
    if(cold) {g.f.wet=2;g.field.struck(g.f,'ice');assert.ok(g.f.frozen>0);} else g.use(1);
    assert.ok(g.f.daze>0); assert.equal(g.f.act,'rest'); assert.equal(g.field.knocked(g.f),false);
    g.tick(); assert.equal(g.field.shots.length,0);
  }
  const g=fight('022');
  g.field.io.ice=()=>1; Object.assign(g.f,{act:'dash',t:.3,travel:0,len:7});
  g.tick(); assert.equal(g.f.act,'stun'); assert.equal(g.field.hp,100);
  for(const kind of ['fox','giant','isle-101']) {
    const f={kind,act:'windup',t:.7,swing:{}};
    assert.equal(g.field.knocked(f),false); assert.equal(f.act,'rest');
  }
});
test('융합과 공방 단서로 23종의 빈틈을 한 주문으로 연다. 뒤영벌과 늪왕은 제외한다',()=>{
  for(const b of B.list) {
    const g=fight(b.id), q=B.combined(b), cast={};
    const plan=W.compile(W.recipe(q.prop,q.form,q.path,q.end));
    assert.ok(plan.mana<=W.MANA.max);
    const activate=()=>g.field.react(g.f,plan,cast);
    activate(); activate();
    const events=g.field.events.filter(e=>e.type==='opening');
    if(['101','049'].includes(b.id)) {assert.equal(events.length,0);continue;}
    assert.equal(events.length,1);assert.equal(events[0].mana,8);
    assert.equal(B.power(g.f,0,68,q.prop,g.field.time),1.6);
    assert.ok(B.power(g.f,0,68,q.prop,g.field.time+3)<1.6);
    g.field.time+=5.9; g.field.react(g.f,plan,{});
    assert.equal(g.field.events.filter(e=>e.type==='opening').length,1);
    g.field.time+=.2; g.field.react(g.f,plan,{});
    assert.equal(g.field.events.filter(e=>e.type==='opening').length,2);
  }
});
test('서로 다른 두 반응은 어느 순서든 3초 내 같은 개체에 맞혀야 한다. 광역 마력 회복은 한 번이다',()=>{
  for (const [a,b,t,ok] of [[0,0,1,0],[0,1,3,1],[1,0,2,1],[1,0,3.01,0]]) {
    const g=fight('002');
    g.use(a);g.field.time+=t;g.use(b);
    assert.equal(g.field.events.filter(e=>e.type==='opening').length,ok);
  }
  const g=fight('002'), other={...g.f}, cast={};
  const [a,b]=B.counters.guard;
  g.field.react(g.f,a.spell,{}); g.field.react(other,b.spell,{});
  assert.equal(g.field.events.filter(e=>e.type==='opening').length,0);
  for(const f of [g.f,other])g.field.react(f,B.combined(B.byKind[f.kind]),cast);
  assert.deepEqual(g.field.events.filter(e=>e.type==='opening').map(e=>e.mana),[8,0]);
});
console.log(count+'가지 확인');
