/**
 * auth.js — จัดการ Session ฝั่งหน้าเว็บ (ใช้ร่วมทุกหน้า)
 *
 *  แยก 2 realm ไม่ปนกัน:  'member' (ลูกค้าสมาชิก — index/track)   'staff' (แอดมิน/โรงโม่/คนขับของร้าน)
 *  หน้าพนักงานให้เรียก  WPAuth.useRealm('staff')  ก่อนใช้งาน
 *
 *  WPAuth.session()  → { token, expires_at, user | member } หรือ null
 *  WPAuth.staffLogin(u, p) / memberLogin(phone, pw) / memberRegister({...}) / lineLogin(idToken) / logout()
 *  WPAuth.mountStaffLogin(container, { title, subtitle, roles: [...], onSuccess(user) })
 */
(function () {
  var KEY = { member: 'wpat_member_session', staff: 'wpat_staff_session' };
  var realm = 'member';

  function read() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY[realm]) || 'null');
      if (!s || !s.token) return null;
      if (s.expires_at && new Date(String(s.expires_at).replace(' ', 'T') + '+07:00').getTime() < Date.now()) {
        localStorage.removeItem(KEY[realm]);
        return null;
      }
      return s;
    } catch (e) { return null; }
  }
  function write(s) {
    try { localStorage.setItem(KEY[realm], JSON.stringify(s)); } catch (e) { /* โหมดส่วนตัว */ }
    return s;
  }

  var PAGE_OF_ROLE = { SUPER_ADMIN: 'admin.html', COORDINATOR: 'admin.html', QUARRY_STAFF: 'quarry.html', DRIVER: 'driver.html' };
  var ROLE_LABEL = { SUPER_ADMIN: 'ผู้บริหาร', COORDINATOR: 'แอดมินประสานงาน', QUARRY_STAFF: 'ฝ่ายโรงโม่หิน', DRIVER: 'คนขับรถของร้าน', MEMBER: 'สมาชิก' };

  window.WPAuth = {
    ROLE_LABEL: ROLE_LABEL,
    useRealm: function (r) { realm = r === 'staff' ? 'staff' : 'member'; },
    realm: function () { return realm; },
    session: read,
    token: function () { var s = read(); return s ? s.token : ''; },
    user: function () { var s = read(); return s ? (s.user || s.member || null) : null; },
    clear: function () { try { localStorage.removeItem(KEY[realm]); } catch (e) { /* ignore */ } },
    updateMember: function (member) { var s = read(); if (s) { s.member = member; write(s); } },

    staffLogin: function (username, password) {
      return WPAPI.call('auth.staffLogin', { username: username, password: password }, { noToken: true }).then(write);
    },
    memberLogin: function (phone, password) {
      return WPAPI.call('auth.memberLogin', { phone: phone, password: password }, { noToken: true }).then(write);
    },
    memberRegister: function (data) {
      return WPAPI.call('auth.memberRegister', data, { noToken: true }).then(write);
    },
    lineLogin: function (idToken) {
      return WPAPI.call('auth.lineLogin', { id_token: idToken }, { noToken: true }).then(write);
    },
    logout: function () {
      var self = this;
      var done = function () { self.clear(); };
      return WPAPI.call('auth.logout', {}).then(done, done);
    },

    /**
     * วาดหน้าล็อกอินพนักงาน (Username + Password) ลงใน container
     * opts.roles = บทบาทที่อนุญาตให้ใช้หน้านี้ เช่น ['QUARRY_STAFF']
     */
    mountStaffLogin: function (container, opts) {
      opts = opts || {};
      var cfg = window.WPAT_CONFIG || {};
      var demoHint = WPAPI.isDemo && opts.demoUser
        ? '<div class="wp-alert wp-alert-warn" style="margin-bottom:1rem">โหมดเดโม — ใช้บัญชี <b>' + WPUI.esc(opts.demoUser) + '</b> รหัสผ่าน <b>demo1234</b></div>' : '';
      container.innerHTML =
        '<div style="position:relative;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1.25rem;background:#F8FAFC">' +
        '<div style="position:absolute;left:.6rem;top:.6rem">' + WPUI.navButtons('index.html') + '</div>' +
        '<form class="wp-card" style="width:100%;max-width:400px;padding:1.6rem" autocomplete="on">' +
        '<div style="text-align:center;margin-bottom:1.1rem">' +
        '<img src="' + WPUI.esc(cfg.LOGO || 'assets/logo-wpat.png') + '" alt="W PAT CO.,LTD." style="width:92px;height:92px;object-fit:contain;margin:0 auto .4rem">' +
        '<h1 style="font-size:1.2rem;font-weight:600;color:#0B234A;margin:0">' + WPUI.esc(opts.title || 'เข้าสู่ระบบ') + '</h1>' +
        '<div class="wp-muted" style="font-size:.9rem">' + WPUI.esc(opts.subtitle || cfg.COMPANY_NAME || '') + '</div></div>' +
        demoHint +
        '<div class="wp-field"><label class="wp-label" for="wp-login-user">ชื่อผู้ใช้</label>' +
        '<input class="wp-input" id="wp-login-user" name="username" autocomplete="username" autocapitalize="none" required></div>' +
        '<div class="wp-field"><label class="wp-label" for="wp-login-pass">รหัสผ่าน</label>' +
        '<input class="wp-input" id="wp-login-pass" name="password" type="password" autocomplete="current-password" required></div>' +
        '<div class="wp-alert wp-alert-danger" data-err hidden style="margin-bottom:.8rem"></div>' +
        '<button class="wp-btn wp-btn-gold wp-btn-block wp-btn-lg" type="submit">เข้าสู่ระบบ</button>' +
        '<p class="wp-muted" style="font-size:.8rem;text-align:center;margin:1rem 0 0">สำหรับพนักงานเท่านั้น • <a href="index.html" style="color:#0B234A;text-decoration:underline">กลับหน้าลูกค้า</a></p>' +
        '</form></div>';
      var form = container.querySelector('form');
      var errBox = container.querySelector('[data-err]');
      if (WPAPI.isDemo && opts.demoUser) {
        form.username.value = opts.demoUser;
        form.password.value = 'demo1234';
      }
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        errBox.hidden = true;
        var btn = form.querySelector('button[type=submit]');
        WPUI.busy(btn, WPAuth.staffLogin(form.username.value.trim(), form.password.value).then(function (s) {
          var role = s.user.role;
          if (opts.roles && opts.roles.indexOf(role) < 0) {
            var page = PAGE_OF_ROLE[role];
            WPAuth.logout();
            throw { message: 'บัญชีนี้เป็นของ' + (ROLE_LABEL[role] || role) + ' ไม่มีสิทธิ์ใช้หน้านี้' + (page ? ' — กรุณาเข้าที่หน้า ' + page : '') };
          }
          if (opts.onSuccess) opts.onSuccess(s.user);
        })).catch(function (e) {
          errBox.textContent = e.message || 'เข้าสู่ระบบไม่สำเร็จ';
          errBox.hidden = false;
        });
      });
      setTimeout(function () { (form.username.value ? form.password : form.username).focus(); }, 50);
    }
  };
})();
