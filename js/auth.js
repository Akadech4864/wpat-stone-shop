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
  var REMEMBER = 'wpat_staff_remember';   // ชื่อผู้ใช้ของคนที่ติ๊ก "จดจำฉันไว้" (ไม่เก็บรหัสผ่าน)
  function remembered() { try { return localStorage.getItem(REMEMBER) || ''; } catch (e) { return ''; } }
  function setRemembered(u) {
    try { if (u) localStorage.setItem(REMEMBER, u); else localStorage.removeItem(REMEMBER); } catch (e) { /* โหมดส่วนตัว */ }
  }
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

    staffLogin: function (username, password, remember) {
      return WPAPI.call('auth.staffLogin', { username: username, password: password, remember: remember === true }, { noToken: true }).then(function (s) {
        setRemembered(remember === true ? username : '');
        return write(s);
      });
    },
    memberLogin: function (phone, password) {
      return WPAPI.call('auth.memberLogin', { phone: phone, password: password }, { noToken: true }).then(write);
    },
    memberRegister: function (data) {
      return WPAPI.call('auth.memberRegister', data, { noToken: true }).then(write);
    },
    emailLogin: function (email, code) {
      return WPAPI.call('auth.emailLogin', { email: email, code: code }, { noToken: true }).then(write);
    },
    /** ขอรหัส 6 หลักทางอีเมลเพื่อตั้งรหัสผ่านใหม่ (id = ชื่อผู้ใช้ / เบอร์โทร / อีเมล) */
    forgot: function (id) { return WPAPI.call('auth.forgot', { realm: realm, id: id }, { noToken: true }); },
    resetPassword: function (id, code, pw, remember) {
      return WPAPI.call('auth.resetPassword', { realm: realm, id: id, code: code, new_password: pw, remember: remember === true }, { noToken: true }).then(write);
    },
    CODE_INPUT: '<input class="wp-input wp-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" aria-label="รหัส 6 หลัก">',

    /** หน้าต่างผูกอีเมลไว้กู้รหัสผ่าน — opts { needPassword, current, onDone(result) } */
    linkEmailModal: function (opts) {
      var self = this, email = '', sent = false;
      var m = WPUI.modal({ title: opts.current ? 'เปลี่ยนอีเมล' : 'เพิ่มอีเมลกู้รหัสผ่าน', html: '<form data-le></form>' });
      var f = m.body.querySelector('form');
      function err(e) { WPUI.toast((e && e.message) || 'เกิดข้อผิดพลาด', 'error'); }
      function draw() {
        f.innerHTML = sent
          ? '<p class="wp-muted" style="margin:0 0 .6rem">ส่งรหัสไปที่ ' + WPUI.esc(email) + '</p><div class="wp-field">' + self.CODE_INPUT + '</div><button class="wp-btn wp-btn-gold wp-btn-block">ยืนยัน</button>'
          : '<div class="wp-field"><label class="wp-label" for="le-mail">อีเมล</label><input class="wp-input" id="le-mail" name="email" type="email" autocomplete="email" maxlength="120"></div>' +
            (opts.needPassword ? '<div class="wp-field"><label class="wp-label" for="le-pass">รหัสผ่านปัจจุบัน</label><input class="wp-input" id="le-pass" name="password" type="password" autocomplete="current-password"></div>' : '') +
            '<button class="wp-btn wp-btn-gold wp-btn-block">ส่งรหัสยืนยัน</button>';
        setTimeout(function () { (f.code || f.email).focus(); }, 50);
      }
      f.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var b = f.querySelector('button:not([type="button"])');
        if (!sent) {
          email = f.email.value.trim();
          WPUI.busy(b, WPAPI.call('auth.linkEmail', { email: email, password: f.password ? f.password.value : '' })).then(function () { sent = true; draw(); }, err);
        } else {
          WPUI.busy(b, WPAPI.call('auth.linkEmailConfirm', { code: f.code.value })).then(function (r) {
            m.close();
            var s = read();
            if (s && r.user) { s.user = r.user; write(s); }
            if (s && r.member) { s.member = r.member; write(s); }
            WPUI.toast('ผูกอีเมลแล้ว', 'ok');
            if (opts.onDone) opts.onDone(r);
          }, err);
        }
      });
      draw();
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
        '<label class="wp-remember"><input type="checkbox" name="remember"><span>จดจำฉันไว้ 30 วัน</span></label>' +
        '<div class="wp-alert wp-alert-danger" data-err hidden style="margin-bottom:.8rem"></div>' +
        '<button class="wp-btn wp-btn-gold wp-btn-block wp-btn-lg" type="submit">เข้าสู่ระบบ</button>' +
        '<div style="text-align:center;margin-top:.4rem"><button class="wp-link" type="button" data-forgot>ลืมรหัสผ่าน?</button></div>' +
        '<p class="wp-muted" style="font-size:.8rem;text-align:center;margin:.3rem 0 0">สำหรับพนักงานเท่านั้น • <a href="index.html" style="color:#0B234A;text-decoration:underline">กลับหน้าลูกค้า</a></p>' +
        '</form></div>';
      var form = container.querySelector('form');
      var errBox = container.querySelector('[data-err]');
      if (remembered()) {
        form.username.value = remembered();
        form.remember.checked = true;
      }
      if (WPAPI.isDemo && opts.demoUser) {
        form.username.value = opts.demoUser;
        form.password.value = 'demo1234';
      }
      /** เข้าระบบสำเร็จ: ตรวจว่าบทบาทใช้หน้านี้ได้ */
      function enter(s) {
        var role = s.user.role;
        if (opts.roles && opts.roles.indexOf(role) < 0) {
          var page = PAGE_OF_ROLE[role];
          WPAuth.logout();
          throw { message: 'บัญชีนี้เป็นของ' + (ROLE_LABEL[role] || role) + ' ไม่มีสิทธิ์ใช้หน้านี้' + (page ? ' — กรุณาเข้าที่หน้า ' + page : '') };
        }
        if (opts.onSuccess) opts.onSuccess(s.user);
      }
      form.querySelector('[data-forgot]').addEventListener('click', function () {
        var id = form.username.value.trim(), sent = false;
        var m = WPUI.modal({ title: 'ลืมรหัสผ่าน', html: '<form></form>' });
        var f = m.body.querySelector('form');
        function fail(e) { WPUI.toast((e && e.message) || 'เกิดข้อผิดพลาด', 'error'); }
        function draw() {
          f.innerHTML = sent
            ? '<p class="wp-muted" style="margin:0 0 .6rem">ถ้าบัญชีนี้มีอีเมล ระบบส่งรหัส 6 หลักไปแล้ว (ดูในอีเมลขยะด้วย)</p><div class="wp-field">' + WPAuth.CODE_INPUT + '</div>' +
              '<div class="wp-field"><label class="wp-label" for="fg-pass">รหัสผ่านใหม่</label><input class="wp-input" id="fg-pass" name="password" type="password" autocomplete="new-password" placeholder="8 ตัวขึ้นไป"></div>' +
              '<button class="wp-btn wp-btn-gold wp-btn-block wp-btn-lg">ตั้งรหัสใหม่และเข้าสู่ระบบ</button>'
            : '<div class="wp-field"><label class="wp-label" for="fg-id">ชื่อผู้ใช้ หรืออีเมล</label><input class="wp-input" id="fg-id" name="account" autocapitalize="none" autocomplete="username" value="' + WPUI.esc(id) + '"></div>' +
              '<button class="wp-btn wp-btn-gold wp-btn-block wp-btn-lg">ส่งรหัสไปอีเมล</button>';
          setTimeout(function () { (f.code || f.account).focus(); }, 50);
        }
        f.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var b = f.querySelector('button:not([type="button"])');
          if (!sent) {
            id = f.account.value.trim();
            WPUI.busy(b, WPAuth.forgot(id)).then(function () { sent = true; draw(); }, fail);
          } else {
            WPUI.busy(b, WPAuth.resetPassword(id, f.code.value, f.password.value, form.remember.checked)).then(function (s) {
              if (form.remember.checked) setRemembered(s.user.username);
              m.close();
              WPUI.toast('ตั้งรหัสผ่านใหม่แล้ว', 'ok');
              enter(s);
            }).catch(fail);
          }
        });
        draw();
      });
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        errBox.hidden = true;
        var btn = form.querySelector('button[type=submit]');
        WPUI.busy(btn, WPAuth.staffLogin(form.username.value.trim(), form.password.value, form.remember.checked).then(enter)).catch(function (e) {
          errBox.textContent = e.message || 'เข้าสู่ระบบไม่สำเร็จ';
          errBox.hidden = false;
        });
      });
      setTimeout(function () { (form.username.value ? form.password : form.username).focus(); }, 50);
    }
  };
})();
