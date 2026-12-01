/**
 * ui.js — ชุดเครื่องมือ UI กลางของ W PAT (ใช้ร่วมทุกหน้า)
 *
 *  ⚠️ ความปลอดภัย: ข้อความทุกอย่างที่มาจากผู้ใช้/ฐานข้อมูล ต้องผ่าน WPUI.esc() ก่อนต่อเป็น HTML เสมอ
 *
 *  WPUI.esc(s)                       Escape HTML
 *  WPUI.money(n) / qty(n)            จัดรูปแบบตัวเลข
 *  WPUI.thaiDate(s, withTime)        '2025-11-29 10:30:00' → '29 พ.ย. 68 10:30 น.'
 *  WPUI.statusBadge(status)          ป้ายสถานะออเดอร์ (HTML)
 *  WPUI.toast(msg, 'ok'|'error')     ข้อความแจ้งเตือนชั่วคราว
 *  WPUI.confirm({title,message,okText,danger})  → Promise<boolean>
 *  WPUI.prompt({title,label,placeholder,required,multiline}) → Promise<string|null>
 *  WPUI.modal({title, html, size, footer}) → { el, body, close() }
 *  WPUI.drawer({title, html, wide})  → { el, body, close(), setTitle() }
 *  WPUI.loading(true|false, text)    Overlay เต็มจอ
 *  WPUI.busy(button, promise)        ล็อกปุ่ม + หมุนระหว่างรอ (คืน promise เดิม)
 *  WPUI.compressImage(file)          → Promise<{ dataUrl, mime }> ย่อรูปก่อนอัปโหลด
 *  WPUI.topbar({title, subtitle, actions}) → HTML แถบหัวเว็บพร้อมโลโก้
 *  WPUI.stepper(steps) / hsteps(steps)    ไทม์ไลน์สถานะ
 *  WPUI.icon(name)                   ไอคอน SVG
 *  WPUI.copy(text) / shareLine(text) / downloadText(filename, text, mime)
 */
(function () {
  var TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

  var STATUS_META = {
    SUBMITTED: { label: 'รอแอดมินยืนยัน', cls: 'amber' },
    CONFIRMED: { label: 'รอชำระเงิน', cls: 'blue' },
    SLIP_UPLOADED: { label: 'รอตรวจสลิป', cls: 'purple' },
    PAID_RECEIPT: { label: 'ชำระแล้ว กำลังออกเอกสาร', cls: 'gold' },
    PICKUP_ISSUED: { label: 'พร้อมรับหิน', cls: 'navy' },
    AT_QUARRY_LOADING: { label: 'รถเข้าโรงโม่ / กำลังตัก', cls: 'gold' },
    OUT_FOR_DELIVERY: { label: 'กำลังจัดส่ง', cls: 'blue' },
    COMPLETED: { label: 'เสร็จสิ้น', cls: 'green' },
    CANCELLED: { label: 'ยกเลิก', cls: 'red' }
  };

  var ICONS = {
    truck: '<path d="M1 6h13v10H1zM14 9h4l3 3v4h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    map: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    doc: '<path d="M6 2h8l4 4v16H6z"/><path d="M14 2v4h4M9 12h6M9 16h6"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="5.5" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a7 7 0 0 1 4 5.5"/>',
    logout: '<path d="M9 4H5v16h4M15 8l4 4-4 4M19 12H9"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    cart: '<circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M2 3h3l2.6 12h11.2L21 7H6.2"/>',
    qr: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 19v2M19 14h2"/>',
    scale: '<path d="M12 4v16M5 20h14M6 8h12M6 8l-3 6a3 3 0 0 0 6 0zM18 8l-3 6a3 3 0 0 0 6 0z"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    refresh: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    folder: '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
    nav: '<path d="M3 11l18-8-8 18-2-8z"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    eyeOff: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.600 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.600 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
    money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9.5v.01M18 14.5v.01"/>',
    line: '<path d="M12 3C6.5 3 2 6.6 2 11c0 4 3.6 7.3 8.400 7.9.6.1 1.300.4 1.500.900.2.400.1 1.100.1 1.600 0 0-.1.700-.1.900 0 .200-.2 1 .900.500 1.100-.500 5.900-3.500 8-5.900C21.700 15.300 22 13.200 22 11c0-4.400-4.500-8-10-8z"/>'
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(v) { var n = Number(String(v === null || v === undefined ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function money(n) { return num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function qty(n) { return num(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function parseDate(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return null;
    return { y: +m[1], mo: +m[2], d: +m[3], hh: m[4], mm: m[5] };
  }
  function thaiDate(s, withTime) {
    var p = parseDate(s);
    if (!p) return s ? String(s) : '-';
    var out = p.d + ' ' + TH_MONTHS[p.mo - 1] + ' ' + String((p.y + 543) % 100);
    if (withTime && p.hh) out += ' ' + p.hh + ':' + p.mm + ' น.';
    return out;
  }
  function thaiDayName(s) {
    var p = parseDate(s);
    if (!p) return '';
    return TH_DAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()];
  }
  /** วันนี้ตามเวลาไทย 'yyyy-MM-dd' (+ offset วัน) */
  function today(offsetDays) {
    var d = new Date(Date.now() + 7 * 3600000 + (offsetDays || 0) * 86400000);
    return d.toISOString().substring(0, 10);
  }

  function icon(name, cls) {
    return '<svg class="wp-icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  function statusBadge(status, label) {
    var m = STATUS_META[status] || { label: status, cls: 'slate' };
    return '<span class="wp-badge wp-badge-' + m.cls + '">' + esc(label || m.label) + '</span>';
  }

  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = String(html).trim();
    return t.content.firstElementChild;
  }

  /* ---------------- Toast ---------------- */
  function toast(msg, type) {
    var box = document.getElementById('wp-toasts');
    if (!box) { box = el('<div id="wp-toasts" role="status" aria-live="polite"></div>'); document.body.appendChild(box); }
    var t = el('<div class="wp-toast ' + (type || '') + '">' + esc(msg) + '</div>');
    box.appendChild(t);
    setTimeout(function () { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(function () { t.remove(); }, 320); }, type === 'error' ? 5200 : 3200);
  }

  /* ---------------- ย้อนกลับ / ไปข้างหน้า ----------------
   * - ปุ่ม ‹ › ในแถบหัวทุกหน้า ทำงานเหมือนปุ่ม Back/Forward ของเบราว์เซอร์
   * - หน้าต่างซ้อน (Drawer / Modal) จดลงประวัติด้วย → กด Back (รวมปุ่ม Back ของมือถือ) = ปิดหน้าต่างซ้อนก่อน
   * - ทุก Entry ถูกประทับเลขลำดับ (wpN) เพื่อรู้ทิศทาง ถอย/เดินหน้า และข้าม Entry ของหน้าต่างที่ปิดไปแล้ว
   */
  var NAV_KEY = 'wpat_nav_n';
  var navMem = 0, navCur = null, ovStack = [];
  function navNext() {
    var n = navMem;
    try { n = Math.max(n, Number(sessionStorage.getItem(NAV_KEY)) || 0); } catch (e) { /* ignore */ }
    navMem = n + 1;
    try { sessionStorage.setItem(NAV_KEY, String(navMem)); } catch (e) { /* ignore */ }
    return navMem;
  }
  function navStamp() {
    var s = null;
    try { s = history.state; } catch (e) { /* ignore */ }
    if (!s || typeof s !== 'object' || !s.wpN) {
      var o = {};
      if (s && typeof s === 'object') { for (var k in s) { if (Object.prototype.hasOwnProperty.call(s, k)) o[k] = s[k]; } }
      o.wpN = navNext();
      try { history.replaceState(o, ''); } catch (e) { /* ignore */ }
      s = o;
    }
    navCur = s;
    navSync();
  }
  function canBack() {
    var n = window.navigation;
    if (n && typeof n.canGoBack === 'boolean') return n.canGoBack;
    return history.length > 1;
  }
  function navSync() {
    var n = window.navigation;
    var fwd = !(n && typeof n.canGoForward === 'boolean') || n.canGoForward;
    Array.prototype.forEach.call(document.querySelectorAll('[data-wp-nav]'), function (b) {
      if (b.getAttribute('data-wp-nav') === 'forward') b.disabled = !fwd;
      else b.disabled = !canBack() && !ovStack.length && !navHomeOf(b);
    });
  }
  /** หน้าหลักที่ปุ่มย้อนกลับพาไป เมื่อไม่มีประวัติให้ถอย (เช่น เปิดจากลิงก์ใน LINE) — ว่าง = อยู่หน้าหลักอยู่แล้ว */
  function navHomeOf(b) {
    var home = b.getAttribute('data-wp-home') || '';
    if (!home) return '';
    try {
      var u = new URL(home, location.href);
      if (u.pathname === location.pathname && (u.hash || '#home') === (location.hash || '#home')) return '';
      if (u.pathname === location.pathname && !u.hash) return '';
    } catch (e) { /* ignore */ }
    return home;
  }
  function navBack(home) {
    if (ovStack.length || canBack()) { history.back(); return; }
    if (home) location.href = home;
  }
  function navButtons(home) {
    return '<span class="wp-navbtns no-print">' +
      '<button type="button" class="wp-navbtn" data-wp-nav="back" data-wp-home="' + esc(home || '') + '" aria-label="ย้อนกลับ" title="ย้อนกลับ">' + icon('back') + '</button>' +
      '<button type="button" class="wp-navbtn" data-wp-nav="forward" aria-label="ไปข้างหน้า" title="ไปข้างหน้า">' + icon('chevron') + '</button></span>';
  }
  /** จดหน้าต่างซ้อนลงประวัติ — คืน entry ไว้ให้ ovDrop ตอนปิดด้วยปุ่มบนจอ */
  function ovPush(closeFn) {
    var entry = { close: closeFn };
    ovStack.push(entry);
    try {
      var s = { wpN: navNext(), wpOv: 1 };
      history.pushState(s, '');
      navCur = s;
    } catch (e) { /* ignore */ }
    navSync();
    return entry;
  }
  function ovDrop(entry) {
    var i = ovStack.indexOf(entry);
    if (i >= 0) ovStack.splice(i, 1);
    navSync();
  }
  window.addEventListener('popstate', function () {
    var prev = navCur, s = null;
    try { s = history.state; } catch (e) { /* ignore */ }
    var known = !!(s && typeof s === 'object' && s.wpN);
    navStamp();
    if (ovStack.length) {            // มีหน้าต่างซ้อนเปิดอยู่ → Back = ปิดบนสุด
      var top = ovStack.pop();
      try { top.close(); } catch (e) { /* ignore */ }
      navSync();
      return;
    }
    if (!known || !prev) return;     // Entry ใหม่ (เช่นกดลิงก์ #) ไม่ต้องข้าม
    var goingBack = navCur.wpN < prev.wpN;
    // Entry ของหน้าต่างที่ปิดไปแล้ว หน้าจอไม่เปลี่ยน → ข้ามให้ ผู้ใช้จะได้ไม่ต้องกดซ้ำ
    if (goingBack && prev.wpOv) { history.back(); return; }
    if (!goingBack && navCur.wpOv) history.forward();
  });
  window.addEventListener('hashchange', navStamp);
  window.addEventListener('pageshow', navStamp);
  if (window.navigation && window.navigation.addEventListener) {
    try { window.navigation.addEventListener('currententrychange', function () { setTimeout(navSync, 0); }); } catch (e) { /* ignore */ }
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-wp-nav]') : null;
    if (!b) return;
    e.preventDefault();
    if (b.getAttribute('data-wp-nav') === 'forward') { history.forward(); return; }
    navBack(navHomeOf(b));
  });
  navStamp();
  // หน้าเว็บวาดแถบหัวใหม่บ่อย → ปรับสถานะปุ่ม ‹ › ตามทุกครั้งที่ DOM เปลี่ยน (รวบเป็นเฟรมละครั้ง)
  if (window.MutationObserver) {
    var navRaf = 0;
    var startObs = function () {
      new MutationObserver(function () {
        if (navRaf) return;
        navRaf = setTimeout(function () { navRaf = 0; navSync(); }, 60);
      }).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) startObs(); else document.addEventListener('DOMContentLoaded', startObs);
  }

  /* ---------------- ปุ่มแสดง/ซ่อนรหัสผ่าน — ใส่ให้ทุกช่องรหัสผ่านของทุกหน้าโดยอัตโนมัติ ----------------
     ปุ่มวางต่อท้ายช่อง (ไม่ย้ายช่องกรอก โฟกัสจึงไม่หลุด) และกลับเป็นซ่อนทุกครั้งที่ส่งฟอร์ม */
  function passToggles(scope) {
    Array.prototype.slice.call((scope || document).querySelectorAll('input[type="password"]')).forEach(function (inp) {
      if (inp.hasAttribute('data-pass')) return;
      inp.setAttribute('data-pass', '');
      inp.classList.add('wp-pass');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'wp-pass-btn';
      function paint(show) {
        inp.type = show ? 'text' : 'password';
        b.innerHTML = icon(show ? 'eyeOff' : 'eye');
        b.setAttribute('aria-label', show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
        b.title = show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน';
        b.setAttribute('aria-pressed', show ? 'true' : 'false');
      }
      paint(false);
      b.addEventListener('click', function () { paint(inp.type === 'password'); inp.focus(); });
      if (inp.form) inp.form.addEventListener('submit', function () { paint(false); }, true);
      inp.autocapitalize = 'none';
      inp.spellcheck = false;
      inp.parentNode.insertBefore(b, inp.nextSibling);
    });
  }
  if (window.MutationObserver) {
    var startPass = function () {
      passToggles();
      new MutationObserver(function () { passToggles(); }).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) startPass(); else document.addEventListener('DOMContentLoaded', startPass);
  }

  /* ---------------- Modal ---------------- */
  function modal(opts) {
    opts = opts || {};
    var back = el('<div class="wp-backdrop" role="dialog" aria-modal="true"><div class="wp-modal ' + (opts.size || '') + '">' +
      '<div class="wp-modal-head"><h3>' + esc(opts.title || '') + '</h3><button class="wp-x" type="button" aria-label="ปิด">×</button></div>' +
      '<div class="wp-modal-body"></div>' + (opts.footer ? '<div class="wp-modal-foot">' + opts.footer + '</div>' : '') + '</div></div>');
    var body = back.querySelector('.wp-modal-body');
    if (opts.html) body.innerHTML = opts.html;
    var closed = false, nav = null;
    function close(result) {
      if (closed) return;
      closed = true;
      if (nav) ovDrop(nav);
      back.remove();
      document.removeEventListener('keydown', onKey);
      if (opts.onClose) opts.onClose(result);
    }
    function onKey(e) { if (e.key === 'Escape' && !opts.persistent) close(); }
    back.querySelector('.wp-x').addEventListener('click', function () { close(); });
    back.addEventListener('mousedown', function (e) { if (e.target === back && !opts.persistent) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    if (!opts.persistent) nav = ovPush(function () { close(); });
    return { el: back, body: body, foot: back.querySelector('.wp-modal-foot'), close: close };
  }

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var done = false;
      var m = modal({
        title: opts.title || 'ยืนยัน',
        html: '<p style="margin:0;white-space:pre-line">' + esc(opts.message || '') + '</p>' + (opts.html || ''),
        footer: '<button type="button" class="wp-btn wp-btn-outline" data-no>' + esc(opts.cancelText || 'ยกเลิก') + '</button>' +
          '<button type="button" class="wp-btn ' + (opts.danger ? 'wp-btn-danger' : 'wp-btn-gold') + '" data-yes>' + esc(opts.okText || 'ตกลง') + '</button>',
        onClose: function () { if (!done) resolve(false); }
      });
      m.foot.querySelector('[data-no]').addEventListener('click', function () { m.close(); });
      m.foot.querySelector('[data-yes]').addEventListener('click', function () { done = true; m.close(); resolve(true); });
      m.foot.querySelector('[data-yes]').focus();
    });
  }

  function promptDialog(opts) {
    return new Promise(function (resolve) {
      var done = false;
      var field = opts.multiline
        ? '<textarea class="wp-textarea" data-in placeholder="' + esc(opts.placeholder || '') + '">' + esc(opts.value || '') + '</textarea>'
        : '<input class="wp-input" data-in type="' + esc(opts.type || 'text') + '" placeholder="' + esc(opts.placeholder || '') + '" value="' + esc(opts.value || '') + '">';
      var m = modal({
        title: opts.title || '',
        html: (opts.message ? '<p style="margin:0 0 .8rem">' + esc(opts.message) + '</p>' : '') +
          '<label class="wp-label">' + esc(opts.label || '') + '</label>' + field + '<div class="wp-help" data-err style="color:#DC2626" hidden></div>',
        footer: '<button type="button" class="wp-btn wp-btn-outline" data-no>ยกเลิก</button>' +
          '<button type="button" class="wp-btn ' + (opts.danger ? 'wp-btn-danger' : 'wp-btn-gold') + '" data-yes>' + esc(opts.okText || 'ตกลง') + '</button>',
        onClose: function () { if (!done) resolve(null); }
      });
      var input = m.body.querySelector('[data-in]');
      function submit() {
        var v = input.value.trim();
        if (opts.required && !v) {
          var e = m.body.querySelector('[data-err]');
          e.textContent = 'กรุณากรอกข้อมูล';
          e.hidden = false;
          input.focus();
          return;
        }
        done = true; m.close(); resolve(v);
      }
      m.foot.querySelector('[data-no]').addEventListener('click', function () { m.close(); });
      m.foot.querySelector('[data-yes]').addEventListener('click', submit);
      if (!opts.multiline) input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      setTimeout(function () { input.focus(); }, 30);
    });
  }

  /* ---------------- Drawer ---------------- */
  function drawer(opts) {
    opts = opts || {};
    var back = el('<div class="wp-drawer-backdrop"></div>');
    var dr = el('<aside class="wp-drawer ' + (opts.wide ? 'wide' : '') + '" role="dialog" aria-modal="true">' +
      '<div class="wp-drawer-head"><button class="wp-navbtn" type="button" data-drawer-back aria-label="ย้อนกลับ" title="ย้อนกลับ">' + icon('back') + '</button>' +
      '<h3>' + esc(opts.title || '') + '</h3><button class="wp-x" type="button" aria-label="ปิด">×</button></div>' +
      '<div class="wp-drawer-body"></div></aside>');
    var body = dr.querySelector('.wp-drawer-body');
    if (opts.html) body.innerHTML = opts.html;
    var closed = false, nav = null;
    function close() {
      if (closed) return;
      closed = true;
      if (nav) ovDrop(nav);
      back.remove(); dr.remove();
      document.removeEventListener('keydown', onKey);
      if (opts.onClose) opts.onClose();
    }
    function onKey(e) { if (e.key === 'Escape' && !document.querySelector('.wp-backdrop')) close(); }
    back.addEventListener('click', close);
    dr.querySelector('.wp-x').addEventListener('click', close);
    dr.querySelector('[data-drawer-back]').addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    document.body.appendChild(dr);
    nav = ovPush(close);
    return { el: dr, body: body, close: close, setTitle: function (t) { dr.querySelector('h3').textContent = t; } };
  }

  /* ---------------- Loading ---------------- */
  function loading(show, text) {
    var o = document.getElementById('wp-overlay');
    if (!show) { if (o) o.remove(); return; }
    if (!o) { o = el('<div id="wp-overlay"><div class="wp-spinner"></div><div class="font-display" style="color:#0B234A;font-weight:500" data-t></div></div>'); document.body.appendChild(o); }
    o.querySelector('[data-t]').textContent = text || 'กำลังโหลด...';
  }

  function busy(button, promise) {
    if (!button) return promise;
    var html = button.innerHTML;
    button.disabled = true;
    button.innerHTML = '<span class="wp-spinner sm"></span> กำลังดำเนินการ...';
    function restore() { button.disabled = false; button.innerHTML = html; }
    promise.then(restore, restore);
    return promise;
  }

  /* ---------------- รูปภาพ: ย่อก่อนอัปโหลด ---------------- */
  function compressImage(file, maxDim, quality) {
    maxDim = maxDim || 1600;
    quality = quality || 0.82;
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) { reject(new Error('กรุณาเลือกไฟล์รูปภาพ')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        var g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve({ dataUrl: c.toDataURL('image/jpeg', quality), mime: 'image/jpeg' });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์รูปไม่ได้ กรุณาเลือกไฟล์ JPG หรือ PNG')); };
      img.src = url;
    });
  }

  /* ---------------- สลิปโอนเงิน: อ่าน QR ในรูป (ธนาคารผู้โอน + เลขอ้างอิงรายการ) ----------------
     โหลดตัวอ่าน QR เฉพาะตอนมีการแนบรูป (ล็อกรุ่นและตรวจลายนิ้วมือไฟล์) — อ่านไม่ได้ = คืน '' ไม่ขวางการอัปโหลด */
  var qrLib = null;
  function loadQrLib() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (!qrLib) {
      qrLib = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
        s.integrity = 'sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx';
        s.crossOrigin = 'anonymous';
        s.onload = function () { if (window.jsQR) resolve(window.jsQR); else reject(new Error('jsQR')); };
        s.onerror = function () { qrLib = null; reject(new Error('jsQR')); };
        document.head.appendChild(s);
      });
    }
    return qrLib;
  }
  function readSlipQr(dataUrl) {
    return loadQrLib().then(function (jsQR) {
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          // ทั้งรูป → ครึ่งล่าง/ครึ่งบนขยาย 2 เท่า (QR บนสลิปมักเล็กและอยู่มุมรูป)
          var W = img.width, H = img.height;
          var views = [[0, 0, W, H, 1], [0, H / 2, W, H / 2, 2], [0, 0, W, H / 2, 2]];
          for (var i = 0; i < views.length; i++) {
            var v = views[i], k = Math.min(v[4], 2400 / Math.max(v[2], v[3]));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(v[2] * k));
            c.height = Math.max(1, Math.round(v[3] * k));
            var g = c.getContext('2d');
            g.fillStyle = '#fff';
            g.fillRect(0, 0, c.width, c.height);
            g.drawImage(img, v[0], v[1], v[2], v[3], 0, 0, c.width, c.height);
            var hit = null;
            try { hit = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' }); } catch (e) { hit = null; }
            if (hit && hit.data) { resolve(String(hit.data)); return; }
          }
          resolve('');
        };
        img.onerror = function () { resolve(''); };
        img.src = dataUrl;
      });
    }).catch(function () { return ''; });
  }

  /* ---------------- ชิ้นส่วน HTML ---------------- */
  function topbar(opts) {
    opts = opts || {};
    var cfg = window.WPAT_CONFIG || {};
    return '<header class="wp-topbar"><div class="wp-topbar-inner">' + (opts.nav === false ? '' : navButtons(opts.home || 'index.html')) +
      '<a class="wp-brand" href="' + esc(opts.home || 'index.html') + '">' +
      '<img class="wp-logo" src="' + esc(cfg.LOGO || 'assets/logo-wpat.png') + '" alt="W PAT CO.,LTD.">' +
      '<span style="min-width:0"><span class="wp-topbar-title">' + esc(opts.title || cfg.COMPANY_NAME || 'W PAT CO.,LTD.') + '</span>' +
      (opts.subtitle ? '<span class="wp-topbar-sub">' + esc(opts.subtitle) + '</span>' : '') + '</span></a>' +
      '<div class="wp-topbar-actions">' + (opts.actions || '') + '</div></div></header>';
  }

  function stepper(steps) {
    return '<ol class="wp-stepper">' + (steps || []).map(function (s, i) {
      return '<li class="wp-step ' + esc(s.state) + '"><span class="wp-step-dot">' + (s.state === 'done' ? icon('check') : (i + 1)) + '</span>' +
        '<div><div class="wp-step-label">' + esc(s.label) + '</div>' +
        (s.at ? '<div class="wp-step-time">' + esc(thaiDate(s.at, true)) + '</div>' : (s.state === 'current' ? '<div class="wp-step-time">กำลังดำเนินการ...</div>' : '')) +
        '</div></li>';
    }).join('') + '</ol>';
  }

  function hsteps(steps) {
    return '<div class="wp-hsteps">' + (steps || []).map(function (s, i) {
      return '<div class="wp-hstep ' + esc(s.state) + '"><i>' + (s.state === 'done' ? '✓' : (i + 1)) + '</i>' + esc(s.label) + '</div>';
    }).join('') + '</div>';
  }

  function empty(ico, title, desc) {
    return '<div class="wp-empty"><div class="ico">' + esc(ico || '📭') + '</div><b>' + esc(title || 'ไม่มีข้อมูล') + '</b>' + (desc ? '<div>' + esc(desc) + '</div>' : '') + '</div>';
  }

  /** ปุ่มเปิดเอกสาร PDF จากรายการ documents [{label, doc_number, url}] */
  function docButtons(docs) {
    return (docs || []).filter(function (d) { return d.url; }).map(function (d) {
      return '<a class="wp-btn wp-btn-outline wp-btn-sm" target="_blank" rel="noopener" href="' + esc(d.url) + '">' + icon('doc') +
        esc(d.label) + (d.doc_number ? ' <span class="wp-muted num" style="font-weight:400">' + esc(d.doc_number) + '</span>' : '') + '</a>';
    }).join(' ');
  }

  function copy(text) {
    function ok() { toast('คัดลอกแล้ว', 'ok'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(ok, fallback);
    }
    fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ok(); } catch (e) { toast('คัดลอกไม่สำเร็จ', 'error'); }
      ta.remove();
    }
  }

  /** แชร์ข้อความเข้า LINE (ใช้ LIFF Share Target Picker ถ้าเปิดใน LINE ไม่งั้นเปิดหน้าแชร์ของ LINE) */
  function shareLine(text) {
    if (window.WPLiff && WPLiff.canShare()) return WPLiff.share(text);
    window.open('https://line.me/R/share?text=' + encodeURIComponent(text), '_blank', 'noopener');
    return Promise.resolve();
  }

  function downloadText(filename, text, mime) {
    var blob = new Blob(['﻿' + text], { type: (mime || 'text/csv') + ';charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function mapsUrl(q) {
    if (!q) return '';
    if (q.lat && q.lng) return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(q.lat + ',' + q.lng);
    return q.google_maps_url || '';
  }

  /* ---------------- แถบโหมดเดโม ---------------- */
  function mountDemoBar() {
    if (!window.WPAPI || !WPAPI.isDemo || document.getElementById('wp-demo-bar')) return;
    var bar = el('<div id="wp-demo-bar" class="no-print"><div class="in"><b title="ข้อมูลตัวอย่างเก็บในเบราว์เซอร์นี้ ยังไม่ได้เชื่อมต่อระบบจริง">🧪 เดโม</b>' +
      '<span style="margin-left:auto;display:flex;gap:.4rem">' +
      '<a href="index.html">ลูกค้า</a><a href="admin.html">แอดมิน</a><a href="quarry.html">โรงโม่</a>' +
      '<button type="button" data-line>📱 LINE</button><button type="button" data-reset>↺ รีเซ็ต</button></span></div></div>');
    document.body.insertBefore(bar, document.body.firstChild);
    bar.querySelector('[data-reset]').addEventListener('click', function () {
      confirmDialog({ title: 'รีเซ็ตข้อมูลเดโม', message: 'ล้างข้อมูลตัวอย่างทั้งหมดในเบราว์เซอร์นี้แล้วสร้างใหม่?', okText: 'รีเซ็ต', danger: true }).then(function (yes) {
        if (!yes) return;
        loading(true, 'กำลังสร้างข้อมูลตัวอย่างใหม่...');
        setTimeout(function () {
          WPAPI.ready().then(function () {
            window.WPAT_DEMO.reset();
            try { localStorage.removeItem('wpat_member_session'); localStorage.removeItem('wpat_staff_session'); } catch (e) { /* ignore */ }
            location.reload();
          });
        }, 60);
      });
    });
    bar.querySelector('[data-line]').addEventListener('click', function () {
      WPAPI.ready().then(function () {
        var items = window.WPAT_DEMO.outbox();
        var html = items.length ? items.map(function (o) {
          var msgs = (o.payload && o.payload.messages) || [];
          var to = o.payload && (o.payload.to || (o.payload.replyToken ? 'ตอบกลับแชท' : ''));
          return '<div class="wp-card wp-card-pad" style="margin-bottom:.6rem"><div class="wp-muted" style="font-size:.78rem">' +
            esc(new Date(o.at).toLocaleString('th-TH')) + ' • ' + esc(o.api) + (to ? ' → ' + esc(Array.isArray(to) ? to.length + ' คน' : to) : '') + '</div>' +
            msgs.map(function (m) {
              if (m.type === 'text') return '<div style="white-space:pre-line;margin-top:.3rem">' + esc(m.text) + '</div>';
              if (m.type === 'flex') return demoFlexPreview(m);
              return '<div style="margin-top:.3rem"><span class="wp-badge wp-badge-slate">' + esc(m.type) + '</span> ' + esc(m.title || '') + '</div>';
            }).join('') + (o.api === 'email' ? '<div style="margin-top:.3rem">' + esc(o.payload.subject) + '</div>' : '') + '</div>';
        }).join('') : empty('📱', 'ยังไม่มีข้อความ');
        modal({ title: 'ข้อความ LINE ที่ระบบส่งอัตโนมัติ (จำลอง)', html: html, size: 'lg' });
      });
    });
  }
  /** ตัวอย่างหน้าตา Flex Message แบบย่อ (โหมดเดโม): แถบหัว + ข้อความในการ์ด + ปุ่ม — การ์ดแบบ Carousel แสดงเฉพาะข้อความสรุป */
  function demoFlexPreview(m) {
    var c = m.contents || {};
    if (c.type !== 'bubble') return '<div style="margin-top:.3rem"><span class="wp-badge wp-badge-green">Flex Message</span> ' + esc(m.altText) + '</div>';
    function texts(node, out) {
      if (!node) return out;
      if (node.type === 'text' && node.text) out.push(node);
      (node.contents || []).forEach(function (ch) { texts(ch, out); });
      return out;
    }
    var head = texts(c.header, []).map(function (t) { return t.text; });
    var body = texts(c.body, []);
    var btns = ((c.footer && c.footer.contents) || []).filter(function (b) { return b.type === 'button' && b.action; });
    return '<div style="margin-top:.45rem;max-width:340px;border:1px solid #CBD5E1;border-radius:.9rem;overflow:hidden;background:#fff">' +
      '<div style="background:#0B234A;color:#fff;padding:.45rem .7rem;display:flex;justify-content:space-between;gap:.5rem;font-size:.8rem;font-weight:600">' +
      '<span>' + esc(head[0] || 'W PAT') + '</span><span style="color:#EAB338;text-align:right">' + esc(head.slice(1).join(' ')) + '</span></div>' +
      '<div style="padding:.6rem .7rem;font-size:.86rem;line-height:1.45">' + body.map(function (t) {
        return '<div style="white-space:pre-line;word-break:break-word;' + (t.weight === 'bold' ? 'font-weight:600;' : '') + (t.color ? 'color:' + esc(t.color) + ';' : '') + '">' + esc(t.text) + '</div>';
      }).join('') + '</div>' +
      (btns.length ? '<div style="padding:0 .7rem .65rem;display:flex;flex-direction:column;gap:.35rem">' + btns.map(function (b, i) {
        return '<div style="text-align:center;border-radius:.6rem;padding:.4rem;font-size:.84rem;font-weight:600;' +
          (i === 0 ? 'background:#0B234A;color:#fff' : 'background:#E2E8F0;color:#0B234A') + '">' + esc(b.action.label) + '</div>';
      }).join('') + '</div>' : '') + '</div>';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountDemoBar); else mountDemoBar();

  window.WPUI = {
    STATUS_META: STATUS_META, esc: esc, num: num, money: money, qty: qty, thaiDate: thaiDate, thaiDayName: thaiDayName, today: today,
    icon: icon, statusBadge: statusBadge, el: el, toast: toast, modal: modal, confirm: confirmDialog, prompt: promptDialog,
    drawer: drawer, loading: loading, busy: busy, compressImage: compressImage, readSlipQr: readSlipQr, topbar: topbar, stepper: stepper, hsteps: hsteps,
    empty: empty, docButtons: docButtons, copy: copy, shareLine: shareLine, downloadText: downloadText, mapsUrl: mapsUrl,
    navButtons: navButtons, navBack: navBack, navSync: navSync, navOverlay: ovPush, navOverlayDrop: ovDrop,
    qs: function (sel, root) { return (root || document).querySelector(sel); },
    qsa: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  };
})();
