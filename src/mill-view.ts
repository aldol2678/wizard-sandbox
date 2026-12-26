/* 방앗간 옆 수로. 적의 피격과 플레이어의 회피는 본편에 맡기고 물레의 시간표와 모습만 따로 둔다. */
import M, { type Mill } from './mill-rules.ts';
import Evidence from './evidence-view.ts';
import Vfx from './vfx.ts';
const NOTE = 'exp.valley.mill', goal = { id: '', name: '방앗간 옆 물레', ...M.LEVER, near: 2.1 };
const methods: Record<string, string> = { plain: '기본 주문', posts: '받침 파괴', water: '수로 차단' };
const unlocked = () => FieldRules.world.open && Evidence.book.save.solved;
function record(s: Mill) {
  const seen = Evidence.book.save.notes[NOTE]?.seen || [];
  const how = s.diverted ? 'water' : s.broken ? 'posts' : 'plain';
  if (!seen.includes(how)) seen.push(how);
  Evidence.book.save.notes[NOTE] = { zone: 'valley', kind: 'W', how: 'compare', got: true, seen };
  Evidence.keep();
  Journey.tell('kill', M.KIND);
}
function card() {
  if (!unlocked()) return '';
  const seen = Evidence.book.save.notes[NOTE]?.seen || [];
  const print = '<svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true" style="float:right"><g transform="translate(32,32)" stroke="#684223" fill="none">' +
    '<circle r="25" stroke-width="6" stroke-dasharray="8 2"/><path d="M-24 0H24M0-24V24M-17-17L17 17M-17 17L17-17" stroke-width="3"/>' +
    '<circle r="12" stroke-width="3" fill="#c09050"/><path d="M-7-4H7V5H-7Z" fill="#342f28"/><path d="M-5-1H-2M2-1H5" stroke="#87ffbd" stroke-width="3"/></g></svg>';
  const rubbing = seen.length ? '<h5>연구일지 · 역회전 탁본</h5><p>물이 멎자 축의 물금이 거꾸로 찼다. 숲에도 같은 자국이 있을까?</p><p>' +
    Object.entries(methods).map(([k, name]) => (seen.includes(k) ? '◆ ' : '◇ ') + name).join('　') + '</p>' : '';
  return '<article class="jn-foe" data-id="' + M.KIND + '">' + print + '<h4>' + M.NAME + '</h4><p>골짜기 옆 수로 · 이긴 수 <b>' + (Journey.save().foes[M.KIND] || 0) +
    '</b></p><p class="jn-tell">물레 앞에서 직접 돌리면 망령이 깨어난다.</p>' +
    '<ul style="clear:both"><li>바닥의 줄무늬 밖으로 피한다. 두 번 뿜으면 축이 드러난다.</li><li>받침을 깨면 쓸기를 한 번 막는다.</li><li>물→흙에 목재를 먼저 넣고 식물 벽을 만든다. 초록 홈을 막으면 축이 3.2초 드러난다.</li></ul>' +
    rubbing + '<button type="button" class="jn-btn" data-do="mill-go">물레로 길 찾기</button></article>';
}

type Low = (x: number, z: number) => number;
const { x, z } = M.AXLE, postX = 3, postZ = 0.4, TAU = Math.PI * 2;
// 잔광이나 입자 수 설정과 무관한 예고. 적중과 같은 각·거리로 양쪽 가장자리와 차오르는 줄을 그린다.
function warning(group: any, low: Low) {
  const d = M.RANGE * 2, geo = new THREE.PlaneGeometry(d, d, 48, 48);
  geo.rotateX(-Math.PI / 2);
  const uniforms = { face: { value: 0 }, sweep: { value: false }, fill: { value: 0 } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: 'varying vec2 p; void main(){p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      varying vec2 p;
      uniform float face, fill;
      uniform bool sweep;
      void main(){
        float r=length(p);
        float a=acos(clamp(dot(p, vec2(sin(face),cos(face)))/max(r,0.001),-1.,1.));
        float edge=sweep ? 1.57079633-a : ${M.SPRAY.arc}-min(a,abs(a-${M.SPRAY.gap}));
        float farR=sweep ? ${M.SWEEP.radius} : ${M.SPRAY.radius}.0;
        if(r>farR || (edge<0. && (sweep || r>=1.))) discard;
        float stripe=step(.58,fract((r-fill*1.8)*1.2));
        float rim=1.-step(.10,min(edge*r,farR-r));
        vec3 danger=sweep ? vec3(.88,.15,.035) : vec3(.02,.48,.70);
        gl_FragColor=vec4(mix(danger,vec3(1.,.96,.68),max(rim,stripe*.74)),.64+.16*stripe+.19*rim);
      }`,
  }));
  mesh.renderOrder = 4; mesh.position.set(x, 0.11, z); mesh.visible = false; group.add(mesh);
  let last: Mill['phase'] = 'rest';
  return (s: Mill) => {
    mesh.visible = s.phase === 'sweep' || s.phase === 'spray';
    if (mesh.visible) {
      if (last !== s.phase) {
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) p.setY(i, Math.max(0, low(x + p.getX(i), z + p.getZ(i))));
        p.needsUpdate = true;
      }
      uniforms.face.value = s.face;
      uniforms.sweep.value = s.phase === 'sweep';
      uniforms.fill.value = 1 - s.left / (s.phase === 'sweep' ? M.SWEEP.time : M.SPRAY.time);
    }
    last = s.phase;
  };
}

// 한 묶음에 물레와 받침, 초록 수로를 함께 그린다. 멎은 물레는 다시 그리지 않는다.
function shape(parent: any, low: Low) {
  const group = new THREE.Group(), warn = warning(group, low);
  const block = new THREE.BoxGeometry(), normal = block.attributes.normal, colors = [];
  for (let i = 0; i < normal.count; i++) {
    const light = .85 + .21 * normal.getY(i) - .19 * Math.abs(normal.getX(i)) + .08 * normal.getZ(i);
    colors.push(light, light, .08 + .95 * light);
  }
  block.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.InstancedMesh(block, new THREE.MeshBasicMaterial({ vertexColors: true }), 220);
  group.add(mesh); parent.add(group); mesh.frustumCulled = false;
  const o = new THREE.Object3D(), c = new THREE.Color();
  let n = 0, idle = false;
  function box(dx: number, y: number, dz: number, w: number, h: number, d: number, color: number, a = 0) {
    o.position.set(x + dx, y, z + dz); o.rotation.z = a; o.scale.set(w, h, d); o.updateMatrix();
    mesh.setMatrixAt(n, o.matrix); mesh.setColorAt(n++, c.setHex(color));
  }
  function paint(s: Mill, boss: any, posts: any[], spin: number, end: number) {
    group.visible = true;
    if (idle && !boss && !end) return;
    idle = !boss && !end; n = 0; warn(s);
    const open = s.phase === 'open', sweep = s.phase === 'sweep', spray = s.phase === 'spray';
    const ink = 0x33222a, wood = 0x925639, oak = 0xc58950, gold = 0xffdb66, jade = 0x43f3b0;
    const y = 2.25, flow = spray ? 1 - s.left / M.SPRAY.time : end ? 1 - end / 1.9 : 0;
    // 옆 수로와 가로막을 홈
    const cx = M.CANAL.x - x, cz = M.CANAL.z - z;
    box(cx, .045, cz, 1.7, .08, 4, 0x218da0);
    for (let i = 0; i < 7; i++) {
      const at = (i * .55 + (boss ? (10 - spin) * .45 : 0)) % 3.85;
      box(cx + .24 * (i % 3 - 1), .095, cz - 1.9 + at, .52, .025, .13, 0x58c5cb);
    }
    for (const sign of [-1, 1]) {
      box(cx + sign * .94, .18, cz, .24, .45, 4.4, 0x465765);
      for (let i = -2; i <= 2; i++) {
        box(cx + sign * .94, .32, cz + i * .89, .32, .25, .82, i % 2 ? 0x69777c : 0x839186);
      }
      box(cx + sign * .94, .46, cz, .28, .54, .36, jade);
      box(cx + sign * .94, .78, cz, .36, .14, .43, 0xd6ffba);
      box(cx + sign * .40, .13, cz, .76, .08, .32, jade);
    }
    for (let i = 0; i < 2; i++) {
      const sign = i * 2 - 1, dx = sign * postX, f = posts[i];
      box(dx, .23, postZ, 1.36, .55, 1.2, ink);
      box(dx, .48, postZ, 1.26, .22, 1.1, 0x78847a);
      if (f?.dead) continue;
      const lift = sweep ? .9 * (1 - s.left / M.SWEEP.time) : 0;
      box(dx, 1.5, postZ, .86, 2.4 + lift * 2, .8, wood);
      box(dx - sign * .12, 1.6, postZ + .4, .23, 1.9 + lift, .04, oak);
      box(dx, 1.25, postZ, .98, .32, .92, ink);
      box(dx + sign * .23, 1.96, postZ + .41, .07, .56, .04, 0x6f4030);
      box(dx, .69, postZ, 1.02, .16, .95, 0x51322c);
      box(dx, 2.36 + lift, postZ, 1.04, .12, .95, 0x51322c);
      if (!sweep) for (let j = 0; j < 3; j++) {
        box(dx + sign * (j * .25 - .36), 2.74 - j * .04, postZ + .5, .23, .36 - j * .06, .21, j % 2 ? 0x89aa4d : 0x4d7839);
      }
      box(dx, 1.25, postZ + .48, .52, .52, .1, f?.flash > 0 ? 0xffffff : gold, Math.PI / 4);
      box(dx, 2.55 + lift, postZ, 1.1, .45, 1, sweep ? 0xf56838 : oak);
      box(dx, 2.83 + lift, postZ, 1.15, .15, 1.12, sweep ? gold : 0x688548);
    }
    box(0, y, -.55, 6, .44, .5, ink);
    for (let i = 0; i < 16; i++) {
      const a = spin + i * TAU / 16, dx = Math.cos(a), dy = Math.sin(a);
      if (i % 2 === 0) {
        box(dx, y + dy, 0, 2.05, .24, .52, ink, a);
        box(dx, y + dy, .26, 2.05, .12, .10, oak, a);
      }
      box(1.79 * dx, y + 1.79 * dy, 0, .48, .84, .82, ink, a);
      box(1.8 * dx, y + 1.8 * dy, .42, .34, .66, .15, i % 3 === 0 ? wood : oak, a);
      box(2.075 * dx, y + 2.075 * dy, 0, .27, .72, 1.18, i % 3 ? wood : 0x5e7947, a);
      box(1.72 * dx, y + 1.72 * dy, .51, .09, .48, .04, 0xce8247, a);
      box(1.8 * dx, y + 1.8 * dy, .54, .15, .15, .09, (dy + 1) / 2 < flow || open ? jade : ink, a);
    }
    // 세 개 홈은 물레 앞면 아래서 위로 차오른다. 열린 축은 양면에 보인다.
    for (const sign of [-1, 1]) {
      box(0, y, sign * .52, 1.36, 1.36, .52, ink, spin);
      box(0, y, sign * .84, 1.14, 1.14, .21, open ? gold : 0x68847d, spin);
      box(0, y, sign * 1, .72, .72, .21, open ? 0xfff7b5 : wood, -spin);
      if (boss && !open) {
        const fy = y + .42 + .09 * Math.sin(spin * 3);
        box(0, fy, sign * 1.14, 1.44, 1.14, .3, boss.flash > 0 ? 0xffffff : 0x288a80);
        box(0, fy + .62, sign * 1.14, 1, .31, .3, 0x54bb9a);
        box(0, fy, sign * 1.32, 1.24, .66, .2, 0x17333c);
        for (const side of [-1, 1]) {
          box(side * .33, fy, sign * 1.47, .27, .31, .12, 0xbfffa6, side * .26);
          box(side * .92, fy - .35, sign * .82, .28, .94, .5, 0x2a9e88, -side * .42);
          box(side * 1.14, fy - .64, sign * 1.04, .42, .52, .36, jade, -side * .28);
        }
      }
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * .65, dx = Math.sin(a), dy = -Math.cos(a);
        box(dx * 1.47, y + dy * 1.47, sign * .8, .52, .61, .26, ink, a);
        box(dx * 1.47, y + dy * 1.47, sign * .96, .35, .44, .12, open ? gold : 0x32738e, a);
        const k = Math.max(0, Math.min(1, flow * 3 - i));
        if (k) box(dx * 1.47, y + dy * 1.47 - (1 - k) * .22, sign * 1.04, .35, .44 * k, .08, 0xc3ffff, a);
      }
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  }
  return { paint, hide() { group.visible = false; } };
}

function create(group: any, low: Low, kit: any, tell: (words: string, time: number) => void) {
  let art: ReturnType<typeof shape> | undefined, s = M.fresh(), boss: any, posts: any[] = [], spin = 0, end = 0;
  const used = new WeakSet<object>();
  function off() {
    if (boss) {
      for (const f of [boss, ...posts]) f.dead = true;
      if (run) run.foes = run.foes.filter((f: any) => !f.mill);
    }
    boss = null; posts = []; end = 0; s = M.fresh(); art?.hide();
  }
  function offer(field: any) {
    if (boss || end || field.phase !== 'play' || field.practice || field.scene || !unlocked()) return '';
    return M.distance(player.pos, M.LEVER) <= 2.45 || M.distance(player.pos) < 4 ? '물레 돌리기' : '';
  }
  function actor(kind: keyof typeof M.KINDS, dx = 0, dz = 0) {
    const f = run.place(kind, x + dx, z + dz);
    return Object.assign(f, { mill: true, act: 'rest', max: f.hp, hx: f.x, hz: f.z, floor: 0, burn: 0, wet: 0, blind: 0, daze: 0 });
  }
  function use(field: any) {
    if (!offer(field)) return false;
    Object.assign(FieldRules.KINDS, M.KINDS);
    Object.assign(InvasionRules.KINDS, M.KINDS);
    s = M.fresh(); boss = actor(M.KIND);
    posts = [actor(M.POST, -postX, postZ), actor(M.POST, postX, postZ)];
    field.calm = 0; kit.bell(280, .12, 0, boss);
    tell('물줄기 사이로 피하고 초록 홈은 식물 벽으로 막자', 2.5);
    return true;
  }
  function event(e: any) {
    if (!boss || e.type !== 'die') return;
    if (e.foe === boss) {
      record(s); off(); end = 1.9;
      tell('물이 멎었는데, 뭐가 저걸 돌렸지?　역회전 탁본을 남겼다', 4);
    } else if (posts.includes(e.foe)) {
      M.loosen(s); kit.tone(190, 50, .24, .35, { at: e.foe });
      tell('받침이 부서졌다. 쓸기 한 번을 막았다', 1.8);
    }
  }
  function tip() {
    if (s.phase === 'open') return '축 노출 ×' + M.WEAK + ' · ' + s.left.toFixed(1) + '초';
    if (s.phase === 'spray') return '분사 · 줄 사이로';
    if (s.phase === 'sweep') return '쓸기 · 밖으로';
    return s.sprays ? '한 번 더 피하기' : '초록 홈 · 식물 벽';
  }
  function frame(field: any, dt: number) {
    const me = player.pos, r = M.distance(me);
    if (boss && (r > M.RANGE || field.phase !== 'play' || !unlocked() || field.practice)) {
      off();
      if (field.phase === 'play') tell('수로에서 멀어져 물레가 멎었다', 2);
    }
    if (r > 65 || !unlocked() || field.practice) { if (end) end = 0; art?.hide(); return; }
    if (!art) art = Vfx.quiet(() => shape(group, low));
    if (boss && dt > 0) {
      field.calm = 0;
      for (const f of [boss, ...posts]) { f.x = f.hx; f.z = f.hz; f.y = 0; }
      let block = false;
      for (const u of crafts) {
        if (!u.millWall || used.has(u.millWall.cast) || !M.blocks(u.millWall.o)) continue;
        used.add(u.millWall.cast); block = true;
      }
      const prev = s.phase, left = s.left;
      const hurt = M.step(s, dt, boss.hp, me, block);
      if (hurt) field.hurt(hurt, M.NAME, boss);
      if (field.phase !== 'play') { off(); return; }
      if (prev !== s.phase) {
        if (prev === 'spray' && !block) kit.hiss(2600, 160, .35, .3, { at: boss });
        if (s.phase === 'sweep') kit.tone(110, 360, 1, .24, { at: boss });
        if (s.phase === 'open') {
          kit.bell(870, .08, 0, boss);
          tell(block ? '수로가 막혔다! 드러난 축을 노리자' : '헛바퀴가 돈다! 축을 노리자', 2);
        }
      }
      boss.act = s.phase === 'open' ? 'stun' : 'rest';
      spin += prev === 'open' ? Math.min(dt, left) * TAU / M.OPEN : -dt * (prev === 'spray' ? 1.4 : .5);
    }
    if (end > 0) {
      const next = Math.max(0, end - dt);
      if (end > .4 && next <= .4) kit.tone(145, 52, .13, .28, { at: { x, y: 2, z } });
      spin += (Math.min(.4, end) - Math.min(.4, next)) / .4 * TAU / 16;
      end = next;
    }
    art.paint(s, boss, posts, spin, end);
  }
  return { frame, use, offer, event, tip, off, get boss() { return boss; }, weak: (f: any) => f === boss && s.phase === 'open' ? M.WEAK : 1 };
}
const MillView = { create, card, goal };
export default MillView;
