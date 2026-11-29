/**
 * liff-init.js — เชื่อมต่อ LINE LIFF (ใช้เฉพาะหน้าลูกค้า: index.html / track.html)
 *
 *  await WPLiff.init(liffId)   → { available, inClient, loggedIn, idToken, profile }
 *  WPLiff.login()              → พาไปล็อกอิน LINE (นอกแอป LINE)
 *  WPLiff.idToken()            → LINE ID Token สำหรับส่งให้ Backend ตรวจ (auth.lineLogin / public.linkLine)
 *  WPLiff.canShare() / share(text) → แชร์ข้อความให้เพื่อนใน LINE (ใช้ส่งลิงก์บัตรคิวให้คนขับรถ)
 *
 *  ถ้าไม่ได้ตั้ง LIFF_ID ทุกฟังก์ชันจะทำงานแบบ "ไม่มี LIFF" อย่างปลอดภัย (เว็บยังใช้ได้ปกติ)
 */
(function () {
  var state = { available: false, inClient: false, loggedIn: false, idToken: '', profile: null };
  var initPromise = null;

  function loadSdk() {
    return new Promise(function (resolve, reject) {
      if (window.liff) { resolve(); return; }
      var s = document.createElement('script');
      s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
      s.onload = resolve;
      s.onerror = function () { reject(new Error('โหลด LIFF SDK ไม่สำเร็จ')); };
      document.head.appendChild(s);
    });
  }

  window.WPLiff = {
    state: state,

    init: function (liffId) {
      liffId = liffId || (window.WPAT_CONFIG || {}).LIFF_ID || '';
      if (!liffId) return Promise.resolve(state);
      if (initPromise) return initPromise;
      initPromise = loadSdk().then(function () {
        return window.liff.init({ liffId: liffId });
      }).then(function () {
        state.available = true;
        state.inClient = window.liff.isInClient();
        state.loggedIn = window.liff.isLoggedIn();
        if (!state.loggedIn) return state;
        state.idToken = window.liff.getIDToken() || '';
        return window.liff.getProfile().then(function (p) {
          state.profile = { name: p.displayName, picture: p.pictureUrl || '' };
          return state;
        }, function () { return state; });
      }).catch(function (e) {
        console.warn('LIFF init ไม่สำเร็จ:', e);
        return state;
      });
      return initPromise;
    },

    login: function (redirectUri) {
      if (state.available && !state.loggedIn) window.liff.login({ redirectUri: redirectUri || location.href });
    },

    idToken: function () { return state.idToken; },

    canShare: function () {
      return !!(state.available && state.loggedIn && window.liff.isApiAvailable && window.liff.isApiAvailable('shareTargetPicker'));
    },

    share: function (text) {
      if (!this.canShare()) return Promise.reject(new Error('แชร์ผ่าน LIFF ไม่ได้'));
      return window.liff.shareTargetPicker([{ type: 'text', text: text }]).then(function (res) {
        if (res && window.WPUI) window.WPUI.toast('ส่งให้คนขับรถแล้ว', 'ok');
      });
    },

    close: function () { if (state.inClient) window.liff.closeWindow(); }
  };
})();
