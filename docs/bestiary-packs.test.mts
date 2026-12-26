// node docs/bestiary-packs.test.mts — 골짜기의 두세 마리 편성과 실전 무리 연계.
import assert from 'node:assert/strict';
import F from '../src/field-rules.ts';
import B from '../src/bestiary.ts';
import W from '../src/weather-rules.ts';
import I from '../invasion-rules.js';

const dt = 1/60, valley = F.PACKS.map((p,i)=>({...p,i})).filter(p=>p.z>300);
const days = ['clear','rain'].map(sky=>Array.from({length:8},(_,i)=>i).find(i=>W.today('valley',i)===sky));
function setup(seed:number, day=0) {
  Math.random=F.rng(seed);
  const run=I.createRun(seed,{range:true}), field=F.createField();
  const air=W.createWeather({zone:'valley',day,random:F.rng(seed)});
  field.io.air=()=>air;
  field.fill(run);
  assert.ok(field.expand());
  return {run,field,air};
}

// 같은 무리와 세대의 첫 타만 구분한다. 이동으로 예상보다 빨리 닿은 탄도 검사한다.
function contact() {
  const {run,field}=setup(1);
  const {x,z,i}=valley[1], pack=field.packs[i], [a,b,c]=pack.foes;
  field.step(dt,run,{x,y:0,z});
  const first=a.rhythm;
  assert.equal(first,b.rhythm);
  assert.notEqual(first,field.packs[valley[0].i].foes[0].rhythm);
  const body={swing:{owner:a.id,first}};
  assert.ok(field.hurt(10,'몸',body));
  assert.equal(field.hurtRest,.35);
  const hit=field.time;
  field.shots.push({kind:'spore',life:2,x,y:1,z,vx:0,vy:0,vz:0,r:.55,damage:11,who:'홀씨',swing:{owner:b.id,first}});
  field.step(.4,run,{x,y:0,z});
  assert.equal(field.hp,90);
  assert.equal(field.shots.length,0,'너무 일찍 겹친 홀씨가 다음 프레임까지 남아 있다');
  assert.ok(field.hurt(4,'같은 공격의 연타',body));
  assert.equal(first.hit,hit);
  field.hurtRest=0;
  assert.ok(field.hurt(4,'일반 후속타',{swing:{owner:c.id,first:null}}));
  field.hurtRest=0;
  const other={swing:{owner:c.id,first}};
  field.time=hit+.699;
  assert.equal(field.hurt(4,'이른 첫 타',other),false);
  field.time=hit+.7;
  assert.ok(field.hurt(4,'경계 첫 타',other));
  for(const f of pack.foes) f.dead=true;
  field.step(dt,run,{x:0,y:0,z:0});
  field.fill(run);
  assert.notEqual(field.packs[i].foes[0].rhythm,first);
}

function openings() {
  const {run,field}=setup(3), {x,z,i}=valley[1];
  field.step(dt,run,{x,y:0,z});
  const [reed,spore,newt]=field.packs[i].foes;
  const stranger=field.packs[valley[0].i].foes[0];
  Object.assign(stranger,{x:reed.x,z:reed.z});
  Object.assign(spore,{x:reed.x+B.link.radius,z:reed.z});
  Object.assign(newt,{x:reed.x+B.link.radius+.01,z:reed.z});
  const q=B.combined(B.byKind[reed.kind]),cast={};
  field.react(reed,q,cast); field.react(reed,q,cast);
  const events=field.events.filter(e=>e.type==='opening');
  assert.deepEqual(events.map(e=>[e.allies,e.mana]),[[1,8]]);
  assert.equal(field.quickUntil,field.time+3);
  assert.equal(B.power(reed,x,z,'fire',field.time),1.6);
  assert.equal(B.power(spore,x,z,'fire',field.time),1.35);
  assert.equal(B.power(spore,x,z,'fire',field.time+3),1);
  assert.equal(spore.linkReady,0);
  assert.equal(spore.openUntil,0);
  assert.equal(newt.flankUntil,0);
  assert.equal(stranger.flankUntil,0);
  assert.equal(B.power({...reed,openUntil:0,flankUntil:3},x,z,'wind',field.time),1.4);
  field.step(dt,run,{x:0,y:0,z:0});
  assert.equal(field.quickUntil,0);
  assert.ok(field.encounter(reed.kind,true));
  field.react(field.practice,q,{});
  assert.equal(field.quickUntil,0);
  assert.equal(field.events.filter(e=>e.type==='opening').at(-1).allies,0);
}

// 최단 간격은 실제 피해로 잰다. 예고만 있었거나 첫 공격이 빗나간 경우는 분모에서 뺀다.
function simulate(p,day:number,distance:number,angle:number,omit:number,walk:boolean) {
  const {field,run,air}=setup(3001+p.i*100+distance*10+angle,day);
  const pack=field.packs[p.i], a=angle*Math.PI/4, sx=Math.sin(a), cz=Math.cos(a);
  for(const q of field.packs) for(const [i,f] of q.foes.entries()) {
    if(q===pack && i!==omit) continue;
    field.sense.remove(f); f.dead=true;
  }
  run.foes=run.foes.filter(f=>!f.dead);
  assert.equal(run.foes.length,omit<0?3:2);
  const at=F.slide(p.x+sx*distance,p.z-cz*distance,F.BODY.r);
  const world={crush:()=>[],mind:field.mind,move:field.move,knocked:field.knocked};
  const seen=new Set(), swings=new Map(), hits=new Set();
  let begin=-1, previous=-Infinity;
  const label=[p.z,day,distance,angle,omit,walk].join('/');
  for(let frame=0;frame<480 && field.phase==='play';frame++) {
    const age=frame-begin, moving=walk && begin>=0 && age>=18 && age<108;
    if(moving){
      const step=4*dt*field.drag;
      Object.assign(at,F.slide(at.x+cz*step,at.z+sx*step,F.BODY.r));
    }
    air.step(dt,true); field.tick(dt);
    field.step(dt,run,{x:at.x,z:at.z,y:0,gait:moving?'walk':'still',
      eye:{x:at.x+sx*3,z:at.z-cz*3,face:-a,half:Math.PI/4}});
    run.step(dt,world);
    const active=run.foes.filter(f=>['windup','dash','leap'].includes(f.act));
    assert.ok(active.length<=2,'동시 공격 '+label);
    for(const e of field.events.splice(0)){
      if(e.type==='windup'){
        if(begin<0)begin=frame;
        if(!seen.has(e.foe)) swings.set(e.foe.swing,e.foe);
        seen.add(e.foe);
      }
      if(e.type==='hurt'){
        const enemy=swings.get(e.from?.swing);
        if(!enemy || hits.has(enemy)) continue;
        assert.ok(frame-previous>=42,'첫 타 간격 '+label);
        previous=frame;hits.add(enemy);
      }
    }
    run.events.length=0;
  }
  assert.ok(field.hp>0,label);
  return hits.size>1;
}

const random=Math.random;
try {
  F.unlock(true);
  contact(); openings();
  let count=0, pairs=0, trios=0;
  for(const p of valley) for(const day of days) for(const d of [6,8]) for(let a=0;a<8;a++)
    for(const omit of [-1,0,1,2]) for(const walk of [false,true]) {
      if(simulate(p,day,d,a,omit,walk)) { if(omit<0) trios++; else pairs++; }
      count++;
    }
  assert.equal(count,1280);
  assert.ok(trios>100 && pairs>200,'첫 공격이 실제로 닿는 표본이 너무 적다');
  console.log('무리 편성',count,'회 확인 · 첫 타 비교 가능',trios,'회(3마리)',pairs,'회(2마리)');
} finally { Math.random=random; F.unlock(false); }
