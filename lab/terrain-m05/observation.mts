/* forest.mts가 실험 페이지 끝에 붙이는 브라우저 함수. 본편의 도감·의뢰·저장에는 쓰지 않는다. */
export function observation() {
  const V = FieldView, F = FieldRules, kit = DungeonView.kit;
  MinimapRules.AREA.x1 = MinimapRules.WORLD.x1 = F.BOUNDS.x1;
  // 본편 첫 안내와 지역 알림은 관찰 안내를 가리지 않게 한다. 메뉴 단추는 남겨 둔다.
  const style = document.createElement('style');
  style.textContent = `
    body.field #den-title, body.field #jn-line, body.field #den-say { visibility: hidden !important; }
    #forest-journal { top: 2%; }
    body.field #forest-journal { top: 15%; }
    @media (orientation: portrait) {
      #forest-journal { top: 28%; }
      body.field #forest-journal { top: max(19%, 154px); }
    }`;
  document.head.append(style);
  const label = document.createElement('aside');
  label.id = 'forest-journal';
  label.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);width:max-content;max-width:78vw;pointer-events:none;z-index:90;text-align:center;font:600 clamp(12px,1.45vw,15px)/1.5 system-ui;color:#fff6d6;background:#202218e8;border:1px solid #b8a56488;border-radius:8px;padding:7px 14px;word-break:keep-all';
  const title = document.createElement('small'), line = document.createElement('div');
  title.style.cssText = 'color:#f6cc72;letter-spacing:.08em';
  title.textContent = '금빛 숲  ·  실험용  ·  저장 안 함';
  line.textContent = '모험 시작을 눌러 큰나무 동쪽의 새를 찾아보세요';
  label.append(title, line); document.body.append(label);

  // 둥근 날개와 푸른 깃, 목의 작은 황금 방울로 나뭇잎과 구분한다.
  const world = new THREE.Group(), bird = new THREE.Group(), wings: any[] = [];
  const bead = new THREE.IcosahedronGeometry(1, 1);
  const paint = color => new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide, emissive: color, emissiveIntensity: .28 });
  const add = (root, geom, color, x, y, z) => {
    const m = new THREE.Mesh(geom, paint(color));
    m.position.set(x, y, z); root.add(m); return m;
  };
  const blob = (color, x, y, z, a, b, c) => {
    const m = add(bird, bead, color, x, y, z); m.scale.set(a, b, c); return m;
  };
  blob(0x186366, 0, 0, 0, .41, .26, .23);
  blob(0xf7e0a4, -.12, -.09, 0, .28, .19, .21);
  blob(0x35b6ad, -.27, .23, 0, .23, .22, .22);
  blob(0xffbd38, -.36, -.01, 0, .087, .087, .087);
  blob(0xffb743, -.52, .18, 0, .17, .052, .078);
  for (const side of [-1, 1]) {
    blob(0x192129, -.38, .26, side * .17, .052, .052, .052);
    blob(0xfffdfa, -.41, .28, side * .19, .018, .018, .018);
    blob(0x164452, .49, .02, side * .06, .36, .055, .09).rotation.y = -side * .27;
    const hinge = new THREE.Group(); hinge.position.set(0, .07, side * .14); bird.add(hinge); wings.push(hinge);
    for (let i = 0; i < 4; i++) {
      const feather = add(hinge, bead, [0x115a67, 0x288c93, 0x5fcbba, 0xf4d580][i], i * .105 - .035, 0, side * (.34 - i * .045));
      feather.scale.set(.115, .055, .37 - i * .052);
    }
  }
  world.add(bird);
  const ripple = add(world, new THREE.RingGeometry(.93, 1, 32), 0xffed93, 0, 0, 0);
  ripple.material.emissiveIntensity = .95; ripple.material.transparent = true; ripple.material.depthWrite = false;

  // 같은 묘목 표식. 실제 단면에 표기한 수만큼 고리를 그린다.
  const rings = [7, 13], logs = rings.map((n, i) => {
    const log = new THREE.Group(); log.position.set(102, 0, i ? 132 : 128);
    add(log, new THREE.CylinderGeometry(.72, .83, 1.4, 16), 0x714524, 0, .42, 0);
    add(log, new THREE.CylinderGeometry(.66, .66, .035, 32), 0xecc781, 0, 1.14, 0);
    add(log, new THREE.CylinderGeometry(.75, .76, .095, 16), 0xe0b542, 0, .84, 0);
    for (let j = 1; j <= n; j++) {
      const r = .61 * j / n;
      add(log, new THREE.RingGeometry(r - .017, r, 36), 0x794c30, 0, 1.16, 0).rotation.x = -Math.PI / 2;
    }
    world.add(log); return log;
  });
  const marker = add(world, new THREE.RingGeometry(1.12, 1.19, 56), 0xf7d77c, 99, 0, 130);
  marker.material.emissiveIntensity = .9; marker.rotation.x = -Math.PI / 2;
  // 원래 숲의 나무에 금빛 수관을 덧댄다. 따로 장애물을 만들지 않는다.
  const trees = F.scenery().trees.filter(t => t.x > 68 && Math.abs(t.z - 130) < 16 && F.edge(t.x, t.z) < 0);
  const canopy = new THREE.InstancedMesh(bead, new THREE.MeshLambertMaterial({ flatShading: true, emissive: 0x422004 }), 3 * trees.length);
  const m = new THREE.Matrix4();
  trees.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const a = i * 1.8 + k * 2.1, h = t.kind === 'pine' ? 7.6 : 6;
      m.makeScale(2.1 * t.s, 1.5 * t.s, 1.85 * t.s);
      m.setPosition(t.x + Math.cos(a), t.y + (h + k * .53) * t.s, t.z + Math.sin(a));
      canopy.setMatrixAt(3 * i + k, m);
      canopy.setColorAt(3 * i + k, new THREE.Color([0xb77825, 0xe3a931, 0xf4cc55][k]));
    }
  });
  world.add(canopy);

  let time = 0, song = 0, alarm = 0, still = 0, flight = 0, observed = false, quiet = false;
  const seen = new Set<number>(), floor = (x, z) => physEngine.groundHeight(x, z);
  const frame = V.frame, splash = V.splash, exit = V.exit;
  V.splash = (...args) => {
    const [, at, radius] = args;
    if (V.on && !observed && bird.position.distanceTo(at) < 4 + radius) alarm = 2.5;
    return splash(...args);
  };
  V.exit = () => { label.hidden = true; return exit(); };
  V.frame = (dt, wdt) => {
    frame(dt, wdt);
    if (!V.on) return;
    if (!world.parent) V.set.group.add(world);
    const p = player.pos, d = (x, z) => Math.hypot(x - p.x, z - p.z), length = d(82, 130);
    label.hidden = !playing || d(82, 130) > 41;
    world.visible = d(82, 130) < 85;
    if (!world.visible) return;
    time += wdt;
    if (!observed) {
      alarm = Math.max(0, alarm - wdt);
      if (length < 1.8 || length < 8 && charging) alarm = 2.5;
      const looking = (82 - p.x) * -Math.sin(player.yaw) + (130 - p.z) * -Math.cos(player.yaw) > length * .72;
      const watching = !alarm && length <= 6.5 && looking && player.onGround && Math.hypot(player.vel.x, player.vel.z) < .25;
      still = watching ? still + wdt : 0;
      if (still >= 1.5) observed = true;
    } else {
      flight = Math.min(1, flight + wdt / 3.4);
      if (flight === 1 && d(99, 130) < 2.8) quiet = true;
    }
    const x = 82 + 17 * flight, z = 130 + .32 * Math.sin(3 * time) - 2.35 * flight, flap = Math.sin(23 * time);
    bird.position.set(x, floor(x, z) + 1.72 + 2 * Math.sin(flight * Math.PI) + (alarm ? 2 : 0) + .15 * Math.sin(time * 3), z);
    bird.rotation.y = flight === 1 ? Math.PI / 2 : observed ? Math.PI : 0;
    wings[0].rotation.x = .48 + .91 * flap; wings[1].rotation.x = -wings[0].rotation.x;
    for (const log of logs) log.position.y = floor(log.position.x, log.position.z);
    marker.visible = flight === 1; marker.position.y = floor(99, 130) + .065;
    const singing = !alarm && flight < 1 && length < 26;
    if (singing && (song -= wdt) <= 0) {
      kit.tone(1850, 3250, .16, .085, { at: bird.position }); song = 1.1;
    }
    ripple.visible = singing;
    ripple.position.copy(bird.position); ripple.quaternion.copy(camera.quaternion);
    ripple.scale.setScalar(.52 + 1.1 - song); ripple.material.opacity = Math.min(1, song);
    let msg = '';
    if (!observed) msg = alarm ? '새가 놀랐다. 두 걸음 물러나 기다리자' : length > 6.5 ? '버들피리방울새  ·  ' + Math.ceil(length) + ' m  ·  동쪽 길을 따라가자'
      : still ? '조용히 관찰 중  ·  ' + Math.floor(still / 1.5 * 100) + '%' : '두 걸음 떨어져 새를 바라보고 멈추자';
    else if (!quiet) msg = flight < 1 ? '새가 동쪽으로 날아간다. 울음소리를 따라가자' : '울음이 멎은 금빛 고리  ·  ' + Math.ceil(d(99, 130)) + ' m';
    else {
      logs.forEach((log, i) => { if (d(log.position.x, log.position.z) < 2.1) seen.add(i); });
      msg = seen.size === 2 ? '같은 날 심은 두 그루  ·  나이테가 7개와 13개다' + (d(62, 130) < 2 ? '  ·  왕복 완료' : '  ·  서쪽 길로 돌아가자') : seen.size ? '나이테 ' + rings[[...seen][0]] + '개  ·  옆의 그루터기도 살펴보자' : '같은 날 심은 두 그루  ·  황금 띠 옆으로 다가가자';
    }
    if (line.textContent !== msg) line.textContent = msg;
    Object.assign(label.dataset, { observed, quiet, seen: seen.size, singing, alarm: alarm > 0 });
  };
}
