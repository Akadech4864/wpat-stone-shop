/**
 * api.js — ตัวเรียก REST API กลาง (ใช้ร่วมทุกหน้า)
 *
 *   await WPAPI.call('admin.listOrders', { days: 30 })
 *     → คืน data เมื่อสำเร็จ / throw { code, message } เมื่อผิดพลาด
 *
 * - แนบ Session Token ของ realm ปัจจุบัน (member หรือ staff) ให้อัตโนมัติ
 * - ส่งแบบ text/plain เพื่อไม่ให้เบราว์เซอร์ยิง CORS Preflight ไปที่ Apps Script
 * - ถ้า WPAT_CONFIG.API_URL ว่าง → "โหมดเดโม": โหลด js/demo-backend.js ซึ่งรันโค้ด Backend ชุดเดียวกัน
 *   ในเบราว์เซอร์ (ข้อมูลอยู่ใน localStorage ของเครื่องนี้เท่านั้น)
 */
(function () {
  var cfg = window.WPAT_CONFIG || {};
  var DEMO = !cfg.API_URL;
  var demoReady = null;

  function loadDemo() {
    if (demoReady) return demoReady;
    demoReady = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'js/demo-backend.js';
      s.onload = function () {
        // หน่วงให้หน้าจอวาด "กำลังโหลด" ก่อนสร้างข้อมูลตัวอย่างครั้งแรก
        setTimeout(function () {
          try { window.WPAT_DEMO.ensureSeeded(); resolve(); } catch (e) { reject(e); }
        }, 30);
      };
      s.onerror = function () { reject(new Error('โหลดโหมดเดโมไม่สำเร็จ')); };
      document.head.appendChild(s);
    });
    return demoReady;
  }

  function ApiError(code, message) {
    this.name = 'ApiError';
    this.code = code;
    this.message = message;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function handle(res) {
    if (res && res.ok) return res.data;
    var err = (res && res.error) || { code: 'UNKNOWN', message: 'เกิดข้อผิดพลาด กรุณาลองใหม่' };
    if (err.code === 'AUTH_REQUIRED' && window.WPAuth) {
      window.WPAuth.clear();
      window.dispatchEvent(new CustomEvent('wpat:auth-required'));
    }
    throw new ApiError(err.code, err.message);
  }

  window.WPAPI = {
    isDemo: DEMO,
    ApiError: ApiError,

    /** เตรียมระบบให้พร้อม (โหมดเดโมจะสร้างข้อมูลตัวอย่างครั้งแรก) */
    ready: function () { return DEMO ? loadDemo() : Promise.resolve(); },

    /**
     * @param {string} action  เช่น 'public.bootstrap'
     * @param {object} payload ข้อมูลที่ส่ง
     * @param {object} [opts]  { token: 'กำหนดเอง', noToken: true }
     */
    call: function (action, payload, opts) {
      opts = opts || {};
      var token = opts.noToken ? '' : (opts.token !== undefined ? opts.token : (window.WPAuth ? window.WPAuth.token() : ''));
      if (DEMO) {
        return loadDemo().then(function () {
          return new Promise(function (resolve, reject) {
            setTimeout(function () {
              try { resolve(handle(window.WPAT_DEMO.call(action, payload || {}, token))); }
              catch (e) { reject(e); }
            }, 220);
          });
        });
      }
      return fetch(cfg.API_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: action, payload: payload || {}, token: token || '' })
      }).then(function (r) {
        if (!r.ok) throw new ApiError('NETWORK', 'เชื่อมต่อระบบไม่สำเร็จ (' + r.status + ')');
        return r.json();
      }, function () {
        throw new ApiError('NETWORK', 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาลองใหม่อีกครั้ง');
      }).then(handle);
    }
  };
})();
