/**
 * admin-overview.js — หน้า "ภาพรวม" ของแอดมิน: เห็นกระบวนการทั้งวัน / สัปดาห์ / เดือน ในจอเดียว
 *
 *   WPOverview.mount(rootEl, ctx) → { route(parts), refresh(), destroy() }
 *     ctx.api(action, payload)   เรียก API (admin.board)
 *     ctx.openOrder(orderId)     เปิดรายละเอียดออเดอร์
 *     ctx.products               [{ product_id, name }] สำหรับตัวกรองและกองหินในภาพ 3 มิติ
 *     ctx.setRoute(mode, date)   เปลี่ยน URL (#overview/<mode>/<date>) — ปุ่มย้อนกลับ/ไปข้างหน้าจึงใช้กับมุมมองนี้ได้
 *     ctx.isActive()             หน้านี้ยังแสดงอยู่หรือไม่ (ใช้หยุดรีเฟรชอัตโนมัติ)
 *
 *   1 รายการ = รถ 1 เที่ยว | ขั้นของกระบวนการ 4 ขั้น: รอยืนยัน/ชำระ → รอรถเข้า → ในโรงโม่ → รับแล้ว
 *   ข้อความจากฐานข้อมูลทุกจุดผ่าน WPUI.esc() ก่อนต่อเป็น HTML
 */
(function () {
  'use strict';
  var U = window.WPUI, esc = U.esc;
  var MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var DOW = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'];
  var REFRESH_MS = 30000;

  // สีสถานะ (ใช้คู่กับข้อความเสมอ ไม่ใช้สีอย่างเดียว)
  var FLOW = [
    { key: 'WAIT', label: 'รอยืนยัน / ชำระ', short: 'รอยืนยัน', stages: ['NEW', 'PAYMENT'], color: '#7C8AA0' },
    { key: 'READY', label: 'รอรถเข้า', short: 'รอรถเข้า', stages: ['READY', 'EN_ROUTE'], color: '#B8820B' },
    { key: 'IN', label: 'ในโรงโม่', short: 'ในโรงโม่', stages: ['ARRIVED', 'LOADING'], color: '#1D4F9E' },
    { key: 'DONE', label: 'รับแล้ว', short: 'รับแล้ว', stages: ['DONE'], color: '#15803D' }
  ];
  var FLOW_OF = {};
  FLOW.forEach(function (f, i) { f.i = i; f.stages.forEach(function (s) { FLOW_OF[s] = f; }); });
  var LIST_RANK = { IN: 0, READY: 1, WAIT: 2, DONE: 3 };   // ลำดับในรายการ: ที่กำลังเกิดขึ้นก่อน
  var STAGE_TXT = { NEW: 'รอยืนยัน', PAYMENT: 'รอชำระ', READY: 'รอรถเข้า', EN_ROUTE: 'กำลังมา', ARRIVED: 'ถึงโรงโม่', LOADING: 'กำลังตัก', DONE: 'รับแล้ว', CANCELLED: 'ยกเลิก' };

  function d2(n) { return (n < 10 ? '0' : '') + n; }
  function toDate(s) { var p = String(s).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function fmt(d) { return d.getUTCFullYear() + '-' + d2(d.getUTCMonth() + 1) + '-' + d2(d.getUTCDate()); }
  function addDays(s, n) { var d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); }
  function weekStart(s) { return addDays(s, -((toDate(s).getUTCDay() + 6) % 7)); }
  function monthStart(s) { return String(s).substring(0, 8) + '01'; }
  function monthEnd(s) { var d = toDate(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return fmt(d); }
  function addMonths(s, n) { var d = toDate(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + n); return fmt(d); }
  function validDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(toDate(s).getTime()); }
  function hhmm(s) { var m = String(s || '').match(/[ T](\d{2}:\d{2})/); return m ? m[1] : ''; }
  function tons(n) { return U.qty(Math.round(U.num(n) * 100) / 100); }
  /** ข้อความตำแหน่งรถที่คนขับแชร์ เช่น "ห่าง ~12 กม. · 3 นาทีที่แล้ว" */
  function locText(l) {
    if (!l) return '';
    return (l.distance_km !== '' && l.distance_km !== undefined ? 'ห่าง ~' + U.qty(l.distance_km) + ' กม.' : 'แชร์ตำแหน่งอยู่') + ' · ' + (l.age_min < 1 ? 'เมื่อสักครู่' : l.age_min + ' นาทีที่แล้ว');
  }
  function mapHref(l) { return 'https://www.google.com/maps?q=' + encodeURIComponent(l.lat + ',' + l.lng); }

  function injectCss() {
    if (document.getElementById('ov-css')) return;
    var s = document.createElement('style');
    s.id = 'ov-css';
    s.textContent =
      '.ov-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .6rem;margin-bottom:.9rem}' +
      '.ov-seg{display:inline-flex;background:#EEF1F5;border-radius:999px;padding:3px}' +
      'html .ov-seg button{border:0;background:transparent;border-radius:999px;padding:.38rem .95rem;font-family:Prompt,sans-serif;font-size:.9rem;color:#475569;cursor:pointer;min-height:36px;white-space:nowrap}' +
      'html .ov-seg button[aria-pressed="true"]{background:#fff;color:#0B234A;font-weight:600;box-shadow:0 1px 2px rgba(11,35,74,.14)}' +
      '.ov-seg button:focus-visible,.ov-flow button:focus-visible,.ov-row:focus-visible,.ov-day:focus-visible,.ov-cell:focus-visible{outline:3px solid rgba(234,179,56,.6);outline-offset:1px}' +
      '.ov-date{display:inline-flex;align-items:center;gap:2px}' +
      'html .ov-title{position:relative;border:0;background:transparent;font-family:Prompt,sans-serif;font-weight:600;font-size:1.12rem;color:#0B234A;padding:.25rem .5rem;border-radius:.6rem;cursor:pointer;white-space:nowrap}' +
      'html .ov-title:hover{background:#EEF3FA}' +
      '.ov-title input{position:absolute;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0}' +
      '.ov-live{display:inline-flex;align-items:center;gap:.4rem;font-size:.8rem;color:#475569;margin-left:auto;white-space:nowrap}' +
      '.ov-live i{width:8px;height:8px;border-radius:50%;background:#15803D;animation:ov-pulse 1.6s infinite}' +
      '.ov-live.off i{background:#94A3B8;animation:none}' +
      '@keyframes ov-pulse{0%{box-shadow:0 0 0 0 rgba(21,128,61,.45)}100%{box-shadow:0 0 0 8px rgba(21,128,61,0)}}' +
      /* แถบกระบวนการ 4 ขั้น */
      '.ov-flow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.5rem;margin-bottom:.6rem}' +
      'html .ov-flow button{position:relative;text-align:left;background:#fff;border:1px solid #E2E8F0;border-radius:1rem;padding:.7rem .85rem;cursor:pointer;min-width:0}' +
      'html .ov-flow button:hover{border-color:#94A3B8}' +
      'html .ov-flow button[aria-pressed="true"]{border-color:#0B234A;box-shadow:0 0 0 2px rgba(11,35,74,.1)}' +
      '.ov-flow .n{display:block;font-family:Prompt,sans-serif;font-weight:600;font-size:1.7rem;line-height:1.1;color:#0B234A;font-variant-numeric:tabular-nums}' +
      '.ov-flow .l{display:flex;align-items:center;gap:.35rem;font-size:.8rem;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.ov-flow .ls{display:none}.ov-flow .l i,.ov-dot{width:9px;height:9px;border-radius:50%;flex:none;display:inline-block}' +
      '.ov-flow button:not(:last-child)::after{content:"";position:absolute;right:-.42rem;top:50%;width:.5rem;height:.5rem;border-top:2px solid #CBD5E1;border-right:2px solid #CBD5E1;transform:translateY(-50%) rotate(45deg);z-index:1;pointer-events:none}' +
      '.ov-sum{font-size:.88rem;color:#475569;margin:0 0 .9rem;display:flex;flex-wrap:wrap;gap:.2rem 1rem}' +
      '.ov-sum b{color:#0B234A;font-family:Prompt,sans-serif;font-weight:600;font-variant-numeric:tabular-nums}' +
      '.ov-sum .bad{color:#B91C1C}' +
      '.ov-filters{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:1rem;align-items:center}' +
      '.ov-filters .wp-select,.ov-filters .wp-input{width:auto;min-height:38px;padding:.3rem .7rem;font-size:.9rem;border-radius:999px}' +
      '.ov-filters .wp-input{flex:1;min-width:150px;max-width:260px}' +
      /* ภาพ 3 มิติ */
      '.ov-scene-card{position:relative;background:#DCEBF5;border:1px solid #E2E8F0;border-radius:1.1rem;overflow:hidden;margin-bottom:1rem}' +
      '.ov-scene-card.full{position:fixed;inset:0;z-index:45;margin:0;border:0;border-radius:0}.ov-scene-card.full .ov-scene{height:100%}' +
      '.ov-scene{position:relative;height:clamp(240px,60vw,460px)}' +
      '.ov-scene-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#64748B;font-size:.9rem;text-align:center;padding:1rem}' +
      '.ov-pick{position:absolute;z-index:3;left:.6rem;right:.6rem;bottom:3.1rem;max-width:26rem;background:#fff;border:1px solid #E2E8F0;border-radius:.9rem;padding:.6rem .7rem;display:flex;align-items:center;gap:.6rem;box-shadow:0 6px 20px rgba(11,35,74,.12)}' +
      '.ov-pick .t{flex:1;min-width:0}.ov-pick .t b{font-family:Prompt,sans-serif;color:#0B234A}' +
      '.ov-pick .t div{font-size:.84rem;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      /* รายการรายวัน */
      '.ov-group{margin-bottom:1rem}' +
      '.ov-group-h{display:flex;align-items:baseline;gap:.6rem;font-family:Prompt,sans-serif;color:#0B234A;font-weight:600;margin:0 .2rem .4rem}' +
      '.ov-group-h small{font-family:Sarabun,sans-serif;font-weight:400;color:#64748B;font-size:.82rem}' +
      '.ov-rows{background:#fff;border:1px solid #E2E8F0;border-radius:1rem;overflow:hidden}' +
      'html .ov-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.1rem .7rem;align-items:center;width:100%;text-align:left;background:#fff;border:0;border-top:1px solid #EEF1F5;padding:.62rem .85rem;cursor:pointer}' +
      'html .ov-row:first-child{border-top:0}html .ov-row:hover{background:#F8FAFC}' +
      '.ov-row .a{font-family:Prompt,sans-serif;font-weight:600;color:#0B234A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.ov-row .b{grid-column:2;font-size:.86rem;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.ov-row .c{grid-row:1 / span 2;grid-column:3;text-align:right;font-size:.84rem;color:#475569;white-space:nowrap}' +
      '.ov-row .c b{display:block;color:#0B234A;font-weight:600}' +
      '.ov-row .ov-dot{grid-row:1 / span 2;width:11px;height:11px}' +
      '.ov-mini{display:inline-block;font-size:.72rem;font-weight:600;border-radius:999px;padding:0 .45rem;margin-left:.3rem;vertical-align:1px;background:#FEF2F2;color:#991B1B;font-family:Sarabun,sans-serif}' +
      '.ov-mini.g{background:#F1F5F9;color:#475569}.ov-mini.b{background:#EFF6FF;color:#1D4ED8}' +
      /* สัปดาห์ */
      '.ov-week{display:grid;gap:.5rem;margin-bottom:1rem}' +
      'html .ov-day{display:flex;align-items:center;gap:.8rem;text-align:left;background:#fff;border:1px solid #E2E8F0;border-radius:1rem;padding:.65rem .8rem;cursor:pointer;min-width:0}' +
      'html .ov-day:hover,html .ov-cell:hover{border-color:#94A3B8}' +
      '.ov-day.today,.ov-cell.today{border-color:#0B234A}' +
      '.ov-day-h{flex:none;width:2.6rem;text-align:center;color:#64748B;font-size:.78rem;line-height:1.2}' +
      '.ov-day-h b{display:block;font-family:Prompt,sans-serif;font-size:1.25rem;color:#0B234A;font-weight:600}' +
      '.ov-day.today .ov-day-h b{background:#0B234A;color:#fff;border-radius:999px;width:2.1rem;height:2.1rem;line-height:2.1rem;margin:0 auto}' +
      '.ov-day-m{flex:1;min-width:0}' +
      '.ov-day-n{font-family:Prompt,sans-serif;font-weight:600;color:#0B234A;font-variant-numeric:tabular-nums}' +
      '.ov-day-n small{font-family:Sarabun,sans-serif;font-weight:400;color:#64748B;font-size:.8rem}' +
      '.ov-day.empty .ov-day-n{color:#94A3B8;font-weight:400}' +
      '.ov-chips{display:none}' +
      '.ov-stack{display:flex;gap:2px;height:6px;margin-top:.4rem;border-radius:3px;overflow:hidden}' +
      '.ov-stack i{display:block;height:100%;border-radius:3px;min-width:4px}' +
      '@media (min-width:640px){.ov-pick{left:auto;bottom:.6rem;width:24rem}}' +
      '@media (min-width:900px){.ov-week{grid-template-columns:repeat(7,minmax(0,1fr))}' +
      'html .ov-day{flex-direction:column;align-items:stretch;gap:.5rem;min-height:210px;padding:.7rem}' +
      '.ov-day-h{width:auto;display:flex;align-items:center;justify-content:space-between;font-size:.85rem}' +
      '.ov-day.today .ov-day-h b{margin:0}' +
      '.ov-chips{display:block;margin-top:.55rem;font-size:.78rem;color:#475569}' +
      '.ov-chips div{display:flex;align-items:center;gap:.35rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:.08rem 0}' +
      '.ov-chips .ov-dot{width:7px;height:7px}}' +
      /* เดือน */
      '.ov-month{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin-bottom:1rem}' +
      '.ov-dow{text-align:center;font-size:.76rem;color:#64748B;padding:.15rem 0}' +
      'html .ov-cell{display:flex;flex-direction:column;text-align:left;background:#fff;border:1px solid #E2E8F0;border-radius:.7rem;padding:.3rem .35rem;min-height:62px;cursor:pointer;min-width:0}' +
      '.ov-cell.out{background:transparent;border-color:transparent;opacity:.45}' +
      '.ov-cell .d{font-size:.78rem;color:#64748B;line-height:1.2}' +
      '.ov-cell.today .d{color:#0B234A;font-weight:700}' +
      '.ov-cell .n{font-family:Prompt,sans-serif;font-weight:600;color:#0B234A;font-size:1rem;line-height:1.2;font-variant-numeric:tabular-nums;margin-top:auto}' +
      '.ov-cell .t{display:none;font-size:.74rem;color:#64748B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.ov-cell .ov-stack{height:4px;margin-top:.2rem}' +
      '@media (min-width:700px){.ov-month{gap:6px}html .ov-cell{min-height:96px;padding:.45rem .55rem}.ov-cell .n{font-size:1.25rem}.ov-cell .t{display:block}.ov-cell .ov-stack{height:6px}}' +
      '@media (max-width:639px){.ov-flow{gap:.35rem}html .ov-flow button{padding:.55rem .5rem;border-radius:.8rem}.ov-flow .n{font-size:1.35rem}.ov-flow .l{font-size:.7rem}.ov-flow .l i{display:none}.ov-flow .lf{display:none}.ov-flow .ls{display:inline}' +
      '.ov-flow button:not(:last-child)::after{display:none}.ov-title{font-size:1rem}.ov-live span{display:none}}' +
      '@media (prefers-reduced-motion:reduce){.ov-live i{animation:none}}';
    document.head.appendChild(s);
  }

  function mount(root, ctx) {
    injectCss();
    var S = { mode: 'day', date: U.today(), by: 'pickup', product: '', flow: '', pay: '', q: '', data: null, loadedKey: '', err: '' };
    var alive = true, seq = 0, timer = null, scene = null, sceneEl = null, sceneFail = '', pending3d = false, picked = null;

    root.innerHTML =
      '<div class="ov-bar">' +
      '<div class="ov-seg" role="group" aria-label="ช่วงเวลา">' + [['day', 'วัน'], ['week', 'สัปดาห์'], ['month', 'เดือน']].map(function (m) {
        return '<button type="button" data-mode="' + m[0] + '">' + m[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="ov-date"><button type="button" class="wp-navbtn" data-step="-1" aria-label="ก่อนหน้า">' + U.icon('back') + '</button>' +
      '<button type="button" class="ov-title" data-pick-date aria-label="เลือกวันที่"><span data-title></span><input type="date" tabindex="-1" aria-hidden="true"></button>' +
      '<button type="button" class="wp-navbtn" data-step="1" aria-label="ถัดไป">' + U.icon('chevron') + '</button></div>' +
      '<button type="button" class="wp-btn wp-btn-outline wp-btn-sm" data-today>วันนี้</button>' +
      '<span class="ov-live off" data-live><i></i><span data-live-t></span></span></div>' +
      '<div class="ov-flow" data-flow></div>' +
      '<div class="ov-sum" data-sum></div>' +
      '<div class="ov-filters">' +
      '<div class="ov-seg" role="group" aria-label="ดูตาม"><button type="button" data-by="pickup">วันรับหิน</button><button type="button" data-by="order">วันที่สั่ง</button></div>' +
      '<select class="wp-select" data-f="product" aria-label="ชนิดหิน"><option value="">หินทุกชนิด</option>' + (ctx.products || []).map(function (p) {
        return '<option value="' + esc(p.product_id) + '">' + esc(p.name) + '</option>';
      }).join('') + '</select>' +
      '<select class="wp-select" data-f="pay" aria-label="การชำระเงิน"><option value="">การเงินทั้งหมด</option><option value="UNPAID">ยังไม่จ่าย</option><option value="PAID">จ่ายแล้ว</option><option value="ACCOUNT">ตัดเงินฝาก</option></select>' +
      '<input class="wp-input" type="search" data-f="q" placeholder="ค้นหา ทะเบียน / ลูกค้า" aria-label="ค้นหา"></div>' +
      '<div data-body></div>';

    var $ = function (sel) { return root.querySelector(sel); };
    var body = $('[data-body]');

    /* ---------- ช่วงวันที่ ---------- */
    function range() {
      if (S.mode === 'week') { var ws = weekStart(S.date); return { from: ws, to: addDays(ws, 6), a: ws, b: addDays(ws, 6) }; }
      if (S.mode === 'month') {
        var ms = monthStart(S.date), me = monthEnd(S.date);
        var gs = weekStart(ms), ge = addDays(weekStart(me), 6);
        return { from: gs, to: ge, a: ms, b: me };          // from–to = ตารางปฏิทิน | a–b = เดือนที่นับสรุป
      }
      return { from: S.date, to: S.date, a: S.date, b: S.date };
    }
    function titleText() {
      var d = toDate(S.date);
      if (S.mode === 'month') return MONTHS[d.getUTCMonth()] + ' ' + (d.getUTCFullYear() + 543);
      if (S.mode === 'week') { var r = range(); return U.thaiDate(r.a).replace(/ \d+$/, '') + ' – ' + U.thaiDate(r.b); }
      return U.thaiDayName(S.date) + ' ' + U.thaiDate(S.date);
    }
    function dayOf(t) { return S.by === 'order' ? t.ordered_date : t.pickup_date; }

    /* ---------- ตัวกรอง ---------- */
    function passBase(t) {
      if (t.stage === 'CANCELLED') return false;
      if (S.product && String(t.product_id) !== S.product) return false;
      if (S.pay === 'ACCOUNT' && t.terms !== 'ACCOUNT') return false;
      if (S.pay === 'PAID' && t.payment_status !== 'PAID') return false;
      if (S.pay === 'UNPAID' && (t.payment_status === 'PAID' || t.terms === 'ACCOUNT')) return false;
      if (S.q) {
        var hay = (t.plate + ' ' + t.customer + ' ' + t.tracking_code + ' ' + t.driver_name).toLowerCase().replace(/[\s\-.]/g, '');
        if (hay.indexOf(S.q.toLowerCase().replace(/[\s\-.]/g, '')) < 0) return false;
      }
      return true;
    }
    function inDays(t, a, b) { var d = dayOf(t); return d >= a && d <= b; }
    function stats(list) {
      var s = { n: 0, orders: 0, qty: 0, net: 0, late: 0, unpaid: 0, flow: { WAIT: 0, READY: 0, IN: 0, DONE: 0 } }, seen = {}, due = {};
      list.forEach(function (t) {
        var f = FLOW_OF[t.stage];
        if (!f) return;
        s.n++; s.flow[f.key]++; s.qty += U.num(t.qty);
        if (t.net !== '' && t.net !== null && t.net !== undefined) s.net += U.num(t.net);
        if (t.is_late) s.late++;
        if (!seen[t.order_id]) { seen[t.order_id] = 1; s.orders++; }
        if (t.unpaid_due > 0 && !due[t.order_id]) { due[t.order_id] = 1; s.unpaid += U.num(t.unpaid_due); }
      });
      return s;
    }
    function stack(st) {
      if (!st.n) return '<div class="ov-stack"></div>';
      return '<div class="ov-stack" role="img" aria-label="' + esc(FLOW.map(function (f) { return f.label + ' ' + st.flow[f.key]; }).join(', ')) + '">' + FLOW.map(function (f) {
        return st.flow[f.key] ? '<i style="background:' + f.color + ';flex:' + st.flow[f.key] + ' 1 0" title="' + esc(f.label + ' ' + st.flow[f.key]) + '"></i>' : '';
      }).join('') + '</div>';
    }

    /* ---------- โหลดข้อมูล ---------- */
    function load(quiet) {
      var r = range(), key = r.from + '|' + r.to, my = ++seq;
      if (!quiet && S.loadedKey !== key) { S.data = null; render(); }
      return ctx.api('admin.board', { from: r.from, to: r.to }).then(function (d) {
        if (!alive || my !== seq) return;
        S.data = d; S.loadedKey = key; S.err = '';
        render();
      }, function (e) {
        if (!alive || my !== seq) return;
        if (quiet && S.data) return;
        S.err = (e && e.message) || 'โหลดข้อมูลไม่สำเร็จ';
        render();
      });
    }

    /* ---------- วาด ---------- */
    function syncBar() {
      U.qsa('[data-mode]', root).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === S.mode)); });
      U.qsa('[data-by]', root).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-by') === S.by)); });
      $('[data-title]').textContent = titleText();
      $('[data-pick-date] input').value = S.date;
      var r = range(), today = U.today(), live = today >= r.from && today <= r.to;
      var lv = $('[data-live]');
      lv.classList.toggle('off', !live);
      $('[data-live-t]').textContent = live ? 'Live' + (S.data && S.data.now ? ' · ' + hhmm(S.data.now) : '') : '';
      lv.style.visibility = live ? '' : 'hidden';
    }

    function render() {
      syncBar();
      var r = range();
      var all = S.data ? S.data.trips.filter(passBase) : [];
      var inRange = all.filter(function (t) { return inDays(t, r.a, r.b); });
      var st = stats(inRange);
      $('[data-flow]').innerHTML = FLOW.map(function (f) {
        return '<button type="button" data-flow-key="' + f.key + '" aria-pressed="' + (S.flow === f.key) + '"><span class="n">' + (S.data ? st.flow[f.key] : '–') + '</span>' +
          '<span class="l"><i style="background:' + f.color + '"></i><span class="lf">' + f.label + '</span><span class="ls">' + f.short + '</span></span></button>';
      }).join('');
      $('[data-sum]').innerHTML = S.data
        ? '<span><b>' + st.n + '</b> เที่ยว · <b>' + st.orders + '</b> ออเดอร์</span>' +
          '<span>สั่ง <b>' + tons(st.qty) + '</b> ตัน' + (st.net ? ' · ชั่งจริง <b>' + tons(st.net) + '</b> ตัน' : '') + '</span>' +
          (st.late ? '<span class="bad">เลยนัด <b class="bad">' + st.late + '</b> เที่ยว</span>' : '') +
          (st.unpaid > 0 ? '<span class="bad">ค้างชำระ <b class="bad">' + U.money(st.unpaid) + '</b> บาท</span>' : '')
        : '';
      if (S.err) {
        dropScene();
        body.innerHTML = '<div class="wp-card wp-card-pad text-center"><div class="mb-3">' + esc(S.err) + '</div><button type="button" class="wp-btn wp-btn-outline wp-btn-sm" data-retry>ลองใหม่</button></div>';
        return;
      }
      if (!S.data) {
        dropScene();
        body.innerHTML = '<div class="wp-skeleton" style="height:260px;margin-bottom:.8rem"></div><div class="wp-skeleton" style="height:64px;margin-bottom:.6rem"></div><div class="wp-skeleton" style="height:64px"></div>';
        return;
      }
      var shown = S.flow ? inRange.filter(function (t) { return FLOW_OF[t.stage] && FLOW_OF[t.stage].key === S.flow; }) : inRange;
      if (S.mode === 'day') renderDay(inRange, shown);
      else { dropScene(); if (S.mode === 'week') renderWeek(all, shown, r); else renderMonth(all, shown, r); }
    }

    function rowHtml(t) {
      var f = FLOW_OF[t.stage] || FLOW[0];
      var right, sub;
      if (S.by === 'order') { right = 'สั่ง ' + hhmm(t.ordered_at); sub = 'นัด ' + U.thaiDate(t.sched_date) + ' ' + (t.slot || ''); }
      else if (t.stage === 'DONE') { right = t.net !== '' ? tons(t.net) + ' ' + (t.unit || 'ตัน') : ''; sub = hhmm(t.released_at); }
      else if (t.stage === 'ARRIVED' || t.stage === 'LOADING') { right = ''; sub = 'เข้า ' + hhmm(t.arrived_at); }
      else if (t.loc) { right = ''; sub = locText(t.loc); }
      else { right = ''; sub = t.slot || ''; }
      return '<button type="button" class="ov-row" data-order="' + esc(t.order_id) + '" data-key="' + esc(t.order_id + '/' + t.trip_no) + '">' +
        '<span class="ov-dot" style="background:' + f.color + '"></span>' +
        '<span class="a">' + esc(t.plate || '—') + (t.trip_count > 1 ? '<span class="ov-mini g">' + t.trip_no + '/' + t.trip_count + '</span>' : '') +
        (t.loc ? '<span class="ov-mini b">📍 ' + (t.loc.distance_km !== '' ? esc(U.qty(t.loc.distance_km)) + ' กม.' : 'แชร์ตำแหน่ง') + '</span>' : '') +
        (t.is_late ? '<span class="ov-mini">เลยนัด</span>' : '') + (t.unpaid_due > 0 ? '<span class="ov-mini">ค้างชำระ</span>' : '') + '</span>' +
        '<span class="b">' + esc(t.items_text || '') + ' · ' + esc(t.customer) + '</span>' +
        '<span class="c"><b>' + esc(STAGE_TXT[t.stage] || '') + '</b>' + esc([right, sub].filter(String).join(' · ')) + '</span></button>';
    }

    function listHtml(list) {
      if (!list.length) return U.empty('🚚', S.by === 'order' ? 'ไม่มีคำสั่งซื้อ' : 'ไม่มีรถนัดรับ');
      var groups = {}, keys = [];
      list.forEach(function (t) {
        var k = S.by === 'order' ? 'สั่งวันนี้' : (t.slot || 'ไม่ระบุเวลา');
        if (!groups[k]) { groups[k] = []; keys.push(k); }
        groups[k].push(t);
      });
      if (S.by !== 'order') keys.sort();
      return keys.map(function (k) {
        var g = groups[k], st = stats(g);
        if (S.by === 'order') g.sort(function (a, b) { return String(b.ordered_at).localeCompare(String(a.ordered_at)); });
        else g.sort(function (a, b) { return (LIST_RANK[FLOW_OF[a.stage].key] - LIST_RANK[FLOW_OF[b.stage].key]) || String(a.plate).localeCompare(String(b.plate)); });
        return '<section class="ov-group"><div class="ov-group-h">' + esc(k) + (S.by === 'order' ? '' : ' น.') + '<small>' + st.n + ' เที่ยว · ' + tons(st.qty) + ' ตัน</small></div>' +
          '<div class="ov-rows">' + g.map(rowHtml).join('') + '</div></section>';
      }).join('');
    }

    function renderDay(inRange, shown) {
      var want3d = S.by === 'pickup' && !sceneFail;
      if (!body.querySelector('[data-list]')) {
        body.innerHTML = '<div class="ov-scene-card" data-scene-card hidden><div class="ov-scene" data-scene></div><div data-pick></div></div><div data-list></div>';
      }
      var card = body.querySelector('[data-scene-card]');
      card.hidden = !want3d;
      if (want3d) ensureScene(body.querySelector('[data-scene]'), inRange); else dropScene(true);
      body.querySelector('[data-list]').innerHTML = listHtml(shown);
    }

    function ensureScene(el, trips) {
      if (scene && sceneEl === el) { scene.update(trips); return; }
      if (pending3d) return;
      if (!window.WPQuarry3D) { sceneFail = 'x'; el.parentNode.hidden = true; return; }
      pending3d = true;
      sceneEl = el;
      el.innerHTML = '<div class="ov-scene-msg"><span class="wp-spinner"></span></div>';
      window.WPQuarry3D.create(el, {
        piles: (ctx.products || []).map(function (p) { return { id: p.product_id, name: p.name }; }),
        quarryName: ctx.quarryName || '',
        onPick: function (t) { picked = t; renderPick(); },
        onFull: function () { setFull(!isFull); }
      }).then(function (sc) {
        pending3d = false;
        var msg = el.querySelector('.ov-scene-msg');
        if (msg) msg.remove();
        if (!alive || S.mode !== 'day' || S.by !== 'pickup' || !document.body.contains(el)) { sc.destroy(); sceneEl = null; return; }
        scene = sc;
        render();
      }, function () {
        pending3d = false; sceneFail = 'x'; sceneEl = null;
        if (el.parentNode) el.parentNode.hidden = true;   // ไม่มี WebGL / โหลดไลบรารีไม่ได้ → ใช้รายการด้านล่างแทน
      });
    }
    // เต็มจอ: ขยายการ์ดภาพให้เต็มหน้าต่าง — ปุ่มย้อนกลับ (รวมปุ่ม Back ของมือถือ) และปุ่ม Esc = ออกจากเต็มจอ
    var isFull = false, fullNav = null;
    function setFull(on) {
      var card = body.querySelector('[data-scene-card]');
      on = !!on && !!card && !!scene;
      if (on === isFull) return;
      isFull = on;
      if (card) card.classList.toggle('full', on);
      document.documentElement.style.overflow = on ? 'hidden' : '';
      if (on && U.navOverlay) fullNav = U.navOverlay(function () { fullNav = null; setFull(false); });
      else if (!on && fullNav) { var n = fullNav; fullNav = null; U.navOverlayDrop(n); }
      if (scene) scene.setFull(on);
    }
    function onEsc(e) { if (e.key === 'Escape' && isFull && !document.querySelector('.wp-drawer, .wp-backdrop')) setFull(false); }
    document.addEventListener('keydown', onEsc);
    function dropScene(keepDom) {
      setFull(false);
      if (scene) { scene.destroy(); scene = null; }
      sceneEl = null; picked = null;
      if (!keepDom) { var l = body.querySelector('[data-list]'); if (l) body.innerHTML = ''; }
      else { var sc = body.querySelector('[data-scene]'); if (sc) sc.innerHTML = ''; renderPick(); }
    }
    function renderPick() {
      var box = body.querySelector('[data-pick]');
      if (!box) return;
      if (!picked) { box.innerHTML = ''; return; }
      var t = picked, f = FLOW_OF[t.stage] || FLOW[0];
      box.innerHTML = '<div class="ov-pick"><span class="ov-dot" style="background:' + f.color + ';width:11px;height:11px"></span>' +
        '<div class="t"><b>' + esc(t.plate || '—') + '</b> · ' + esc(STAGE_TXT[t.stage] || '') +
        '<div>' + esc(t.items_text || '') + ' · ' + esc(t.customer) +
        ({ ON_PICKUP: ' · จ่ายที่โรงโม่', DEPOSIT: ' · มัดจำ', BEFORE: ' · โอนก่อนรับ', ACCOUNT: ' · ตัดเงินฝาก' }[t.terms] || '') + '</div>' +
        (t.loc ? '<div>📍 ' + esc(locText(t.loc)) + ' · <a class="underline" style="color:#1D4ED8" target="_blank" rel="noopener" href="' + esc(mapHref(t.loc)) + '">ดูแผนที่</a></div>' : '') + '</div>' +
        '<button type="button" class="wp-btn wp-btn-primary wp-btn-sm" data-order="' + esc(t.order_id) + '">เปิด</button>' +
        '<button type="button" class="wp-x" data-unpick aria-label="ปิด">×</button></div>';
    }

    function productSummary(list) {
      var by = {}, keys = [];
      list.forEach(function (t) {
        var k = t.product || 'ไม่ระบุ';
        if (!by[k]) { by[k] = { n: 0, qty: 0, net: 0 }; keys.push(k); }
        by[k].n++; by[k].qty += U.num(t.qty); by[k].net += U.num(t.net);
      });
      if (!keys.length) return '';
      keys.sort(function (a, b) { return by[b].qty - by[a].qty; });
      return '<div class="wp-table-wrap"><table class="wp-table"><thead><tr><th>ชนิดหิน</th><th class="r">เที่ยว</th><th class="r">สั่ง (ตัน)</th><th class="r">ชั่งจริง (ตัน)</th></tr></thead><tbody>' +
        keys.map(function (k) {
          return '<tr><td>' + esc(k) + '</td><td class="r num">' + by[k].n + '</td><td class="r num">' + tons(by[k].qty) + '</td><td class="r num">' + (by[k].net ? tons(by[k].net) : '–') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    function byDay(list) {
      var m = {};
      list.forEach(function (t) { var d = dayOf(t); (m[d] = m[d] || []).push(t); });
      return m;
    }
    function flowPass(t) { return !S.flow || (FLOW_OF[t.stage] && FLOW_OF[t.stage].key === S.flow); }

    function renderWeek(all, shown, r) {
      var m = byDay(all.filter(flowPass)), today = U.today(), html = '';
      for (var i = 0; i < 7; i++) {
        var d = addDays(r.a, i), list = m[d] || [], st = stats(list);
        list.sort(function (a, b) { return String(a.slot).localeCompare(String(b.slot)) || String(a.plate).localeCompare(String(b.plate)); });
        html += '<button type="button" class="ov-day' + (d === today ? ' today' : '') + (st.n ? '' : ' empty') + '" data-day="' + d + '" aria-label="' + esc(U.thaiDayName(d) + ' ' + U.thaiDate(d) + ' ' + st.n + ' เที่ยว') + '">' +
          '<div class="ov-day-h"><span>' + DOW[i] + '</span><b>' + toDate(d).getUTCDate() + '</b></div>' +
          '<div class="ov-day-m"><div class="ov-day-n">' + (st.n ? st.n + ' <small>เที่ยว · ' + tons(st.qty) + ' ตัน</small>' : '–') + '</div>' + stack(st) +
          '<div class="ov-chips">' + list.slice(0, 5).map(function (t) {
            return '<div><span class="ov-dot" style="background:' + (FLOW_OF[t.stage] || FLOW[0]).color + '"></span>' + esc(t.plate || '—') + ' · ' + esc(t.product || '') + '</div>';
          }).join('') + (list.length > 5 ? '<div>+' + (list.length - 5) + ' เที่ยว</div>' : '') + '</div></div></button>';
      }
      body.innerHTML = '<div class="ov-week">' + html + '</div>' + productSummary(shown);
    }

    function renderMonth(all, shown, r) {
      var m = byDay(all.filter(flowPass)), today = U.today();
      var html = DOW.map(function (d) { return '<div class="ov-dow">' + d + '</div>'; }).join('');
      for (var d = r.from; d <= r.to; d = addDays(d, 1)) {
        var out = d < r.a || d > r.b, st = stats(m[d] || []);
        html += '<button type="button" class="ov-cell' + (out ? ' out' : '') + (d === today ? ' today' : '') + '" data-day="' + d + '" aria-label="' + esc(U.thaiDate(d) + ' ' + st.n + ' เที่ยว') + '">' +
          '<span class="d">' + toDate(d).getUTCDate() + '</span>' +
          (st.n ? '<span class="n">' + st.n + '</span><span class="t">' + tons(st.qty) + ' ตัน</span>' + stack(st) : '') + '</button>';
      }
      body.innerHTML = '<div class="ov-month">' + html + '</div>' + productSummary(shown);
    }

    /* ---------- เหตุการณ์ ---------- */
    function goto(mode, date) {
      if (ctx.setRoute) ctx.setRoute(mode, date); else route([mode, date]);
    }
    function step(n) {
      if (S.mode === 'day') return addDays(S.date, n);
      if (S.mode === 'week') return addDays(S.date, n * 7);
      return addMonths(S.date, n);
    }
    root.addEventListener('click', function (e) {
      var t = e.target.closest('button');
      if (!t || !root.contains(t)) return;
      if (t.hasAttribute('data-mode')) return goto(t.getAttribute('data-mode'), S.date);
      if (t.hasAttribute('data-step')) return goto(S.mode, step(Number(t.getAttribute('data-step'))));
      if (t.hasAttribute('data-today')) return goto(S.mode, U.today());
      if (t.hasAttribute('data-day')) return goto('day', t.getAttribute('data-day'));
      if (t.hasAttribute('data-by')) { S.by = t.getAttribute('data-by'); S.flow = ''; return render(); }
      if (t.hasAttribute('data-flow-key')) { var k = t.getAttribute('data-flow-key'); S.flow = S.flow === k ? '' : k; return render(); }
      if (t.hasAttribute('data-retry')) return load();
      if (t.hasAttribute('data-unpick')) { picked = null; if (scene) scene.select(''); return renderPick(); }
      if (t.hasAttribute('data-pick-date')) {
        var inp = t.querySelector('input');
        try { inp.showPicker(); } catch (err) { inp.style.pointerEvents = 'auto'; inp.focus(); inp.click(); }
        return;
      }
      if (t.hasAttribute('data-order')) return ctx.openOrder(t.getAttribute('data-order'));
    });
    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.type === 'date' && validDate(t.value)) return goto(S.mode, t.value);
      var f = t.getAttribute && t.getAttribute('data-f');
      if (f === 'product' || f === 'pay') { S[f] = t.value; render(); }
    });
    var qTimer = null;
    root.addEventListener('input', function (e) {
      if (e.target.getAttribute('data-f') !== 'q') return;
      var v = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { S.q = v.trim(); render(); }, 250);
    });
    // ชี้ที่แถว → ไฮไลต์รถคันนั้นในภาพ
    root.addEventListener('mouseover', function (e) {
      var row = e.target.closest && e.target.closest('.ov-row');
      if (row && scene) scene.select(row.getAttribute('data-key'));
    });

    function route(parts) {
      parts = parts || [];
      var mode = ['day', 'week', 'month'].indexOf(parts[0]) >= 0 ? parts[0] : 'day';
      var date = validDate(parts[1]) ? parts[1] : U.today();
      var changed = mode !== S.mode || date !== S.date || !S.data;
      S.mode = mode; S.date = date;
      if (changed) { picked = null; load(); } else render();
    }

    timer = setInterval(function () {
      if (!alive || document.hidden || (ctx.isActive && !ctx.isActive())) return;
      if (document.querySelector('.wp-drawer, .wp-backdrop')) return;
      load(true);
    }, REFRESH_MS);

    return {
      route: route,
      refresh: function () { return load(true); },
      destroy: function () { setFull(false); document.removeEventListener('keydown', onEsc); alive = false; clearInterval(timer); clearTimeout(qTimer); if (scene) { scene.destroy(); scene = null; } root.innerHTML = ''; }
    };
  }

  window.WPOverview = { mount: mount };
})();
