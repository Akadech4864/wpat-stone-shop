/**
 * quarry3d.js — ภาพจำลองโรงโม่ 3 มิติ (low-poly) ของหน้าแอดมิน → ภาพรวม
 *
 *   WPQuarry3D.create(container, { piles: [{ id, name }], onPick: function (trip|null) {} })
 *     → Promise<{ update(trips, { animate }), select(key), resize(), destroy() }>
 *
 *   trips: รายการเที่ยวรถจาก admin.board (1 รายการ = รถ 1 คัน) ใช้ฟิลด์
 *     order_id, trip_no, plate, stage, product_id, is_late, slot, released_at
 *   ตำแหน่งรถตามขั้น (stage):
 *     NEW / PAYMENT  ลานรอ (รถโปร่งแสง = ยังไม่ปล่อยคิว)     READY   ลานรอ (รถสีทอง)
 *     EN_ROUTE       บนถนนหน้าประตู                        ARRIVED เครื่องชั่งขาเข้า
 *     LOADING        หน้ากองหินชนิดที่สั่ง (มีรถตักทำงาน)       DONE    ลานรถออกแล้ว (มีหินบนกระบะ)
 *   ป้ายข้อความเป็น HTML วางทับ Canvas (ทะเบียนรถ / ชื่อกองหิน / จำนวนในแต่ละลาน) — ข้อความทุกจุดใส่ด้วย textContent
 */
(function () {
  'use strict';
  var THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  var loading = null;

  function loadThree() {
    if (window.THREE) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = THREE_URL;
      s.onload = function () { resolve(); };
      s.onerror = function () { loading = null; reject(new Error('โหลดไลบรารีภาพ 3 มิติไม่สำเร็จ')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function injectCss() {
    if (document.getElementById('q3-css')) return;
    var s = document.createElement('style');
    s.id = 'q3-css';
    s.textContent =
      '.q3-overlay{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:Prompt,Sarabun,sans-serif}' +
      '.q3-tag{position:absolute;left:0;top:0;transform:translate(-50%,-100%);white-space:nowrap;background:rgba(11,35,74,.93);color:#fff;border:1px solid rgba(255,255,255,.24);border-radius:8px;padding:1px 8px 1px 6px;font-size:11.5px;font-weight:600;line-height:1.55;display:flex;align-items:center;gap:5px;box-shadow:0 2px 6px rgba(7,24,51,.32);will-change:transform}' +
      '.q3-tag i{width:8px;height:8px;border-radius:50%;background:#B6C2D2;flex:none}' +
      '.q3-tag.s-ready i{background:#F2B92F}.q3-tag.s-route i{background:#F2B92F;animation:q3-blink 1s infinite}' +
      '.q3-tag.s-quarry i{background:#6AA6FF}.q3-tag.s-done i{background:#45D483}.q3-tag.late i{background:#FF7373}' +
      '.q3-tag.sel{border-color:#EAB338;box-shadow:0 0 0 2px rgba(234,179,56,.6)}' +
      '.q3-zone{position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;background:rgba(11,35,74,.9);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:3px 11px;font-size:12px;font-weight:600;line-height:1.4;text-align:center;box-shadow:0 2px 8px rgba(7,24,51,.28);will-change:transform}' +
      '.q3-zone b{font-weight:700;color:#FFD66B;margin-left:6px;font-variant-numeric:tabular-nums}' +
      '.q3-zone small{display:block;font-weight:400;font-size:10.5px;color:#C7D3E3}.q3-zone small:empty{display:none}' +
      '.q3-pile{position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;color:#fff;background:rgba(15,23,42,.62);border-radius:6px;padding:0 6px;font-size:10.5px;font-weight:500;line-height:1.65;will-change:transform}' +
      /* ปุ่มควบคุม */
      '.q3-ui{font-family:Prompt,Sarabun,sans-serif}' +
      '.q3-jump{position:absolute;left:10px;top:10px;display:flex;flex-direction:column;gap:6px;z-index:2}' +
      '.q3-jump button,.q3-tools button{font-family:inherit;border:1px solid rgba(255,255,255,.18);background:rgba(11,35,74,.9);color:#fff;border-radius:10px;cursor:pointer;box-shadow:0 2px 6px rgba(7,24,51,.22)}' +
      '.q3-jump button{display:flex;align-items:center;gap:7px;padding:5px 12px 5px 9px;font-size:12.5px;font-weight:500;min-height:34px;text-align:left;white-space:nowrap}' +
      '.q3-jump button:hover,.q3-tools button:hover{background:rgba(18,53,107,.95)}' +
      '.q3-jump button.on{background:#EAB338;color:#071833;border-color:#EAB338;font-weight:600}' +
      '.q3-jump svg,.q3-tools svg{width:16px;height:16px;flex:none}' +
      '.q3-jump button:focus-visible,.q3-tools button:focus-visible{outline:3px solid rgba(234,179,56,.7);outline-offset:1px}' +
      '.q3-tools{position:absolute;right:10px;top:10px;display:flex;gap:6px;z-index:2}' +
      '.q3-tools button{width:36px;height:36px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;padding:0}' +
      '.q3-legend{position:absolute;left:10px;bottom:36px;background:rgba(11,35,74,.9);color:#E6EDF7;border:1px solid rgba(255,255,255,.16);border-radius:10px;padding:6px 11px;font-size:11.5px;line-height:1.8}' +
      '.q3-legend div{display:flex;align-items:center;gap:7px}.q3-legend i{width:11px;height:11px;border-radius:3px;flex:none}' +
      '.q3-scale{position:absolute;left:12px;bottom:10px;color:#fff;font-size:11px;font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.65)}' +
      '.q3-scale i{display:block;height:5px;border:2px solid #fff;border-top:0;margin-top:1px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.4))}' +
      /* จอแคบ: ปุ่มกระโดดเป็นแถวล่าง ซ่อนคำอธิบายสี (แถบ 4 ขั้นด้านบนใช้สีเดียวกัน) */
      '.q3-compact .q3-jump{flex-direction:row;top:auto;bottom:8px;left:8px;right:8px;overflow-x:auto;scrollbar-width:none}' +
      '.q3-compact .q3-jump::-webkit-scrollbar{display:none}' +
      '.q3-compact .q3-jump button{flex:none;padding:4px 10px 4px 8px;min-height:32px;font-size:12px}' +
      '.q3-compact .q3-legend,.q3-compact .q3-scale{display:none}' +
      '.q3-compact .q3-tools{right:8px;top:8px}' +
      '.q3-compact:not(.q3-full) .q3-tools [data-t="in"],.q3-compact:not(.q3-full) .q3-tools [data-t="out"],.q3-compact:not(.q3-full) .q3-tools [data-t="north"]{display:none}' +
      /* วิธีใช้เมาส์ + ข้อความเตือนเมื่อเลื่อนล้อโดยไม่กด Ctrl */
      '.q3-help{position:absolute;right:10px;bottom:10px;background:rgba(11,35,74,.82);color:#E6EDF7;border-radius:8px;padding:3px 10px;font-size:11px;line-height:1.6;max-width:calc(100% - 200px);text-align:right}' +
      '.q3-help b{color:#FFD66B;font-weight:600}' +
      '.q3-hint{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(7,24,51,.45);color:#fff;font-size:15px;font-weight:600;text-align:center;padding:16px;opacity:0;transition:opacity .25s;z-index:3}' +
      '.q3-hint.on{opacity:1}' +
      '.q3-canvas:focus{outline:none}.q3-canvas:focus-visible{outline:3px solid rgba(234,179,56,.75);outline-offset:-3px}' +
      '.q3-compact .q3-help{display:none}' +
      '@keyframes q3-blink{50%{opacity:.25}}' +
      '@media (prefers-reduced-motion:reduce){.q3-tag.s-route i{animation:none}}';
    document.head.appendChild(s);
  }

  /* ลำดับจุดบนเส้นทางของรถ: ลานรอ → ถนน → ประตู → ชั่งเข้า → กองหิน → ชั่งออก → ลานรถออกแล้ว */
  var ANCHOR = { NEW: 0, PAYMENT: 0, READY: 0, EN_ROUTE: 2, ARRIVED: 3, LOADING: 6, DONE: 11 };
  var STYLE = { NEW: 'ghost', PAYMENT: 'ghost', READY: 'ready', EN_ROUTE: 'route', ARRIVED: 'quarry', LOADING: 'quarry', DONE: 'done' };
  var ROAD_Z = 8, LANE_Z = 1.6, PILE_Z = -7;
  var LOT_MAX = 16, MAX_TRUCKS = 60;

  function build(container, opts) {
    var T = window.THREE;
    injectCss();
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var W = container.clientWidth || 600, H = container.clientHeight || 360;
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    } catch (e) {
      throw new Error('อุปกรณ์นี้ไม่รองรับภาพ 3 มิติ');
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.shadowMap.enabled = W >= 640;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    var canvas = renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab';
    canvas.className = 'q3-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'ภาพจำลองโรงโม่ แสดงตำแหน่งรถบรรทุกแต่ละคัน — ปุ่มลูกศรเพื่อเลื่อนภาพ ปุ่ม + และ − เพื่อซูม');
    container.appendChild(canvas);
    var overlay = document.createElement('div');
    overlay.className = 'q3-overlay';
    container.appendChild(overlay);

    var scene = new T.Scene();
    var camera = new T.PerspectiveCamera(32, W / H, 1, 900);
    // cam = ตำแหน่งกล้องตอนนี้ | goal = ที่กำลังเลื่อนไปหา (กดปุ่มกระโดดจุด / ซูม แล้วกล้องเลื่อนนุ่ม ๆ)
    var cam = { az: 0, el: 0.68, dist: 80, tx: 0, tz: 0.5 };
    var goal = { az: 0, el: 0.68, dist: 80, tx: 0, tz: 0.5 };
    var fitDist = 80, preset = 'all', top2d = false, full = false, camReady = false;
    var lookAt = new T.Vector3();
    scene.fog = new T.Fog(0xDCEBF5, 120, 320);

    scene.add(new T.HemisphereLight(0xffffff, 0x9DB57A, 0.5));
    var sun = new T.DirectionalLight(0xffffff, 0.62);
    sun.position.set(-26, 44, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -46; sun.shadow.camera.right = 46; sun.shadow.camera.top = 34; sun.shadow.camera.bottom = -34;
    sun.shadow.camera.near = 5; sun.shadow.camera.far = 140;
    sun.shadow.bias = -0.0015;
    scene.add(sun);

    var disposables = [];
    function mat(color, extra) {
      var o = { color: color, roughness: 1, metalness: 0, flatShading: true };
      if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k]; } }
      var m = new T.MeshStandardMaterial(o);
      disposables.push(m);
      return m;
    }
    function geo(g) { disposables.push(g); return g; }
    function mesh(g, m, x, y, z, shadow) {
      var me = new T.Mesh(g, m);
      me.position.set(x || 0, y || 0, z || 0);
      if (shadow !== false) { me.castShadow = true; me.receiveShadow = true; } else { me.receiveShadow = true; }
      return me;
    }
    function box(w, h, d, m, x, y, z, shadow) { return mesh(geo(new T.BoxGeometry(w, h, d)), m, x, y, z, shadow); }
    // ตัวเลขสุ่มแบบคงที่ (ภาพเหมือนเดิมทุกครั้งที่เปิด)
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

    /* ---------- ฉาก: จัดผังตามภาพถ่ายดาวเทียมและรูปถ่ายของโรงโม่จริง (ทิศเหนืออยู่ด้านหลังภาพ) ----------
     *   เหนือ-ตะวันตก : บ่อน้ำใหญ่ (ขุมเหมืองเก่า) มีถนนเลียบขอบบ่อ
     *   กลาง           : โรงโม่ — ฝั่งตะวันตกเป็นเครื่องโม่ปากแรก + โรงเรือนสีเหลือง, ฝั่งตะวันออกเป็นสายพานหลักแนวตะวันออก-ตะวันตก
     *                    มีห้องตะแกรงสีน้ำเงิน 3 ห้อง และสายพานกองหินตัดขวางเหนือ-ใต้ (สายพานมีฝาครอบโค้งสีเหลือง)
     *   ตะวันออก       : บ่อตกตะกอนสีเขียว        ตะวันออกเฉียงใต้ : บ่อเหมือง (หน้าเหมืองเป็นขั้น) มีถนนลำเลียงลงบ่อ
     *   ตะวันตก        : ทางเข้า (ถนนลูกรังจากทางหลวง) ซุ้มประตูเสาเขียว ป้ายน้ำเงิน
     *   ตำแหน่งเครื่องชั่ง ลานจอด และลำดับการวิ่งของรถ เป็นผังการทำงานของระบบ (ไม่ได้วัดจากสถานที่จริง) มาตราส่วนย่อประมาณ 1:1.5
     */
    var M = {
      ground: mat(0xD9D5CB), pad: mat(0xCDD1D6), road: mat(0xBBAA8C), track: mat(0xA4927A),
      grass: mat(0xA7BE6B), lotline: mat(0xF8FAFC),
      water: mat(0x2C5F8D, { roughness: 0.35, metalness: 0.15 }), pondGreen: mat(0x4E9A82, { roughness: 0.4 }), pondTeal: mat(0x3FA7A0, { roughness: 0.4 }),
      berm: mat(0xC9B892), bench: mat(0xDAD6CC), benchDark: mat(0xC4BFB3),
      trunk: mat(0x8B6B4A), leaf1: mat(0x4F9A4A), leaf2: mat(0x6E8B3D), bush: mat(0x8A9A52), hill: mat(0x6F8F55),
      rock: mat(0xB5AB99), boulder: mat(0xE1DDD4),
      steel: mat(0xE9E5DC), frame: mat(0xC2BBAE), rust: mat(0x6B4A3A), belt: mat(0x3F4854),
      cover: mat(0xF0C020, { side: T.DoubleSide }), coverGreen: mat(0x4FA36A, { side: T.DoubleSide }),
      sheetBlue: mat(0x2F6DB5), sheetYellow: mat(0xF2C230), roofGray: mat(0x9AA3AD), roofRed: mat(0xB5463C), gateGreen: mat(0x3DAA5C),
      white: mat(0xF8FAFC), navy: mat(0x0B234A), scale: mat(0xCBD5E1),
      dark: mat(0x334155), glass: mat(0xBFDBFE), win: mat(0x1F2937), loader: mat(0xE9B11C), excav: mat(0xF08A24),
      ghost: mat(0x94A3B8, { transparent: true, opacity: 0.38, depthWrite: false }),
      bedReady: mat(0xE0A526), bedQuarry: mat(0x1D4F9E), bedDone: mat(0x2E9E5B), stone: mat(0x8E959F),
      ring: new T.MeshBasicMaterial({ color: 0x0B234A, transparent: true, opacity: 0.85, side: T.DoubleSide })
    };
    disposables.push(M.ring);
    var world = new T.Group();
    scene.add(world);

    /* พื้นหญ้ารอบโรงโม่ (เว้นช่องไว้เป็นบ่อเหมืองด้านตะวันออกเฉียงใต้) */
    var PIT = { x0: 31, x1: 57, z0: 13.5, z1: 35.5 };
    world.add(box(PIT.x0 + 450, 0.1, 900, M.grass, (PIT.x0 - 450) / 2, -0.08, 0, false));
    world.add(box(450 - PIT.x1, 0.1, 900, M.grass, (PIT.x1 + 450) / 2, -0.08, 0, false));
    world.add(box(PIT.x1 - PIT.x0, 0.1, PIT.z0 + 450, M.grass, (PIT.x0 + PIT.x1) / 2, -0.08, (PIT.z0 - 450) / 2, false));
    world.add(box(PIT.x1 - PIT.x0, 0.1, 450 - PIT.z1, M.grass, (PIT.x0 + PIT.x1) / 2, -0.08, (PIT.z1 + 450) / 2, false));
    world.add(box(76, 2, 37, M.ground, 0, -1, -7, false));                     // ลานกรวดของโรงโม่ (z -25.5 … 11.5)

    function roadSeg(x1, z1, x2, z2, w, m, y) {
      var dx = x2 - x1, dz = z2 - z1, len = Math.sqrt(dx * dx + dz * dz);
      var r = box(len, 0.06, w, m || M.road, (x1 + x2) / 2, y === undefined ? 0.03 : y, (z1 + z2) / 2, false);
      r.rotation.y = Math.atan2(-dz, dx);
      world.add(r);
      return r;
    }
    // ถนนลูกรัง: ทางเข้าจากทิศตะวันตก ผ่านหน้าลานไปถึงถนนลำเลียงลงบ่อเหมือง + รอยล้อ
    world.add(box(900, 0.06, 4.6, M.road, 0, 0.03, ROAD_Z, false));
    world.add(box(46, 0.06, 4.2, M.road, 0, 0.035, LANE_Z, false));
    world.add(box(4.2, 0.06, ROAD_Z - LANE_Z, M.road, -9, 0.035, (ROAD_Z + LANE_Z) / 2, false));
    world.add(box(4.2, 0.06, ROAD_Z - LANE_Z, M.road, 9, 0.035, (ROAD_Z + LANE_Z) / 2, false));
    [-0.85, 0.85].forEach(function (o) {
      world.add(box(140, 0.02, 0.3, M.track, 0, 0.075, ROAD_Z + o, false));
      world.add(box(46, 0.02, 0.3, M.track, 0, 0.075, LANE_Z + o, false));
    });
    world.add(box(23, 0.05, 8, M.pad, -16.8, 0.025, 14.6, false));            // ลานรอเข้า
    world.add(box(23, 0.05, 8, M.pad, 16.8, 0.025, 14.6, false));             // ลานรถออกแล้ว
    [-1, 1].forEach(function (side) {                                          // เส้นช่องจอด
      for (var lc = 0; lc <= 8; lc++) world.add(box(0.1, 0.02, 7.3, M.lotline, side * (27.3 - lc * 2.6), 0.06, 14.6, false));
    });
    world.add(box(5.2, 0.16, 3.3, M.scale, -14.5, 0.08, ROAD_Z, false));      // เครื่องชั่งเข้า
    world.add(box(5.2, 0.16, 3.3, M.scale, 14.5, 0.08, ROAD_Z, false));       // เครื่องชั่งออก
    world.add(box(1.5, 1.9, 1.5, M.white, 20, 0.95, ROAD_Z - 3.2));            // ป้อมขาออก
    world.add(box(1.9, 0.22, 1.9, M.navy, 20, 2.0, ROAD_Z - 3.2));
    world.add(box(0.14, 0.14, 3.6, M.loader, 20, 1.25, ROAD_Z - 0.6));

    /* ซุ้มประตูทางเข้า: เสาเหล็กสีเขียว ป้ายพื้นน้ำเงิน ธง — ตามรูปถ่ายหน้าบริษัท (ชื่อบนป้ายมาจากข้อมูลโรงโม่ในระบบ) */
    var GX = -21.5;
    [ROAD_Z - 3.1, ROAD_Z + 3.1].forEach(function (gz) { world.add(box(0.34, 5.6, 0.34, M.gateGreen, GX, 2.8, gz)); });
    world.add(box(0.34, 0.34, 6.54, M.gateGreen, GX, 5.5, ROAD_Z));
    world.add(box(0.2, 0.2, 6.2, M.gateGreen, GX, 4.7, ROAD_Z));
    for (var fl = 0; fl < 5; fl++) {
      world.add(box(0.05, 0.9, 0.05, M.steel, GX, 6.1, ROAD_Z - 2.6 + fl * 1.3));
      world.add(box(0.06, 0.36, 0.56, fl % 2 ? M.white : M.sheetBlue, GX, 6.35, ROAD_Z - 2.3 + fl * 1.3));
    }
    world.add(box(1.5, 1.9, 1.5, M.white, GX + 1.6, 0.95, ROAD_Z - 3.9));      // ป้อมยาม
    world.add(box(1.9, 0.22, 1.9, M.roofRed, GX + 1.6, 2.0, ROAD_Z - 3.9));
    world.add(box(0.14, 0.14, 3.6, M.loader, GX + 0.6, 1.25, ROAD_Z - 0.6));   // ไม้กั้น
    var signCanvas = document.createElement('canvas');
    signCanvas.width = 512; signCanvas.height = 128;
    var signTex = new T.CanvasTexture(signCanvas);
    disposables.push(signTex);
    function drawSign() {
      var g2 = signCanvas.getContext('2d'), name = String(opts.quarryName || 'โรงโม่หิน');
      g2.fillStyle = '#1F4FA8'; g2.fillRect(0, 0, 512, 128);
      g2.strokeStyle = '#F8FAFC'; g2.lineWidth = 6; g2.strokeRect(5, 5, 502, 118);
      g2.fillStyle = '#FFE27A'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      var fs2 = 58;
      g2.font = '600 ' + fs2 + 'px Prompt, Sarabun, sans-serif';
      while (fs2 > 22 && g2.measureText(name).width > 470) { fs2 -= 3; g2.font = '600 ' + fs2 + 'px Prompt, Sarabun, sans-serif'; }
      g2.fillText(name, 256, 66);
      signTex.needsUpdate = true;
    }
    drawSign();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { drawSign(); dirty = true; });
    var signMat = new T.MeshBasicMaterial({ map: signTex });
    disposables.push(signMat);
    var signBoard = new T.Mesh(geo(new T.PlaneGeometry(8.4, 2.1)), signMat);
    signBoard.position.set(GX - 12.5, 2.9, ROAD_Z + 3.3);
    world.add(signBoard);
    world.add(box(8.7, 2.4, 0.16, M.gateGreen, GX - 12.5, 2.9, ROAD_Z + 3.2));
    [-3.6, 3.6].forEach(function (o) { world.add(box(0.26, 1.8, 0.26, M.gateGreen, GX - 12.5 + o, 0.9, ROAD_Z + 3.2)); });

    // สำนักงาน (หลังคาแดง)
    world.add(box(5.4, 2.4, 3.2, M.white, 0, 1.2, 14.6));
    world.add(box(6, 0.3, 3.9, M.roofRed, 0, 2.55, 14.6));
    world.add(box(1, 1.3, 0.06, M.glass, -1.2, 1.3, 16.22, false));
    world.add(box(1, 1.3, 0.06, M.glass, 1.2, 1.3, 16.22, false));

    /* บ่อน้ำใหญ่ทางเหนือ-ตะวันตก + ถนนเลียบขอบบ่อ */
    var shore = [[26, -74], [21, -50], [9, -37], [-7, -31.5], [-26, -29], [-46, -30], [-66, -35], [-110, -40]];
    var pondShape = new T.Shape();
    pondShape.moveTo(-110, 150);
    pondShape.lineTo(26, 150);
    shore.forEach(function (q) { pondShape.lineTo(q[0], -q[1]); });
    pondShape.lineTo(-110, 150);
    var pond = new T.Mesh(geo(new T.ShapeGeometry(pondShape)), M.water);
    pond.rotation.x = -Math.PI / 2;
    pond.position.y = 0.02;
    pond.receiveShadow = true;
    world.add(pond);
    for (var si = 1; si < shore.length - 1; si++) roadSeg(shore[si][0] + 1, shore[si][1] + 3.2, shore[si + 1][0] + 1, shore[si + 1][1] + 3.2, 3.4, M.road, 0.03);
    roadSeg(-45, -26.8, -41.5, 5.8, 3.4, M.road, 0.03);                          // ถนนเลียบบ่อ ลงมาบรรจบทางเข้าด้านตะวันตก
    // เนินเขาไกล ๆ ทางตะวันออกเฉียงเหนือ
    [[70, -95, 34, 13], [110, -70, 40, 16], [38, -120, 30, 10], [150, -110, 46, 18]].forEach(function (h) {
      var hm = mesh(geo(new T.ConeGeometry(h[2], h[3], 7, 1)), M.hill, h[0], h[3] / 2 - 0.5, h[1]);
      hm.rotation.y = h[0];
      world.add(hm);
    });

    var rockGeo = geo(new T.DodecahedronGeometry(1, 0));
    function rock(m, x, z, sc, y0) {
      var rk = mesh(rockGeo, m, x, (y0 || 0) + sc * 0.55, z);
      rk.scale.set(sc * (1.1 + rnd() * 0.4), sc * (0.7 + rnd() * 0.3), sc * (0.9 + rnd() * 0.3));
      rk.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      world.add(rk);
    }
    [[-36, 3.6, 1.1], [-35.2, 5.2, 0.7], [-34, -22, 1.2], [-30.5, -23.5, 0.8], [35.5, -22, 1.3], [33, -23.6, 0.9], [36, 2.5, 0.9],
      [-33, 20.6, 1.1], [-3.6, 20.9, 0.8], [3.9, 21.2, 0.6]].forEach(function (b) { rock(M.boulder, b[0], b[1], b[2]); });

    /* บ่อตกตะกอน (ตะวันออก) */
    world.add(box(8.6, 0.5, 15, M.berm, 44.5, 0.12, -13, false));
    world.add(box(6.8, 0.1, 13.2, M.pondGreen, 44.5, 0.38, -13, false));

    /* บ่อเหมือง (ตะวันออกเฉียงใต้): ขั้นหน้าเหมือง 3 ระดับ + บ่อน้ำก้นเหมือง + ถนนลำเลียง + รถขุด */
    function ringBoxes(o, i, top, m) {
      var h = 7, y = top - h / 2;
      world.add(box(o.x1 - o.x0, h, i.z0 - o.z0, m, (o.x0 + o.x1) / 2, y, (o.z0 + i.z0) / 2));
      world.add(box(o.x1 - o.x0, h, o.z1 - i.z1, m, (o.x0 + o.x1) / 2, y, (i.z1 + o.z1) / 2));
      world.add(box(i.x0 - o.x0, h, i.z1 - i.z0, m, (o.x0 + i.x0) / 2, y, (i.z0 + i.z1) / 2));
      world.add(box(o.x1 - i.x1, h, i.z1 - i.z0, m, (i.x1 + o.x1) / 2, y, (i.z0 + i.z1) / 2));
    }
    function inset(r, a, b, c, d) { return { x0: r.x0 + a, x1: r.x1 - b, z0: r.z0 + c, z1: r.z1 - d }; }
    var R0 = PIT, RO = inset(PIT, -0.7, -0.7, -0.7, -0.7), R1 = inset(R0, 3.2, 2.4, 2.6, 2.2), R2 = inset(R1, 3, 3.4, 2.6, 3);
    ringBoxes(RO, R0, -0.05, M.benchDark);                                     // ผนังขอบบ่อ
    ringBoxes(R0, R1, -2.2, M.bench);
    ringBoxes(R1, R2, -4.4, M.benchDark);
    world.add(box(R2.x1 - R2.x0, 2, R2.z1 - R2.z0, M.bench, (R2.x0 + R2.x1) / 2, -7.6, (R2.z0 + R2.z1) / 2));
    world.add(box(5.2, 0.1, 3.4, M.pondTeal, R2.x0 + 3.4, -6.54, R2.z0 + 2.6, false));
    var ramp = box(7.6, 0.3, 3.4, M.road, 31.6, -1.05, 15.3, false);            // ทางลาดลงบ่อ
    ramp.rotation.z = -0.3;
    world.add(ramp);
    roadSeg(24, ROAD_Z, 28.6, 14.8, 3.6, M.road, 0.035);
    for (var pr = 0; pr < 9; pr++) rock(M.boulder, R1.x0 + 1 + rnd() * (R1.x1 - R1.x0 - 2), R1.z1 - 0.6 - rnd() * 1.4, 0.35 + rnd() * 0.5, -4.4);
    for (pr = 0; pr < 6; pr++) rock(M.rock, R2.x1 - 1 - rnd() * 3, R2.z0 + 1 + rnd() * (R2.z1 - R2.z0 - 2), 0.4 + rnd() * 0.6, -6.6);
    // รถขุดตีนตะขาบที่ก้นบ่อ
    var exc = new T.Group(), excTop = new T.Group();
    exc.add(box(2.6, 0.5, 0.55, M.dark, 0, 0.25, 0.75));
    exc.add(box(2.6, 0.5, 0.55, M.dark, 0, 0.25, -0.75));
    excTop.add(box(2, 0.8, 1.7, M.excav, -0.2, 0.95, 0));
    excTop.add(box(0.8, 0.8, 0.7, M.win, 0.35, 1.7, 0.45));
    var boom = box(2.6, 0.26, 0.3, M.excav, 1.65, 2.05, -0.2);
    boom.rotation.z = 0.62;
    excTop.add(boom);
    var stick = box(1.8, 0.2, 0.24, M.excav, 3.1, 2.15, -0.2);
    stick.rotation.z = -0.95;
    excTop.add(stick);
    excTop.add(box(0.6, 0.5, 0.6, M.dark, 3.6, 1.25, -0.2));
    exc.add(excTop);
    exc.position.set(R2.x0 + 7.4, -6.6, R2.z0 + 4.6);
    exc.rotation.y = 0.5;
    world.add(exc);

    /* พุ่มไม้และต้นไม้รอบพื้นที่ (ป่าละเมาะ) */
    var trunkGeo = geo(new T.CylinderGeometry(0.16, 0.24, 1.4, 5)), crownGeo = geo(new T.IcosahedronGeometry(1.3, 0));
    function tree(x, z, sc, bushOnly) {
      var g = new T.Group();
      if (bushOnly) {
        var b1 = mesh(crownGeo, M.bush, 0, 0.65, 0);
        b1.scale.set(1, 0.6, 1);
        b1.rotation.y = rnd() * 3;
        g.add(b1);
      } else {
        g.add(mesh(trunkGeo, M.trunk, 0, 0.7, 0));
        var c1 = mesh(crownGeo, rnd() > 0.5 ? M.leaf1 : M.leaf2, 0, 2.3, 0);
        c1.scale.set(1, 1.15, 1);
        c1.rotation.y = rnd() * 3;
        g.add(c1);
        var c2 = mesh(crownGeo, M.leaf1, 0.5, 3.2, 0.2);
        c2.scale.setScalar(0.62);
        g.add(c2);
      }
      g.position.set(x, 0, z);
      g.scale.setScalar(sc);
      world.add(g);
    }
    function inPond(x, z) {                                                    // เหนือแนวขอบบ่อ = อยู่ในน้ำ
      if (x > 27) return false;
      for (var q = 0; q < shore.length - 1; q++) {
        var a = shore[q], b = shore[q + 1];
        if (x <= a[0] && x >= b[0]) return z < a[1] + (b[1] - a[1]) * (a[0] - x) / (a[0] - b[0]) + 5;
      }
      return z < -36;
    }
    for (var ti = 0, tn = 0; ti < 420 && tn < 96; ti++) {
      var tx0 = -84 + rnd() * 168, tz0 = -64 + rnd() * 116;
      var inYard = Math.abs(tx0) < 40 && tz0 > -27.5 && tz0 < 22.5;
      var inPit = tx0 > PIT.x0 - 3 && tx0 < PIT.x1 + 3 && tz0 > PIT.z0 - 3 && tz0 < PIT.z1 + 3;
      var onRoad = Math.abs(tz0 - ROAD_Z) < 5 || (Math.abs(tx0 + 43) < 4 && tz0 < 8 && tz0 > -30) || (tx0 > 22 && tx0 < 32 && tz0 > 6 && tz0 < 18);
      var inSettle = tx0 > 38 && tx0 < 51 && tz0 > -22 && tz0 < -4;
      if (inYard || inPit || onRoad || inSettle || inPond(tx0, tz0)) continue;
      tree(tx0, tz0, 0.8 + rnd() * 0.7, rnd() < 0.45);
      tn++;
    }

    /* ---------- โรงโม่ (แกนกลางของภาพ ใช้แบบเรียบง่ายเพื่อให้เห็นกองหินแต่ละชนิดแยกกันชัด): เครื่องโม่ปากแรก → หอคัดขนาด 2 หอ → สายพานกองหิน ---------- */
    function leg(x, z, h, t) { return box(t || 0.26, h, t || 0.26, M.frame, x, h / 2, z); }
    var diagGeo = geo(new T.BoxGeometry(0.92, 0.07, 0.07));
    var streams = [], dustSrc = [];
    /** สายพานลำเลียงโครงถัก จากจุด a (ต่ำ) ขึ้นไปจุด b (สูง) + ขาค้ำ */
    function conveyor(a, b, w, legsAt) {
      var A = new T.Vector3(a[0], a[1], a[2]), B = new T.Vector3(b[0], b[1], b[2]);
      var d = B.clone().sub(A), len = d.length(), yaw = Math.atan2(-d.z, d.x);
      var g = new T.Group();
      g.position.copy(A).add(B).multiplyScalar(0.5);
      g.rotation.order = 'YZX';
      g.rotation.set(0, yaw, Math.asin(d.y / len));
      g.add(box(len, 0.14, w, M.belt, 0, 0.14, 0));
      [-1, 1].forEach(function (sd) {
        var zz = sd * (w / 2 + 0.06);
        g.add(box(len, 0.3, 0.1, M.steel, 0, 0.02, zz));
        g.add(box(len, 0.09, 0.09, M.steel, 0, -0.62, zz));
        var n = Math.max(2, Math.floor(len / 0.95));
        for (var k = 0; k < n; k++) {
          var dg = mesh(diagGeo, M.steel, -len / 2 + (k + 0.5) * (len / n), -0.3, zz);
          dg.rotation.z = (k % 2 ? 1 : -1) * 0.72;
          g.add(dg);
        }
      });
      var pul = mesh(geo(new T.CylinderGeometry(0.24, 0.24, w + 0.24, 10)), M.frame, len / 2, 0.08, 0);
      pul.rotation.x = Math.PI / 2;
      g.add(pul);
      world.add(g);
      var nx = -d.z, nz = d.x, nl = Math.sqrt(nx * nx + nz * nz) || 1;
      nx = nx / nl * (w / 2 + 0.3); nz = nz / nl * (w / 2 + 0.3);
      (legsAt || [0.5, 0.88]).forEach(function (f) {
        var pt = A.clone().lerp(B, f), h = pt.y - 0.6;
        if (h < 0.9) return;
        world.add(leg(pt.x + nx, pt.z + nz, h, 0.2));
        world.add(leg(pt.x - nx, pt.z - nz, h, 0.2));
        var tie = box(0.12, 0.12, w + 0.7, M.frame, pt.x, h * 0.55, pt.z);
        tie.rotation.y = yaw;
        world.add(tie);
      });
      var hl = Math.sqrt(d.x * d.x + d.z * d.z) || 1;
      return { x: B.x + d.x / hl * 0.4, y: B.y - 0.05, z: B.z + d.z / hl * 0.4 };
    }
    function tower(tx, tz) {
      [[-2, -1.6], [2, -1.6], [-2, 1.6], [2, 1.6]].forEach(function (q) { world.add(leg(tx + q[0], tz + q[1], 5.4)); });
      world.add(box(4.8, 0.24, 4, M.frame, tx, 5.5, tz));
      var scr = box(4, 1.5, 3.1, M.steel, tx, 6.55, tz);
      scr.rotation.z = 0.14;
      world.add(scr);
      var lid = box(4.2, 0.18, 3.3, M.belt, tx, 7.4, tz);
      lid.rotation.z = 0.14;
      world.add(lid);
      world.add(box(1.7, 1.5, 1.7, M.frame, tx, 4.65, tz));                  // ปล่องใต้ตะแกรง
      [-1, 1].forEach(function (sd) {                                        // ค้ำทแยง + ราวกันตก
        var br = box(0.13, 6.4, 0.13, M.frame, tx, 2.75, tz + 1.6);
        br.rotation.z = sd * 0.66;
        world.add(br);
        world.add(box(0.08, 0.95, 0.08, M.loader, tx + sd * 2.35, 6.05, tz + 1.95));
      });
      world.add(box(4.8, 0.08, 0.08, M.loader, tx, 6.5, tz + 1.95));
    }
    var CR = { x: -29, z: -11.4 }, TA = { x: -11, z: -13.4 }, TB = { x: 11, z: -13.4 };
    [[-1.4, -1.3], [1.4, -1.3], [-1.4, 1.3], [1.4, 1.3]].forEach(function (q) { world.add(leg(CR.x + q[0], CR.z + q[1], 1.3, 0.3)); });
    world.add(box(3.4, 2.6, 3.2, M.steel, CR.x, 2.6, CR.z));
    world.add(box(3.6, 0.3, 3.4, M.frame, CR.x, 1.35, CR.z));
    var hopper = mesh(geo(new T.CylinderGeometry(2.7, 1.5, 1.7, 4, 1)), M.belt, CR.x, 4.75, CR.z);
    hopper.rotation.y = Math.PI / 4;
    world.add(hopper);
    dustSrc.push({ x: CR.x, y: 5.4, z: CR.z });
    world.add(box(8, 5, 6, M.sheetYellow, CR.x - 1.5, 2.5, CR.z - 7.4));        // โรงเรือนเมทัลชีตสีเหลือง (ตามรูปถ่ายจริง)
    var shedRoof = box(8.5, 0.24, 6.6, M.roofGray, CR.x - 1.5, 5.35, CR.z - 7.4);
    shedRoof.rotation.x = 0.1;
    world.add(shedRoof);
    tower(TA.x, TA.z);
    tower(TB.x, TB.z);
    conveyor([CR.x + 1.9, 1.5, CR.z], [TA.x - 1.2, 7.7, TA.z], 1.1, [0.4, 0.78]);
    conveyor([TA.x + 1.4, 1.9, TA.z - 1], [TB.x - 1.2, 7.7, TB.z - 0.6], 1.1, [0.3, 0.58, 0.84]);

    /* ---------- กองหิน (1 กอง = หิน 1 ชนิด) อยู่ใต้ปลายสายพานของตัวเอง ---------- */
    var pileDefs = (opts.piles || []).slice(0, 8);
    if (!pileDefs.length) pileDefs = [{ id: '', name: '' }];
    var piles = [], pileById = {};
    var grays = [0x78838F, 0x86847C, 0x6D7783, 0x8D8A82, 0x7B8591, 0x74716A, 0x848D98, 0x7A766E];
    pileDefs.forEach(function (p, i) {
      var n = pileDefs.length;
      var span = Math.min(42, Math.max(0, (n - 1) * 6.2));
      var gap = n > 1 ? span / (n - 1) : 8;
      var x = n === 1 ? 0 : -span / 2 + span * i / (n - 1);
      var h = 4.2 + (i % 3) * 0.5, r = Math.min(3.5, gap * 0.52) + (i % 2) * 0.15;
      var pm = mat(grays[i % grays.length]);
      var cone = mesh(geo(new T.ConeGeometry(r, h, 9, 1)), pm, x, h / 2, PILE_Z);
      cone.rotation.y = i * 0.7;
      world.add(cone);
      var skirt = mesh(geo(new T.ConeGeometry(r * 1.22, h * 0.34, 9, 1)), pm, x, h * 0.17, PILE_Z);   // ตีนกองแผ่ออก
      skirt.rotation.y = i * 0.7 + 0.3;
      world.add(skirt);
      var tw = x <= 0 ? TA : TB;
      var head = conveyor([tw.x + Math.max(-1.6, Math.min(1.6, (x - tw.x) * 0.2)), 2, tw.z + 1.3], [x, h + 1.7, PILE_Z - 0.7], 0.95);
      streams.push({ x: head.x, y: head.y, z: head.z, toY: h - 0.15 });
      dustSrc.push({ x: x, y: h + 0.2, z: PILE_Z });
      var pile = { id: String(p.id || ''), name: String(p.name || ''), x: x, top: h, r: r };
      piles.push(pile);
      if (pile.id) pileById[pile.id] = pile;
    });

    /* ---------- หินร่วงจากปลายสายพาน + ฝุ่น ---------- */
    var FALL = 9, DUST = 3;
    var fallGeo = geo(new T.BufferGeometry());
    var fallPos = new Float32Array(streams.length * FALL * 3);
    fallGeo.setAttribute('position', new T.BufferAttribute(fallPos, 3));
    var fallMat = new T.PointsMaterial({ color: 0x79818B, size: 0.26, sizeAttenuation: true });
    disposables.push(fallMat);
    var fall = new T.Points(fallGeo, fallMat);
    fall.frustumCulled = false;
    world.add(fall);
    var dustTex = (function () {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var g2 = c.getContext('2d'), gr = g2.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.5, 'rgba(255,255,255,.45)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g2.fillStyle = gr;
      g2.fillRect(0, 0, 64, 64);
      var tx = new T.CanvasTexture(c);
      disposables.push(tx);
      return tx;
    })();
    var dust = [];
    dustSrc.forEach(function (src, si) {
      for (var k = 0; k < DUST; k++) {
        var sm = new T.SpriteMaterial({ map: dustTex, color: 0xF1ECE2, transparent: true, opacity: 0, depthWrite: false });
        disposables.push(sm);
        var sp = new T.Sprite(sm);
        world.add(sp);
        dust.push({ sp: sp, src: src, ph: k / DUST + si * 0.17 });
      }
    });
    function animateFx(t) {
      var i, k, q = 0;
      for (i = 0; i < streams.length; i++) {
        var st = streams[i];
        for (k = 0; k < FALL; k++) {
          var f = (t * 1.25 + k / FALL + i * 0.37) % 1;
          fallPos[q++] = st.x + Math.sin(k * 12.9 + i) * 0.13;
          fallPos[q++] = st.y - (st.y - st.toY) * f * f;
          fallPos[q++] = st.z + Math.cos(k * 7.3 + i) * 0.13;
        }
      }
      fallGeo.attributes.position.needsUpdate = true;
      for (i = 0; i < dust.length; i++) {
        var d = dust[i], ph = (t * 0.16 + d.ph) % 1, sc = 2 + ph * 4.4;
        d.sp.position.set(d.src.x + ph * 2.6, d.src.y + 0.3 + ph * 2.4, d.src.z + 0.5);
        d.sp.scale.set(sc, sc, 1);
        d.sp.material.opacity = Math.sin(Math.PI * ph) * 0.22;
      }
      excTop.rotation.y = Math.sin(t * 0.35) * 0.7;                              // รถขุดหมุนตัวช้า ๆ
    }
    animateFx(0.35);

    /* ---------- รถตัก ---------- */
    function makeLoader() {
      var g = new T.Group();
      g.add(box(1.9, 0.9, 1.3, M.loader, 0, 0.95, 0));
      g.add(box(0.9, 0.9, 1.1, M.dark, -0.35, 1.8, 0));
      var arm = new T.Group();
      arm.position.set(0.9, 1.0, 0);
      arm.add(box(1.5, 0.2, 0.9, M.dark, 0.75, 0, 0));
      arm.add(box(0.5, 0.75, 1.5, M.loader, 1.6, 0, 0));
      g.add(arm);
      var wg = geo(new T.CylinderGeometry(0.45, 0.45, 0.3, 10));
      [[0.65, 0.72], [0.65, -0.72], [-0.65, 0.72], [-0.65, -0.72]].forEach(function (p) {
        var w = mesh(wg, M.dark, p[0], 0.45, p[1]);
        w.rotation.x = Math.PI / 2;
        g.add(w);
      });
      g.userData.arm = arm;
      world.add(g);
      return g;
    }
    var loaders = [makeLoader(), makeLoader(), makeLoader()];

    /* ---------- รถบรรทุก ---------- */
    var G = {
      chassis: geo(new T.BoxGeometry(3.3, 0.28, 1.1)), cab: geo(new T.BoxGeometry(0.95, 1.15, 1.3)),
      glass: geo(new T.BoxGeometry(0.06, 0.45, 1.1)), bed: geo(new T.BoxGeometry(2.2, 1.05, 1.36)),
      load: geo(new T.DodecahedronGeometry(0.78, 0)), wheel: geo(new T.CylinderGeometry(0.34, 0.34, 0.24, 10)),
      ring: geo(new T.RingGeometry(2.25, 2.6, 28))
    };
    function makeTruck() {
      var g = new T.Group();
      var parts = [];
      function add(geom, m, x, y, z) { var me = mesh(geom, m, x, y, z); me.userData.mat = m; parts.push(me); g.add(me); return me; }
      add(G.chassis, M.dark, 0, 0.55, 0);
      add(G.cab, M.white, 1.15, 1.2, 0);
      add(G.glass, M.win, 1.64, 1.42, 0);
      var bed = add(G.bed, M.bedReady, -0.5, 1.2, 0);
      var load = add(G.load, M.stone, -0.5, 1.8, 0);
      load.scale.set(1.25, 0.6, 0.78);
      load.visible = false;
      [[1.1, 0.6], [1.1, -0.6], [-0.3, 0.6], [-0.3, -0.6], [-1.15, 0.6], [-1.15, -0.6]].forEach(function (p) {
        add(G.wheel, M.dark, p[0], 0.34, p[1]).rotation.x = Math.PI / 2;
      });
      var ring = new T.Mesh(G.ring, M.ring);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.09;
      ring.visible = false;
      g.add(ring);
      g.userData = { parts: parts, bed: bed, load: load, ring: ring };
      g.scale.setScalar(1.15);
      world.add(g);
      return g;
    }
    function styleTruck(tr) {
      var st = STYLE[tr.trip.stage] || 'ready', ud = tr.obj.userData;
      ud.parts.forEach(function (p) { p.material = st === 'ghost' ? M.ghost : p.userData.mat; p.castShadow = st !== 'ghost'; });
      if (st !== 'ghost') ud.bed.material = st === 'done' ? M.bedDone : (st === 'quarry' ? M.bedQuarry : M.bedReady);
      ud.load.visible = st === 'done';
      tr.tag.className = 'q3-tag s-' + st + (tr.trip.is_late ? ' late' : '') + (tr.key === selected ? ' sel' : '');
    }

    /* ---------- ตำแหน่งตามขั้น ---------- */
    function lotPos(i, side) {
      var col = i % 8, row = Math.floor(i / 8) % 2;
      return { x: side * (26 - col * 2.6), z: row ? 16.4 : 12.9 };
    }
    function pileOf(trip) { return pileById[String(trip.product_id || '')] || piles[Math.floor(piles.length / 2)]; }
    function chainFor(tr) {
      var p = pileOf(tr.trip);
      var lot = lotPos(tr.waitIdx || 0, -1), done = lotPos(tr.doneIdx || 0, 1);
      return [
        lot, { x: lot.x, z: ROAD_Z }, { x: -24 - (tr.queueIdx || 0) * 4, z: ROAD_Z }, { x: -14.5, z: ROAD_Z },
        { x: -9, z: ROAD_Z }, { x: -9, z: LANE_Z }, { x: p.x + (tr.pileIdx || 0) * 2, z: LANE_Z },
        { x: 9, z: LANE_Z }, { x: 9, z: ROAD_Z }, { x: 14.5, z: ROAD_Z }, { x: done.x, z: ROAD_Z }, done
      ];
    }
    function restAngle(stage) {
      if (stage === 'LOADING') return -Math.PI / 2;              // ท้ายรถหันเข้ากองหิน
      if (stage === 'EN_ROUTE' || stage === 'ARRIVED') return 0;   // หันตามถนน
      return Math.PI / 2;                                         // ในลาน หันหน้าเข้าถนน
    }
    function targetOf(tr) {
      var c = chainFor(tr), a = ANCHOR[tr.trip.stage];
      var t = c[a === undefined ? 0 : a];
      if (tr.trip.stage === 'ARRIVED' && tr.queueIdx) t = { x: -14.5 - tr.queueIdx * 4.2, z: ROAD_Z };
      // กำลังมา + คนขับแชร์ตำแหน่ง: ยิ่งใกล้โรงโม่ ยิ่งใกล้ประตู (0–25 กม. → ช่วงถนนหน้าประตู)
      var km = tr.trip.stage === 'EN_ROUTE' && tr.trip.loc ? Number(tr.trip.loc.distance_km) : NaN;
      if (isFinite(km) && tr.trip.loc.distance_km !== '') t = { x: -24 - Math.min(Math.max(km, 0), 25) / 25 * 20 - (tr.queueIdx || 0) * 0.01, z: ROAD_Z };
      return t;
    }

    var trucks = {}, order = [], selected = '', firstFill = true;
    var signs = {};
    function sign(key, x, y, z, text) {
      var el = document.createElement('div');
      el.className = 'q3-zone';
      el.appendChild(document.createTextNode(text));
      var b = document.createElement('b'), sm = document.createElement('small');
      el.appendChild(b);
      el.appendChild(sm);
      overlay.appendChild(el);
      signs[key] = { el: el, b: b, sm: sm, pos: new T.Vector3(x, y, z) };
    }
    sign('wait', -16.8, 0, 20.6, 'รอรถเข้า');
    sign('route', -29, 3, ROAD_Z - 3.2, 'กำลังมา');
    sign('in', 0, 0, 5, 'ในโรงโม่');
    sign('done', 16.8, 0, 20.6, 'รับแล้ว');
    var pileTags = piles.map(function (p) {
      var el = document.createElement('div');
      el.className = 'q3-pile';
      el.textContent = p.name.length > 14 ? p.name.substring(0, 13) + '…' : p.name;
      overlay.appendChild(el);
      return { el: el, pos: new T.Vector3(p.x, p.top + 3.1, PILE_Z - 0.7) };
    });

    function keyOf(t) { return String(t.order_id) + '/' + String(t.trip_no); }

    function update(list, o) {
      o = o || {};
      var animate = o.animate !== false && !firstFill && !reduced;
      var seen = {}, counts = { wait: 0, hold: 0, route: 0, in: 0, done: 0 };
      var zone = { wait: [], route: [], arrived: [], done: [] }, pileUse = {};
      var shown = (list || []).filter(function (t) { return t && t.stage !== 'CANCELLED' && ANCHOR[t.stage] !== undefined; });
      shown.forEach(function (t) {
        if (t.stage === 'DONE') counts.done++;
        else if (t.stage === 'ARRIVED' || t.stage === 'LOADING') counts.in++;
        else if (t.stage === 'EN_ROUTE') counts.route++;
        else if (t.stage === 'READY') counts.wait++;
        else counts.hold++;
      });
      // เรียงให้ตำแหน่งในลานคงที่: พร้อมรับก่อนที่ยังไม่ปล่อยคิว แล้วตามช่วงเวลานัด
      shown.sort(function (a, b) {
        var ga = STYLE[a.stage] === 'ghost' ? 1 : 0, gb = STYLE[b.stage] === 'ghost' ? 1 : 0;
        return ga - gb || String(a.slot).localeCompare(String(b.slot)) || String(a.released_at).localeCompare(String(b.released_at)) || keyOf(a).localeCompare(keyOf(b));
      });
      order = [];
      shown.slice(0, MAX_TRUCKS).forEach(function (t) {
        var key = keyOf(t), tr = trucks[key];
        var z = t.stage === 'DONE' ? zone.done : (t.stage === 'EN_ROUTE' ? zone.route : (t.stage === 'ARRIVED' ? zone.arrived : (t.stage === 'LOADING' ? null : zone.wait)));
        if (z && (z === zone.wait || z === zone.done) && z.length >= LOT_MAX) return;   // ลานเต็ม: ตัวเลขบนป้ายยังนับครบ
        if (z === zone.route && z.length >= 3) return;
        if (z === zone.arrived && z.length >= 3) return;
        var isNew = !tr;
        if (isNew) {
          var tag = document.createElement('div');
          var dot = document.createElement('i');
          tag.appendChild(dot);
          tag.appendChild(document.createTextNode(''));
          overlay.appendChild(tag);
          tr = trucks[key] = { key: key, obj: makeTruck(), tag: tag, path: [], angle: Math.PI / 2, trip: t };
        }
        var prevStage = tr.trip.stage;
        tr.trip = t;
        tr.tag.lastChild.nodeValue = String(t.plate || '—') + (t.loc && t.loc.distance_km !== '' && t.loc.distance_km !== undefined ? ' · ' + t.loc.distance_km + ' กม.' : '');
        tr.waitIdx = tr.doneIdx = tr.queueIdx = tr.pileIdx = 0;
        if (z === zone.wait) tr.waitIdx = z.length;
        else if (z === zone.done) tr.doneIdx = z.length;
        else if (z) tr.queueIdx = z.length;
        else { var pk = pileOf(t).x; tr.pileIdx = pileUse[pk] || 0; pileUse[pk] = tr.pileIdx + 1; if (tr.pileIdx) tr.pileIdx = tr.pileIdx % 2 ? Math.ceil(tr.pileIdx / 2) : -tr.pileIdx / 2; }
        if (z) z.push(tr);
        var tgt = targetOf(tr), a0 = ANCHOR[prevStage], a1 = ANCHOR[t.stage];
        if (isNew || !animate || a1 < a0) {
          tr.obj.position.set(tgt.x, 0, tgt.z);
          tr.path = [];
          tr.angle = restAngle(t.stage);
          tr.obj.rotation.y = tr.angle;
        } else if (a1 > a0) {
          var c = chainFor(tr);
          tr.path = c.slice(a0 + 1, a1).concat([tgt]);
        } else if (Math.abs(tr.obj.position.x - tgt.x) > 0.05 || Math.abs(tr.obj.position.z - tgt.z) > 0.05) {
          if (!tr.path.length) tr.path = [tgt]; else tr.path[tr.path.length - 1] = tgt;
        }
        styleTruck(tr);
        seen[key] = true;
        order.push(tr);
      });
      Object.keys(trucks).forEach(function (k) {
        if (seen[k]) return;
        world.remove(trucks[k].obj);
        trucks[k].tag.remove();
        delete trucks[k];
      });
      if (selected && !trucks[selected]) { selected = ''; if (opts.onPick) opts.onPick(null); }
      signs.wait.b.textContent = String(counts.wait);
      signs.wait.sm.textContent = counts.hold ? 'ยังไม่ปล่อยคิว ' + counts.hold : '';
      signs.route.b.textContent = String(counts.route);
      signs.route.el.style.visibility = counts.route ? '' : 'hidden';
      signs.in.b.textContent = String(counts.in);
      signs.done.b.textContent = String(counts.done);
      // รถตัก: ประจำกองที่มีรถกำลังตัก
      var loadingTr = order.filter(function (tr) { return tr.trip.stage === 'LOADING'; });
      loaders.forEach(function (ld, i) {
        var tr = loadingTr[i];
        if (tr) {
          var p = pileOf(tr.trip);
          ld.visible = true;
          ld.position.set(p.x + tr.pileIdx * 2 - 2.6, 0, -2.2);
          ld.rotation.y = -0.55;
          ld.userData.busy = true;
        } else if (i === 0) {
          ld.visible = true;
          ld.position.set(piles[0].x - 4.6, 0, -2.4);
          ld.rotation.y = 0.5;
          ld.userData.busy = false;
        } else ld.visible = false;
      });
      firstFill = false;
      dirty = true;
    }

    function select(key) {
      selected = key && trucks[key] ? key : '';
      Object.keys(trucks).forEach(function (k) { trucks[k].obj.userData.ring.visible = k === selected; styleTruck(trucks[k]); });
      dirty = true;
    }

    /* ---------- กล้อง ---------- */
    var PRESETS = {
      all: { tx: 0, tz: 0.5, k: 1, el: 0.68 },
      wait: { tx: -18.5, tz: 13.5, k: 0.5, el: 0.74 },
      scale: { tx: -17, tz: 7, k: 0.4, el: 0.62 },
      piles: { tx: 0, tz: -7.5, k: 0.6, el: 0.5 },
      done: { tx: 15.5, tz: 13.5, k: 0.5, el: 0.74 },
      pit: { tx: 42, tz: 22, k: 0.62, el: 0.8 }
    };
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function jump(name) {
      var pr = PRESETS[name] || PRESETS.all;
      preset = PRESETS[name] ? name : 'all';
      goal.tx = pr.tx; goal.tz = pr.tz;
      goal.dist = Math.max(22, fitDist * pr.k);
      goal.el = top2d ? 1.5 : pr.el;
      if (preset === 'all') goal.az = 0;
      syncUi();
      dirty = true;
    }
    var MIN_DIST = 14;
    function zoom(f) {
      goal.dist = clamp(goal.dist * f, MIN_DIST, fitDist * 1.3);
      preset = '';
      syncUi();
      dirty = true;
    }
    /* เลื่อนภาพ (แพน): จุดศูนย์กลางไม่ออกนอกบริเวณโรงโม่ + บ่อเหมือง */
    function setTarget(x, z, now) {
      goal.tx = clamp(x, -50, 60); goal.tz = clamp(z, -35, 40);
      if (now) { cam.tx = goal.tx; cam.tz = goal.tz; }
      if (preset) { preset = ''; syncUi(); }
      dirty = true;
    }
    /* จุดบนพื้นใต้ตัวชี้ (null = ชี้ฟ้า) — ใช้ตำแหน่งกล้องปัจจุบัน */
    var groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0), groundHit = new T.Vector3();
    function groundAt(clientX, clientY) {
      placeCamera();
      camera.updateMatrixWorld();
      var r = canvas.getBoundingClientRect();
      ndc.set((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      var p = ray.ray.intersectPlane(groundPlane, groundHit);
      return p && Math.abs(p.x) < 400 && Math.abs(p.z) < 400 ? { x: p.x, z: p.z } : null;
    }
    /* ซูมเข้าหาจุดที่เมาส์ชี้ (จุดนั้นอยู่ที่เดิมบนจอ) */
    function zoomAt(f, clientX, clientY) {
      var p = groundAt(clientX, clientY), d0 = goal.dist;
      zoom(f);
      if (p) setTarget(p.x + (goal.tx - p.x) * goal.dist / d0, p.z + (goal.tz - p.z) * goal.dist / d0);
    }
    function fit() {
      W = container.clientWidth || W; H = container.clientHeight || H;
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      var t = Math.tan(camera.fov * Math.PI / 360);
      compact = W < 560;
      fitDist = Math.min(140, Math.max(22 / t, (compact ? 32.5 : 49) / (t * camera.aspect))) * 1.03;   // จอแคบ: ขยับเข้าใกล้ ตัดขอบพื้นว่างซ้ายขวา
      PRESETS.all.tx = compact ? 0 : 4;                                        // จอกว้าง: เห็นถึงบ่อเหมืองด้านขวา และหลบแถวปุ่มด้านซ้าย                                    // จอกว้าง: เลื่อนภาพไปทางขวา หลบแถวปุ่มด้านซ้าย
      PRESETS.all.tz = compact && !full ? 5 : 2.5;                          // จอแคบ: ยกภาพขึ้น เว้นที่ให้แถวปุ่มด้านล่าง
      if (preset === 'all') { goal.tx = PRESETS.all.tx; goal.tz = PRESETS.all.tz; }
      camera.updateProjectionMatrix();
      overlay.classList.toggle('q3-compact', compact);
      ui.classList.toggle('q3-compact', compact);
      if (preset) goal.dist = Math.max(22, fitDist * PRESETS[preset].k);
      if (!camReady) { cam.dist = goal.dist; camReady = true; }
      dirty = true;
    }
    function placeCamera() {
      var ce = Math.cos(cam.el);
      lookAt.set(cam.tx, 0, cam.tz);
      camera.position.set(cam.tx + cam.dist * Math.sin(cam.az) * ce, cam.dist * Math.sin(cam.el), cam.tz + cam.dist * Math.cos(cam.az) * ce);
      camera.lookAt(lookAt);
      scene.fog.near = cam.dist * 1.3;
      scene.fog.far = cam.dist * 3.2 + 90;
    }

    /* ---------- ปุ่มควบคุมบนภาพ ---------- */
    var SVG = {
      all: '<rect x="3.500" y="3.500" width="17" height="17" rx="3"/><circle cx="12" cy="12" r="2.6"/>',
      wait: '<path d="M1 7h13v9H1zM14 10h4l3 3v3h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="17.500" cy="18" r="2"/>',
      scale: '<path d="M12 4v16M5 20h14M6 8h12M6 8l-3 6a3 3 0 0 0 6 0zM18 8l-3 6a3 3 0 0 0 6 0z"/>',
      piles: '<path d="M2 20l6.500-11 4 6.500 3-4.500 6.500 9z"/>',
      done: '<path d="M4 12.500l5 5L20 6.500"/>',
      pit: '<path d="M3 6h18M5 6l2 5h10l2-5M8 11l1.500 5h5l1.500-5M10 16l.500 3h3l.500-3"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      minus: '<path d="M5 12h14"/>',
      north: '<path d="M12 3l5.500 16-5.500-3.500L6.500 19z"/>',
      full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'
    };
    function svg(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + SVG[name] + '</svg>'; }
    var MOD = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '') ? '⌘' : 'Ctrl';
    var ui = document.createElement('div');
    ui.className = 'q3-ui q3-overlay';
    ui.innerHTML =
      '<div class="q3-jump" style="pointer-events:auto">' + [['all', 'ทั้งหมด'], ['wait', 'ลานรอ'], ['scale', 'ชั่งเข้า'], ['piles', 'โรงโม่'], ['done', 'รถออกแล้ว'], ['pit', 'บ่อเหมือง']].map(function (j) {
        return '<button type="button" data-j="' + j[0] + '">' + svg(j[0]) + j[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="q3-tools" style="pointer-events:auto">' +
      '<button type="button" data-t="in" aria-label="ซูมเข้า" title="ซูมเข้า">' + svg('plus') + '</button>' +
      '<button type="button" data-t="out" aria-label="ซูมออก" title="ซูมออก">' + svg('minus') + '</button>' +
      '<button type="button" data-t="2d" aria-label="สลับมุมมองจากด้านบน" title="มุมมองจากด้านบน">2D</button>' +
      '<button type="button" data-t="north" aria-label="หมุนกลับมุมเดิม" title="หมุนกลับมุมเดิม">' + svg('north') + '</button>' +
      (opts.onFull ? '<button type="button" data-t="full" aria-label="เต็มจอ" title="เต็มจอ">' + svg('full') + '</button>' : '') + '</div>' +
      '<div class="q3-legend">' +
      '<div><i style="background:#E0A526"></i>รอรถเข้า</div><div><i style="background:#1D4F9E"></i>ในโรงโม่</div>' +
      '<div><i style="background:#2E9E5B"></i>รับแล้ว</div><div><i style="background:rgba(148,163,184,.55);border:1px dashed #E2E8F0"></i>ยังไม่ปล่อยคิว</div></div>' +
      '<div class="q3-scale"><span></span><i></i></div>' +
      '<div class="q3-help"><b>ลาก</b> เลื่อนภาพ · <b>คลิกขวาลาก</b> หมุน · <b>' + MOD + ' + ล้อเมาส์</b> ซูม · <b>ดับเบิลคลิก</b> ขยาย</div>' +
      '<div class="q3-hint" aria-hidden="true">กด ' + MOD + ' ค้างไว้ แล้วเลื่อนล้อเมาส์เพื่อซูม</div>';
    container.appendChild(ui);
    var hintEl = ui.querySelector('.q3-hint'), hintTimer = 0;
    function flashHint() {
      hintEl.classList.add('on');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(function () { hintEl.classList.remove('on'); }, 1400);
    }
    var scaleEl = ui.querySelector('.q3-scale'), scaleTxt = scaleEl.querySelector('span'), scaleBar = scaleEl.querySelector('i'), scaleKey = '';
    function syncUi() {
      Array.prototype.forEach.call(ui.querySelectorAll('[data-j]'), function (b) { b.classList.toggle('on', b.getAttribute('data-j') === preset); });
      ui.querySelector('[data-t="2d"]').textContent = top2d ? '3D' : '2D';
    }
    ui.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      var j = b.getAttribute('data-j'), t = b.getAttribute('data-t');
      if (j) return jump(j);
      if (t === 'in') return zoom(0.78);
      if (t === 'out') return zoom(1.28);
      if (t === 'north') { goal.az = 0; if (!top2d) goal.el = (PRESETS[preset] || PRESETS.all).el; dirty = true; return; }
      if (t === '2d') {
        top2d = !top2d;
        goal.el = top2d ? 1.5 : (PRESETS[preset] || PRESETS.all).el;
        if (top2d) goal.az = 0;
        syncUi();
        dirty = true;
        return;
      }
      if (t === 'full' && opts.onFull) opts.onFull();
    });
    function setFull(on) {
      full = !!on;
      canvas.style.touchAction = full ? 'none' : 'pan-y';
      ui.classList.toggle('q3-full', full);
      fit();
    }

    var compact = false, dirty = true, v3 = new T.Vector3();
    function place(el, pos, yOff) {
      v3.copy(pos);
      if (yOff) v3.y += yOff;
      v3.project(camera);
      if (v3.z > 1) { el.style.display = 'none'; return; }
      el.style.display = '';
      el.style.left = ((v3.x + 1) / 2 * W).toFixed(1) + 'px';
      el.style.top = ((1 - v3.y) / 2 * H).toFixed(1) + 'px';
    }

    /* ---------- วนเฟรม ---------- */
    var raf = 0, last = 0, clock = 0, running = true, hoverKey = '';
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (!running || document.hidden) { last = now; return; }
      var dt = Math.min(0.08, (now - last) / 1000 || 0);
      if (now - last < 30) return;                                  // ~30 เฟรม/วินาที พอสำหรับภาพนี้
      last = now;
      clock += dt;
      var moving = false;
      order.forEach(function (tr) {
        if (!tr.path.length) {
          var ra = restAngle(tr.trip.stage);
          if (Math.abs(tr.angle - ra) > 0.01) { tr.angle += (ra - tr.angle) * Math.min(1, dt * 6); tr.obj.rotation.y = tr.angle; moving = true; }
          return;
        }
        moving = true;
        var p = tr.obj.position, t = tr.path[0];
        var ddx = t.x - p.x, ddz = t.z - p.z, d = Math.sqrt(ddx * ddx + ddz * ddz), step = 11 * dt;
        if (d <= step) { p.x = t.x; p.z = t.z; tr.path.shift(); }
        else {
          p.x += ddx / d * step; p.z += ddz / d * step;
          var want = Math.atan2(-ddz, ddx), diff = want - tr.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          tr.angle += diff * Math.min(1, dt * 9);
          tr.obj.rotation.y = tr.angle;
        }
      });
      var busy = false;
      loaders.forEach(function (ld, i) {
        if (!ld.visible || !ld.userData.busy) { ld.userData.arm.rotation.z = 0.05; return; }
        busy = true;
        if (!reduced) ld.userData.arm.rotation.z = 0.25 + Math.sin(clock * 1.7 + i) * 0.45;
      });
      var fx = !reduced && streams.length > 0;
      if (fx) animateFx(clock);
      var camMove = false, ease = reduced ? 1 : Math.min(1, dt * 7);
      ['az', 'el', 'dist', 'tx', 'tz'].forEach(function (f) {
        var df = goal[f] - cam[f];
        if (Math.abs(df) > 0.003) { cam[f] += df * ease; camMove = true; } else cam[f] = goal[f];
      });
      if (!(dirty || moving || camMove || fx || (busy && !reduced))) return;
      dirty = false;
      placeCamera();
      renderer.render(scene, camera);
      // มาตราส่วน (1 หน่วยในภาพ ≈ 2.5 เมตร — เทียบจากความยาวรถบรรทุก)
      v3.set(cam.tx, 0, cam.tz).project(camera);
      var sx0 = v3.x;
      v3.set(cam.tx + Math.cos(cam.az), 0, cam.tz - Math.sin(cam.az)).project(camera);
      var ppu = Math.abs(v3.x - sx0) * W / 2, meters = 5;
      [5, 10, 20, 50, 100, 200].some(function (m) { meters = m; return m / 2.5 * ppu >= 44; });
      var sk = meters + ':' + Math.round(meters / 2.5 * ppu);
      if (sk !== scaleKey) { scaleKey = sk; scaleTxt.textContent = meters + ' ม.'; scaleBar.style.width = Math.round(meters / 2.5 * ppu) + 'px'; }
      var many = order.length > 14, placed = [], zoomed = cam.dist < fitDist * 0.8;
      order.forEach(function (tr) {
        var st = tr.trip.stage;
        var active = st === 'EN_ROUTE' || st === 'ARRIVED' || st === 'LOADING';
        var show = active || tr.key === selected || tr.key === hoverKey || zoomed || (!compact && !many);
        if (!show) { tr.tag.style.display = 'none'; return; }
        v3.copy(tr.obj.position);
        v3.y += 2.6;
        v3.project(camera);
        var x = (v3.x + 1) / 2 * W, y = (1 - v3.y) / 2 * H;
        if (v3.z > 1 || x < -30 || x > W + 30 || y < 4 || y > H + 16) { tr.tag.style.display = 'none'; return; }
        // ป้ายทะเบียนที่ชนกัน → ยกป้ายหลังขึ้นไปซ้อนด้านบน
        for (var pi = 0; pi < placed.length; pi++) {
          if (Math.abs(x - placed[pi].x) < 86 && Math.abs(y - placed[pi].y) < 18) { y = placed[pi].y - 20; pi = -1; }
        }
        placed.push({ x: x, y: y });
        tr.tag.style.display = '';
        tr.tag.style.left = x.toFixed(1) + 'px';
        tr.tag.style.top = y.toFixed(1) + 'px';
      });
      Object.keys(signs).forEach(function (k) { place(signs[k].el, signs[k].pos); });
      pileTags.forEach(function (p) { if (compact && !zoomed) p.el.style.display = 'none'; else place(p.el, p.pos); });
    }

    /* ---------- เมาส์ / นิ้ว: ลากหมุน แตะเลือกรถ ---------- */
    var drag = { on: false, x: 0, y: 0, az: 0, el: 0, moved: 0, id: null, pinch: 0, dist0: 0, mode: 'pan', button: 0, anchor: null, ang0: 0 };
    var ptrs = {};
    function ptrCount() { return Object.keys(ptrs).length; }
    function pinchDist() {
      var k = Object.keys(ptrs);
      if (k.length < 2) return 0;
      var a = ptrs[k[0]], b = ptrs[k[1]];
      return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
    }
    var ray = new T.Raycaster(), ndc = new T.Vector2();
    function pickAt(ev) {
      var r = canvas.getBoundingClientRect();
      ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      var objs = order.map(function (tr) { return tr.obj; });
      var hit = ray.intersectObjects(objs, true)[0];
      if (!hit) return '';
      var o = hit.object;
      while (o && objs.indexOf(o) < 0) o = o.parent;
      var found = '';
      order.forEach(function (tr) { if (tr.obj === o) found = tr.key; });
      return found;
    }
    /*
     * เมาส์: ลากซ้าย (หรือกด Ctrl/⌘ ค้างแล้วลาก) = เลื่อนภาพ · ลากขวา หรือ Shift + ลาก = หมุน/ก้มเงย
     *        Ctrl/⌘ + ล้อเมาส์ = ซูมเข้าหาจุดที่ชี้ (โหมดเต็มจอใช้ล้อได้เลย) · ดับเบิลคลิก = ขยายตรงนั้น
     * นิ้ว:  โหมดปกติ ลากซ้ายขวา = หมุน (ลากขึ้นลง = เลื่อนหน้าเว็บ) · เต็มจอ ลากนิ้วเดียว = เลื่อนภาพ
     *        สองนิ้ว = บีบซูม + บิดหมุน + เลื่อนภาพ
     */
    function midPt() {
      var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ang: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    function onDown(ev) {
      if (ev.pointerType === 'mouse' && ev.button !== 0 && ev.button !== 2) return;
      ptrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      if (ptrCount() === 2) {
        var m = midPt();
        drag.on = false;
        drag.pinch = pinchDist(); drag.dist0 = goal.dist; drag.moved = 99;
        drag.ang0 = m.ang; drag.az = cam.az; drag.anchor = groundAt(m.x, m.y);
        return;
      }
      if (ptrCount() > 2) return;
      var mouse = ev.pointerType === 'mouse';
      drag.mode = mouse ? (ev.button === 2 || ev.shiftKey ? 'rotate' : 'pan') : (full ? 'pan' : 'rotate');
      drag.on = true; drag.x = ev.clientX; drag.y = ev.clientY; drag.az = cam.az; drag.el = cam.el; drag.moved = 0; drag.id = ev.pointerId;
      drag.button = mouse ? ev.button : 0;
      drag.anchor = drag.mode === 'pan' ? groundAt(ev.clientX, ev.clientY) : null;
      canvas.style.cursor = drag.mode === 'pan' ? 'grabbing' : 'ew-resize';
    }
    function onMove(ev) {
      if (ptrs[ev.pointerId]) { ptrs[ev.pointerId].x = ev.clientX; ptrs[ev.pointerId].y = ev.clientY; }
      if (ptrCount() >= 2 && drag.pinch) {
        var pd = pinchDist(), m = midPt();
        if (pd > 0) goal.dist = cam.dist = clamp(drag.dist0 * drag.pinch / pd, MIN_DIST, fitDist * 1.3);
        {
          var da = m.ang - drag.ang0;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          goal.az = cam.az = clamp(drag.az - da, -1.5, 1.5);
        }
        if (drag.anchor) {
          var c = groundAt(m.x, m.y);
          if (c) setTarget(cam.tx + drag.anchor.x - c.x, cam.tz + drag.anchor.z - c.z, true);
        }
        if (preset) { preset = ''; syncUi(); }
        dirty = true;
        return;
      }
      if (drag.on && ev.pointerId === drag.id) {
        var d = ev.clientX - drag.x, dy = ev.clientY - drag.y;
        drag.moved = Math.max(drag.moved, Math.abs(d), Math.abs(dy));
        if (drag.moved > 5) {
          try { canvas.setPointerCapture(drag.id); } catch (e) { /* ignore */ }
          if (drag.mode === 'pan') {
            // จุดบนพื้นที่กดไว้ ตามติดปลายเมาส์/นิ้วตลอดการลาก
            var cur = drag.anchor && groundAt(ev.clientX, ev.clientY);
            if (cur) setTarget(cam.tx + drag.anchor.x - cur.x, cam.tz + drag.anchor.z - cur.z, true);
          } else {
            goal.az = cam.az = clamp(drag.az - d * 0.006, -1.5, 1.5);
            // ลากขึ้นลง = ก้ม/เงยกล้อง (บนมือถือโหมดปกติ การลากขึ้นลงคือเลื่อนหน้าเว็บ จึงใช้ได้เฉพาะเมาส์หรือโหมดเต็มจอ)
            if (!top2d && (ev.pointerType === 'mouse' || full)) goal.el = cam.el = clamp(drag.el + dy * 0.005, 0.32, 1.5);
            if (preset) { preset = ''; syncUi(); }
          }
          dirty = true;
        }
        return;
      }
      if (ev.pointerType === 'mouse' && !ptrCount()) {
        var k = pickAt(ev);
        if (k !== hoverKey) { hoverKey = k; canvas.style.cursor = k ? 'pointer' : 'grab'; dirty = true; }
      }
    }
    function onUp(ev) {
      delete ptrs[ev.pointerId];
      if (ptrCount() < 2) drag.pinch = 0;
      if (!drag.on || ev.pointerId !== drag.id) return;
      drag.on = false;
      canvas.style.cursor = 'grab';
      if (drag.moved <= 5 && drag.button === 0) {
        var k = pickAt(ev);
        select(k);
        if (opts.onPick) opts.onPick(k ? trucks[k].trip : null);
      }
    }
    function onCancel(ev) { if (ev) delete ptrs[ev.pointerId]; drag.on = false; drag.pinch = 0; canvas.style.cursor = 'grab'; }
    function onWheel(ev) {                           // โหมดปกติ: ล้อเมาส์ = เลื่อนหน้าเว็บ ต้องกด Ctrl/⌘ ค้างจึงซูม (ทัชแพดบีบนิ้วส่ง ctrlKey มาเอง)
      if (!full && !ev.ctrlKey && !ev.metaKey) { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) flashHint(); return; }
      ev.preventDefault();
      var f = Math.exp(clamp(ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY, -120, 120) * 0.0022);   // ล้อเมาส์ ≈ ทีละ 25% ทัชแพดค่อย ๆ ซูม
      zoomAt(f, ev.clientX, ev.clientY);
    }
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });   // คลิกขวาใช้หมุนภาพ
    canvas.addEventListener('dblclick', function (ev) { ev.preventDefault(); zoomAt(ev.shiftKey ? 1.6 : 0.6, ev.clientX, ev.clientY); });
    canvas.addEventListener('keydown', function (ev) {
      var step = cam.dist * 0.08, sa = Math.sin(cam.az), ca = Math.cos(cam.az), mx = 0, mz = 0;
      if (ev.key === 'ArrowLeft') mx = -1; else if (ev.key === 'ArrowRight') mx = 1;
      else if (ev.key === 'ArrowUp') mz = -1; else if (ev.key === 'ArrowDown') mz = 1;
      else if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); return zoom(0.8); }
      else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); return zoom(1.25); }
      else return;
      ev.preventDefault();
      // ทิศทางตามมุมกล้อง: ขึ้น = เลื่อนไปทางที่กล้องมอง
      setTarget(goal.tx + (mx * ca + mz * sa) * step, goal.tz + (-mx * sa + mz * ca) * step);
    });
    canvas.addEventListener('pointerleave', function () { if (hoverKey) { hoverKey = ''; dirty = true; } });

    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { fit(); }); ro.observe(container); }
    else window.addEventListener('resize', fit);
    fit();
    syncUi();
    raf = requestAnimationFrame(frame);

    function destroy() {
      running = false;
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect(); else window.removeEventListener('resize', fit);
      disposables.forEach(function (d) { try { d.dispose(); } catch (e) { /* ignore */ } });
      try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) { /* ignore */ }
      canvas.remove();
      overlay.remove();
      ui.remove();
    }

    return { update: update, select: select, resize: fit, setFull: setFull, jump: jump, destroy: destroy };
  }

  window.WPQuarry3D = {
    create: function (container, opts) {
      return loadThree().then(function () { return build(container, opts || {}); });
    }
  };
})();
