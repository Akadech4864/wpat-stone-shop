/* สร้างอัตโนมัติด้วย tools/build-demo.js — ห้ามแก้ไขไฟล์นี้โดยตรง */
(function (root) {
/**
 * gas-shim.js — ตัวจำลองบริการของ Google Apps Script (SpreadsheetApp, DriveApp, CacheService ฯลฯ)
 * ใช้ 2 ที่:
 *   1) โหมดเดโมบนเบราว์เซอร์ (web/js/demo-backend.js) — รันโค้ด Backend จริงทั้งชุดในเบราว์เซอร์
 *      ข้อมูลเก็บใน localStorage ของเครื่องผู้ใช้ ไม่ได้ส่งออกไปที่ใด
 *   2) การทดสอบบนเครื่อง (tools/test-backend.js) ด้วย Node.js
 * ไฟล์นี้ไม่ถูกนำขึ้น Google Apps Script
 */
function createGasShim(root) {
  var isNode = typeof window === 'undefined';
  var STORE_KEY = 'wpat_demo_db_v2';   // เพิ่มเลขรุ่นเมื่อโครงสร้างชีต/ค่าตั้งต้นเปลี่ยน — เบราว์เซอร์ที่มีข้อมูลเดโมรุ่นเก่าจะสร้างใหม่เอง
  var OLD_STORE_KEYS = ['wpat_demo_db_v1'];
  var FILE_PREFIX = 'wpat_demo_file_';
  var state = { sheets: {}, order: [], props: {}, folders: {}, files: {}, seq: 1, outbox: [] };
  var memFiles = {};

  function load() {
    if (isNode) return false;
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) { state = JSON.parse(raw); return true; }
      // ยังไม่มีข้อมูลรุ่นปัจจุบัน: ล้างข้อมูลเดโมรุ่นเก่าและไฟล์ที่ค้างอยู่ (คืนพื้นที่ localStorage)
      var stale = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (OLD_STORE_KEYS.indexOf(k) >= 0 || k.indexOf(FILE_PREFIX) === 0) stale.push(k);
      }
      stale.forEach(function (k2) { localStorage.removeItem(k2); });
    } catch (e) { /* ignore */ }
    return false;
  }
  function save() {
    if (isNode) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { console.warn('[demo] บันทึกข้อมูลไม่สำเร็จ', e); }
  }
  function wipe() {
    state = { sheets: {}, order: [], props: {}, folders: {}, files: {}, seq: 1, outbox: [] };
    memFiles = {};
    if (isNode) return;
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k === STORE_KEY || k.indexOf(FILE_PREFIX) === 0) keys.push(k);
      }
      keys.forEach(function (k2) { localStorage.removeItem(k2); });
    } catch (e) { /* ignore */ }
  }
  function nextId(prefix) { return prefix + '_' + (state.seq++) + '_' + Math.random().toString(36).slice(2, 8); }

  function putContent(id, content) {
    memFiles[id] = content;
    if (isNode) return;
    try { localStorage.setItem(FILE_PREFIX + id, content); } catch (e) { /* เต็ม: เก็บในหน่วยความจำแทน */ }
  }
  function getContent(id) {
    if (memFiles[id] !== undefined) return memFiles[id];
    if (isNode) return null;
    try { return localStorage.getItem(FILE_PREFIX + id); } catch (e) { return null; }
  }

  /* ------------------------------ Base64 / UTF-8 / SHA-256 ------------------------------ */
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function utf8Bytes(str) {
    var out = [];
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      var c = str.codePointAt(i);
      if (c > 0xFFFF) i++;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function utf8String(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += '%' + ('0' + bytes[i].toString(16)).slice(-2);
    try { return decodeURIComponent(s); } catch (e) { return String.fromCharCode.apply(null, bytes); }
  }
  function unsigned(bytes) { return Array.prototype.map.call(bytes, function (b) { return (b + 256) % 256; }); }
  function signed(bytes) { return bytes.map(function (b) { return b > 127 ? b - 256 : b; }); }
  function b64encode(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      var n = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (b === undefined ? '=' : B64[(n >> 6) & 63]) + (c === undefined ? '=' : B64[n & 63]);
    }
    return out;
  }
  function b64decode(str) {
    str = String(str).replace(/[^A-Za-z0-9+\/]/g, '');
    var out = [];
    for (var i = 0; i < str.length; i += 4) {
      var n = (B64.indexOf(str[i]) << 18) | (B64.indexOf(str[i + 1]) << 12) |
        ((i + 2 < str.length ? B64.indexOf(str[i + 2]) : 0) << 6) | (i + 3 < str.length ? B64.indexOf(str[i + 3]) : 0);
      out.push((n >> 16) & 255);
      if (i + 2 < str.length) out.push((n >> 8) & 255);
      if (i + 3 < str.length) out.push(n & 255);
    }
    return out;
  }
  var K = [];
  (function () {
    var n = 2, count = 0;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (count < 64) {
      var prime = true;
      for (var f = 2; f * f <= n; f++) if (n % f === 0) { prime = false; break; }
      if (prime) { K[count++] = frac(Math.pow(n, 1 / 3)); }
      n++;
    }
  })();
  function sha256(bytes) {
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var msg = bytes.slice();
    var bitLen = msg.length * 8;
    msg.push(0x80);
    while (msg.length % 64 !== 56) msg.push(0);
    var hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
    msg.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var w = new Array(64);
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (var i = 0; i < msg.length; i += 64) {
      for (var t = 0; t < 16; t++) w[t] = (msg[i + t * 4] << 24) | (msg[i + t * 4 + 1] << 16) | (msg[i + t * 4 + 2] << 8) | msg[i + t * 4 + 3];
      for (t = 16; t < 64; t++) {
        var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f2 = h[5], g = h[6], hh = h[7];
      for (t = 0; t < 64; t++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f2) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[t] + w[t]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var mj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + mj) | 0;
        hh = g; g = f2; f2 = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f2) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    var out = [];
    h.forEach(function (x) { out.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); });
    return out;
  }

  /* ------------------------------ Blob ------------------------------ */
  function GBlob(bytes, type, name) { this._b = bytes; this._t = type || 'application/octet-stream'; this._n = name || 'blob'; }
  GBlob.prototype.getBytes = function () { return signed(this._b); };
  GBlob.prototype.getContentType = function () { return this._t; };
  GBlob.prototype.getName = function () { return this._n; };
  GBlob.prototype.setName = function (n) { this._n = n; return this; };
  GBlob.prototype.getDataAsString = function () { return utf8String(this._b); };
  GBlob.prototype.getAs = function (type) { var b = new GBlob(this._b, type, this._n); b._html = this._t === 'text/html'; return b; };

  /* ------------------------------ Utilities ------------------------------ */
  var Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF-8' },
    formatDate: function (date, tz, pattern) {
      var d = new Date(date.getTime() + 7 * 3600000); // Asia/Bangkok (UTC+7)
      function p2(n) { return ('0' + n).slice(-2); }
      return String(pattern).replace(/yyyy|yy|MM|M|dd|d|HH|H|mm|ss|u/g, function (tok) {
        switch (tok) {
          case 'yyyy': return String(d.getUTCFullYear());
          case 'yy': return p2(d.getUTCFullYear() % 100);
          case 'MM': return p2(d.getUTCMonth() + 1);
          case 'M': return String(d.getUTCMonth() + 1);
          case 'dd': return p2(d.getUTCDate());
          case 'd': return String(d.getUTCDate());
          case 'HH': return p2(d.getUTCHours());
          case 'H': return String(d.getUTCHours());
          case 'mm': return p2(d.getUTCMinutes());
          case 'ss': return p2(d.getUTCSeconds());
          case 'u': return String(d.getUTCDay() === 0 ? 7 : d.getUTCDay());
        }
        return tok;
      });
    },
    computeDigest: function (alg, value) {
      var bytes = typeof value === 'string' ? utf8Bytes(value) : unsigned(value);
      return signed(sha256(bytes));
    },
    getUuid: function () {
      var c = (typeof crypto !== 'undefined') ? crypto : null;
      if (c && c.randomUUID) return c.randomUUID();
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (ch) {
        var r = Math.random() * 16 | 0;
        return (ch === 'x' ? r : (r & 3 | 8)).toString(16);
      });
    },
    base64Encode: function (v) { return b64encode(typeof v === 'string' ? utf8Bytes(v) : unsigned(v)); },
    base64Decode: function (s) {
      if (/[^A-Za-z0-9+\/=\s]/.test(String(s))) throw new Error('invalid base64');
      return signed(b64decode(s));
    },
    newBlob: function (data, type, name) {
      return new GBlob(typeof data === 'string' ? utf8Bytes(data) : unsigned(data), type, name);
    }
  };

  /* ------------------------------ SpreadsheetApp ------------------------------ */
  function display(v) {
    if (typeof v === 'string' && v.indexOf('=HYPERLINK(') === 0) {
      var m = v.match(/^=HYPERLINK\("[^"]*","([^"]*)"\)$/);
      return m ? m[1] : v;
    }
    return v === undefined || v === null ? '' : v;
  }
  function Range(sheet, r, c, nr, nc) { this.s = sheet; this.r = r; this.c = c; this.nr = nr || 1; this.nc = nc || 1; }
  Range.prototype.getValues = function () {
    var rows = this.s._rows(), out = [];
    for (var i = 0; i < this.nr; i++) {
      var row = rows[this.r - 1 + i] || [], line = [];
      for (var j = 0; j < this.nc; j++) line.push(display(row[this.c - 1 + j]));
      out.push(line);
    }
    return out;
  };
  Range.prototype.getValue = function () { return this.getValues()[0][0]; };
  Range.prototype.setValues = function (vals) {
    var rows = this.s._rows();
    for (var i = 0; i < vals.length; i++) {
      while (rows.length < this.r + i) rows.push([]);
      var row = rows[this.r - 1 + i];
      for (var j = 0; j < vals[i].length; j++) {
        while (row.length < this.c - 1 + j) row.push('');
        row[this.c - 1 + j] = vals[i][j];
      }
    }
    return this;
  };
  Range.prototype.setValue = function (v) {
    var vals = [];
    for (var i = 0; i < this.nr; i++) { var line = []; for (var j = 0; j < this.nc; j++) line.push(v); vals.push(line); }
    return this.setValues(vals);
  };
  ['setBackground', 'setFontColor', 'setFontWeight', 'setHorizontalAlignment', 'setVerticalAlignment', 'setWrap',
    'setNumberFormat', 'setDataValidation', 'setNote'].forEach(function (fn) {
    Range.prototype[fn] = function () { return this; };
  });
  Range.prototype.getSheet = function () { return this.s; };
  Range.prototype.getRow = function () { return this.r; };
  Range.prototype.getColumn = function () { return this.c; };
  Range.prototype.getLastColumn = function () { return this.c + this.nc - 1; };
  Range.prototype.getNumRows = function () { return this.nr; };
  Range.prototype.getNumColumns = function () { return this.nc; };

  function Sheet(name) { this._name = name; }
  Sheet.prototype._rows = function () { return state.sheets[this._name].rows; };
  Sheet.prototype.getName = function () { return this._name; };
  Sheet.prototype.getLastRow = function () { return this._rows().length; };
  Sheet.prototype.getLastColumn = function () { return this._rows().reduce(function (m, r) { return Math.max(m, r.length); }, 0); };
  Sheet.prototype.getMaxRows = function () { return Math.max(this._rows().length, 1000); };
  Sheet.prototype.getMaxColumns = function () { return Math.max(this.getLastColumn(), 60); };
  Sheet.prototype.insertColumnsAfter = function () { return this; };
  Sheet.prototype.appendRow = function (arr) { this._rows().push(arr.slice()); return this; };
  Sheet.prototype.deleteRow = function (i) { this._rows().splice(i - 1, 1); return this; };
  Sheet.prototype.getDataRange = function () { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); };
  Sheet.prototype.getRange = function (r, c, nr, nc) { return new Range(this, r, c, nr, nc); };
  ['setRowHeight', 'setFrozenRows', 'setTabColor', 'setColumnWidth'].forEach(function (fn) {
    Sheet.prototype[fn] = function () { return this; };
  });

  var spreadsheet = {
    getId: function () { return 'DEMO_SPREADSHEET'; },
    getSheetByName: function (n) { return state.sheets[n] ? new Sheet(n) : null; },
    insertSheet: function (n) { state.sheets[n] = { rows: [] }; state.order.push(n); return new Sheet(n); },
    getSheets: function () { return state.order.map(function (n) { return new Sheet(n); }); },
    deleteSheet: function (s) { delete state.sheets[s._name]; state.order = state.order.filter(function (n) { return n !== s._name; }); }
  };
  function validationBuilder() {
    var b = {};
    ['requireValueInList', 'setAllowInvalid', 'setHelpText'].forEach(function (fn) { b[fn] = function () { return b; }; });
    b.build = function () { return {}; };
    return b;
  }
  var SpreadsheetApp = {
    getActiveSpreadsheet: function () { return spreadsheet; },
    openById: function () { return spreadsheet; },
    flush: function () { save(); },
    getUi: function () { throw new Error('ไม่มี UI ในโหมดจำลอง'); },
    newDataValidation: validationBuilder
  };

  /* ------------------------------ Properties / Cache / Lock ------------------------------ */
  var PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return Object.prototype.hasOwnProperty.call(state.props, k) ? state.props[k] : null; },
        setProperty: function (k, v) { state.props[k] = String(v); save(); },
        getProperties: function () { var o = {}; for (var k in state.props) o[k] = state.props[k]; return o; }
      };
    }
  };
  var cacheMap = {};
  var cacheObj = {
    get: function (k) { var e = cacheMap[k]; if (!e) return null; if (e.exp < Date.now()) { delete cacheMap[k]; return null; } return e.v; },
    put: function (k, v, ttl) { cacheMap[k] = { v: String(v), exp: Date.now() + (ttl || 600) * 1000 }; },
    remove: function (k) { delete cacheMap[k]; },
    removeAll: function (keys) { keys.forEach(function (k) { delete cacheMap[k]; }); }
  };
  var CacheService = { getScriptCache: function () { return cacheObj; } };
  var LockService = { getScriptLock: function () { return { tryLock: function () { return true; }, releaseLock: function () { } }; } };

  /* ------------------------------ DriveApp ------------------------------ */
  function iter(list) { var i = 0; return { hasNext: function () { return i < list.length; }, next: function () { return list[i++]; } }; }
  function GFile(id) { this.id = id; }
  GFile.prototype.getId = function () { return this.id; };
  GFile.prototype.getName = function () { return state.files[this.id].name; };
  GFile.prototype.getSize = function () { return state.files[this.id].size; };
  GFile.prototype.setSharing = function () { return this; };
  GFile.prototype.getBlob = function () {
    var meta = state.files[this.id];
    var content = getContent(this.id) || '';
    var m = content.match(/^data:([^;]+);base64,(.*)$/);
    if (m) return new GBlob(b64decode(m[2]), m[1], meta.name);
    return new GBlob(utf8Bytes(content), meta.mime, meta.name);
  };
  function GFolder(id) { this.id = id; }
  GFolder.prototype.getId = function () { return this.id; };
  GFolder.prototype.getUrl = function () { return 'demo://drive/' + this.id; };
  GFolder.prototype.isTrashed = function () { return false; };
  GFolder.prototype.getFoldersByName = function (name) {
    var pid = this.id;
    return iter(Object.keys(state.folders).filter(function (k) { return state.folders[k].parent === pid && state.folders[k].name === name; })
      .map(function (k) { return new GFolder(k); }));
  };
  GFolder.prototype.createFolder = function (name) {
    var id = nextId('FOLDER');
    state.folders[id] = { name: name, parent: this.id };
    return new GFolder(id);
  };
  GFolder.prototype.getFilesByName = function (name) {
    var pid = this.id;
    return iter(Object.keys(state.files).filter(function (k) { return state.files[k].folder === pid && state.files[k].name === name; })
      .map(function (k) { return new GFile(k); }));
  };
  GFolder.prototype.createFile = function (blob) {
    var id = nextId('FILE');
    var isHtml = blob._html === true;
    state.files[id] = { name: blob._n, mime: blob._t, size: blob._b.length, folder: this.id, html: isHtml };
    putContent(id, isHtml ? utf8String(blob._b) : 'data:' + blob._t + ';base64,' + b64encode(blob._b));
    return new GFile(id);
  };
  var DriveApp = {
    Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' },
    Permission: { VIEW: 'VIEW' },
    createFolder: function (name) { var id = nextId('FOLDER'); state.folders[id] = { name: name, parent: '' }; return new GFolder(id); },
    getFolderById: function (id) { if (!state.folders[id]) throw new Error('ไม่พบโฟลเดอร์'); return new GFolder(id); },
    getFileById: function (id) { if (!state.files[id]) throw new Error('ไม่พบไฟล์'); return new GFile(id); }
  };

  /* ------------------------------ UrlFetchApp ------------------------------ */
  function response(code, text, blob) {
    return {
      getResponseCode: function () { return code; },
      getContentText: function () { return text || ''; },
      getBlob: function () { return blob || new GBlob(utf8Bytes(text || ''), 'text/plain', 'response'); }
    };
  }
  function fetchLocal(rel) {
    var binary = /\.(png|jpg|jpeg|webp)$/i.test(rel);
    try {
      if (isNode) {
        var fs = require('fs'), path = require('path');
        var file = path.join(root.__WPAT_WEB_ROOT || '.', rel);
        if (!fs.existsSync(file)) return response(404, '');
        var buf = fs.readFileSync(file);
        if (binary) return response(200, '', new GBlob(Array.prototype.slice.call(buf), 'image/png', rel));
        return response(200, buf.toString('utf8'));
      }
      var xhr = new XMLHttpRequest();
      xhr.open('GET', rel, false);
      if (binary) xhr.overrideMimeType('text/plain; charset=x-user-defined');
      xhr.send(null);
      if (xhr.status !== 200) return response(xhr.status || 404, '');
      if (binary) {
        var bytes = [];
        for (var i = 0; i < xhr.responseText.length; i++) bytes.push(xhr.responseText.charCodeAt(i) & 255);
        return response(200, '', new GBlob(bytes, /\.png$/i.test(rel) ? 'image/png' : 'image/jpeg', rel));
      }
      return response(200, xhr.responseText);
    } catch (e) {
      return response(404, '');
    }
  }
  var UrlFetchApp = {
    fetch: function (url, opts) {
      url = String(url);
      if (/^https:\/\/api(-data)?\.line\.me\//.test(url)) {
        if (/oauth2/.test(url)) return response(400, '{"error":"demo"}');
        var apiPath = url.replace(/^https:\/\/api(-data)?\.line\.me/, '');
        if (String((opts && opts.method) || 'get').toLowerCase() === 'get') {
          // ข้อมูลกลุ่ม/โควตาแบบจำลอง (ไม่ลงกล่อง "LINE ที่ระบบส่ง"): กลุ่มเดโมมีสมาชิก 3 คน ชื่อกลุ่ม = รหัสกลุ่ม
          var gm = apiPath.match(/^\/v2\/bot\/group\/([^/]+)\/(summary|members\/count)$/);
          if (gm) {
            var gid = decodeURIComponent(gm[1]);
            return response(200, JSON.stringify(gm[2] === 'summary' ? { groupId: gid, groupName: gid } : { count: 3 }));
          }
          if (apiPath === '/v2/bot/message/quota') return response(200, '{"type":"limited","value":300}');
          if (apiPath === '/v2/bot/message/quota/consumption') return response(200, JSON.stringify({ totalUsage: state.lineUsage || 0 }));
          return response(404, '{}');
        }
        var payload = null;
        try { payload = JSON.parse((opts && opts.payload) || 'null'); } catch (e) { payload = null; }
        // นับโควตาแบบเดียวกับ LINE: Push/Multicast นับตามจำนวนผู้รับ (ส่งเข้ากลุ่ม = จำนวนสมาชิก) ส่วน Reply ไม่นับ
        if (payload && /\/message\/(push|multicast)$/.test(apiPath)) {
          var to = payload.to;
          state.lineUsage = (state.lineUsage || 0) + (Array.isArray(to) ? to.length : (/^U/.test(String(to)) ? 1 : 3));
        }
        state.outbox.push({ at: Date.now(), api: apiPath, payload: payload });
        if (state.outbox.length > 40) state.outbox = state.outbox.slice(-40);
        return response(200, '{}');
      }
      var base = root.__WPAT_DEMO_BASE || '';
      if (base && url.indexOf(base + '/') === 0) return fetchLocal(url.substring(base.length + 1));
      return response(404, '');
    }
  };

  /* ------------------------------ อื่น ๆ ------------------------------ */
  function chain() {
    var c = {};
    ['timeBased', 'everyHours', 'atHour', 'nearMinute', 'everyDays', 'inTimezone', 'forSpreadsheet', 'onEdit'].forEach(function (fn) { c[fn] = function () { return c; }; });
    c.create = function () { return {}; };
    return c;
  }
  var ScriptApp = { getProjectTriggers: function () { return []; }, deleteTrigger: function () { }, newTrigger: chain };
  var ContentService = {
    MimeType: { JSON: 'JSON' },
    createTextOutput: function (s) { return { _c: s, setMimeType: function () { return this; }, getContent: function () { return this._c; } }; }
  };
  var MailApp = { getRemainingDailyQuota: function () { return root.__WPAT_MAIL_QUOTA === undefined ? 100 : root.__WPAT_MAIL_QUOTA; }, sendEmail: function (m) { state.outbox.push({ at: Date.now(), api: 'email', payload: m }); } };
  var Logger = { log: function () { } };

  return {
    SpreadsheetApp: SpreadsheetApp, DriveApp: DriveApp, PropertiesService: PropertiesService, CacheService: CacheService,
    LockService: LockService, Utilities: Utilities, UrlFetchApp: UrlFetchApp, ScriptApp: ScriptApp,
    ContentService: ContentService, MailApp: MailApp, Logger: Logger,
    _demo: {
      load: load, save: save, wipe: wipe,
      state: function () { return state; },
      fileMeta: function (id) { return state.files[id] || null; },
      fileContent: getContent
    }
  };
}


if (typeof window !== 'undefined' && !root.__WPAT_DEMO_BASE) {
  root.__WPAT_DEMO_BASE = location.origin + location.pathname.replace(/\/[^\/]*$/, '');
}
var __S = createGasShim(root);
var SpreadsheetApp = __S.SpreadsheetApp, DriveApp = __S.DriveApp, PropertiesService = __S.PropertiesService,
    CacheService = __S.CacheService, LockService = __S.LockService, Utilities = __S.Utilities,
    UrlFetchApp = __S.UrlFetchApp, ScriptApp = __S.ScriptApp, ContentService = __S.ContentService,
    MailApp = __S.MailApp, Logger = __S.Logger;

/* ===================== gas/Config.gs ===================== */
/**
 * ============================================================================
 *  W PAT CO., LTD. — ระบบบริหารจัดการร้านค้าขายหินก่อสร้างครบวงจร
 *  Config.gs — ค่าคงที่กลาง, Schema ฐานข้อมูล 15 ชีต และฟังก์ชันพื้นฐานที่ทุกไฟล์ใช้ร่วมกัน
 * ============================================================================
 *  หมายเหตุด้านความปลอดภัย
 *  - ค่าลับ (LINE Token, Pepper รหัสผ่าน, Webhook Secret) เก็บใน Script Properties เท่านั้น
 *    ห้ามเก็บลงชีต Settings_Templates
 *  - ค่าตั้งต้นทั่วไป / Feature Flags เก็บในชีต Settings_Templates
 */

var APP = {
  NAME: 'W PAT Stone System',
  VERSION: '1.0.0',
  // Google Sheets ฐานข้อมูล (ไฟล์ "WEB APP W PAT") — ใช้เมื่อสคริปต์เป็นแบบ Standalone ไม่ได้ผูกกับชีต
  DEFAULT_SPREADSHEET_ID: '',
  TZ: 'Asia/Bangkok',
  HASH_ITERATIONS: 200,            // จำนวนรอบ SHA-256 (Key stretching)
  SESSION_HOURS_STAFF: 12,         // อายุ Session แอดมิน/โรงโม่/คนขับ
  SESSION_DAYS_REMEMBER: 30,       // อายุ Session พนักงานที่ติ๊ก "จดจำฉันไว้"
  SESSION_DAYS_MEMBER: 30,         // อายุ Session ลูกค้าสมาชิก
  MAX_UPLOAD_BYTES: 8 * 1024 * 1024,
  LOGIN_MAX_FAILS: 5,              // ล็อกชั่วคราวเมื่อใส่รหัสผิดเกินกำหนด
  LOGIN_LOCK_SECONDS: 900,
  DEVICE_HISTORY_MAX: 30,          // จำนวนออเดอร์สูงสุดในประวัติตามเครื่อง / การดึงข้อมูลเดิมด้วยเบอร์โทร
  DEVICE_HISTORY_MISS_LIMIT: 60,   // รหัสออเดอร์ที่ไม่มีจริงรวมทั้งระบบใน 10 นาที ก่อนพักบริการประวัติตามเครื่อง
  RECALL_GLOBAL_FAIL_LIMIT: 40     // ยืนยันตัวตนผิดรวมทั้งระบบใน 10 นาที ก่อนพักบริการดึงข้อมูลเดิม
};

var SHEET = {
  PRODUCTS: 'Products',
  QUARRIES: 'Quarries',
  MEMBERS: 'Members',
  ORDERS: 'Orders',
  ITEMS: 'Order_Items',
  PAYMENTS: 'Payments',
  DOCUMENTS: 'Documents',
  PICKUPS: 'Quarry_Pickups',
  HISTORY: 'Order_Status_History',
  FILES: 'Drive_Files_Index',
  USERS: 'Users_Admin',
  SESSIONS: 'Sessions',
  FAQ: 'Chatbot_FAQ',
  POINTS: 'Points_Ledger',
  LEDGER: 'Account_Ledger',
  SETTINGS: 'Settings_Templates'
};

var STATUS = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  CONFIRMED: 'CONFIRMED',
  SLIP_UPLOADED: 'SLIP_UPLOADED',
  PAID_RECEIPT: 'PAID_RECEIPT',
  PICKUP_ISSUED: 'PICKUP_ISSUED',
  AT_QUARRY_LOADING: 'AT_QUARRY_LOADING',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED'
};

var STATUS_LABEL = {
  DRAFT: 'กำลังสร้างคำสั่งซื้อ',
  SUBMITTED: 'ส่งคำสั่งซื้อแล้ว',
  CONFIRMED: 'ยืนยันออเดอร์แล้ว รอชำระเงิน',
  SLIP_UPLOADED: 'แนบสลิปแล้ว รอตรวจสอบ',
  PAID_RECEIPT: 'ชำระเงินแล้ว กำลังออกเอกสาร',
  PICKUP_ISSUED: 'ออกใบเสร็จและใบสั่งของแล้ว',
  AT_QUARRY_LOADING: 'รถเข้าโรงโม่ / กำลังตักหิน',
  OUT_FOR_DELIVERY: 'กำลังจัดส่งถึงหน้างาน',
  COMPLETED: 'เสร็จสิ้น',
  CANCELLED: 'ยกเลิก'
};

var ROLE = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  COORDINATOR: 'COORDINATOR',
  QUARRY_STAFF: 'QUARRY_STAFF',
  DRIVER: 'DRIVER',
  MEMBER: 'MEMBER'
};

var DELIVERY = { SELF_PICKUP: 'SELF_PICKUP', STORE_DELIVERY: 'STORE_DELIVERY' };

/** โฟลเดอร์ Google Drive (คีย์ → ชื่อโฟลเดอร์) */
var DRIVE_FOLDERS = {
  SLIPS: '01_Payment_Slips',
  RECEIPTS: '02_Receipts_PDF',
  PICKUP: '03_Quarry_Pickup_Orders',
  DISPATCH: '04_Quarry_Dispatch_Notices',
  EVIDENCE: '05_Weighbridge_And_Delivery_Evidence',
  PRODUCTS: '06_Product_Images',
  TEMPLATES: '07_Templates_And_Assets',
  INVOICES: '08_Invoices_Billing_PDF'
};

/* ----------------------------------------------------------------------------
 * SCHEMA — โครงสร้างฐานข้อมูล 15 ชีต
 *   pk      : Primary Key
 *   cols    : ลำดับคอลัมน์ (หัวตาราง)
 *   num     : คอลัมน์ตัวเลข (จัดรูปแบบ #,##0.##)
 *   formula : คอลัมน์สูตร =HYPERLINK() (ต้องเป็นรูปแบบ General)
 *   enums   : Data Validation แบบ Dropdown
 *   คอลัมน์ที่เหลือทั้งหมดจัดรูปแบบเป็น Plain Text เพื่อกันเลข 0 นำหน้าหาย
 * -------------------------------------------------------------------------- */
var BOOL_ = ['TRUE', 'FALSE'];
var SCHEMA = {};

SCHEMA['Products'] = {
  pk: 'product_id',
  cols: ['product_id', 'sku', 'name', 'category', 'size_spec', 'unit', 'price_per_unit', 'min_order',
    'quarry_id', 'image_drive_id', 'image_url', 'is_active', 'is_deleted', 'updated_at',
    'description', 'cost_per_unit', 'sort_order', 'price_2', 'price_3', 'price_4'],
  num: ['price_per_unit', 'min_order', 'cost_per_unit', 'sort_order', 'price_2', 'price_3', 'price_4'],
  enums: { unit: ['ตัน', 'คิว'], is_active: BOOL_, is_deleted: BOOL_ }
};

SCHEMA['Quarries'] = {
  pk: 'quarry_id',
  cols: ['quarry_id', 'name', 'address', 'lat', 'lng', 'google_maps_url', 'contact_name',
    'contact_phone', 'operating_hours', 'truck_rules', 'is_active',
    'line_group_id', 'line_group_name'],   // กลุ่ม LINE ของโรงโม่ (ระบบกรอกให้เมื่อผูกกลุ่มจากหน้าแอดมิน)
  enums: { is_active: BOOL_ }
};

SCHEMA['Members'] = {
  pk: 'member_id',
  cols: ['member_id', 'customer_key', 'line_user_id', 'full_name', 'company_name', 'tax_id', 'phone',
    'password_hash', 'billing_address', 'default_delivery_address', 'saved_trucks_json',
    'total_orders_count', 'total_spent_amount', 'total_quantity_ordered', 'last_order_at',
    'customer_segment', 'admin_internal_notes', 'points_balance', 'tier', 'line_chat_mode',
    'is_registered_member', 'created_at', 'updated_at', 'customer_code', 'price_tier', 'tax_branch',
    'account_enabled', 'credit_limit', 'account_balance',
    'email', 'email_sig'],   // อีเมลที่ยืนยันแล้ว + ลายเซ็น (ดู RecoveryService.gs — แก้ในชีตโดยตรงจะใช้กู้รหัสไม่ได้)
  // account_*: เงินฝาก/เครดิตของลูกค้า (ดู MoneyService.gs) — ยอดคงเหลือระบบคำนวณจาก Account_Ledger
  num: ['total_orders_count', 'total_spent_amount', 'total_quantity_ordered', 'points_balance', 'price_tier', 'credit_limit', 'account_balance'],
  enums: {
    customer_segment: ['NEW', 'RETURNING', 'VIP'],
    line_chat_mode: ['BOT', 'HUMAN_MODE'],
    is_registered_member: BOOL_,
    account_enabled: BOOL_
  }
};

SCHEMA['Orders'] = {
  pk: 'order_id',
  cols: ['order_id', 'tracking_code', 'tracking_url', 'driver_pass_key', 'driver_pass_url', 'member_id',
    'customer_key', 'is_repeat_customer', 'previous_order_count', 'notify_line_user_id',
    'customer_name', 'company_name', 'tax_id', 'phone', 'delivery_type', 'delivery_address',
    'delivery_lat_lng', 'assigned_driver_id', 'quarry_id', 'truck_plate', 'driver_name',
    'driver_phone', 'scheduled_date', 'scheduled_time_slot', 'subtotal', 'delivery_fee', 'discount',
    'total_amount', 'payment_status', 'order_status', 'last_trigger_event', 'admin_notes',
    'is_deleted', 'created_at', 'updated_at', 'customer_note', 'billing_address', 'vat_amount',
    'tax_branch', 'price_tier',
    'tax_buyer_type',    // ผู้ซื้อบนใบกำกับภาษี: COMPANY = นิติบุคคล/ผู้ประกอบการจด VAT, PERSON = บุคคลธรรมดา, ว่าง = ใบกำกับภาษีอย่างย่อ
    'trips_json', 'trip_count',    // แผนเที่ยวรถ (ออเดอร์เดียวหลายคัน/หลายเที่ยว) — ว่าง = เที่ยวเดียวทั้งออเดอร์ (ดู TripService.gs)
    'payment_terms', 'paid_amount', 'charged_amount',
    'deposit_amount'],   // มัดจำที่ต้องโอนก่อนปล่อยคิว (เฉพาะ payment_terms = DEPOSIT)   // เงื่อนไขการชำระ + เงินที่รับแล้ว + ค่าหินตามน้ำหนักจริงของเที่ยวที่ชั่งแล้ว (ดู MoneyService.gs)
  num: ['previous_order_count', 'subtotal', 'delivery_fee', 'discount', 'total_amount', 'vat_amount', 'price_tier', 'trip_count',
    'paid_amount', 'charged_amount', 'deposit_amount'],
  enums: {
    tax_buyer_type: ['COMPANY', 'PERSON'],
    is_repeat_customer: BOOL_,
    delivery_type: ['SELF_PICKUP', 'STORE_DELIVERY'],
    payment_terms: ['BEFORE', 'ON_PICKUP', 'DEPOSIT', 'ACCOUNT'],
    payment_status: ['UNPAID', 'AWAITING_PAYMENT', 'SLIP_UPLOADED', 'REJECTED', 'PARTIAL', 'PAID', 'ACCOUNT', 'CANCELLED'],
    order_status: ['DRAFT', 'SUBMITTED', 'CONFIRMED', 'SLIP_UPLOADED', 'PAID_RECEIPT', 'PICKUP_ISSUED',
      'AT_QUARRY_LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'],
    is_deleted: BOOL_
  }
};

SCHEMA['Order_Items'] = {
  pk: 'item_id',
  cols: ['item_id', 'order_id', 'product_id', 'product_name', 'size_spec', 'quantity', 'unit',
    'unit_price', 'line_total', 'unit_cost'],
  num: ['quantity', 'unit_price', 'line_total', 'unit_cost']
};

SCHEMA['Payments'] = {
  pk: 'payment_id',
  cols: ['payment_id', 'order_id', 'amount_paid', 'payment_method', 'transfer_datetime',
    'slip_drive_file_id', 'slip_drive_url', 'slip_hyperlink', 'verify_status', 'verified_by',
    'verified_at', 'reject_reason', 'created_at',
    'pickup_id', 'source', 'note',
    'slip_ref', 'slip_bank', 'slip_read_amount', 'slip_read_time', 'slip_flags'],   // ผลการอ่านสลิปอัตโนมัติ (ดู SlipService.gs)   // เงินที่เก็บหน้าโรงโม่ผูกกับเที่ยวรถ | source: SLIP = ลูกค้าแนบสลิป, ADMIN = แอดมินบันทึก, QUARRY = เก็บที่โรงโม่
  num: ['amount_paid', 'slip_read_amount'],
  formula: ['slip_hyperlink'],
  enums: { verify_status: ['PENDING', 'APPROVED', 'REJECTED'], payment_method: ['TRANSFER', 'CASH', 'CHEQUE', 'OTHER'] }
};

SCHEMA['Documents'] = {
  pk: 'doc_id',
  cols: ['doc_id', 'order_id', 'doc_type', 'doc_number', 'version', 'drive_file_id', 'drive_pdf_url',
    'drive_hyperlink', 'issued_by', 'issued_at', 'sent_to_customer_at', 'sent_to_quarry_at', 'is_void',
    'ref_id'],   // เอกสารรายเที่ยว (ใบส่งสินค้า): pickup_id ของเที่ยวรถ — ว่าง = เอกสารของทั้งออเดอร์
  num: ['version'],
  formula: ['drive_hyperlink'],
  enums: { doc_type: ['PO', 'INVOICE', 'RECEIPT', 'PICKUP_ORDER', 'QUARRY_DISPATCH', 'DELIVERY_NOTE'], is_void: BOOL_ }
};

SCHEMA['Quarry_Pickups'] = {
  pk: 'pickup_id',
  cols: ['pickup_id', 'order_id', 'quarry_id', 'truck_plate', 'driver_name', 'driver_phone',
    'pickup_status', 'weighbridge_weight', 'weighbridge_drive_id', 'weighbridge_url',
    'loading_photo_drive_id', 'loading_photo_url', 'pod_drive_id', 'pod_url', 'receiver_name',
    'quarry_staff_id', 'quarry_notes', 'arrived_at', 'completed_at', 'en_route_at', 'released_at',
    'weight_in', 'weight_out',
    'trip_no', 'product_id', 'product_name', 'planned_qty', 'unit',   // 1 แถว = รถ 1 เที่ยว (เที่ยวเดียวทั้งออเดอร์: product_id ว่าง)
    // เงินของเที่ยวนี้: ค่าหินตามน้ำหนักจริง (รวม VAT) | pay_status: PAID / DUE = ต้องเก็บเงิน / ACCOUNT = ตัดเงินฝาก | เงินที่เก็บหน้าโรงโม่
    'charge_qty', 'charge_amount', 'pay_status', 'pay_due', 'collected_amount', 'collected_method', 'collected_by', 'collected_at',
    // ตำแหน่งล่าสุดของรถ (คนขับกดอนุญาตแชร์เองจากบัตรคิว) — เก็บเฉพาะจุดล่าสุด ไม่เก็บเส้นทาง ลบเมื่อรถเข้าโรงโม่
    'loc_lat', 'loc_lng', 'loc_acc', 'loc_at', 'loc_consent_at'],
  num: ['weighbridge_weight', 'weight_in', 'weight_out', 'trip_no', 'planned_qty', 'charge_qty', 'charge_amount', 'pay_due', 'collected_amount',
    'loc_lat', 'loc_lng', 'loc_acc'],
  enums: { pickup_status: ['SCHEDULED', 'DRIVER_EN_ROUTE', 'AT_QUARRY', 'LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'] }
};

SCHEMA['Account_Ledger'] = {
  pk: 'entry_id',
  cols: ['entry_id', 'member_id', 'order_id', 'pickup_id', 'entry_type', 'amount', 'balance_after', 'method',
    'note', 'created_by', 'created_at'],
  num: ['amount', 'balance_after'],
  enums: { entry_type: ['DEPOSIT', 'CHARGE', 'REFUND', 'ADJUST'] }
};

SCHEMA['Order_Status_History'] = {
  pk: 'history_id',
  cols: ['history_id', 'order_id', 'trigger_event', 'from_status', 'to_status', 'changed_by_role',
    'changed_by_id', 'note', 'line_notified', 'notified_at', 'timestamp'],
  enums: { line_notified: BOOL_ }
};

SCHEMA['Drive_Files_Index'] = {
  pk: 'file_index_id',
  cols: ['file_index_id', 'drive_file_id', 'file_name', 'category', 'ref_order_id', 'folder_path',
    'mime_type', 'file_size_bytes', 'drive_url', 'drive_hyperlink', 'uploaded_by', 'uploaded_at'],
  num: ['file_size_bytes'],
  formula: ['drive_hyperlink']
};

SCHEMA['Users_Admin'] = {
  pk: 'user_id',
  cols: ['user_id', 'username', 'password_hash', 'salt', 'full_name', 'role', 'quarry_id', 'phone',
    'line_user_id', 'is_active', 'last_login_at', 'email', 'email_sig', 'password_changed_at'],
  enums: { role: ['SUPER_ADMIN', 'COORDINATOR', 'QUARRY_STAFF', 'DRIVER'], is_active: BOOL_ }
};

SCHEMA['Sessions'] = {
  pk: 'token',
  cols: ['token', 'user_id', 'user_type', 'role', 'quarry_id', 'expires_at', 'created_at'],
  enums: { user_type: ['STAFF', 'MEMBER'] }
};

SCHEMA['Chatbot_FAQ'] = {
  pk: 'faq_id',
  cols: ['faq_id', 'keyword', 'match_type', 'reply_type', 'reply_payload', 'is_active'],
  enums: { match_type: ['EXACT', 'CONTAINS', 'REGEX'], reply_type: ['TEXT', 'FLEX', 'LOCATION'], is_active: BOOL_ }
};

SCHEMA['Points_Ledger'] = {
  pk: 'tx_id',
  cols: ['tx_id', 'member_id', 'order_id', 'points_change', 'balance_after', 'reason', 'created_at'],
  num: ['points_change', 'balance_after']
};

SCHEMA['Settings_Templates'] = {
  pk: 'setting_key',
  cols: ['setting_key', 'setting_value', 'category', 'description', 'updated_at']
};

/* ----------------------------------------------------------------------------
 * Error ที่ส่งข้อความกลับให้ผู้ใช้ได้อย่างปลอดภัย (ไม่เปิดเผยรายละเอียดภายใน)
 * -------------------------------------------------------------------------- */
function ApiError(code, message) {
  this.name = 'ApiError';
  this.code = code;
  this.userMessage = message;
  this.message = message;
  this.stack = (new Error(message)).stack;
}
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

function fail_(code, message) {
  throw new ApiError(code, message);
}

/* ----------------------------------------------------------------------------
 * วันเวลา (โซนเวลาไทยเสมอ) — เก็บเป็นข้อความ yyyy-MM-dd HH:mm:ss
 * -------------------------------------------------------------------------- */
function nowStr_() {
  return Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd HH:mm:ss');
}

function todayStr_() {
  return Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd');
}

function fmtDate_(d, pattern) {
  return Utilities.formatDate(d, APP.TZ, pattern || 'yyyy-MM-dd HH:mm:ss');
}

/** แปลงข้อความ 'yyyy-MM-dd' หรือ 'yyyy-MM-dd HH:mm:ss' (เวลาไทย) เป็น Date */
function parseDate_(s) {
  if (!s) return null;
  if (Object.prototype.toString.call(s) === '[object Date]') return s;
  s = String(s).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  var iso = m[1] + '-' + m[2] + '-' + m[3] + 'T' + (m[4] || '00') + ':' + (m[5] || '00') + ':' + (m[6] || '00') + '+07:00';
  var d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

function addDaysStr_(dateStr, days) {
  var d = parseDate_(dateStr);
  d.setTime(d.getTime() + days * 86400000);
  return fmtDate_(d, 'yyyy-MM-dd');
}

var TH_MONTHS_SHORT_ = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** '2025-11-29' → '29 พ.ย. 2568' (พ.ศ.) */
function thaiDate_(s, withTime) {
  var d = parseDate_(s);
  if (!d) return s ? String(s) : '-';
  var parts = fmtDate_(d, 'yyyy-M-d-HH:mm').split('-');
  var out = Number(parts[2]) + ' ' + TH_MONTHS_SHORT_[Number(parts[1]) - 1] + ' ' + (Number(parts[0]) + 543);
  if (withTime) out += ' ' + parts[3] + ' น.';
  return out;
}

/* ----------------------------------------------------------------------------
 * ตัวช่วยจัดการค่า / ทำความสะอาดข้อมูลนำเข้า
 * -------------------------------------------------------------------------- */

/** ข้อความปลอดภัย: ตัดอักขระควบคุม, กัน Formula Injection ('=', '+', '@' นำหน้า), จำกัดความยาว */
function str_(v, maxLen) {
  if (v === null || v === undefined) return '';
  var s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  s = s.replace(/^[=+@\t\r\n]+/, '').trim();
  if (maxLen && s.length > maxLen) s = s.substring(0, maxLen);
  return s;
}

function num_(v) {
  if (typeof v === 'string') v = v.replace(/,/g, '');
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

function round2_(n) {
  return Math.round(num_(n) * 100) / 100;
}

function isTrue_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

function bool_(v) {
  return isTrue_(v) ? 'TRUE' : 'FALSE';
}

function money_(n) {
  var x = round2_(n).toFixed(2).split('.');
  x[0] = x[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return x.join('.');
}

function qty_(n) {
  var v = round2_(n);
  var s = (v % 1 === 0) ? String(v) : v.toFixed(2);
  var x = s.split('.');
  x[0] = x[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return x.join('.');
}

function escHtml_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** เบอร์โทรแบบ Normalized: เหลือเฉพาะตัวเลข, +66/66 → 0, เติม 0 ถ้าหาย */
/** ตรวจหลักตรวจสอบ (หลักที่ 13) ของเลขประจำตัวประชาชน / เลขประจำตัวผู้เสียภาษี 13 หลัก */
function validThaiId_(id) {
  var d = String(id === null || id === undefined ? '' : id).replace(/\D/g, '');
  if (d.length !== 13) return false;
  var sum = 0;
  for (var i = 0; i < 12; i++) sum += Number(d.charAt(i)) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(d.charAt(12));
}

function normalizePhone_(p) {
  var d = String(p === null || p === undefined ? '' : p).replace(/\D/g, '');
  if (!d) return '';
  if (d.indexOf('66') === 0 && d.length >= 11) d = '0' + d.substring(2);
  if (d.length === 9 && d.charAt(0) !== '0') d = '0' + d;
  return d;
}

function isValidPhone_(p) {
  return /^0\d{8,9}$/.test(normalizePhone_(p));
}

/** ทะเบียนรถแบบ Normalized: ตัดช่องว่าง/ขีด/จุด เป็นตัวพิมพ์ใหญ่ */
function normalizePlate_(p) {
  return String(p === null || p === undefined ? '' : p).replace(/[\s\-\.]/g, '').toUpperCase();
}

function maskPhone_(p) {
  var d = normalizePhone_(p);
  if (d.length < 7) return d ? 'xxx' : '';
  return d.substring(0, 3) + '-xxx-' + d.substring(d.length - 4);
}

/* ----------------------------------------------------------------------------
 * ตัวสุ่มรหัส (อิง UUID v4 ของ Google — ปลอดภัยกว่า Math.random)
 * ชุดอักษร 31 ตัว ตัดตัวที่สับสนง่าย (0/O, 1/I/L) ออก
 * -------------------------------------------------------------------------- */
function randCode_(len) {
  var alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var out = '';
  while (out.length < len) {
    var hex = Utilities.getUuid().replace(/-/g, '');
    hex = hex.substr(0, 12) + hex.substr(13, 3) + hex.substr(17); // ตัด nibble ที่ค่าคงที่ออก
    for (var i = 0; i + 2 <= hex.length && out.length < len; i += 2) {
      var b = parseInt(hex.substr(i, 2), 16);
      if (b < 248) out += alphabet.charAt(b % 31); // 248 = 31 x 8 (ไม่เอนเอียง)
    }
  }
  return out;
}

function newId_(prefix) {
  return prefix + '-' + fmtDate_(new Date(), 'yyMMdd') + '-' + randCode_(6);
}

function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/* ----------------------------------------------------------------------------
 * LockService — ป้องกันข้อมูลชนกัน (รองรับการเรียกซ้อนในการทำงานเดียวกัน)
 * -------------------------------------------------------------------------- */
var lockDepth_ = 0;

function withLock_(fn) {
  if (lockDepth_ > 0) {
    lockDepth_++;
    try { return fn(); } finally { lockDepth_--; }
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(28000)) {
    fail_('BUSY', 'ระบบกำลังประมวลผลรายการอื่นอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่');
  }
  lockDepth_ = 1;
  try {
    Db.reset(); // อ่านข้อมูลสดใหม่เสมอเมื่อถือ Lock
    return fn();
  } finally {
    lockDepth_ = 0;
    try { SpreadsheetApp.flush(); } catch (e) { /* ignore */ }
    lock.releaseLock();
  }
}

/* ----------------------------------------------------------------------------
 * Secrets (Script Properties) และ Settings (ชีต Settings_Templates)
 * -------------------------------------------------------------------------- */
var Secrets = {
  _cache: null,
  get: function (key) {
    if (!this._cache) this._cache = PropertiesService.getScriptProperties().getProperties();
    return this._cache[key] || '';
  },
  set: function (key, value) {
    PropertiesService.getScriptProperties().setProperty(key, String(value));
    this._cache = null;
  }
};

var Settings = {
  get: function (key, def) {
    var row = Db.findOne(SHEET.SETTINGS, 'setting_key', key);
    if (!row || row.setting_value === '' || row.setting_value === null || row.setting_value === undefined) {
      return def === undefined ? '' : def;
    }
    return String(row.setting_value);
  },
  num: function (key, def) {
    var v = this.get(key, '');
    return v === '' ? (def || 0) : num_(v);
  },
  flag: function (key) {
    return isTrue_(this.get(key, 'FALSE'));
  },
  /** เขียนค่า (สร้างแถวใหม่ถ้ายังไม่มี) */
  set: function (key, value, category, description) {
    var row = Db.findOne(SHEET.SETTINGS, 'setting_key', key);
    if (row) {
      Db.update(SHEET.SETTINGS, 'setting_key', key, { setting_value: String(value), updated_at: nowStr_() });
    } else {
      Db.insert(SHEET.SETTINGS, {
        setting_key: key, setting_value: String(value), category: category || 'GENERAL',
        description: description || '', updated_at: nowStr_()
      });
    }
  },
  /** สร้างเฉพาะเมื่อยังไม่มี (ใช้ตอน seed) */
  ensure: function (key, value, category, description) {
    if (!Db.findOne(SHEET.SETTINGS, 'setting_key', key)) this.set(key, value, category, description);
  }
};

/* ----------------------------------------------------------------------------
 * ตัวสร้าง URL หน้าเว็บ (อิง BASE_URL ใน Settings)
 * -------------------------------------------------------------------------- */
var Urls = {
  base: function () {
    return Settings.get('BASE_URL', '').replace(/\/+$/, '');
  },
  track: function (code) {
    var b = this.base();
    return b ? b + '/track.html?code=' + encodeURIComponent(code) : '';
  },
  pickup: function (code, key) {
    var b = this.base();
    return (b && key) ? b + '/pickup.html?code=' + encodeURIComponent(code) + '&key=' + encodeURIComponent(key) : '';
  },
  page: function (path) {
    var b = this.base();
    return b ? b + '/' + path : '';
  },
  driveView: function (fileId) {
    return fileId ? 'https://drive.google.com/file/d/' + fileId + '/view' : '';
  },
  driveImage: function (fileId) {
    return fileId ? 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1200' : '';
  },
  lineShare: function (text) {
    return 'https://line.me/R/share?text=' + encodeURIComponent(text);
  }
};

/* ----------------------------------------------------------------------------
 * การคำนวณยอดเงิน + VAT (ค่าเริ่มต้นตามแบบฟอร์มจริงของบริษัท: ราคาสินค้ายังไม่รวม VAT 7%)
 *   VAT_MODE = EXCLUSIVE : ยอดชำระ = (สินค้า + ค่าขนส่ง - ส่วนลด) + VAT
 *              INCLUDED  : ราคารวม VAT แล้ว (ถอด VAT ออกมาแสดง)
 *              NONE      : ไม่คิด VAT
 * -------------------------------------------------------------------------- */
function calcTotals_(subtotal, deliveryFee, discount) {
  var mode = Settings.get('VAT_MODE', 'EXCLUSIVE').toUpperCase();
  var rate = Settings.num('VAT_RATE', 7);
  var net = round2_(Math.max(num_(subtotal) + num_(deliveryFee) - num_(discount), 0));
  var vat = 0;
  var total = net;
  if (mode === 'EXCLUSIVE') {
    vat = round2_(net * rate / 100);
    total = round2_(net + vat);
  } else if (mode === 'INCLUDED') {
    vat = round2_(net * rate / (100 + rate));
  }
  return { net_amount: net, vat_amount: vat, total_amount: total, vat_rate: rate, vat_mode: mode };
}

/** ราคาต่อหน่วยตามระดับราคาของลูกค้า (ราคา1-ราคา4) — ระดับที่ไม่ได้กำหนดจะใช้ราคา1 */
function priceForTier_(product, tier) {
  tier = Math.round(num_(tier)) || 1;
  var base = num_(product.price_per_unit);
  if (tier >= 2 && tier <= 4) {
    var p = num_(product['price_' + tier]);
    if (p > 0) return p;
  }
  return base;
}


/* ===================== gas/Database.gs ===================== */
/**
 * ============================================================================
 *  Database.gs — ชั้นเข้าถึงข้อมูล Google Sheets (อ่าน/เขียนแบบ Object ตามหัวตาราง)
 * ============================================================================
 *  - อ่านทั้งชีตครั้งเดียวต่อการทำงาน 1 ครั้ง (Cache ในหน่วยความจำ)
 *  - การเขียนที่กระทบสถานะ/เลขรัน ต้องเรียกภายใน withLock_() เสมอ
 *  - วันที่ถูกแปลงเป็นข้อความ yyyy-MM-dd HH:mm:ss, Boolean เป็น 'TRUE'/'FALSE'
 */

var Db = {
  _cache: {},
  _ss: null,

  ss: function () {
    if (this._ss) return this._ss;
    var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    this._ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
    if (!this._ss && APP.DEFAULT_SPREADSHEET_ID) this._ss = SpreadsheetApp.openById(APP.DEFAULT_SPREADSHEET_ID);
    if (!this._ss) fail_('DB_NOT_READY', 'ยังไม่ได้ผูกฐานข้อมูล Google Sheets กรุณารัน setupAll()');
    return this._ss;
  },

  reset: function (name) {
    if (name) delete this._cache[name]; else this._cache = {};
  },

  sheet: function (name) {
    var sh = this.ss().getSheetByName(name);
    if (!sh) fail_('DB_NOT_READY', 'ยังไม่ได้ติดตั้งฐานข้อมูล (ไม่พบชีต ' + name + ') กรุณารัน setupAll()');
    return sh;
  },

  _normalize: function (v) {
    if (v === null || v === undefined) return '';
    if (Object.prototype.toString.call(v) === '[object Date]') return fmtDate_(v);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return v;
  },

  /** คืน { headers, rows, sheet } โดย rows เป็น Array ของ Object ตามหัวตาราง */
  table: function (name) {
    if (this._cache[name]) return this._cache[name];
    var sh = this.sheet(name);
    var values = sh.getDataRange().getValues();
    var headers = (values[0] || []).map(function (h) { return String(h).trim(); });
    var rows = [];
    for (var i = 1; i < values.length; i++) {
      var r = values[i];
      var empty = true;
      var o = {};
      for (var c = 0; c < headers.length; c++) {
        if (!headers[c]) continue;
        var v = this._normalize(r[c]);
        if (v !== '') empty = false;
        o[headers[c]] = v;
      }
      if (!empty) rows.push(o);
    }
    this._cache[name] = { headers: headers, rows: rows, sheet: sh };
    return this._cache[name];
  },

  all: function (name) {
    return this.table(name).rows;
  },

  where: function (name, predicate) {
    return this.all(name).filter(predicate);
  },

  findOne: function (name, field, value) {
    if (value === null || value === undefined || value === '') return null;
    var rows = this.all(name);
    var target = String(value);
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][field]) === target) return rows[i];
    }
    return null;
  },

  /** เพิ่มแถวใหม่ — คืน Object ที่บันทึก */
  insert: function (name, obj) {
    var t = this.table(name);
    var rec = {};
    var row = t.headers.map(function (h) {
      var v = obj[h];
      if (v === undefined || v === null) v = '';
      if (typeof v === 'boolean') v = v ? 'TRUE' : 'FALSE';
      rec[h] = v;
      return v;
    });
    t.sheet.appendRow(row);
    t.rows.push(rec);
    return rec;
  },

  /**
   * แก้ไขเฉพาะคอลัมน์ที่ระบุใน patch ของแถวที่ PK ตรงกัน
   * (ค้นหาแถวจากคอลัมน์ PK สดทุกครั้ง เพื่อความถูกต้องแม้มีการเพิ่มแถวพร้อมกัน)
   */
  update: function (name, pkField, pkValue, patch) {
    var t = this.table(name);
    var sh = t.sheet;
    var pkCol = t.headers.indexOf(pkField);
    if (pkCol < 0) throw new Error('ไม่พบคอลัมน์ ' + pkField + ' ในชีต ' + name);
    var last = sh.getLastRow();
    if (last < 2) return null;
    var keys = sh.getRange(2, pkCol + 1, last - 1, 1).getValues();
    var target = String(pkValue);
    var rowNo = -1;
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === target) { rowNo = i + 2; break; }
    }
    if (rowNo < 0) return null;
    for (var k in patch) {
      if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
      var col = t.headers.indexOf(k);
      if (col < 0) continue;
      var v = patch[k];
      if (v === undefined || v === null) v = '';
      if (typeof v === 'boolean') v = v ? 'TRUE' : 'FALSE';
      patch[k] = v;
      sh.getRange(rowNo, col + 1).setValue(v);
    }
    // อัปเดต Cache ในหน่วยความจำให้ตรงกัน
    var cached = null;
    for (var j = 0; j < t.rows.length; j++) {
      if (String(t.rows[j][pkField]) === target) { cached = t.rows[j]; break; }
    }
    if (cached) {
      for (var f in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, f) && t.headers.indexOf(f) >= 0) cached[f] = patch[f];
      }
    }
    return cached;
  },

  /** ลบแถวจริง (ใช้เฉพาะข้อมูลชั่วคราว เช่น Sessions ที่หมดอายุ) */
  deleteWhere: function (name, predicate) {
    var t = this.table(name);
    var sh = t.sheet;
    var values = sh.getDataRange().getValues();
    var headers = t.headers;
    var removed = 0;
    for (var i = values.length - 1; i >= 1; i--) {
      var o = {};
      for (var c = 0; c < headers.length; c++) o[headers[c]] = this._normalize(values[i][c]);
      if (predicate(o)) { sh.deleteRow(i + 1); removed++; }
    }
    this.reset(name);
    return removed;
  },

  /** สร้างแผนที่ key → rows[] สำหรับ Join ข้อมูลเร็ว ๆ */
  groupBy: function (name, field) {
    var map = {};
    this.all(name).forEach(function (r) {
      var k = String(r[field]);
      (map[k] = map[k] || []).push(r);
    });
    return map;
  },

  indexBy: function (name, field) {
    var map = {};
    this.all(name).forEach(function (r) { map[String(r[field])] = r; });
    return map;
  }
};

/** สูตร =HYPERLINK("URL","ข้อความ") สำหรับคอลัมน์ลิงก์ในชีต */
function hyperlink_(url, label) {
  if (!url) return '';
  return '=HYPERLINK("' + String(url).replace(/"/g, '') + '","' + String(label || 'เปิดดูไฟล์').replace(/"/g, '') + '")';
}


/* ===================== gas/AnalyticsService.gs ===================== */
/**
 * ============================================================================
 *  AnalyticsService.gs — Executive Dashboard & Forecasting
 * ============================================================================
 *  - KPI Cards, ยอดขายรายเดือนย้อนหลัง 12 เดือน + คาดการณ์ล่วงหน้า 3 เดือน
 *    (Linear Trend แบบ Least Squares และ Moving Average 3 เดือน)
 *  - แนวโน้มความต้องการหินแต่ละชนิด / ดัชนีฤดูกาล / ช่วง Peak / โหลดแต่ละโรงโม่
 *  - สัดส่วนรับเอง vs จัดส่ง, Top Customers, Export CSV
 *  ยอดขายคิดจากออเดอร์ที่ชำระเงินแล้ว (ไม่รวม VAT) — COORDINATOR เห็นเฉพาะตัวเลขปฏิบัติการ
 */

var Analytics = {

  PAID: ['PAID_RECEIPT', 'PICKUP_ISSUED', 'AT_QUARRY_LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED'],

  monthLabel: function (ym) {
    var p = String(ym).split('-');
    return TH_MONTHS_SHORT_[Number(p[1]) - 1] + ' ' + String((Number(p[0]) + 543) % 100);
  },

  addMonths: function (ym, n) {
    var p = String(ym).split('-');
    var idx = Number(p[0]) * 12 + (Number(p[1]) - 1) + n;
    return Math.floor(idx / 12) + '-' + ('0' + (idx % 12 + 1)).slice(-2);
  },

  /** พยากรณ์: คืน [{ month, label, linear, moving_avg }] จากอนุกรมเดือนที่ปิดแล้ว */
  forecast: function (series, lastMonth, steps) {
    var n = series.length;
    var out = [];
    if (n < 2) return out;
    var sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (var i = 0; i < n; i++) { sx += i; sy += series[i]; sxy += i * series[i]; sxx += i * i; }
    var denom = n * sxx - sx * sx;
    var slope = denom ? (n * sxy - sx * sy) / denom : 0;
    var intercept = (sy - slope * sx) / n;
    var window = series.slice(-3);
    for (var s = 1; s <= steps; s++) {
      var ma = window.reduce(function (a, b) { return a + b; }, 0) / window.length;
      var ym = this.addMonths(lastMonth, s);
      out.push({
        month: ym, label: this.monthLabel(ym),
        linear: Math.max(round2_(intercept + slope * (n - 1 + s)), 0),
        moving_avg: round2_(ma)
      });
      window = window.slice(1).concat([ma]);
    }
    return out;
  },

  dashboard: function (role) {
    var isSuper = role === ROLE.SUPER_ADMIN;
    var self = this;
    var today = todayStr_();
    var thisMonth = today.substring(0, 7);
    var lastMonth = this.addMonths(thisMonth, -1);
    var orders = Db.where(SHEET.ORDERS, function (o) { return !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT; });
    var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
    var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');

    function exVat(o) { return orderGross_(o) - orderVat_(o); }   // ออเดอร์ที่ปิดงานแล้วใช้ยอดตามน้ำหนักจริง
    function isPaid(o) { return self.PAID.indexOf(o.order_status) >= 0; }

    /* ---------- KPI ปฏิบัติการ (ทุกบทบาทแอดมิน) ---------- */
    var count = {};
    orders.forEach(function (o) { count[o.order_status] = (count[o.order_status] || 0) + 1; });
    var monthOrders = orders.filter(function (o) { return String(o.created_at).substring(0, 7) === thisMonth && o.order_status !== STATUS.CANCELLED; });
    var kpis = {
      pending_confirm: count.SUBMITTED || 0,
      awaiting_payment: count.CONFIRMED || 0,
      pending_slip_check: count.SLIP_UPLOADED || 0,
      docs_stuck: count.PAID_RECEIPT || 0,
      ready_pickup: count.PICKUP_ISSUED || 0,
      in_quarry: count.AT_QUARRY_LOADING || 0,
      out_for_delivery: count.OUT_FOR_DELIVERY || 0,
      orders_today: orders.filter(function (o) { return String(o.created_at).substring(0, 10) === today; }).length,
      pickups_today: orders.filter(function (o) { return String(o.scheduled_date) === today && isPaid(o); }).length,
      orders_month: monthOrders.length,
      completed_month: orders.filter(function (o) { return o.order_status === STATUS.COMPLETED && String(o.updated_at).substring(0, 7) === thisMonth; }).length,
      repeat_rate_month: monthOrders.length ? round2_(monthOrders.filter(function (o) { return isTrue_(o.is_repeat_customer); }).length / monthOrders.length * 100) : 0
    };

    /* ---------- โหลดแต่ละโรงโม่ (30 วันล่าสุด + คิวที่รออยู่) ---------- */
    var since30 = addDaysStr_(today, -30);
    var loadMap = {};
    orders.forEach(function (o) {
      if (!isPaid(o)) return;
      var recent = String(o.created_at).substring(0, 10) >= since30;
      var waiting = o.order_status === STATUS.PICKUP_ISSUED || o.order_status === STATUS.AT_QUARRY_LOADING;
      if (!recent && !waiting) return;
      var k = String(o.quarry_id);
      loadMap[k] = loadMap[k] || { quarry_id: k, name: (quarryBy[k] || {}).name || k, orders_30d: 0, quantity_30d: 0, queue_waiting: 0 };
      if (recent) {
        loadMap[k].orders_30d++;
        (itemsBy[o.order_id] || []).forEach(function (it) { loadMap[k].quantity_30d += num_(it.quantity); });
      }
      if (waiting) loadMap[k].queue_waiting++;
    });
    var quarryLoad = Object.keys(loadMap).map(function (k) { loadMap[k].quantity_30d = round2_(loadMap[k].quantity_30d); return loadMap[k]; });

    /* ---------- ช่วง Peak (วันในสัปดาห์ / ช่วงเวลา) ---------- */
    var dayNames = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
    var byDay = [0, 0, 0, 0, 0, 0, 0];
    var bySlot = {};
    orders.forEach(function (o) {
      if (!isPaid(o) || !o.scheduled_date) return;
      var d = parseDate_(o.scheduled_date);
      if (d) byDay[Number(fmtDate_(d, 'u')) % 7]++;
      if (o.scheduled_time_slot) bySlot[o.scheduled_time_slot] = (bySlot[o.scheduled_time_slot] || 0) + 1;
    });
    var peak = {
      by_weekday: dayNames.map(function (n, i) { return { label: n, orders: byDay[i] }; }),
      by_time_slot: Object.keys(bySlot).sort().map(function (k) { return { label: k, orders: bySlot[k] }; })
    };

    var out = { scope: isSuper ? 'EXECUTIVE' : 'OPERATIONS', generated_at: nowStr_(), kpis: kpis, quarry_load: quarryLoad, peak: peak };
    if (!isSuper) return out;

    /* ---------- ยอดขายรายเดือน 12 เดือน ---------- */
    var months = [];
    for (var i = 11; i >= 0; i--) months.push(this.addMonths(thisMonth, -i));
    var agg = {};
    months.forEach(function (m) { agg[m] = { month: m, label: self.monthLabel(m), revenue: 0, orders: 0, quantity: 0, cost: 0, cost_known: true }; });
    var paid = orders.filter(isPaid);
    var productAgg = {};
    var productMonth = {};
    var seasonal = {};
    var customers = {};
    var split = { SELF_PICKUP: 0, STORE_DELIVERY: 0 };

    paid.forEach(function (o) {
      var m = String(o.created_at).substring(0, 7);
      var rev = exVat(o);
      var items = itemsBy[o.order_id] || [];
      split[o.delivery_type === DELIVERY.STORE_DELIVERY ? 'STORE_DELIVERY' : 'SELF_PICKUP']++;
      items.forEach(function (it) {
        var cal = Number(m.split('-')[1]);
        seasonal[it.product_name] = seasonal[it.product_name] || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        seasonal[it.product_name][cal - 1] += num_(it.quantity);
      });
      if (!agg[m]) return;
      agg[m].revenue += rev;
      agg[m].orders++;
      items.forEach(function (it) {
        var q = num_(it.quantity);
        agg[m].quantity += q;
        if (it.unit_cost === '' || it.unit_cost === undefined) agg[m].cost_known = false;
        else agg[m].cost += q * num_(it.unit_cost);
        productAgg[it.product_name] = productAgg[it.product_name] || { name: it.product_name, unit: it.unit, quantity: 0, revenue: 0 };
        productAgg[it.product_name].quantity += q;
        productAgg[it.product_name].revenue += num_(it.line_total);
        productMonth[it.product_name] = productMonth[it.product_name] || {};
        productMonth[it.product_name][m] = (productMonth[it.product_name][m] || 0) + q;
      });
      var ck = o.member_id || o.customer_key || o.phone;
      customers[ck] = customers[ck] || { member_id: o.member_id, name: o.company_name || o.customer_name, orders: 0, revenue: 0 };
      customers[ck].orders++;
      customers[ck].revenue += rev;
    });

    var monthly = months.map(function (m) {
      var a = agg[m];
      return {
        month: m, label: a.label, revenue: round2_(a.revenue), orders: a.orders, quantity: round2_(a.quantity),
        profit: (a.orders && a.cost_known) ? round2_(a.revenue - a.cost) : null
      };
    });

    // พยากรณ์จากเดือนที่ปิดแล้ว (ตัดเดือนปัจจุบันที่ยังไม่ครบออก) เริ่มนับจากเดือนแรกที่มียอดขาย
    var closed = monthly.slice(0, 11);
    var firstIdx = -1;
    closed.forEach(function (x, idx) { if (firstIdx < 0 && x.revenue > 0) firstIdx = idx; });
    var series = firstIdx < 0 ? [] : closed.slice(firstIdx).map(function (x) { return x.revenue; });
    var forecast = this.forecast(series, lastMonth, 4).slice(1); // เดือนถัดไป 3 เดือน (ข้ามเดือนปัจจุบัน)
    var currentProjection = this.forecast(series, lastMonth, 1)[0] || null;

    var productList = Object.keys(productAgg).map(function (k) {
      productAgg[k].quantity = round2_(productAgg[k].quantity);
      productAgg[k].revenue = round2_(productAgg[k].revenue);
      return productAgg[k];
    }).sort(function (a, b) { return b.revenue - a.revenue; });
    var top5 = productList.slice(0, 5).map(function (p) { return p.name; });

    var monthRev = agg[thisMonth].revenue;
    var lastRev = agg[lastMonth] ? agg[lastMonth].revenue : 0;
    var todayRev = 0;
    paid.forEach(function (o) { if (String(o.created_at).substring(0, 10) === today) todayRev += exVat(o); });
    var monthPaid = agg[thisMonth].orders;
    var newCustomers = Db.where(SHEET.MEMBERS, function (m) { return String(m.created_at).substring(0, 7) === thisMonth; }).length;

    kpis.revenue_today = round2_(todayRev);
    kpis.revenue_month = round2_(monthRev);
    kpis.revenue_last_month = round2_(lastRev);
    kpis.revenue_mom_pct = lastRev > 0 ? round2_((monthRev - lastRev) / lastRev * 100) : null;
    kpis.avg_order_value = monthPaid ? round2_(monthRev / monthPaid) : 0;
    kpis.profit_month = (monthPaid && agg[thisMonth].cost_known) ? round2_(monthRev - agg[thisMonth].cost) : null;
    kpis.quantity_month = round2_(agg[thisMonth].quantity);
    kpis.new_customers_month = newCustomers;

    out.monthly = monthly;
    out.forecast = forecast;
    out.current_month_projection = currentProjection;
    out.forecast_note = series.length < 3
      ? 'ข้อมูลยอดขายยังน้อยกว่า 3 เดือน เส้นคาดการณ์จะแม่นขึ้นเมื่อมีข้อมูลสะสมมากขึ้น'
      : 'คาดการณ์จากยอดขาย ' + series.length + ' เดือนล่าสุดที่ปิดแล้ว (Linear Trend และ Moving Average 3 เดือน)';
    out.products = productList;
    out.product_trend = {
      labels: months.map(function (m) { return self.monthLabel(m); }),
      series: top5.map(function (name) {
        return { name: name, data: months.map(function (m) { return round2_((productMonth[name] || {})[m] || 0); }) };
      })
    };
    out.seasonality = {
      labels: TH_MONTHS_SHORT_,
      series: top5.map(function (name) {
        var arr = seasonal[name] || [];
        var avg = arr.reduce(function (a, b) { return a + b; }, 0) / 12;
        return { name: name, data: arr.map(function (v) { return avg > 0 ? round2_(v / avg * 100) : 0; }) }; // ดัชนี 100 = ค่าเฉลี่ย
      })
    };
    out.delivery_split = split;
    out.top_customers = Object.keys(customers).map(function (k) {
      customers[k].revenue = round2_(customers[k].revenue);
      return customers[k];
    }).sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 10);
    out.store_delivery_enabled = Settings.flag('ENABLE_STORE_DELIVERY');
    return out;
  },

  /* ---------------- Export CSV (เฉพาะ SUPER_ADMIN) ---------------- */
  csvCell: function (v) {
    var s = String(v === null || v === undefined ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // กัน CSV Injection เมื่อเปิดด้วย Excel
    return '"' + s.replace(/"/g, '""') + '"';
  },

  toCsv: function (headers, rows) {
    var self = this;
    return [headers.map(function (h) { return self.csvCell(h); }).join(',')].concat(rows.map(function (r) {
      return r.map(function (c) { return typeof c === 'number' ? String(c) : self.csvCell(c); }).join(',');
    })).join('\r\n');
  },

  exportCsv: function (type) {
    var self = this;
    if (type === 'customers') {
      return {
        filename: 'wpat_customers_' + todayStr_() + '.csv',
        csv: this.toCsv(['รหัสลูกค้า', 'ชื่อ', 'บริษัท', 'เบอร์โทร', 'เลขผู้เสียภาษี', 'กลุ่ม', 'ระดับราคา', 'จำนวนออเดอร์', 'ยอดซื้อสะสม', 'ปริมาณสะสม', 'สั่งล่าสุด', 'สมาชิก'],
          Db.all(SHEET.MEMBERS).map(function (m) {
            return [m.customer_code, m.full_name, m.company_name, m.phone, m.tax_id, m.customer_segment, num_(m.price_tier) || 1,
              num_(m.total_orders_count), num_(m.total_spent_amount), num_(m.total_quantity_ordered), m.last_order_at,
              isTrue_(m.is_registered_member) ? 'ใช่' : 'ไม่'];
          }))
      };
    }
    if (type === 'sales_monthly') {
      var d = this.dashboard(ROLE.SUPER_ADMIN);
      var rows = d.monthly.map(function (m) { return [m.month, m.orders, m.quantity, m.revenue, m.profit === null ? '' : m.profit, 'ยอดจริง']; });
      d.forecast.forEach(function (f) { rows.push([f.month, '', '', f.linear, '', 'คาดการณ์ (Linear Trend)']); });
      return {
        filename: 'wpat_sales_monthly_' + todayStr_() + '.csv',
        csv: this.toCsv(['เดือน', 'จำนวนออเดอร์', 'ปริมาณรวม', 'ยอดขาย (ไม่รวม VAT)', 'กำไรขั้นต้น', 'ประเภท'], rows)
      };
    }
    var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
    var pickupsBy = Db.groupBy(SHEET.PICKUPS, 'order_id');   // ออเดอร์หลายเที่ยวมีหลายแถว → รวมน้ำหนักสุทธิทุกเที่ยว
    var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');
    var docsBy = {};
    Db.all(SHEET.DOCUMENTS).forEach(function (x) {
      if (!isTrue_(x.is_void)) (docsBy[x.order_id] = docsBy[x.order_id] || {})[x.doc_type] = x.doc_number;
    });
    return {
      filename: 'wpat_orders_' + todayStr_() + '.csv',
      csv: this.toCsv(['วันที่สั่ง', 'รหัสออเดอร์', 'สถานะ', 'ลูกค้า', 'บริษัท', 'เบอร์โทร', 'ลูกค้าเก่า', 'รายการ', 'โรงโม่', 'ทะเบียนรถ',
        'วันนัดรับ', 'ช่วงเวลา', 'ยอดก่อน VAT', 'VAT', 'ยอดชำระ', 'น้ำหนักสุทธิ (ตัน)', 'เลขที่ใบแจ้งหนี้', 'เลขที่ใบเสร็จ', 'รูปแบบรับสินค้า'],
        Db.where(SHEET.ORDERS, function (o) { return !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT; }).map(function (o) {
          var net = '';
          (pickupsBy[o.order_id] || []).forEach(function (r) {
            if (r.pickup_status !== 'CANCELLED' && hasValue_(r.weighbridge_weight)) net = round2_(num_(net) + num_(r.weighbridge_weight));
          });
          var dc = docsBy[o.order_id] || {};
          return [o.created_at, o.tracking_code, STATUS_LABEL[o.order_status] || o.order_status, o.customer_name, o.company_name, o.phone,
            isTrue_(o.is_repeat_customer) ? 'ใช่' : 'ไม่', itemsTextOf_(itemsBy[o.order_id] || []), (quarryBy[o.quarry_id] || {}).name || '',
            num_(o.trip_count) > 1 ? Trips.truckText(o) : o.truck_plate, o.scheduled_date, o.scheduled_time_slot,
            round2_(orderGross_(o) - orderVat_(o)), orderVat_(o),
            orderGross_(o), net, dc.INVOICE || '', dc.RECEIPT || '',
            o.delivery_type === DELIVERY.STORE_DELIVERY ? 'ร้านจัดส่ง' : 'รับเอง'];
        }))
    };
  }
};


/* ===================== gas/Api.gs ===================== */
/**
 * ============================================================================
 *  Api.gs — REST API (Web App) สำหรับทุกบทบาท
 * ============================================================================
 *  รูปแบบเรียกใช้ (POST, Content-Type: text/plain เพื่อเลี่ยง CORS Preflight)
 *      { "action": "admin.listOrders", "token": "<session token>", "payload": { ... } }
 *  รูปแบบตอบกลับ
 *      { "ok": true, "data": ... }   หรือ   { "ok": false, "error": { "code": "...", "message": "..." } }
 *
 *  ทุก action ถูกตรวจ Token + Role ที่ Api.dispatch ก่อนถึง Handler เสมอ
 *  และ Handler ของโรงโม่/คนขับ คืนข้อมูลผ่าน View แบบ Whitelist (ไม่มีราคา/การเงิน)
 */

function doGet() {
  return json_({ ok: true, service: APP.NAME, version: APP.VERSION, time: nowStr_() });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: { code: 'BAD_JSON', message: 'รูปแบบข้อมูลไม่ถูกต้อง' } });
  }
  // Webhook จาก LINE Messaging API
  if (body && Object.prototype.toString.call(body.events) === '[object Array]') {
    return LineWebhook.handle(e, body);
  }
  var out;
  try {
    out = { ok: true, data: Api.dispatch(String(body.action || ''), body.payload || {}, String(body.token || '')) };
  } catch (err2) {
    if (err2 instanceof ApiError) {
      out = { ok: false, error: { code: err2.code, message: err2.userMessage } };
    } else {
      console.error('API ' + body.action + ' ล้มเหลว: ' + (err2 && err2.stack || err2));
      out = { ok: false, error: { code: 'SERVER_ERROR', message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง' } };
    }
  }
  return json_(out);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var Api = {
  _routes: null,

  dispatch: function (action, payload, token) {
    if (!this._routes) this._routes = buildRoutes_();
    var route = this._routes[action];
    if (!route) fail_('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง ' + action);
    var session = token ? Auth.getSession(token) : null;
    if (route.roles.indexOf('PUBLIC') < 0) {
      if (!session) fail_('AUTH_REQUIRED', 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      if (route.roles.indexOf(session.role) < 0) fail_('FORBIDDEN', 'คุณไม่มีสิทธิ์ใช้งานส่วนนี้');
    }
    return route.fn(payload, session);
  }
};

function buildRoutes_() {
  var PUB = ['PUBLIC'];
  var MEM = [ROLE.MEMBER];
  var QRY = [ROLE.QUARRY_STAFF];
  var ADM = [ROLE.SUPER_ADMIN, ROLE.COORDINATOR];
  var SUP = [ROLE.SUPER_ADMIN];
  var DRV = [ROLE.DRIVER];
  var ANY = [ROLE.SUPER_ADMIN, ROLE.COORDINATOR, ROLE.QUARRY_STAFF, ROLE.DRIVER, ROLE.MEMBER];
  function r(roles, fn) { return { roles: roles, fn: fn }; }
  return {
    // ---- สาธารณะ (Guest) ----
    'public.bootstrap': r(PUB, apiBootstrap_),
    'public.submitOrder': r(PUB, function (p, s) { return OrderSvc.create(p, s); }),
    'public.trackOrder': r(PUB, function (p) { return OrderSvc.viewCustomer(OrderSvc.findByCode(p.code)); }),
    'public.uploadSlip': r(PUB, apiUploadSlip_),
    'public.deviceOrders': r(PUB, function (p) { return { orders: OrderSvc.listForCodes(p.codes) }; }),
    'public.recallCustomer': r(PUB, apiRecallCustomer_),
    'public.linkLine': r(PUB, apiLinkLine_),
    'public.quoteDelivery': r(PUB, apiQuoteDelivery_),
    // ---- คนขับรถฝั่งลูกค้า (code + pass_key) ----
    'pickup.get': r(PUB, function (p) { return OrderSvc.viewPickupCard(Auth.verifyDriverPass(p.code, p.key), p.trip); }),
    'pickup.enRoute': r(PUB, function (p) { return apiPickupEvent_(p, 'ON_DRIVER_EN_ROUTE'); }),
    'pickup.arrive': r(PUB, function (p) { return apiPickupEvent_(p, 'ON_TRUCK_CHECKIN'); }),
    'pickup.location': r(PUB, apiPickupLocation_),
    // ---- ยืนยันตัวตน ----
    'auth.staffLogin': r(PUB, function (p) { return Auth.staffLogin(p.username, p.password, p.remember === true); }),
    'auth.memberLogin': r(PUB, function (p) { return Auth.memberLogin(p.phone, p.password); }),
    'auth.memberRegister': r(PUB, function (p) { return Auth.memberRegister(p); }),
    'auth.lineLogin': r(PUB, function (p) { return Auth.lineLogin(p.id_token); }),
    'auth.forgot': r(PUB, function (p) { return Recovery.forgot(p); }),
    'auth.resetPassword': r(PUB, function (p) { return Recovery.reset(p); }),
    'auth.emailCode': r(PUB, function (p) { return Recovery.emailCode(p); }),
    'auth.emailLogin': r(PUB, function (p) { return Recovery.emailLogin(p); }),
    'auth.linkEmail': r(ANY, function (p, s) { return Recovery.linkEmail(p, s); }),
    'auth.linkEmailConfirm': r(ANY, function (p, s) { return Recovery.linkEmailConfirm(p, s); }),
    'auth.me': r(ANY, apiMe_),
    'auth.logout': r(PUB, function (p, s) { if (s) Auth.destroySession(s.token); return { logged_out: true }; }),
    'auth.changePassword': r(ANY, function (p, s) {
      return s.user_type === 'STAFF' ? Auth.changeStaffPassword(s, p.old_password, p.new_password)
        : Auth.changeMemberPassword(s, p.old_password, p.new_password);
    }),
    // ---- ลูกค้าสมาชิก ----
    'member.getProfile': r(MEM, function (p, s) { return Crm.memberView(memberOf_(s)); }),
    'member.updateProfile': r(MEM, apiMemberUpdate_),
    'member.listOrders': r(MEM, function (p, s) { return OrderSvc.listForMember(s.user_id); }),
    'member.points': r(MEM, apiMemberPoints_),
    'member.account': r(MEM, function (p, s) { return apiAccountInfo_(memberOf_(s).member_id); }),
    // ---- ฝ่ายโรงโม่หิน ----
    'quarry.queue': r(QRY, function (p, s) { return OrderSvc.quarryQueue(s.quarry_id); }),
    'quarry.lookup': r(QRY, function (p, s) { var o = quarryOrder_(p, s); return quarryView_(o, quarryTrip_(o, p, 'ON_TRUCK_CHECKIN'), true); }),
    'quarry.checkin': r(QRY, apiQuarryCheckin_),
    'quarry.complete': r(QRY, apiQuarryComplete_),
    'quarry.collect': r(QRY, apiQuarryCollect_),
    // ---- แอดมิน / ผู้บริหาร ----
    'admin.listOrders': r(ADM, function (p) { return OrderSvc.adminList(p); }),
    'admin.board': r(ADM, function (p) { return OrderSvc.adminBoard(p); }),
    'admin.getOrder': r(ADM, function (p) { return OrderSvc.viewAdminFull(adminOrder_(p.order_id)); }),
    'admin.confirmOrder': r(ADM, function (p, s) { return adminFire_('ON_ADMIN_CONFIRM', p, s, { adjust: p.adjust || {}, note: p.note }); }),
    'admin.approvePayment': r(ADM, function (p, s) { return adminFire_('ON_PAYMENT_APPROVED', p, s, { payment_method: p.payment_method, amount: p.amount, note: p.note }); }),
    // บันทึกรับเงิน 1 ก้อน (เงินสด/โอน/เช็ค) ของออเดอร์ที่ยังมียอดค้าง — ไม่ผูกกับสลิปที่รอตรวจ
    'admin.recordPayment': r(ADM, function (p, s) {
      if (!(num_(p.amount) > 0)) fail_('BAD_INPUT', 'กรุณากรอกจำนวนเงินที่รับ');
      var method = ['CASH', 'CHEQUE', 'TRANSFER', 'OTHER'].indexOf(p.payment_method) >= 0 ? p.payment_method : 'CASH';
      return adminFire_('ON_PAYMENT_APPROVED', p, s, {
        manual: true, amount: p.amount, payment_method: p.payment_method, pay_note: p.note, note: str_(p.note, 200),
        evidence: paymentEvidence_(adminOrder_(p.order_id), p, method, s.user_id)   // แนบหลักฐานได้ (ไม่บังคับ)
      });
    }),
    'admin.setPaymentTerms': r(ADM, apiAdminSetPaymentTerms_),
    'admin.resetMemberPin': r(ADM, function (p) { return Recovery.adminResetPin(p); }),
    'admin.accountSave': r(SUP, apiAdminAccountSave_),
    'admin.accountDeposit': r(ADM, apiAdminAccountDeposit_),
    'admin.accountLedger': r(ADM, function (p) { return apiAccountInfo_(p.member_id); }),
    'admin.rejectSlip': r(ADM, function (p, s) {
      if (!str_(p.reason, 300)) fail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ตีกลับสลิป');
      return adminFire_('ON_SLIP_REJECTED', p, s, { reason: p.reason, note: p.reason });
    }),
    'admin.cancelOrder': r(ADM, function (p, s) {
      if (!str_(p.reason, 300)) fail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ยกเลิก');
      return adminFire_('ON_ORDER_CANCELLED', p, s, { reason: p.reason, note: p.reason });
    }),
    'admin.updateOrder': r(ADM, apiAdminUpdateOrder_),
    'admin.setTrips': r(ADM, apiAdminSetTrips_),
    'admin.regenerateDocs': r(ADM, apiAdminRegenerateDocs_),
    'admin.resendNotification': r(ADM, apiAdminResend_),
    'admin.assignDriver': r(ADM, apiAdminAssignDriver_),
    'admin.getFile': r(ADM, apiAdminGetFile_),
    'admin.customers': r(ADM, function (p) { return Crm.list(p.q); }),
    'admin.customer360': r(ADM, function (p) { return Crm.customer360(p.member_id); }),
    'admin.saveCustomer': r(ADM, apiAdminSaveCustomer_),
    'admin.masterData': r(ADM, apiAdminMasterData_),
    'admin.saveProduct': r(ADM, apiAdminSaveProduct_),
    'admin.deleteProduct': r(ADM, apiAdminDeleteProduct_),
    'admin.saveQuarry': r(ADM, apiAdminSaveQuarry_),
    'admin.users': r(SUP, apiAdminUsers_),
    'admin.saveUser': r(SUP, apiAdminSaveUser_),
    'admin.settings': r(ADM, apiAdminSettings_),
    'admin.saveSetting': r(SUP, apiAdminSaveSetting_),
    'admin.lineStatus': r(ADM, apiAdminLineStatus_),
    'admin.linePair': r(SUP, function (p) { return LineGroups.createCode(p.target); }),
    'admin.lineUnlink': r(SUP, apiAdminLineUnlink_),
    'admin.lineTest': r(SUP, apiAdminLineTest_),
    'admin.files': r(ADM, apiAdminFiles_),
    'admin.dashboard': r(ADM, function (p, s) { return Analytics.dashboard(s.role); }),
    'admin.exportCsv': r(SUP, function (p) { return Analytics.exportCsv(p.type); }),
    // ---- คนขับรถของร้าน (อนาคต) ----
    'driver.jobs': r(DRV, apiDriverJobs_),
    'driver.uploadPod': r(DRV, apiDriverUploadPod_)
  };
}

/* ============================================================================
 * สาธารณะ
 * ========================================================================== */
function productPublic_(p, tier, quarryBy) {
  var price = priceForTier_(p, tier);
  var q = quarryBy[p.quarry_id] || {};
  return {
    product_id: p.product_id, sku: p.sku, name: p.name, category: p.category, size_spec: p.size_spec,
    unit: p.unit, price_per_unit: price, has_price: price > 0, min_order: num_(p.min_order) || 1,
    quarry_id: p.quarry_id, quarry_name: q.name || '', image_url: p.image_url || '', description: p.description || ''
  };
}

function apiBootstrap_(p, session) {
  var member = (session && session.user_type === 'MEMBER') ? Db.findOne(SHEET.MEMBERS, 'member_id', session.user_id) : null;
  var tier = member ? (Math.round(num_(member.price_tier)) || 1) : 1;
  var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');
  var products = Db.where(SHEET.PRODUCTS, function (x) {
    return isTrue_(x.is_active) && !isTrue_(x.is_deleted) && quarryBy[x.quarry_id] && isTrue_(quarryBy[x.quarry_id].is_active);
  }).sort(function (a, b) { return num_(a.sort_order) - num_(b.sort_order); })
    .map(function (x) { return productPublic_(x, tier, quarryBy); });
  var delivery = Settings.flag('ENABLE_STORE_DELIVERY');
  return {
    company: {
      name: Settings.get('COMPANY_NAME', 'W PAT CO.,LTD.'), name_th: Settings.get('COMPANY_NAME_TH', ''),
      phone: Settings.get('COMPANY_PHONE', ''), address: Settings.get('COMPANY_ADDRESS', ''),
      line_oa_id: Settings.get('LINE_OA_ID', '')
    },
    flags: {
      store_delivery: delivery, loyalty_points: Settings.flag('ENABLE_LOYALTY_POINTS'), guest_recall: guestRecallEnabled_(), abbr_tax_invoice: abbrTaxInvoiceAllowed_(),
      pay_on_pickup: Settings.flag('ALLOW_PAY_ON_PICKUP'), by_actual_weight: Money.byActual(),
      deposit: Money.depositEnabled(), email_login: emailLoginEnabled_()
    },
    deposit_percent: Money.depositEnabled() ? Money.depositPercent() : 0,
    default_payment_terms: defaultPaymentTerms_(),
    vat: { mode: Settings.get('VAT_MODE', 'EXCLUSIVE').toUpperCase(), rate: Settings.num('VAT_RATE', 7) },
    products: products,
    quarries: Db.where(SHEET.QUARRIES, function (q) { return isTrue_(q.is_active); }).map(function (q) { return OrderSvc.quarryPublic(q); }),
    time_slots: OrderSvc.timeSlots(),
    order_rules: {
      advance_days_max: Settings.num('ORDER_ADVANCE_DAYS_MAX', 14), today: todayStr_(),
      truck_capacity_default: Trips.defaultCapacity(), max_trips: Trips.maxPerOrder()   // ตัวช่วยแบ่งเที่ยวรถในหน้าสั่งซื้อ
    },
    delivery: delivery ? { fee_base: Settings.num('DELIVERY_FEE_BASE', 0), fee_per_km: Settings.num('DELIVERY_FEE_PER_KM', 0) } : null,
    liff_id: Settings.get('LIFF_ID', ''),
    member: member ? Crm.memberView(member) : null
  };
}

/** วิธีชำระเงินที่เลือกไว้ให้ในหน้าสั่งซื้อ (ตามค่าตั้ง และเฉพาะวิธีที่ร้านเปิดใช้) */
function defaultPaymentTerms_() {
  var d = Settings.get('DEFAULT_PAYMENT_TERMS', 'ON_PICKUP');
  if (d === 'DEPOSIT' && Money.depositEnabled()) return 'DEPOSIT';
  if (d !== 'BEFORE' && Settings.flag('ALLOW_PAY_ON_PICKUP')) return 'ON_PICKUP';
  return 'BEFORE';
}

function apiUploadSlip_(p) {
  var order = OrderSvc.findByCode(p.code);
  if (Money.terms(order) === PAY_TERMS.ACCOUNT) fail_('INVALID_TRANSITION', 'ออเดอร์นี้ตัดจากเงินฝาก/เครดิต ไม่ต้องแนบสลิป');
  if (isReleased_(order.order_status) && Money.state(order).outstanding <= 0) fail_('INVALID_TRANSITION', 'ออเดอร์นี้ชำระครบแล้ว ไม่มียอดค้างชำระ');
  TriggerEngine.fire('ON_SLIP_UPLOADED', order.order_id, {
    actor: { role: 'CUSTOMER', id: order.phone },
    image_base64: p.image_base64, mime: p.mime, amount: p.amount, transfer_datetime: p.transfer_datetime, slip_qr: str_(p.slip_qr, 200)
  });
  return OrderSvc.viewCustomer(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id));
}

/** ผูก LINE ของลูกค้า Guest กับออเดอร์ เพื่อรับลิงก์ติดตามและแจ้งเตือนอัตโนมัติ */
function apiLinkLine_(p) {
  var order = OrderSvc.findByCode(p.code);
  var profile = Auth.verifyLineIdToken(p.id_token);
  withLock_(function () {
    Db.update(SHEET.ORDERS, 'order_id', order.order_id, { notify_line_user_id: profile.sub, updated_at: nowStr_() });
    if (order.member_id) {
      var m = Db.findOne(SHEET.MEMBERS, 'member_id', order.member_id);
      if (m && !m.line_user_id && !Db.findOne(SHEET.MEMBERS, 'line_user_id', profile.sub)) {
        Db.update(SHEET.MEMBERS, 'member_id', m.member_id, { line_user_id: profile.sub, updated_at: nowStr_() });
      }
    }
  });
  var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
  var ok = Notify.customer(fresh, 'STATUS');
  TriggerEngine.log(fresh, 'ON_LINE_LINKED', 'ลูกค้าผูก LINE เพื่อรับแจ้งเตือน', ok, { role: 'CUSTOMER', id: order.phone });
  return { linked: true };
}

function apiQuoteDelivery_(p) {
  if (!Settings.flag('ENABLE_STORE_DELIVERY')) fail_('FEATURE_DISABLED', 'ยังไม่เปิดบริการจัดส่งโดยรถของร้าน');
  var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', p.quarry_id);
  if (!quarry) fail_('NOT_FOUND', 'ไม่พบโรงโม่');
  return { delivery_fee: OrderSvc.deliveryFee(quarry, p.delivery_lat_lng) };
}

function apiPickupEvent_(p, event) {
  var order = Auth.verifyDriverPass(p.code, p.key);
  var card = OrderSvc.viewPickupCard(order, p.trip);   // p.trip = เลขเที่ยว (ออเดอร์หลายเที่ยว)
  if (event === 'ON_DRIVER_EN_ROUTE' && !card.can_en_route) fail_('INVALID_TRANSITION', 'บันทึกสถานะกำลังเดินทางไปแล้ว');
  if (event === 'ON_TRUCK_CHECKIN' && !card.can_arrive) fail_('INVALID_TRANSITION', 'รถคันนี้เช็กอินเข้าโรงโม่ไปแล้ว');
  TriggerEngine.fire(event, order.order_id, {
    actor: { role: 'CUSTOMER_DRIVER', id: card.truck_plate || 'driver' }, source: 'DRIVER', trip_no: card.trip_no
  });
  return OrderSvc.viewPickupCard(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id), card.trip_no);
}

/* ----------------------------------------------------------------------------
 * ตำแหน่งรถที่กำลังมารับหิน (คนขับกดอนุญาตเองในบัตรคิว)
 *   - เก็บเฉพาะ "ตำแหน่งล่าสุด" ของเที่ยวนั้นใน Quarry_Pickups (ไม่เก็บเส้นทางย้อนหลัง)
 *   - รับเฉพาะเที่ยวที่ยังไม่เข้าโรงโม่ | ลบทิ้งเมื่อรถเช็กอิน/ชั่งออก หรือคนขับกดหยุดแชร์ (p.stop)
 *   - ผู้เห็น: แอดมินและเจ้าหน้าที่โรงโม่ของออเดอร์นั้น — ไม่ส่งให้ลูกค้าหรือ LINE
 * -------------------------------------------------------------------------- */
var LOC_FRESH_MIN = 45;       // ตำแหน่งเก่ากว่านี้ไม่แสดง
var LOC_MIN_GAP_SEC = 20;     // รับตำแหน่งใหม่ถี่สุดทุกกี่วินาที (กันเขียนชีตถี่เกิน)

function driverLocationEnabled_() { return isTrue_(Settings.get('ENABLE_DRIVER_LOCATION', 'TRUE')); }

/** เติมคอลัมน์ที่ SCHEMA มีแต่ชีตยังไม่มี (ชีตที่สร้างไว้ก่อนเพิ่มฟีเจอร์) — ทำครั้งเดียวต่อชีต */
function ensureSchemaCols_(name) {
  var t = Db.table(name);
  var missing = SCHEMA[name].cols.filter(function (c) { return t.headers.indexOf(c) < 0; });
  if (!missing.length) return;
  var sh = t.sheet, start = sh.getLastColumn();
  if (sh.getMaxColumns() < start + missing.length) sh.insertColumnsAfter(sh.getMaxColumns(), start + missing.length - sh.getMaxColumns());
  sh.getRange(1, start + 1, 1, missing.length).setValues([missing]);
  Db.reset();
}

/** ระยะทางเส้นตรง (กม.) ระหว่างสองพิกัด */
function distKm_(lat1, lng1, lat2, lng2) {
  var rad = Math.PI / 180, dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** ตำแหน่งล่าสุดของรถเที่ยวนี้ (สำหรับแอดมิน/โรงโม่) — null ถ้าไม่ได้แชร์ / เข้าโรงโม่แล้ว / ข้อมูลเก่าเกินไป */
function tripLocation_(row, quarry) {
  if (!row || !row.loc_at || row.loc_lat === '' || row.loc_lat === undefined || row.loc_lng === '' || row.loc_lng === undefined) return null;
  if (row.pickup_status !== 'SCHEDULED' && row.pickup_status !== 'DRIVER_EN_ROUTE') return null;
  var at = parseDate_(row.loc_at);
  var age = at ? Math.round((new Date().getTime() - at.getTime()) / 60000) : 9999;
  if (age > LOC_FRESH_MIN || age < -5) return null;
  var lat = num_(row.loc_lat), lng = num_(row.loc_lng);
  var out = { lat: lat, lng: lng, accuracy_m: Math.round(num_(row.loc_acc)), at: row.loc_at, age_min: Math.max(age, 0), distance_km: '' };
  if (quarry && quarry.lat !== '' && quarry.lng !== '' && quarry.lat !== undefined && quarry.lng !== undefined && (num_(quarry.lat) || num_(quarry.lng))) {
    out.distance_km = Math.round(distKm_(lat, lng, num_(quarry.lat), num_(quarry.lng)) * 10) / 10;
  }
  return out;
}

function apiPickupLocation_(p) {
  var order = Auth.verifyDriverPass(p.code, p.key);
  var row = OrderSvc.cardTrip(order, p.trip).trip.row;
  if (!row) fail_('INVALID_TRANSITION', 'ออเดอร์นี้ยังไม่ได้ปล่อยคิว');
  if (isTrue_(p.stop)) {
    Db.update(SHEET.PICKUPS, 'pickup_id', row.pickup_id, { loc_lat: '', loc_lng: '', loc_acc: '', loc_at: '', loc_consent_at: '' });
    return { sharing: false };
  }
  if (!driverLocationEnabled_()) return { sharing: false, ended: true };
  if (row.pickup_status !== 'SCHEDULED' && row.pickup_status !== 'DRIVER_EN_ROUTE') return { sharing: false, ended: true };   // เข้าโรงโม่แล้ว เลิกรับตำแหน่ง
  var lat = Number(p.lat), lng = Number(p.lng), acc = Number(p.accuracy);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) fail_('BAD_INPUT', 'พิกัดไม่ถูกต้อง');
  var last = row.loc_at ? parseDate_(row.loc_at) : null;
  if (last && new Date().getTime() - last.getTime() < LOC_MIN_GAP_SEC * 1000) return { sharing: true, at: row.loc_at };
  ensureSchemaCols_(SHEET.PICKUPS);
  var now = nowStr_();
  var patch = {
    loc_lat: Math.round(lat * 1e5) / 1e5, loc_lng: Math.round(lng * 1e5) / 1e5,       // ทศนิยม 5 ตำแหน่ง ≈ 1 เมตร
    loc_acc: isFinite(acc) && acc > 0 ? Math.min(Math.round(acc), 99999) : '', loc_at: now
  };
  if (!row.loc_consent_at) patch.loc_consent_at = now;                                   // เวลาที่คนขับกดอนุญาตครั้งแรกของเที่ยวนี้
  Db.update(SHEET.PICKUPS, 'pickup_id', row.pickup_id, patch);
  var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id);
  var dist = quarry && (num_(quarry.lat) || num_(quarry.lng)) ? Math.round(distKm_(lat, lng, num_(quarry.lat), num_(quarry.lng)) * 10) / 10 : '';
  return { sharing: true, at: now, distance_km: dist };
}

/* ============================================================================
 * ยืนยันตัวตน / สมาชิก
 * ========================================================================== */
function apiMe_(p, s) {
  if (s.user_type === 'STAFF') {
    var u = Db.findOne(SHEET.USERS, 'user_id', s.user_id);
    if (!u) fail_('AUTH_REQUIRED', 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    return { type: 'STAFF', user: Auth.staffView(u), expires_at: s.expires_at };
  }
  return { type: 'MEMBER', member: Crm.memberView(memberOf_(s)), expires_at: s.expires_at };
}

function memberOf_(s) {
  var m = Db.findOne(SHEET.MEMBERS, 'member_id', s.user_id);
  if (!m) fail_('AUTH_REQUIRED', 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
  return m;
}

function apiMemberUpdate_(p, s) {
  var m = memberOf_(s);
  var patch = { updated_at: nowStr_() };
  if (p.full_name !== undefined) {
    patch.full_name = str_(p.full_name, 120);
    if (!patch.full_name) fail_('BAD_INPUT', 'กรุณากรอกชื่อ-นามสกุล');
  }
  if (p.company_name !== undefined) patch.company_name = str_(p.company_name, 160);
  if (p.tax_id !== undefined) {
    patch.tax_id = str_(p.tax_id, 20).replace(/\D/g, '');
    if (patch.tax_id && patch.tax_id.length !== 13) fail_('BAD_INPUT', 'เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก');
  }
  if (p.tax_branch !== undefined) patch.tax_branch = str_(p.tax_branch, 60);
  if (p.billing_address !== undefined) patch.billing_address = str_(p.billing_address, 400);
  if (p.default_delivery_address !== undefined) patch.default_delivery_address = str_(p.default_delivery_address, 400);
  if (p.saved_trucks !== undefined) patch.saved_trucks_json = JSON.stringify(Crm.parseTrucks(JSON.stringify(p.saved_trucks || [])));
  var updated = withLock_(function () {
    if (p.phone !== undefined) {
      var phone = normalizePhone_(p.phone);
      if (!isValidPhone_(phone)) fail_('BAD_INPUT', 'เบอร์โทรศัพท์ไม่ถูกต้อง');
      patch.phone = phone;
      // สมาชิกที่สมัครผ่าน LINE: ใช้เบอร์เป็น customer_key ได้เมื่อยังไม่มีใครใช้
      if (String(m.customer_key).indexOf('LINE:') === 0 && !Db.findOne(SHEET.MEMBERS, 'customer_key', phone)) {
        patch.customer_key = phone;
      }
    }
    return Db.update(SHEET.MEMBERS, 'member_id', m.member_id, patch);
  });
  return Crm.memberView(updated);
}

function apiMemberPoints_(p, s) {
  var m = memberOf_(s);
  var enabled = Settings.flag('ENABLE_LOYALTY_POINTS');
  return {
    enabled: enabled,
    points_balance: num_(m.points_balance),
    tier: m.tier || 'STANDARD',
    baht_per_point: Settings.num('POINTS_BAHT_PER_POINT', 100),
    ledger: !enabled ? [] : Db.where(SHEET.POINTS, function (x) { return String(x.member_id) === String(m.member_id); })
      .reverse().slice(0, 100).map(function (x) {
        return { points_change: num_(x.points_change), balance_after: num_(x.balance_after), reason: x.reason, created_at: x.created_at };
      })
  };
}

/* ============================================================================
 * ฝ่ายโรงโม่หิน (เห็นเฉพาะคิวของโรงโม่ตัวเอง)
 * ========================================================================== */
function quarryOrder_(p, s) {
  if (!s.quarry_id) fail_('FORBIDDEN', 'บัญชีนี้ยังไม่ได้ผูกกับโรงโม่');
  // QR ของออเดอร์หลายเที่ยวเป็น "รหัสออเดอร์/เลขเที่ยว" เช่น WP-251129-AB2CD/2
  var order = p.order_id ? Db.findOne(SHEET.ORDERS, 'order_id', p.order_id)
    : Db.findOne(SHEET.ORDERS, 'tracking_code', str_(p.code, 40).toUpperCase().split('/')[0]);
  var visible = [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY, STATUS.COMPLETED];
  if (!order || isTrue_(order.is_deleted) || String(order.quarry_id) !== String(s.quarry_id) || visible.indexOf(order.order_status) < 0) {
    fail_('NOT_FOUND', 'ไม่พบคิวรถนี้ในโรงโม่ของคุณ (หรือยังไม่ได้ออกใบสั่งของ)');
  }
  return order;
}

/** เที่ยวรถที่ฝ่ายโรงโม่ทำรายการ: ระบุ pickup_id / เลขเที่ยว (จาก QR "รหัส/เที่ยว") หรือให้ระบบเลือกเที่ยวที่น่าจะใช่ */
function quarryTrip_(order, p, event) {
  var no = p.trip_no || (String(p.code || '').split('/')[1] || '');
  return Trips.pick(order, { pickup_id: p.pickup_id, trip_no: no }, event);
}

/** คิวของเที่ยวรถ 1 เที่ยว (withSiblings = แนบรายการเที่ยวอื่นของออเดอร์เดียวกัน ให้หน้าสแกนเลือกคันที่ถูกต้องได้) */
function quarryView_(order, row, withSiblings) {
  var trips = Trips.list(order);
  var trip = trips.filter(function (t) { return row && String(t.pickup_id) === String(row.pickup_id); })[0] || trips[0];
  var items = orderItems_(order.order_id);
  var collects = Money.quarryCollects();
  var pays = Money.tripPays(order, trips, null, collects);
  var v = OrderSvc.viewQueue(order, trip, items, Docs.activeDoc(order.order_id, 'QUARRY_DISPATCH'), trips.length, pays[trip.trip_no]);
  v.needs_collect = collects && !!v.pay && v.pay.mode === 'COLLECT' && v.pay.weighed === true;
  if (withSiblings && trips.length > 1) {
    v.siblings = trips.map(function (t) {
      return {
        pickup_id: t.pickup_id, trip_no: t.trip_no, truck_plate: t.truck_plate,
        items_text: Trips.itemsText(t, items), pickup_status: t.status
      };
    });
  }
  return v;
}

function apiQuarryCheckin_(p, s) {
  var order = quarryOrder_(p, s);
  var row = quarryTrip_(order, p, 'ON_TRUCK_CHECKIN');
  TriggerEngine.fire('ON_TRUCK_CHECKIN', order.order_id, {
    actor: { role: ROLE.QUARRY_STAFF, id: s.user_id }, source: 'QUARRY', weight_in: p.weight_in, pickup_id: row.pickup_id
  });
  return quarryView_(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id), row);
}

function apiQuarryComplete_(p, s) {
  var order = quarryOrder_(p, s);
  var row = quarryTrip_(order, p, 'ON_WEIGHBRIDGE_DONE');
  var result = TriggerEngine.fire('ON_WEIGHBRIDGE_DONE', order.order_id, {
    actor: { role: ROLE.QUARRY_STAFF, id: s.user_id }, pickup_id: row.pickup_id,
    weight_in: p.weight_in, weight_out: p.weight_out, net_weight: p.net_weight,
    weigh_image_base64: p.weigh_image_base64, weigh_mime: p.weigh_mime,
    load_image_base64: p.load_image_base64, load_mime: p.load_mime, notes: p.notes
  });
  var view = quarryView_(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id), row);
  view.warning = result.warning || '';
  view.order_completed = result.to === STATUS.COMPLETED || result.to === STATUS.OUT_FOR_DELIVERY;
  return view;
}

/**
 * ฝ่ายโรงโม่กด "รับเงินแล้ว" หลังชั่งหนัก (ลูกค้าจ่ายที่โรงโม่ หรือจ่ายส่วนต่างน้ำหนัก)
 *   p = { order_id, pickup_id, method: CASH | TRANSFER, amount }  — amount ไม่ระบุ = ยอดที่ต้องเก็บของเที่ยวนั้น
 *       evidence_image_base64 (ไม่บังคับ) = หลักฐานรับเงิน: รูปสลิปของคนขับ / รูปเงินสด / ใบรับเงินที่เซ็นแล้ว | slip_qr = ข้อความ QR ในสลิป
 */
function apiQuarryCollect_(p, s) {
  if (!Money.quarryCollects()) fail_('FEATURE_DISABLED', 'ร้านกำหนดให้แอดมินเป็นผู้บันทึกรับเงิน กรุณาแจ้งแอดมิน');
  var order = quarryOrder_(p, s);
  var row = quarryTrip_(order, p, 'ON_TRUCK_CHECKIN');
  if (row.pay_status !== 'DUE' || !(num_(row.pay_due) > 0)) fail_('INVALID_TRANSITION', 'เที่ยวนี้ไม่มียอดที่ต้องเก็บ (อาจบันทึกรับเงินไปแล้ว) กรุณารีเฟรช');
  var due = num_(row.pay_due);
  var amount = num_(p.amount) > 0 ? round2_(p.amount) : due;
  if (amount > due + Money.tol()) fail_('BAD_INPUT', 'จำนวนเงินมากกว่ายอดที่ต้องเก็บของเที่ยวนี้ (' + money_(due) + ' บาท)');
  var method = p.method === 'TRANSFER' ? 'TRANSFER' : 'CASH';
  var snap = Trips.snapshot(order, row);
  var evidence = paymentEvidence_(order, p, method, s.user_id);
  var evDup = evidence && evidence.read ? SlipReader.duplicates(evidence.read.ref, order.order_id) : [];
  var result = TriggerEngine.fire('ON_PAYMENT_APPROVED', order.order_id, {
    actor: { role: ROLE.QUARRY_STAFF, id: s.user_id }, manual: true, amount: amount, payment_method: method,
    pickup_id: row.pickup_id, source: 'QUARRY', evidence: evidence,
    note: 'เก็บเงินหน้าโรงโม่ ' + money_(amount) + ' บาท (' + PAY_METHOD_LABEL[method] + ')' + (snap.label ? ' • ' + snap.label : '') + ' • ' + snap.truck_plate
  });
  var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
  Notify.admins('โรงโม่รับเงินแล้ว ' + order.tracking_code, [
    'ลูกค้า: ' + (order.company_name || order.customer_name),
    'รับ ' + money_(amount) + ' บาท (' + PAY_METHOD_LABEL[method] + ')' + (snap.label ? ' • ' + snap.label : '') + ' • ทะเบียน ' + snap.truck_plate,
    evidence ? '📎 แนบหลักฐานแล้ว' : 'ไม่ได้แนบหลักฐาน',
    evidence && evidence.read ? slipReadLine_(evidence.read, amount) : '',
    evDup.length ? '⚠️ สลิปนี้เคยแนบกับออเดอร์ ' + evDup.join(', ') + ' แล้ว' : '',
    method === 'TRANSFER' ? '→ เป็นเงินโอน กรุณาตรวจยอดเข้าบัญชี' : '',
    Money.state(fresh).due_now > 0 ? 'ยังค้างอีก ' + money_(Money.state(fresh).due_now) + ' บาท' : ''
  ], adminOrderUrl_(order), { badge: 'รับเงินหน้าโรงโม่', icon: '💵', button: 'เปิดออเดอร์นี้' });
  var view = quarryView_(fresh, row);
  view.warning = result.warning || '';
  return view;
}

/* ============================================================================
 * แอดมิน / ผู้บริหาร
 * ========================================================================== */
function adminOrder_(orderId) {
  var order = Db.findOne(SHEET.ORDERS, 'order_id', orderId);
  if (!order || isTrue_(order.is_deleted)) fail_('NOT_FOUND', 'ไม่พบคำสั่งซื้อ');
  return order;
}

function adminFire_(event, p, s, ctx) {
  var order = adminOrder_(p.order_id);
  ctx.actor = { role: s.role, id: s.user_id };
  var result = TriggerEngine.fire(event, order.order_id, ctx);
  return { result: result, order: OrderSvc.viewAdminFull(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id)) };
}

function apiAdminUpdateOrder_(p, s) {
  var order = adminOrder_(p.order_id);
  if (order.order_status === STATUS.COMPLETED || order.order_status === STATUS.CANCELLED) {
    fail_('INVALID_TRANSITION', 'ออเดอร์ที่ปิดงานหรือยกเลิกแล้วแก้ไขไม่ได้');
  }
  var f = p.fields || {};
  var patch = {};
  var changed = [];
  function set(key, value) {
    if (String(order[key]) !== String(value)) { patch[key] = value; changed.push(key); }
  }
  if (f.customer_name !== undefined && str_(f.customer_name, 120)) set('customer_name', str_(f.customer_name, 120));
  if (f.company_name !== undefined) set('company_name', str_(f.company_name, 160));
  if (f.tax_id !== undefined) set('tax_id', str_(f.tax_id, 20).replace(/\D/g, ''));
  if (f.tax_branch !== undefined) set('tax_branch', str_(f.tax_branch, 60));
  if (f.tax_buyer_type !== undefined) {
    var curType = order.tax_buyer_type || '';
    var newType = f.tax_buyer_type === 'PERSON' ? 'PERSON' : (f.tax_buyer_type === 'COMPANY' ? 'COMPANY' : '');
    if (curType !== newType) { patch.tax_buyer_type = newType; changed.push('tax_buyer_type'); }
  }
  var effType = patch.tax_buyer_type !== undefined ? patch.tax_buyer_type : (order.tax_buyer_type || '');
  var effTax = patch.tax_id !== undefined ? patch.tax_id : String(order.tax_id || '');
  if (effTax && effTax.length !== 13) fail_('BAD_INPUT', 'เลขประจำตัวผู้เสียภาษี / เลขประจำตัวประชาชน ต้องมี 13 หลัก');
  if (effType === 'PERSON' && effTax && !validThaiId_(effTax)) fail_('BAD_INPUT', 'เลขประจำตัวประชาชนไม่ถูกต้อง กรุณาตรวจสอบ');
  if (effType === 'PERSON' && patch.tax_buyer_type !== undefined && order.tax_branch) { patch.tax_branch = ''; if (changed.indexOf('tax_branch') < 0) changed.push('tax_branch'); }
  if (f.billing_address !== undefined) set('billing_address', str_(f.billing_address, 400));
  if (Trips.count(order) < 2) {   // ออเดอร์หลายเที่ยวแก้รถที่ "แผนเที่ยวรถ" (admin.setTrips) เท่านั้น
    if (f.truck_plate !== undefined && str_(f.truck_plate, 30)) set('truck_plate', str_(f.truck_plate, 30));
    if (f.driver_name !== undefined) set('driver_name', str_(f.driver_name, 80));
    if (f.driver_phone !== undefined) set('driver_phone', normalizePhone_(f.driver_phone));
  }
  if (f.scheduled_date !== undefined && f.scheduled_date) set('scheduled_date', assertDate_(f.scheduled_date));
  if (f.scheduled_time_slot !== undefined && f.scheduled_time_slot) set('scheduled_time_slot', str_(f.scheduled_time_slot, 20));
  if (f.admin_notes !== undefined) set('admin_notes', str_(f.admin_notes, 1000));
  if (!changed.length) return { order: OrderSvc.viewAdminFull(order), needs_reissue: false };
  patch.updated_at = nowStr_();
  withLock_(function () {
    Db.update(SHEET.ORDERS, 'order_id', order.order_id, patch);
    var pk = Trips.rows(order.order_id)[0];
    if (pk) {
      var pkPatch = {};
      ['truck_plate', 'driver_name', 'driver_phone'].forEach(function (k) { if (patch[k] !== undefined) pkPatch[k] = patch[k]; });
      if (Object.keys(pkPatch).length) Db.update(SHEET.PICKUPS, 'pickup_id', pk.pickup_id, pkPatch);
    }
  });
  var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
  TriggerEngine.log(fresh, 'ON_ADMIN_EDIT', 'แก้ไข: ' + changed.join(', '), false, { role: s.role, id: s.user_id });
  var docFields = ['truck_plate', 'driver_name', 'scheduled_date', 'scheduled_time_slot', 'customer_name', 'company_name', 'tax_id', 'tax_branch', 'tax_buyer_type', 'billing_address'];
  var issued = [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING].indexOf(fresh.order_status) >= 0;
  return {
    order: OrderSvc.viewAdminFull(fresh),
    needs_reissue: issued && changed.some(function (k) { return docFields.indexOf(k) >= 0; })
  };
}

/**
 * แอดมินเปลี่ยนเงื่อนไขการชำระของออเดอร์ (เช่น ลูกค้าโอนไม่ทัน ขอจ่ายที่โรงโม่ / ให้ตัดจากเงินฝาก)
 *   ออเดอร์ที่ยืนยันแล้วและรอชำระ: เปลี่ยนเป็นจ่ายที่โรงโม่หรือเงินฝาก = ปล่อยคิวเข้าโรงโม่ทันที (เงินที่จ่ายมาแล้วบางส่วนถูกนับให้)
 *   ปล่อยคิวแล้ว: เปลี่ยนกลับเป็น "โอนก่อนรับหิน" ไม่ได้ และการเปลี่ยนมีผลกับเที่ยวที่ยังไม่ได้ชั่งเท่านั้น
 */
function apiAdminSetPaymentTerms_(p, s) {
  var order = adminOrder_(p.order_id);
  var st = order.order_status;
  if ([STATUS.SUBMITTED, STATUS.CONFIRMED, STATUS.SLIP_UPLOADED, STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING].indexOf(st) < 0) {
    fail_('INVALID_TRANSITION', 'สถานะปัจจุบันเปลี่ยนเงื่อนไขการชำระไม่ได้');
  }
  var member = order.member_id ? Db.findOne(SHEET.MEMBERS, 'member_id', order.member_id) : null;
  var terms = Money.assertTerms(p.payment_terms, order, member);
  var isDep = terms === PAY_TERMS.DEPOSIT;
  var newDep = isDep && hasValue_(p.deposit_amount) && num_(p.deposit_amount) > 0 ? round2_(p.deposit_amount) : 0;   // แอดมินกำหนดยอดมัดจำเอง
  if (terms === Money.terms(order) && !(newDep && !isReleased_(st) && newDep !== Money.deposit(order))) {
    return { order: OrderSvc.viewAdminFull(order), released: false };
  }
  if (isReleased_(st) && (terms === PAY_TERMS.BEFORE || isDep)) fail_('INVALID_TRANSITION', 'ออเดอร์นี้ปล่อยคิวเข้าโรงโม่แล้ว เปลี่ยนเป็น "' + PAY_TERMS_LABEL[terms] + '" ไม่ได้');
  if (st === STATUS.SLIP_UPLOADED && terms !== PAY_TERMS.BEFORE && !isDep) fail_('INVALID_TRANSITION', 'มีสลิปรอตรวจอยู่ กรุณายืนยันรับเงินหรือตีกลับสลิปก่อนเปลี่ยนเงื่อนไข');
  var actor = { role: s.role, id: s.user_id };
  var termPatch = { payment_terms: terms, updated_at: nowStr_() };
  if (isDep) {
    var depAmt = newDep || Money.depositDefault(order.total_amount);
    if (!(depAmt > 0)) fail_('BAD_INPUT', 'กรุณาระบุยอดมัดจำ');
    if (depAmt > num_(order.total_amount)) fail_('BAD_INPUT', 'มัดจำมากกว่ายอดรวมของออเดอร์');
    ensureSchemaCols_(SHEET.ORDERS);
    termPatch.deposit_amount = depAmt;
  }
  Db.update(SHEET.ORDERS, 'order_id', order.order_id, termPatch);
  var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
  TriggerEngine.log(fresh, 'ON_PAYMENT_TERMS_CHANGED', 'เปลี่ยนเงื่อนไขการชำระ → ' + PAY_TERMS_LABEL[terms] + (isDep ? ' (มัดจำ ' + money_(termPatch.deposit_amount) + ' บาท)' : ''), false, actor);
  var result = null;
  if (st === STATUS.CONFIRMED && Money.payLater(fresh)) {
    result = TriggerEngine.issueDocumentsAndRelease(fresh, actor);   // ปล่อยคิวเข้าโรงโม่
  } else if (isReleased_(st)) {
    Money.sync(order.order_id);
    Notify.quarryStaff(fresh.quarry_id, 'เปลี่ยนการชำระเงิน ' + fresh.tracking_code, quarryOrderLines_(fresh), { badge: 'เปลี่ยนการชำระเงิน', icon: '💳' });
  }
  return {
    order: OrderSvc.viewAdminFull(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id)),
    released: !!result, result: result
  };
}

/* ---------------- เงินฝาก / เครดิตของลูกค้า ---------------- */
function apiAccountInfo_(memberId) {
  var m = Db.findOne(SHEET.MEMBERS, 'member_id', memberId);
  if (!m) fail_('NOT_FOUND', 'ไม่พบข้อมูลลูกค้า');
  return { account: Account.view(m), ledger: Account.ledger(m.member_id, 200) };
}

/** เปิด/ปิดบัญชีเงินฝาก และกำหนดวงเงินเครดิต (ผู้บริหารเท่านั้น) */
function apiAdminAccountSave_(p, s) {
  var m = Db.findOne(SHEET.MEMBERS, 'member_id', p.member_id);
  if (!m) fail_('NOT_FOUND', 'ไม่พบข้อมูลลูกค้า');
  var patch = { updated_at: nowStr_() };
  if (p.account_enabled !== undefined) patch.account_enabled = isTrue_(p.account_enabled) ? 'TRUE' : 'FALSE';
  if (p.credit_limit !== undefined) {
    var limit = round2_(p.credit_limit);
    if (limit < 0 || limit > 100000000) fail_('BAD_INPUT', 'วงเงินเครดิตไม่ถูกต้อง');
    patch.credit_limit = limit;
  }
  if (!hasValue_(m.account_balance)) patch.account_balance = 0;
  Db.update(SHEET.MEMBERS, 'member_id', m.member_id, patch);
  return apiAccountInfo_(m.member_id);
}

/**
 * บันทึกเงินเข้า/ปรับยอดบัญชีลูกค้า
 *   p.kind = DEPOSIT (ลูกค้าวางเงิน) | REFUND (คืนเงินให้ลูกค้า — ยอดลดลง) | ADJUST (ปรับยอด ใส่ค่าบวกหรือลบ — ผู้บริหารเท่านั้น)
 */
function apiAdminAccountDeposit_(p, s) {
  var m = Db.findOne(SHEET.MEMBERS, 'member_id', p.member_id);
  if (!m) fail_('NOT_FOUND', 'ไม่พบข้อมูลลูกค้า');
  if (!Account.enabled(m)) fail_('BAD_INPUT', 'ลูกค้ารายนี้ยังไม่ได้เปิดบัญชีเงินฝาก/เครดิต');
  var kind = ['DEPOSIT', 'REFUND', 'ADJUST'].indexOf(p.kind) >= 0 ? p.kind : 'DEPOSIT';
  var amount = round2_(p.amount);
  if (kind === 'ADJUST') {
    if (s.role !== ROLE.SUPER_ADMIN) fail_('FORBIDDEN', 'การปรับยอดทำได้เฉพาะผู้บริหาร');
    if (!amount) fail_('BAD_INPUT', 'กรุณากรอกจำนวนเงินที่ปรับ (บวกหรือลบ)');
    if (!str_(p.note, 300)) fail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ปรับยอด');
  } else {
    if (!(amount > 0)) fail_('BAD_INPUT', 'กรุณากรอกจำนวนเงินให้ถูกต้อง');
    if (kind === 'REFUND') amount = -amount;
  }
  if (Math.abs(amount) > 100000000) fail_('BAD_INPUT', 'จำนวนเงินสูงผิดปกติ กรุณาตรวจสอบ');
  var method = ['CASH', 'CHEQUE', 'TRANSFER', 'OTHER'].indexOf(p.method) >= 0 ? p.method : 'TRANSFER';
  Account.post(m.member_id, kind, amount, { method: kind === 'ADJUST' ? '' : method, note: p.note }, s.user_id);
  return apiAccountInfo_(m.member_id);
}

/**
 * แอดมินจัด/แก้แผนเที่ยวรถของออเดอร์ (ออเดอร์เดียวหลายคัน/หลายเที่ยว)
 *   p.trips = [{ pickup_id?, truck_plate, driver_name, driver_phone, product_id, qty }]  ([] หรือ 1 รายการ = เที่ยวเดียวทั้งออเดอร์)
 *   p.allow_mismatch = true เมื่อแอดมินยืนยันให้บันทึกแม้ยอดรวมไม่เท่ากับที่สั่ง (เช่น ปิดงานก่อนครบ)
 * หลังปล่อยคิวแล้ว: เที่ยวที่รถเข้าโรงโม่แล้วแก้ไม่ได้ เที่ยวที่เหลือแก้/เพิ่ม/ยกเลิกได้ — ถ้าไม่เหลือเที่ยวค้าง ออเดอร์ปิดงานทันที
 */
function apiAdminSetTrips_(p, s) {
  var order = adminOrder_(p.order_id);
  var editable = [STATUS.SUBMITTED, STATUS.CONFIRMED, STATUS.SLIP_UPLOADED, STATUS.PAID_RECEIPT, STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING];
  if (order.delivery_type !== DELIVERY.SELF_PICKUP) fail_('BAD_INPUT', 'ออเดอร์ที่ร้านจัดส่งเองไม่ต้องจัดเที่ยวรถ');
  var actor = { role: s.role, id: s.user_id };
  var res = withLock_(function () {
    var cur = adminOrder_(order.order_id);
    if (editable.indexOf(cur.order_status) < 0) fail_('INVALID_TRANSITION', 'ออเดอร์ที่ปิดงานหรือยกเลิกแล้วแก้แผนเที่ยวรถไม่ได้');
    return Trips.replan(cur, p.trips, p.allow_mismatch === true);
  });
  var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
  TriggerEngine.log(fresh, 'ON_TRIPS_UPDATED', 'แก้แผนเที่ยวรถ → ' + Trips.truckText(fresh) +
    (res.mismatch.length ? ' (ยอดรวมไม่เท่ากับที่สั่ง)' : ''), false, actor);
  var warning = '';
  var completed = false;
  if ([STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING].indexOf(fresh.order_status) >= 0) {
    // ปล่อยคิวแล้ว: ใบสั่งของ/ใบแจ้งคิว (ไม่ใช่เอกสารการเงิน) มีตารางเที่ยวรถ → ออกใหม่ให้ตรงกับแผนล่าสุด และบอกโรงโม่
    try {
      Docs.issue(fresh, 'PICKUP_ORDER', actor.id);
      Docs.issue(fresh, 'QUARRY_DISPATCH', actor.id);
    } catch (err) {
      console.error('ออกเอกสารหลังแก้แผนเที่ยวรถไม่สำเร็จ: ' + (err && err.stack || err));
      warning = 'บันทึกแผนเที่ยวรถแล้ว แต่ออกใบสั่งของ/ใบแจ้งคิวฉบับใหม่ไม่สำเร็จ กรุณากด "ออกเอกสารอีกครั้ง"';
    }
    Notify.quarryStaff(fresh.quarry_id, 'แก้แผนเที่ยวรถ ' + fresh.tracking_code, quarryOrderLines_(fresh).concat([
      '→ แผนเที่ยวรถเปลี่ยน กรุณาดูคิวล่าสุดในระบบ'
    ]), { badge: 'แก้แผนเที่ยวรถ', icon: '✏️' });
    if (res.all_done && fresh.order_status === STATUS.AT_QUARRY_LOADING) {
      TriggerEngine.fire('ON_ALL_TRIPS_DONE', fresh.order_id, { actor: actor, note: 'ปิดงาน: ไม่มีเที่ยวรถค้างรับแล้ว' });
      completed = true;
    }
  }
  return {
    order: OrderSvc.viewAdminFull(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id)),
    mismatch: res.mismatch, completed: completed, warning: warning
  };
}

/** ออกเอกสารชุดใหม่ (ใช้เมื่อ Chain Trigger สะดุด หรือแก้ข้อมูลหลังออกเอกสาร) */
function apiAdminRegenerateDocs_(p, s) {
  var order = adminOrder_(p.order_id);
  var actor = { role: s.role, id: s.user_id };
  var st = order.order_status;
  var result;
  if (st === STATUS.CONFIRMED || st === STATUS.SLIP_UPLOADED) {
    Docs.issue(order, 'INVOICE', actor.id);
    TriggerEngine.log(order, 'ON_DOCUMENTS_REISSUED', 'ออกใบแจ้งหนี้/วางบิลฉบับใหม่', false, actor);
    result = { event: 'ON_DOCUMENTS_REISSUED' };
  } else if (st === STATUS.PAID_RECEIPT || st === STATUS.PICKUP_ISSUED || st === STATUS.AT_QUARRY_LOADING) {
    result = TriggerEngine.issueDocumentsAndRelease(order, actor);
  } else if (st === STATUS.COMPLETED || st === STATUS.OUT_FOR_DELIVERY) {
    // ใบส่งสินค้าออกรายเที่ยว → ออกใหม่ให้ทุกเที่ยวที่ชั่งน้ำหนักแล้ว
    var doneRows = Trips.rows(order.order_id).filter(function (r) { return TRIP_DONE.indexOf(r.pickup_status) >= 0; });
    if (!doneRows.length) Docs.issue(order, 'DELIVERY_NOTE', actor.id);
    doneRows.forEach(function (r) { Docs.issue(order, 'DELIVERY_NOTE', actor.id, { pickup_id: r.pickup_id }); });
    TriggerEngine.log(order, 'ON_DOCUMENTS_REISSUED', 'ออกใบส่งสินค้าฉบับใหม่', false, actor);
    result = { event: 'ON_DOCUMENTS_REISSUED' };
  } else {
    fail_('INVALID_TRANSITION', 'สถานะปัจจุบันยังไม่มีเอกสารให้ออก');
  }
  return { result: result, order: OrderSvc.viewAdminFull(Db.findOne(SHEET.ORDERS, 'order_id', order.order_id)) };
}

/** ส่งลิงก์ติดตาม / แจ้งเตือนสถานะล่าสุดเข้า LINE ลูกค้าอีกครั้ง */
function apiAdminResend_(p, s) {
  var order = adminOrder_(p.order_id);
  if (!order.notify_line_user_id) {
    fail_('LINE_NOT_LINKED', 'ลูกค้ายังไม่ได้ผูก LINE กับออเดอร์นี้ — คัดลอกลิงก์ติดตามส่งให้ลูกค้าแทน');
  }
  if (!Line.enabled()) fail_('LINE_NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า LINE Channel Access Token');
  var ok = Notify.customer(order, 'STATUS');
  TriggerEngine.log(order, 'ON_RESEND_NOTIFICATION', 'แอดมินส่งแจ้งเตือนซ้ำ', ok, { role: s.role, id: s.user_id });
  if (!ok) fail_('LINE_SEND_FAILED', 'ส่งข้อความ LINE ไม่สำเร็จ (โควตาอาจเต็ม หรือลูกค้าบล็อก OA)');
  return { sent: true };
}

function apiAdminAssignDriver_(p, s) {
  if (!Settings.flag('ENABLE_STORE_DELIVERY')) fail_('FEATURE_DISABLED', 'ยังไม่เปิดบริการจัดส่งโดยรถของร้าน');
  var order = adminOrder_(p.order_id);
  if (order.delivery_type !== DELIVERY.STORE_DELIVERY) fail_('BAD_INPUT', 'ออเดอร์นี้ลูกค้ารับเอง ไม่ต้องมอบหมายคนขับ');
  var driver = Db.findOne(SHEET.USERS, 'user_id', p.driver_user_id);
  if (!driver || driver.role !== ROLE.DRIVER || !isTrue_(driver.is_active)) fail_('BAD_INPUT', 'ไม่พบคนขับรถที่เลือก');
  Db.update(SHEET.ORDERS, 'order_id', order.order_id, { assigned_driver_id: driver.user_id, updated_at: nowStr_() });
  var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
  TriggerEngine.log(fresh, 'ON_DRIVER_ASSIGNED', 'มอบหมายคนขับ: ' + driver.full_name, false, { role: s.role, id: s.user_id });
  Notify.storeDriver(driver.user_id, 'ได้รับมอบหมายงานจัดส่ง ' + order.tracking_code, [
    'รายการ: ' + itemsText_(order.order_id), 'นัด: ' + thaiDate_(order.scheduled_date) + ' ' + (order.scheduled_time_slot || ''),
    'ปลายทาง: ' + order.delivery_address
  ]);
  return { order: OrderSvc.viewAdminFull(fresh) };
}

/** เปิดไฟล์ส่วนตัวบน Drive (เช่น สลิปโอนเงิน) ผ่าน API ที่ตรวจสิทธิ์แอดมินแล้ว */
function apiAdminGetFile_(p) {
  var fileId = str_(p.drive_file_id, 100);
  if (p.payment_id) {
    var pay = Db.findOne(SHEET.PAYMENTS, 'payment_id', p.payment_id);
    if (!pay || !pay.slip_drive_file_id) fail_('NOT_FOUND', 'ไม่พบสลิปของรายการนี้');
    fileId = pay.slip_drive_file_id;
  }
  if (!fileId) fail_('BAD_INPUT', 'ไม่ได้ระบุไฟล์');
  return DriveSvc.readBase64(fileId);
}

function apiAdminSaveCustomer_(p) {
  var m = Db.findOne(SHEET.MEMBERS, 'member_id', p.member_id);
  if (!m) fail_('NOT_FOUND', 'ไม่พบข้อมูลลูกค้า');
  var patch = { updated_at: nowStr_() };
  if (p.admin_internal_notes !== undefined) patch.admin_internal_notes = str_(p.admin_internal_notes, 2000);
  if (p.price_tier !== undefined) {
    var t = Math.round(num_(p.price_tier));
    if (t < 1 || t > 4) fail_('BAD_INPUT', 'ระดับราคาต้องเป็น 1–4');
    patch.price_tier = t;
  }
  if (p.company_name !== undefined) patch.company_name = str_(p.company_name, 160);
  if (p.tax_id !== undefined) patch.tax_id = str_(p.tax_id, 20).replace(/\D/g, '');
  if (p.tax_branch !== undefined) patch.tax_branch = str_(p.tax_branch, 60);
  if (p.billing_address !== undefined) patch.billing_address = str_(p.billing_address, 400);
  Db.update(SHEET.MEMBERS, 'member_id', m.member_id, patch);
  return Crm.customer360(m.member_id);
}

/* ---------------- ข้อมูลหลัก: สินค้า / โรงโม่ ---------------- */
function apiAdminMasterData_(p, s) {
  var showCost = s.role === ROLE.SUPER_ADMIN; // ต้นทุนเห็นเฉพาะผู้บริหาร
  var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');
  return {
    can_see_cost: showCost,
    products: Db.where(SHEET.PRODUCTS, function (x) { return !isTrue_(x.is_deleted); })
      .sort(function (a, b) { return num_(a.sort_order) - num_(b.sort_order); })
      .map(function (x) {
        var v = {
          product_id: x.product_id, sku: x.sku, name: x.name, category: x.category, size_spec: x.size_spec,
          unit: x.unit, price_per_unit: num_(x.price_per_unit), price_2: x.price_2 === '' ? '' : num_(x.price_2),
          price_3: x.price_3 === '' ? '' : num_(x.price_3), price_4: x.price_4 === '' ? '' : num_(x.price_4),
          min_order: num_(x.min_order), quarry_id: x.quarry_id, quarry_name: (quarryBy[x.quarry_id] || {}).name || '',
          image_url: x.image_url, description: x.description, sort_order: num_(x.sort_order),
          is_active: isTrue_(x.is_active), updated_at: x.updated_at
        };
        if (showCost) v.cost_per_unit = x.cost_per_unit === '' ? '' : num_(x.cost_per_unit);
        return v;
      }),
    quarries: Db.all(SHEET.QUARRIES).map(function (q) {
      return {
        quarry_id: q.quarry_id, name: q.name, address: q.address, lat: q.lat, lng: q.lng,
        google_maps_url: q.google_maps_url, contact_name: q.contact_name, contact_phone: q.contact_phone,
        operating_hours: q.operating_hours, truck_rules: q.truck_rules, is_active: isTrue_(q.is_active)
      };
    }),
    time_slots: OrderSvc.timeSlots(),
    drivers: Db.where(SHEET.USERS, function (u) { return u.role === ROLE.DRIVER && isTrue_(u.is_active); })
      .map(function (u) { return { user_id: u.user_id, full_name: u.full_name, phone: u.phone }; }),
    flags: { store_delivery: Settings.flag('ENABLE_STORE_DELIVERY'), loyalty_points: Settings.flag('ENABLE_LOYALTY_POINTS') }
  };
}

function optNum_(v) {
  return (v === '' || v === null || v === undefined) ? '' : Math.max(round2_(v), 0);
}

function apiAdminSaveProduct_(p, s) {
  var name = str_(p.name, 120);
  if (!name) fail_('BAD_INPUT', 'กรุณากรอกชื่อสินค้า');
  if (['ตัน', 'คิว'].indexOf(p.unit) < 0) fail_('BAD_INPUT', 'หน่วยขายต้องเป็น ตัน หรือ คิว');
  if (!Db.findOne(SHEET.QUARRIES, 'quarry_id', p.quarry_id)) fail_('BAD_INPUT', 'กรุณาเลือกโรงโม่');
  var rec = {
    sku: str_(p.sku, 30), name: name, category: str_(p.category, 60), size_spec: str_(p.size_spec, 80),
    unit: p.unit, price_per_unit: Math.max(round2_(p.price_per_unit), 0),
    price_2: optNum_(p.price_2), price_3: optNum_(p.price_3), price_4: optNum_(p.price_4),
    min_order: Math.max(round2_(p.min_order), 0) || 1, quarry_id: p.quarry_id,
    description: str_(p.description, 500), sort_order: Math.round(num_(p.sort_order)),
    is_active: bool_(p.is_active !== false && p.is_active !== 'FALSE'), updated_at: nowStr_()
  };
  if (s.role === ROLE.SUPER_ADMIN && p.cost_per_unit !== undefined) rec.cost_per_unit = optNum_(p.cost_per_unit);
  var img = null;
  var productId = p.product_id || newId_('PRD');
  if (p.image_base64) {
    img = DriveSvc.saveImage({
      key: 'PRODUCTS', category: 'PRODUCT_IMAGE', baseName: 'PRODUCT_' + productId + '_' + DriveSvc.stamp(),
      base64: p.image_base64, mime: p.image_mime, uploadedBy: s.user_id, isPublic: true, monthly: false
    });
    rec.image_drive_id = img.file_id;
    rec.image_url = img.image_url;
  }
  withLock_(function () {
    if (p.product_id) {
      if (!Db.findOne(SHEET.PRODUCTS, 'product_id', p.product_id)) fail_('NOT_FOUND', 'ไม่พบสินค้า');
      Db.update(SHEET.PRODUCTS, 'product_id', p.product_id, rec);
    } else {
      rec.product_id = productId;
      rec.is_deleted = 'FALSE';
      if (rec.image_url === undefined) { rec.image_drive_id = ''; rec.image_url = ''; }
      if (rec.cost_per_unit === undefined) rec.cost_per_unit = '';
      Db.insert(SHEET.PRODUCTS, rec);
    }
  });
  return apiAdminMasterData_(p, s);
}

function apiAdminDeleteProduct_(p, s) {
  if (!Db.findOne(SHEET.PRODUCTS, 'product_id', p.product_id)) fail_('NOT_FOUND', 'ไม่พบสินค้า');
  Db.update(SHEET.PRODUCTS, 'product_id', p.product_id, { is_deleted: 'TRUE', is_active: 'FALSE', updated_at: nowStr_() }); // Soft Delete
  return apiAdminMasterData_(p, s);
}

function apiAdminSaveQuarry_(p, s) {
  var name = str_(p.name, 160);
  if (!name) fail_('BAD_INPUT', 'กรุณากรอกชื่อโรงโม่');
  var lat = str_(p.lat, 20), lng = str_(p.lng, 20);
  if ((lat && !/^-?\d+(\.\d+)?$/.test(lat)) || (lng && !/^-?\d+(\.\d+)?$/.test(lng))) fail_('BAD_INPUT', 'พิกัดละติจูด/ลองจิจูดไม่ถูกต้อง');
  var mapUrl = str_(p.google_maps_url, 500);
  if (mapUrl && !/^https:\/\//i.test(mapUrl)) fail_('BAD_INPUT', 'ลิงก์ Google Maps ต้องขึ้นต้นด้วย https://');
  var rec = {
    name: name, address: str_(p.address, 400), lat: lat, lng: lng, google_maps_url: mapUrl,
    contact_name: str_(p.contact_name, 120), contact_phone: normalizePhone_(p.contact_phone),
    operating_hours: str_(p.operating_hours, 200), truck_rules: str_(p.truck_rules, 1000),
    is_active: bool_(p.is_active !== false && p.is_active !== 'FALSE')
  };
  withLock_(function () {
    if (p.quarry_id) {
      if (!Db.findOne(SHEET.QUARRIES, 'quarry_id', p.quarry_id)) fail_('NOT_FOUND', 'ไม่พบโรงโม่');
      Db.update(SHEET.QUARRIES, 'quarry_id', p.quarry_id, rec);
    } else {
      rec.quarry_id = 'QRY-' + ('00' + (Db.all(SHEET.QUARRIES).length + 1)).slice(-3) + '-' + randCode_(3);
      Db.insert(SHEET.QUARRIES, rec);
    }
  });
  return apiAdminMasterData_(p, s);
}

/* ---------------- บัญชีผู้ใช้ (เฉพาะ SUPER_ADMIN) ---------------- */
function apiAdminUsers_() {
  var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');
  return Db.all(SHEET.USERS).map(function (u) {
    return {
      user_id: u.user_id, username: u.username, full_name: u.full_name, role: u.role, quarry_id: u.quarry_id,
      quarry_name: (quarryBy[u.quarry_id] || {}).name || '', phone: u.phone, line_user_id: u.line_user_id,
      is_active: isTrue_(u.is_active), last_login_at: u.last_login_at, email: VerifiedEmail.of(u),
      password_changed_at: u.password_changed_at || ''
    };
  });
}

function apiAdminSaveUser_(p, s) {
  var roles = [ROLE.SUPER_ADMIN, ROLE.COORDINATOR, ROLE.QUARRY_STAFF, ROLE.DRIVER];
  if (roles.indexOf(p.role) < 0) fail_('BAD_INPUT', 'บทบาทไม่ถูกต้อง');
  var fullName = str_(p.full_name, 120);
  if (!fullName) fail_('BAD_INPUT', 'กรุณากรอกชื่อผู้ใช้งาน');
  var quarryId = p.role === ROLE.QUARRY_STAFF ? str_(p.quarry_id, 40) : '';
  if (p.role === ROLE.QUARRY_STAFF && !Db.findOne(SHEET.QUARRIES, 'quarry_id', quarryId)) fail_('BAD_INPUT', 'กรุณาเลือกโรงโม่ของพนักงาน');
  var rec = {
    full_name: fullName, role: p.role, quarry_id: quarryId, phone: normalizePhone_(p.phone),
    line_user_id: str_(p.line_user_id, 60), is_active: bool_(p.is_active !== false && p.is_active !== 'FALSE')
  };
  if (p.password) {
    Auth.assertStaffPassword(p.password);
    Object.assign(rec, Auth.staffPasswordPatch(p.password));
  }
  var revokeId = '';
  // อีเมลสำหรับกู้รหัสผ่าน: ผู้บริหารกรอกให้ ระบบเซ็นกำกับ (อีเมลที่พิมพ์ลงชีตเองใช้กู้รหัสไม่ได้)
  var mail = p.email === undefined ? null : normalizeEmail_(p.email);
  if (mail && !isValidEmail_(mail)) fail_('BAD_INPUT', 'อีเมลไม่ถูกต้อง');
  if (mail !== null) ensureSchemaCols_(SHEET.USERS);
  withLock_(function () {
    var owner = mail ? VerifiedEmail.find(SHEET.USERS, mail) : null;
    if (owner && String(owner.user_id) !== String(p.user_id || '')) fail_('EMAIL_USED', 'อีเมลนี้ใช้กับผู้ใช้อื่นแล้ว');
    if (p.user_id) {
      var u = Db.findOne(SHEET.USERS, 'user_id', p.user_id);
      if (!u) fail_('NOT_FOUND', 'ไม่พบผู้ใช้');
      if (String(u.user_id) === String(s.user_id) && (rec.is_active === 'FALSE' || rec.role !== ROLE.SUPER_ADMIN)) {
        fail_('BAD_INPUT', 'ไม่สามารถปิดการใช้งานหรือลดสิทธิ์บัญชีของตัวเองได้');
      }
      if (mail !== null) Object.assign(rec, VerifiedEmail.patch(u.user_id, mail));
      Db.update(SHEET.USERS, 'user_id', u.user_id, rec);
      if (p.password || rec.is_active === 'FALSE' || rec.role !== u.role) revokeId = u.user_id;
    } else {
      var username = str_(p.username, 40).toLowerCase();
      if (!/^[a-z0-9_.\-]{3,40}$/.test(username)) fail_('BAD_INPUT', 'ชื่อผู้ใช้ต้องเป็น a-z, 0-9, _ . - ยาว 3–40 ตัว');
      if (Db.findOne(SHEET.USERS, 'username', username)) fail_('BAD_INPUT', 'ชื่อผู้ใช้นี้ถูกใช้แล้ว');
      if (!p.password) fail_('BAD_INPUT', 'กรุณากำหนดรหัสผ่านเริ่มต้น');
      rec.user_id = newId_('USR');
      if (mail) Object.assign(rec, VerifiedEmail.patch(rec.user_id, mail));
      rec.username = username;
      rec.last_login_at = '';
      Db.insert(SHEET.USERS, rec);
    }
  });
  if (revokeId && String(revokeId) !== String(s.user_id)) Auth.revokeUserSessions(revokeId);
  return apiAdminUsers_();
}

/* ---------------- ค่าตั้งต้น / Feature Flags ---------------- */
var SETTING_READONLY_PREFIX_ = ['DRIVE_', 'DOC_SEQ_', 'CUSTOMER_CODE_SEQ'];

function apiAdminSettings_(p, s) {
  var isSuper = s.role === ROLE.SUPER_ADMIN;
  return {
    can_edit: isSuper,
    settings: Db.all(SHEET.SETTINGS).filter(function (r) {
      return isSuper || r.category === 'FEATURE_FLAG' || r.category === 'ORDER' || r.category === 'COMPANY';
    }).map(function (r) {
      var readonly = SETTING_READONLY_PREFIX_.some(function (pre) { return String(r.setting_key).indexOf(pre) === 0; });
      return {
        setting_key: r.setting_key, setting_value: String(r.setting_value), category: r.category,
        description: r.description, updated_at: r.updated_at, readonly: readonly || !isSuper
      };
    }),
    line_configured: Line.enabled(),
    webhook_secret_set: !!Secrets.get('WEBHOOK_SECRET')
  };
}

function apiAdminSaveSetting_(p, s) {
  var key = str_(p.setting_key, 60);
  var row = Db.findOne(SHEET.SETTINGS, 'setting_key', key);
  if (!row) fail_('NOT_FOUND', 'ไม่พบค่าตั้งต้น ' + key);
  if (SETTING_READONLY_PREFIX_.some(function (pre) { return key.indexOf(pre) === 0; })) {
    fail_('FORBIDDEN', 'ค่านี้ระบบจัดการเอง แก้ไขผ่านหน้าเว็บไม่ได้');
  }
  var value = str_(p.setting_value, 2000);
  if (row.category === 'FEATURE_FLAG' || row.category === 'NOTIFY') value = isTrue_(value) ? 'TRUE' : 'FALSE';
  if (key === 'BASE_URL' && value && !/^https:\/\//i.test(value)) fail_('BAD_INPUT', 'BASE_URL ต้องขึ้นต้นด้วย https://');
  withLock_(function () { Settings.set(key, value); });
  if (key === 'BASE_URL') Docs.clearTemplateCache();
  return apiAdminSettings_(p, s);
}

/* ---------------- ลูกค้าเดิมที่ไม่ได้เป็นสมาชิก: ดึงข้อมูลและประวัติเดิมด้วยเบอร์โทร ---------------- */
function guestRecallEnabled_() {
  return isTrue_(Settings.get('ENABLE_GUEST_RECALL', 'TRUE'));   // ไม่มีแถวตั้งค่า = เปิด
}

/**
 * ลูกค้าพิมพ์ "เบอร์โทร + หลักฐานจากออเดอร์เดิม" (ทะเบียนรถที่เคยใช้ หรือรหัสออเดอร์เดิม) → คืนข้อมูลสำหรับกรอกฟอร์มและประวัติสั่งซื้อ
 *  - ไม่คืนอะไรเลยถ้ามีแค่เบอร์โทรหรือชื่อ: เบอร์โทรและชื่อเป็นข้อมูลที่คนอื่นรู้ได้ จะกลายเป็นช่องให้เปิดดูข้อมูลลูกค้าคนอื่น
 *  - ข้อความผิดพลาดเหมือนกันทุกกรณี (ไม่บอกว่าเบอร์นี้เคยสั่งหรือไม่) และล็อกชั่วคราวเมื่อผิดซ้ำ
 *  - เบอร์ที่สมัครสมาชิกแล้วต้องเข้าสู่ระบบด้วยรหัสผ่าน (ไม่ให้ใช้ทางนี้ข้ามรหัสผ่าน)
 */
/** รถทุกคันที่ใช้กับออเดอร์: รถหลัก + รถในแผนเที่ยวรถ */
function orderTrucks_(o) {
  var list = [{ plate: o.truck_plate, driver_name: o.driver_name, driver_phone: o.driver_phone }];
  Trips.plan(o).forEach(function (t) {
    list.push({ plate: t.truck_plate, driver_name: t.driver_name, driver_phone: t.driver_phone, capacity: t.capacity });
  });
  return list.filter(function (t) { return t.plate; });
}

function apiRecallCustomer_(p) {
  if (!guestRecallEnabled_()) fail_('FEATURE_DISABLED', 'ร้านยังไม่เปิดให้ดึงข้อมูลเดิมด้วยเบอร์โทร กรุณาสมัครสมาชิกหรือติดต่อแอดมิน');
  var phone = normalizePhone_(p.phone);
  if (!isValidPhone_(phone)) fail_('BAD_INPUT', 'กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง');
  var proof = str_(p.proof, 40);
  if (proof.length < 4) fail_('BAD_INPUT', 'กรุณากรอกทะเบียนรถที่เคยใช้สั่งซื้อ หรือรหัสออเดอร์เดิม (WP-...)');

  var cache = CacheService.getScriptCache();
  var failKey = 'recallfail:' + phone;
  if (Number(cache.get(failKey) || 0) >= APP.LOGIN_MAX_FAILS || Number(cache.get('recallfail:*') || 0) >= APP.RECALL_GLOBAL_FAIL_LIMIT) {
    fail_('RATE_LIMITED', 'ลองผิดหลายครั้ง ระบบพักการดึงข้อมูลไว้ชั่วคราว กรุณาลองใหม่ในอีก 15 นาที หรือติดต่อแอดมิน');
  }

  var orders = Db.where(SHEET.ORDERS, function (o) {
    return normalizePhone_(o.phone) === phone && !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT;
  });
  var code = proof.toUpperCase().replace(/\s/g, '');
  var plate = normalizePlate_(proof);
  var matched = orders.some(function (o) {
    if (String(o.tracking_code).toUpperCase() === code) return true;
    return orderTrucks_(o).some(function (t) {
      var stored = normalizePlate_(t.plate);
      // ตรงทั้งทะเบียน หรือพิมพ์เฉพาะส่วนหน้าโดยไม่ใส่จังหวัด (เช่น 70-1234) ซึ่งต้องยาวอย่างน้อย 6 ตัวอักษร
      return !!stored && (stored === plate || (plate.length >= 6 && stored.indexOf(plate) === 0));
    });
  });
  if (!matched) {
    cache.put(failKey, String(Number(cache.get(failKey) || 0) + 1), APP.LOGIN_LOCK_SECONDS);
    cache.put('recallfail:*', String(Number(cache.get('recallfail:*') || 0) + 1), 600);
    fail_('NOT_FOUND', 'ไม่พบข้อมูลที่ตรงกัน กรุณาตรวจเบอร์โทร และทะเบียนรถหรือรหัสออเดอร์ที่เคยใช้อีกครั้ง');
  }
  cache.remove(failKey);

  var member = Db.findOne(SHEET.MEMBERS, 'customer_key', phone);
  if (member && isTrue_(member.is_registered_member)) {
    fail_('MEMBER_LOGIN_REQUIRED', 'เบอร์นี้สมัครสมาชิกไว้แล้ว กรุณาเข้าสู่ระบบเพื่อดูข้อมูลและประวัติของคุณ');
  }

  orders.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
  var latest = orders[0];
  // เลขประจำตัวประชาชนของบุคคลธรรมดาไม่ถูกส่งคืนทางนี้เด็ดขาด (ยืนยันด้วยเบอร์โทร+ทะเบียนรถเท่านั้น ไม่พอสำหรับข้อมูลระดับนี้)
  var withTax = orders.filter(function (o) { return o.tax_id && o.tax_buyer_type !== 'PERSON'; })[0] || {};
  var withCompany = orders.filter(function (o) { return o.company_name; })[0] || {};
  // ลูกค้าหนึ่งรายอาจใช้รถหลายคัน และออกใบกำกับภาษีหลายบริษัท → คืนทุกรายการที่เคยใช้ (ใหม่สุดก่อน) ให้หน้าเว็บนำไปให้เลือก
  var trucks = [], seen = {};
  orders.forEach(function (o) {
    orderTrucks_(o).forEach(function (t) {
      var k = normalizePlate_(t.plate);
      if (!k) return;
      if (seen[k]) { if (t.capacity && !seen[k].capacity) seen[k].capacity = t.capacity; return; }
      if (trucks.length >= 10) return;
      seen[k] = { plate: t.plate, driver_name: t.driver_name || '', driver_phone: t.driver_phone || '' };
      if (t.capacity) seen[k].capacity = t.capacity;   // ความจุที่ลูกค้าเคยระบุให้รถคันนี้ (ตัน/เที่ยว)
      trucks.push(seen[k]);
    });
  });
  var companies = [], seenCo = {};
  orders.forEach(function (o) {
    var person = o.tax_buyer_type === 'PERSON';
    var tax = person ? '' : String(o.tax_id || '').replace(/\D/g, '');
    var name = person ? (o.company_name || o.customer_name || '') : (o.company_name || '');
    var k = person ? 'p:' + String(name).replace(/\s/g, '').toLowerCase() : (tax || String(name).replace(/\s/g, '').toLowerCase());
    if ((!person && !tax && !name) || k === 'p:' || seenCo[k] || companies.length >= 5) return;
    seenCo[k] = 1;
    companies.push({
      type: person ? 'PERSON' : 'COMPANY', company_name: name, tax_id: tax,
      tax_branch: person ? '' : (o.tax_branch || ''), billing_address: o.billing_address || ''
    });
  });
  return {
    profile: {
      customer_name: latest.customer_name, phone: phone, company_name: latest.company_name || withTax.company_name || withCompany.company_name || '',
      tax_id: withTax.tax_id || '', tax_branch: withTax.tax_branch || '', billing_address: withTax.billing_address || '',
      trucks: trucks.slice(0, 5)
    },
    // บริษัท/รถที่ใช้กับออเดอร์ล่าสุด — หน้าเว็บใช้เป็นค่าที่เดาให้ก่อน
    latest: {
      buyer_type: latest.tax_buyer_type === 'PERSON' ? 'PERSON' : ((latest.tax_id || latest.company_name) ? 'COMPANY' : ''),
      company_tax_id: latest.tax_buyer_type === 'PERSON' ? '' : String(latest.tax_id || '').replace(/\D/g, ''),
      company_name: latest.tax_buyer_type === 'PERSON' ? (latest.company_name || latest.customer_name || '') : (latest.company_name || ''),
      truck_plate: latest.truck_plate || ''
    },
    companies: companies,
    trucks: trucks,
    orders: OrderSvc.historyCards(orders, APP.DEVICE_HISTORY_MAX)
  };
}

/* ---------------- การแจ้งเตือน LINE: กลุ่มแอดมิน / กลุ่มโรงโม่ ---------------- */
var NOTIFY_TOGGLES_ = ['NOTIFY_QUARRY_ON_CONFIRM', 'NOTIFY_QUARRY_EVENING_SUMMARY', 'NOTIFY_ADMIN_ON_COMPLETED', 'NOTIFY_CUSTOMER_EN_ROUTE'];

/** สถานะการผูกกลุ่ม + โควตาข้อความ + ตัวเลือกเหตุการณ์ที่แจ้งเตือน (ไม่ส่ง Group ID ออกไปหน้าเว็บ) */
function apiAdminLineStatus_(p, s) {
  var st = LineGroups.status(isTrue_(p.fresh));
  st.can_edit = s.role === ROLE.SUPER_ADMIN;
  st.toggles = NOTIFY_TOGGLES_.map(function (k) {
    var row = Db.findOne(SHEET.SETTINGS, 'setting_key', k) || {};
    return { key: k, on: Settings.flag(k), description: row.description || '' };
  });
  return st;
}

function apiAdminLineUnlink_(p, s) {
  LineGroups.unlink(p.target);
  return apiAdminLineStatus_({ fresh: true }, s);
}

/** ส่งข้อความทดสอบเข้ากลุ่มที่ผูกไว้ (นับโควตาตามจำนวนสมาชิกกลุ่ม) */
function apiAdminLineTest_(p) {
  if (!Line.enabled()) fail_('LINE_NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า LINE Channel Access Token');
  var t = LineGroups.target(p.target);
  var groupId = LineGroups.get(t.key);
  if (!groupId) fail_('LINE_NOT_LINKED', 'ยังไม่ได้ผูก' + t.label);
  var msg = staffMessage_({
    badge: 'ทดสอบแจ้งเตือน', icon: '🧪', title: 'ทดสอบการแจ้งเตือน — ' + t.label,
    lines: ['ถ้าเห็นข้อความนี้ แปลว่ากลุ่มนี้รับแจ้งเตือนจากระบบ W PAT ได้แล้ว'],
    buttons: [{ label: t.key === 'ADMIN' ? 'เปิดหน้าแอดมิน' : 'เปิดคิวโรงโม่', uri: staffLink_(Urls.page(t.key === 'ADMIN' ? 'admin.html' : 'quarry.html')), primary: true }]
  });
  if (!Line.push(groupId, [msg])) {
    fail_('LINE_SEND_FAILED', 'ส่งไม่สำเร็จ — โควตาข้อความของเดือนนี้อาจเต็ม หรือ LINE OA ถูกนำออกจากกลุ่มแล้ว');
  }
  return { ok: true };
}

/* ---------------- คลังไฟล์ Drive ---------------- */
function apiAdminFiles_(p) {
  var q = str_(p.q, 80).toLowerCase();
  var cat = str_(p.category, 40);
  var orderBy = Db.indexBy(SHEET.ORDERS, 'order_id');
  var rows = Db.all(SHEET.FILES).filter(function (f) {
    if (cat && f.category !== cat) return false;
    if (!q) return true;
    var code = (orderBy[f.ref_order_id] || {}).tracking_code || '';
    return (f.file_name + ' ' + f.ref_order_id + ' ' + code).toLowerCase().indexOf(q) >= 0;
  });
  var total = rows.length;
  return {
    total: total,
    files: rows.slice(-300).reverse().map(function (f) {
      return {
        drive_file_id: f.drive_file_id, file_name: f.file_name, category: f.category, ref_order_id: f.ref_order_id,
        tracking_code: (orderBy[f.ref_order_id] || {}).tracking_code || '', folder_path: f.folder_path,
        mime_type: f.mime_type, file_size_bytes: num_(f.file_size_bytes), drive_url: f.drive_url,
        uploaded_by: f.uploaded_by, uploaded_at: f.uploaded_at,
        is_private: f.category === 'PAYMENT_SLIP'
      };
    })
  };
}

/* ============================================================================
 * คนขับรถของร้าน (Future-Ready — ใช้ได้เมื่อ ENABLE_STORE_DELIVERY = TRUE)
 * ========================================================================== */
function apiDriverJobs_(p, s) {
  if (!Settings.flag('ENABLE_STORE_DELIVERY')) return { enabled: false, jobs: [] };
  var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
  var pickupBy = Db.indexBy(SHEET.PICKUPS, 'order_id');
  var weekAgo = addDaysStr_(todayStr_(), -7);
  var jobs = Db.where(SHEET.ORDERS, function (o) {
    if (isTrue_(o.is_deleted) || String(o.assigned_driver_id) !== String(s.user_id)) return false;
    if (o.delivery_type !== DELIVERY.STORE_DELIVERY) return false;
    if (o.order_status === STATUS.COMPLETED) return String(o.updated_at).substring(0, 10) >= weekAgo;
    return [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY].indexOf(o.order_status) >= 0;
  }).map(function (o) { return OrderSvc.viewDriverJob(o, pickupBy[o.order_id], itemsBy[o.order_id]); });
  jobs.sort(function (a, b) { return (a.scheduled_date + a.scheduled_time_slot).localeCompare(b.scheduled_date + b.scheduled_time_slot); });
  return { enabled: true, jobs: jobs };
}

function apiDriverUploadPod_(p, s) {
  var order = Db.findOne(SHEET.ORDERS, 'order_id', p.order_id);
  if (!order || isTrue_(order.is_deleted) || String(order.assigned_driver_id) !== String(s.user_id)) {
    fail_('NOT_FOUND', 'ไม่พบงานจัดส่งนี้ในรายการของคุณ');
  }
  TriggerEngine.fire('ON_DELIVERY_POD_UPLOADED', order.order_id, {
    actor: { role: ROLE.DRIVER, id: s.user_id },
    pod_image_base64: p.pod_image_base64, pod_mime: p.pod_mime, receiver_name: p.receiver_name
  });
  return apiDriverJobs_(p, s);
}


/* ===================== gas/AuthService.gs ===================== */
/**
 * ============================================================================
 *  AuthService.gs — ล็อกอิน, Session Token, RBAC และลิงก์คนขับ (driver_pass_key)
 * ============================================================================
 *  - รหัสผ่านเก็บเป็น SHA-256 + Salt (+ Pepper ใน Script Properties, วน 200 รอบ)
 *  - พนักงาน: Username + Password  → Session อายุ 12 ชม. (ติ๊ก "จดจำฉันไว้" = 30 วัน)
 *  - ชีต Sessions เก็บเฉพาะแฮชของ Token (ผสม Pepper) — คนที่เปิดดูชีตได้เอาไปใช้ล็อกอินแทนไม่ได้
 *  - สมาชิก:  LINE (LIFF ID Token) หรือ เบอร์โทร + รหัสผ่าน/PIN → Session อายุ 30 วัน
 *  - คนขับรถฝั่งลูกค้า: ไม่มีบัญชี ใช้ code + pass_key เฉพาะออเดอร์
 */

var Auth = {

  makeSalt: function () {
    return Utilities.getUuid().replace(/-/g, '');
  },

  /** SHA-256(salt:password:pepper) วนซ้ำ APP.HASH_ITERATIONS รอบ → hex */
  hash: function (password, salt) {
    var pepper = Secrets.get('PASSWORD_PEPPER');
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
      salt + ':' + password + ':' + pepper, Utilities.Charset.UTF_8);
    for (var i = 1; i < APP.HASH_ITERATIONS; i++) {
      bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
    }
    return bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
  },

  /** เปรียบเทียบแบบเวลาคงที่ */
  safeEqual: function (a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  },

  /* ---------------- กันเดารหัสผ่าน (Brute-force throttle) ---------------- */
  _failKey: function (id) { return 'loginfail:' + id; },

  checkThrottle: function (id) {
    var n = Number(CacheService.getScriptCache().get(this._failKey(id)) || 0);
    if (n >= APP.LOGIN_MAX_FAILS) {
      fail_('LOGIN_LOCKED', 'ใส่รหัสผ่านผิดหลายครั้ง ระบบล็อกชั่วคราว 15 นาที กรุณาลองใหม่ภายหลัง');
    }
  },

  recordFail: function (id) {
    var cache = CacheService.getScriptCache();
    var n = Number(cache.get(this._failKey(id)) || 0) + 1;
    cache.put(this._failKey(id), String(n), APP.LOGIN_LOCK_SECONDS);
  },

  clearFail: function (id) {
    CacheService.getScriptCache().remove(this._failKey(id));
  },

  /* ---------------- Session ---------------- */
  /** แฮชของ Token ที่เก็บลงชีต — ตัว Token จริงอยู่ในเครื่องของผู้ใช้เท่านั้น */
  tokenHash_: function (token) {
    return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
      'session:' + token + ':' + Secrets.get('PASSWORD_PEPPER'), Utilities.Charset.UTF_8)
      .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
  },

  createSession: function (userId, userType, role, quarryId, hours) {
    var token = newToken_();
    var exp = fmtDate_(new Date(Date.now() + hours * 3600000));
    Db.insert(SHEET.SESSIONS, {
      token: this.tokenHash_(token), user_id: userId, user_type: userType, role: role,
      quarry_id: quarryId || '', expires_at: exp, created_at: nowStr_()
    });
    return { token: token, expires_at: exp };
  },

  /** คืน Session ที่ยังไม่หมดอายุ หรือ null */
  getSession: function (token) {
    token = String(token || '');
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    var cache = CacheService.getScriptCache();
    var key = this.tokenHash_(token);
    var hit = cache.get('sess:' + key);
    var s = null;
    if (hit) {
      try { s = JSON.parse(hit); } catch (e) { s = null; }
    }
    if (!s) {
      var row = Db.findOne(SHEET.SESSIONS, 'token', key);
      if (!row) return null;
      s = {
        user_id: row.user_id, user_type: row.user_type, role: row.role,
        quarry_id: row.quarry_id, expires_at: row.expires_at
      };
      // ตรวจว่าบัญชียังใช้งานได้
      if (s.user_type === 'STAFF') {
        var u = Db.findOne(SHEET.USERS, 'user_id', s.user_id);
        if (!u || !isTrue_(u.is_active)) return null;
        s.role = u.role;            // ใช้สิทธิ์ล่าสุดจากฐานข้อมูลเสมอ
        s.quarry_id = u.quarry_id;
      }
      cache.put('sess:' + key, JSON.stringify(s), 300);
    }
    s.token = token;
    var exp = parseDate_(s.expires_at);
    if (!exp || exp.getTime() < Date.now()) return null;
    return s;
  },

  destroySession: function (token) {
    var key = this.tokenHash_(String(token || ''));
    CacheService.getScriptCache().remove('sess:' + key);
    withLock_(function () {
      Db.deleteWhere(SHEET.SESSIONS, function (r) { return String(r.token) === key; });
    });
  },

  /** ออกจากระบบทุกเครื่องของผู้ใช้นี้ (keepToken = ยกเว้นเครื่องที่ใช้อยู่) */
  revokeUserSessions: function (userId, keepToken) {
    var cache = CacheService.getScriptCache();
    var keep = keepToken ? this.tokenHash_(keepToken) : '';
    function match(r) { return String(r.user_id) === String(userId) && String(r.token) !== keep; }
    Db.where(SHEET.SESSIONS, match).forEach(function (r) { cache.remove('sess:' + r.token); });
    withLock_(function () { Db.deleteWhere(SHEET.SESSIONS, match); });
  },

  /* ---------------- พนักงาน (แอดมิน / ผู้บริหาร / โรงโม่ / คนขับของร้าน) ---------------- */
  staffLogin: function (username, password, remember) {
    username = str_(username, 60).toLowerCase();
    password = String(password || '');
    if (!username || !password) fail_('BAD_INPUT', 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
    this.checkThrottle('staff:' + username);
    var user = Db.findOne(SHEET.USERS, 'username', username);
    var ok = !!user && isTrue_(user.is_active) &&
      this.safeEqual(this.hash(password, String(user.salt)), String(user.password_hash));
    if (!ok) {
      this.recordFail('staff:' + username);
      fail_('LOGIN_FAILED', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    if (user.role === ROLE.DRIVER && !Settings.flag('ENABLE_STORE_DELIVERY')) {
      fail_('FEATURE_DISABLED', 'ยังไม่เปิดให้บริการจัดส่งโดยรถของร้าน');
    }
    this.clearFail('staff:' + username);
    var sess = this.createSession(user.user_id, 'STAFF', user.role, user.quarry_id,
      remember === true ? APP.SESSION_DAYS_REMEMBER * 24 : APP.SESSION_HOURS_STAFF);
    Db.update(SHEET.USERS, 'user_id', user.user_id, { last_login_at: nowStr_() });
    return { token: sess.token, expires_at: sess.expires_at, user: this.staffView(user) };
  },

  staffView: function (user) {
    var quarry = user.quarry_id ? Db.findOne(SHEET.QUARRIES, 'quarry_id', user.quarry_id) : null;
    return {
      user_id: user.user_id, username: user.username, full_name: user.full_name, role: user.role,
      quarry_id: user.quarry_id || '', quarry_name: quarry ? quarry.name : '',
      email: VerifiedEmail.of(user)
    };
  },

  changeStaffPassword: function (session, oldPassword, newPassword) {
    var user = Db.findOne(SHEET.USERS, 'user_id', session.user_id);
    if (!user) fail_('NOT_FOUND', 'ไม่พบบัญชีผู้ใช้');
    if (!this.safeEqual(this.hash(String(oldPassword || ''), String(user.salt)), String(user.password_hash))) {
      fail_('LOGIN_FAILED', 'รหัสผ่านเดิมไม่ถูกต้อง');
    }
    this.assertStaffPassword(newPassword);
    Db.update(SHEET.USERS, 'user_id', user.user_id, this.staffPasswordPatch(newPassword));
    this.revokeUserSessions(user.user_id, session.token);   // เครื่องอื่นที่จดจำไว้ต้องล็อกอินใหม่
    return { changed: true };
  },

  /** ข้อมูลรหัสผ่านพนักงานชุดใหม่ (เกลือ + แฮช + เวลาที่เปลี่ยน) — ใช้กับ Db.update/insert */
  staffPasswordPatch: function (pw) {
    ensureSchemaCols_(SHEET.USERS);
    var salt = this.makeSalt();
    return { salt: salt, password_hash: this.hash(String(pw), salt), password_changed_at: nowStr_() };
  },

  assertStaffPassword: function (pw) {
    pw = String(pw || '');
    if (pw.length < 8) fail_('WEAK_PASSWORD', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
    if (pw.length > 100) fail_('WEAK_PASSWORD', 'รหัสผ่านยาวเกินไป');
  },

  /* ---------------- ลูกค้าสมาชิก ---------------- */
  _memberHash: function (password) {
    var salt = this.makeSalt();
    return salt + '$' + this.hash(password, salt); // Members มีคอลัมน์เดียว จึงเก็บรูปแบบ salt$hash
  },

  _memberVerify: function (password, stored) {
    var parts = String(stored || '').split('$');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
    return this.safeEqual(this.hash(password, parts[0]), parts[1]);
  },

  assertMemberPassword: function (pw) {
    pw = String(pw || '');
    if (pw.length < 6) fail_('WEAK_PASSWORD', 'รหัสผ่าน/PIN ต้องยาวอย่างน้อย 6 ตัว');
    if (pw.length > 100) fail_('WEAK_PASSWORD', 'รหัสผ่านยาวเกินไป');
  },

  /**
   * สมัครสมาชิกด้วยเบอร์โทร + รหัสผ่าน
   * ถ้าเบอร์นี้เคยสั่งแบบ Guest มาก่อน ต้องยืนยันด้วยรหัสออเดอร์เดิม (proof_tracking_code)
   * เพื่อกันคนอื่นแอบอ้างเบอร์แล้วเข้าดูประวัติสั่งซื้อ
   */
  memberRegister: function (p) {
    var phone = normalizePhone_(p.phone);
    if (!isValidPhone_(phone)) fail_('BAD_INPUT', 'เบอร์โทรศัพท์ไม่ถูกต้อง');
    var fullName = str_(p.full_name, 120);
    this.assertMemberPassword(p.password);
    this.checkThrottle('reg:' + phone);

    var self = this;
    var member = withLock_(function () {
      var existing = Db.findOne(SHEET.MEMBERS, 'customer_key', phone);
      // ชื่อ/บริษัทไม่บังคับ — เติมให้เองจากออเดอร์แรก และไม่ทับข้อมูลเดิมด้วยค่าว่าง
      var patch = {
        phone: phone,
        password_hash: self._memberHash(String(p.password)),
        is_registered_member: 'TRUE',
        updated_at: nowStr_()
      };
      if (fullName) patch.full_name = fullName;
      if (str_(p.company_name, 160)) patch.company_name = str_(p.company_name, 160);
      if (str_(p.tax_id, 20)) patch.tax_id = str_(p.tax_id, 20).replace(/\D/g, '');
      if (existing) {
        if (isTrue_(existing.is_registered_member)) {
          fail_('ALREADY_REGISTERED', 'เบอร์นี้สมัครสมาชิกแล้ว กรุณาเข้าสู่ระบบ');
        }
        var hasOrders = Db.where(SHEET.ORDERS, function (o) { return String(o.member_id) === String(existing.member_id); });
        if (hasOrders.length > 0) {
          var proof = str_(p.proof_tracking_code, 30).toUpperCase();
          var matched = hasOrders.some(function (o) { return proof && String(o.tracking_code).toUpperCase() === proof; });
          if (!matched) {
            self.recordFail('reg:' + phone);
            fail_('NEED_ORDER_PROOF', 'เบอร์นี้เคยมีประวัติสั่งซื้อ กรุณากรอกรหัสออเดอร์เดิม (WP-...) เพื่อยืนยันตัวตน หรือสมัครผ่าน LINE');
          }
        }
        return Db.update(SHEET.MEMBERS, 'member_id', existing.member_id, patch);
      }
      return Db.insert(SHEET.MEMBERS, Object.assign(self.newMember_(newId_('MEM'), phone), patch));
    });
    return this.memberSession_(member);
  },

  memberSession_: function (member) {
    var sess = this.createSession(member.member_id, 'MEMBER', ROLE.MEMBER, '', APP.SESSION_DAYS_MEMBER * 24);
    return { token: sess.token, expires_at: sess.expires_at, member: Crm.memberView(member) };
  },

  /** ระเบียนสมาชิกใหม่ (ค่าเริ่มต้น) */
  newMember_: function (id, key) {
    return {
      member_id: id, customer_key: key, line_user_id: '', full_name: '', company_name: '', tax_id: '', phone: '', password_hash: '',
      billing_address: '', default_delivery_address: '', saved_trucks_json: '[]',
      total_orders_count: 0, total_spent_amount: 0, total_quantity_ordered: 0, last_order_at: '',
      customer_segment: 'NEW', admin_internal_notes: '', points_balance: 0, tier: 'STANDARD',
      line_chat_mode: 'BOT', is_registered_member: 'TRUE', created_at: nowStr_(), updated_at: nowStr_()
    };
  },

  memberLogin: function (phone, password) {
    phone = normalizePhone_(phone);
    password = String(password || '');
    if (!phone || !password) fail_('BAD_INPUT', 'กรุณากรอกเบอร์โทรและรหัสผ่าน');
    this.checkThrottle('member:' + phone);
    var member = Db.findOne(SHEET.MEMBERS, 'customer_key', phone);
    var ok = !!member && isTrue_(member.is_registered_member) && this._memberVerify(password, member.password_hash);
    if (!ok) {
      this.recordFail('member:' + phone);
      fail_('LOGIN_FAILED', 'เบอร์โทรหรือรหัสผ่านไม่ถูกต้อง');
    }
    this.clearFail('member:' + phone);
    return this.memberSession_(member);
  },

  /** ตรวจ LINE ID Token กับ LINE Platform → คืน { sub, name, picture } */
  verifyLineIdToken: function (idToken) {
    var channelId = Settings.get('LINE_LOGIN_CHANNEL_ID', '');
    if (!channelId) fail_('LINE_NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า LINE Login');
    if (!idToken) fail_('BAD_INPUT', 'ไม่พบ LINE ID Token');
    var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'post',
      payload: { id_token: String(idToken), client_id: channelId },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) fail_('LINE_TOKEN_INVALID', 'ยืนยันตัวตนผ่าน LINE ไม่สำเร็จ กรุณาลองใหม่');
    var data = JSON.parse(res.getContentText());
    if (!data.sub) fail_('LINE_TOKEN_INVALID', 'ยืนยันตัวตนผ่าน LINE ไม่สำเร็จ');
    return { sub: String(data.sub), name: str_(data.name, 120), picture: data.picture || '' };
  },

  /** ล็อกอินอัตโนมัติผ่าน LINE (LIFF) — สร้างสมาชิกให้เองถ้ายังไม่มี */
  lineLogin: function (idToken) {
    var profile = this.verifyLineIdToken(idToken);
    var member = withLock_(function () {
      var m = Db.findOne(SHEET.MEMBERS, 'line_user_id', profile.sub);
      if (m) {
        if (!isTrue_(m.is_registered_member)) {
          m = Db.update(SHEET.MEMBERS, 'member_id', m.member_id, { is_registered_member: 'TRUE', updated_at: nowStr_() });
        }
        return m;
      }
      return Db.insert(SHEET.MEMBERS, {
        member_id: newId_('MEM'), customer_key: 'LINE:' + profile.sub, line_user_id: profile.sub,
        full_name: profile.name, company_name: '', tax_id: '', phone: '', password_hash: '',
        billing_address: '', default_delivery_address: '', saved_trucks_json: '[]',
        total_orders_count: 0, total_spent_amount: 0, total_quantity_ordered: 0, last_order_at: '',
        customer_segment: 'NEW', admin_internal_notes: '', points_balance: 0, tier: 'STANDARD',
        line_chat_mode: 'BOT', is_registered_member: 'TRUE', created_at: nowStr_(), updated_at: nowStr_()
      });
    });
    return this.memberSession_(member);
  },

  changeMemberPassword: function (session, oldPassword, newPassword) {
    var member = Db.findOne(SHEET.MEMBERS, 'member_id', session.user_id);
    if (!member) fail_('NOT_FOUND', 'ไม่พบข้อมูลสมาชิก');
    // สมาชิกที่สมัครผ่าน LINE ยังไม่มีรหัสผ่าน → ตั้งใหม่ได้เลย
    if (member.password_hash && !this._memberVerify(String(oldPassword || ''), member.password_hash)) {
      fail_('LOGIN_FAILED', 'รหัสผ่านเดิมไม่ถูกต้อง');
    }
    this.assertMemberPassword(newPassword);
    Db.update(SHEET.MEMBERS, 'member_id', member.member_id, {
      password_hash: this._memberHash(String(newPassword)), updated_at: nowStr_()
    });
    this.revokeUserSessions(member.member_id, session.token);
    return { changed: true };
  },

  /* ---------------- ลิงก์รับหินของคนขับรถฝั่งลูกค้า ---------------- */
  /** ตรวจ code + pass_key เฉพาะออเดอร์ — คืน Order หรือโยน Error */
  verifyDriverPass: function (code, key) {
    code = str_(code, 30).toUpperCase();
    key = str_(key, 60);
    if (!code || !key) fail_('INVALID_LINK', 'ลิงก์ไม่ถูกต้อง');
    this.checkThrottle('pass:' + code);
    var order = Db.findOne(SHEET.ORDERS, 'tracking_code', code);
    var ok = !!order && !isTrue_(order.is_deleted) && !!order.driver_pass_key &&
      this.safeEqual(String(order.driver_pass_key), key);
    if (!ok) {
      this.recordFail('pass:' + code);
      fail_('INVALID_LINK', 'ลิงก์รับหินไม่ถูกต้องหรือถูกยกเลิกแล้ว กรุณาขอลิงก์ใหม่จากผู้สั่งซื้อ');
    }
    var allowed = [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY, STATUS.COMPLETED];
    if (allowed.indexOf(order.order_status) < 0) {
      fail_('INVALID_LINK', 'ออเดอร์นี้ยังไม่พร้อมรับหิน หรือถูกยกเลิกแล้ว');
    }
    return order;
  }
};

/** งานตั้งเวลา: ล้าง Session ที่หมดอายุ (ทุกวัน 03:00 น.) */
function jobCleanupSessions() {
  var now = Date.now();
  withLock_(function () {
    Db.deleteWhere(SHEET.SESSIONS, function (r) {
      var exp = parseDate_(r.expires_at);
      return !exp || exp.getTime() < now;
    });
  });
}


/* ===================== gas/CustomerCrmService.gs ===================== */
/**
 * ============================================================================
 *  CustomerCrmService.gs — CRM ลูกค้า, ตรวจจับลูกค้าเก่าอัตโนมัติ, Customer 360°
 * ============================================================================
 *  ตรวจจับจาก 4 ช่องทาง: เบอร์โทร (Normalized) / LINE User ID / เลขผู้เสียภาษี / ทะเบียนรถ
 *  ป้ายสถานะ: 🟢 ลูกค้าใหม่ | 🟡 เคยสั่งแล้ว (X ครั้ง | ยอดสะสม Y บาท) | 👑 VIP
 */

var Crm = {

  /** มุมมองข้อมูลสมาชิกสำหรับ "ตัวลูกค้าเอง" (ไม่มีบันทึกภายในของแอดมิน/รหัสผ่าน) */
  memberView: function (m) {
    return {
      member_id: m.member_id,
      full_name: m.full_name || '',
      company_name: m.company_name || '',
      tax_id: m.tax_id || '',
      tax_branch: m.tax_branch || '',
      phone: m.phone || '',
      billing_address: m.billing_address || '',
      default_delivery_address: m.default_delivery_address || '',
      saved_trucks: this.parseTrucks(m.saved_trucks_json),
      account: Account.view(m),   // เงินฝาก/เครดิต (ถ้าแอดมินเปิดให้) — ใช้เลือกวิธีชำระ "ตัดจากเงินฝาก"
      line_linked: !!m.line_user_id,
      has_password: !!m.password_hash,
      can_use_pin: isValidPhone_(String(m.customer_key)),   // เข้าด้วยเบอร์โทร + PIN ได้
      email: VerifiedEmail.of(m),
      customer_segment: m.customer_segment || 'NEW',
      total_orders_count: num_(m.total_orders_count),
      points_balance: num_(m.points_balance),
      tier: m.tier || 'STANDARD'
    };
  },

  parseTrucks: function (json) {
    try {
      var arr = JSON.parse(json || '[]');
      if (Object.prototype.toString.call(arr) !== '[object Array]') return [];
      return arr.map(function (t) {
        var out = { plate: str_(t.plate, 30), driver_name: str_(t.driver_name, 80), driver_phone: normalizePhone_(t.driver_phone) };
        var cap = round2_(t.capacity);   // ความจุที่ลูกค้าระบุให้รถคันนี้ (ตัน/เที่ยว) — ใช้ช่วยแบ่งเที่ยวรถ
        if (cap > 0 && cap <= 200) out.capacity = cap;
        return out;
      }).filter(function (t) { return t.plate; }).slice(0, 20);
    } catch (e) {
      return [];
    }
  },

  /** เพิ่มทะเบียนรถลงรายชื่อประจำ (ไม่ซ้ำ) */
  mergeTruck: function (json, truck) {
    var list = this.parseTrucks(json);
    var key = normalizePlate_(truck.plate);
    if (!key) return JSON.stringify(list);
    var found = false;
    list.forEach(function (t) {
      if (normalizePlate_(t.plate) === key) {
        found = true;
        if (truck.driver_name) t.driver_name = truck.driver_name;
        if (truck.driver_phone) t.driver_phone = truck.driver_phone;
        if (num_(truck.capacity) > 0) t.capacity = num_(truck.capacity);
      }
    });
    if (!found) {
      var fresh = { plate: truck.plate, driver_name: truck.driver_name || '', driver_phone: truck.driver_phone || '' };
      if (num_(truck.capacity) > 0) fresh.capacity = num_(truck.capacity);
      list.unshift(fresh);
    }
    return JSON.stringify(list.slice(0, 20));
  },

  /** รวมรถทุกคันของออเดอร์ (รถในแผนเที่ยวรถ + รถหลัก) ลงรายชื่อรถประจำ — รถหลักอยู่บนสุด */
  mergeOrderTrucks: function (json, order) {
    var self = this;
    var out = json || '[]';
    Trips.plan(order).slice().reverse().forEach(function (t) {
      out = self.mergeTruck(out, { plate: str_(t.truck_plate, 30), driver_name: t.driver_name, driver_phone: t.driver_phone, capacity: t.capacity });
    });
    return this.mergeTruck(out, { plate: str_(order.truck_plate, 30), driver_name: order.driver_name, driver_phone: order.driver_phone });
  },

  segmentOf: function (ordersCount, spent) {
    if (ordersCount >= Settings.num('VIP_MIN_ORDERS', 10) || spent >= Settings.num('VIP_MIN_SPENT', 500000)) return 'VIP';
    return ordersCount > 0 ? 'RETURNING' : 'NEW';
  },

  /**
   * ตรวจจับลูกค้าเก่า — คืน { member, matched_by[] }
   * info: { member_id, phone, line_user_id, tax_id, truck_plate }
   */
  detect: function (info) {
    var members = Db.all(SHEET.MEMBERS);
    var phone = normalizePhone_(info.phone);
    var taxId = String(info.tax_id || '').replace(/\D/g, '');
    var plate = normalizePlate_(info.truck_plate);
    var lineId = String(info.line_user_id || '');
    var found = null;
    var matchedBy = [];
    var self = this;

    function consider(m, reason) {
      if (!m) return;
      if (!found) found = m;
      if (String(found.member_id) === String(m.member_id) && matchedBy.indexOf(reason) < 0) matchedBy.push(reason);
    }

    if (info.member_id) consider(Db.findOne(SHEET.MEMBERS, 'member_id', info.member_id), 'MEMBER_LOGIN');
    if (lineId) {
      members.forEach(function (m) { if (String(m.line_user_id) === lineId) consider(m, 'LINE_USER_ID'); });
    }
    if (phone) {
      members.forEach(function (m) {
        if (String(m.customer_key) === phone || normalizePhone_(m.phone) === phone) consider(m, 'PHONE');
      });
    }
    if (taxId.length === 13) {
      members.forEach(function (m) { if (String(m.tax_id).replace(/\D/g, '') === taxId) consider(m, 'TAX_ID'); });
    }
    if (plate) {
      members.forEach(function (m) {
        var hit = self.parseTrucks(m.saved_trucks_json).some(function (t) { return normalizePlate_(t.plate) === plate; });
        if (hit) consider(m, 'TRUCK_PLATE');
      });
      if (!found || matchedBy.indexOf('TRUCK_PLATE') < 0) {
        var orders = Db.all(SHEET.ORDERS);
        for (var i = orders.length - 1; i >= 0; i--) {
          var o = orders[i];
          if (o.member_id && !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT &&
            normalizePlate_(o.truck_plate) === plate) {
            consider(Db.findOne(SHEET.MEMBERS, 'member_id', o.member_id), 'TRUCK_PLATE');
            break;
          }
        }
      }
    }
    return { member: found, matched_by: matchedBy };
  },

  /**
   * ผูกออเดอร์ใหม่เข้ากับ CRM (เรียกภายใน Lock ของ ON_ORDER_SUBMIT)
   * - ไม่พบลูกค้า → สร้างระเบียน CRM (ยังไม่เป็นสมาชิก)
   * - คืน patch สำหรับเขียนลง Orders
   */
  attachToOrder: function (order) {
    var det = this.detect({
      member_id: order.member_id, phone: order.phone, line_user_id: order.notify_line_user_id,
      tax_id: order.tax_id, truck_plate: order.truck_plate
    });
    var member = det.member;
    var phone = normalizePhone_(order.phone);
    var truck = { plate: str_(order.truck_plate, 30), driver_name: order.driver_name, driver_phone: order.driver_phone };

    if (!member) {
      member = Db.insert(SHEET.MEMBERS, {
        member_id: newId_('MEM'), customer_key: phone, line_user_id: order.notify_line_user_id || '',
        // ใบกำกับในนามบุคคลธรรมดา: ไม่คัดลอกเลขประจำตัวประชาชน/ชื่อบนใบกำกับไปเก็บซ้ำในระเบียนลูกค้า (อยู่ที่ออเดอร์เท่านั้น)
        full_name: order.customer_name, company_name: order.tax_buyer_type === 'PERSON' ? '' : order.company_name,
        tax_id: order.tax_buyer_type === 'PERSON' ? '' : order.tax_id,
        phone: phone, password_hash: '', billing_address: order.billing_address || '',
        default_delivery_address: order.delivery_address || '',
        saved_trucks_json: this.mergeOrderTrucks('[]', order),
        total_orders_count: 0, total_spent_amount: 0, total_quantity_ordered: 0, last_order_at: '',
        customer_segment: 'NEW', admin_internal_notes: '', points_balance: 0, tier: 'STANDARD',
        line_chat_mode: 'BOT', is_registered_member: 'FALSE', created_at: nowStr_(), updated_at: nowStr_()
      });
    } else {
      // ออเดอร์นี้เป็นของเจ้าของบัญชีจริงหรือไม่ — จับคู่ได้แค่ทะเบียนรถ/เลขภาษี/เบอร์ที่สมาชิกพิมพ์เอง ยังไม่ถือว่าใช่
      // (ไม่เช่นนั้นคนที่สมัครแล้วบันทึกทะเบียนรถของคนอื่นไว้ จะได้เห็นคนขับและรับแจ้งเตือนออเดอร์ของคนนั้น)
      var owned = this.ownsOrder_(member, order, det.matched_by);
      if (!owned) return this.orderPatch_(order, member, phone, false);
      var mPatch = { saved_trucks_json: this.mergeOrderTrucks(member.saved_trucks_json, order), updated_at: nowStr_() };
      if (!member.line_user_id && order.notify_line_user_id) mPatch.line_user_id = order.notify_line_user_id;
      if (order.tax_buyer_type !== 'PERSON') {
        if (!member.company_name && order.company_name) mPatch.company_name = order.company_name;
        if (!member.tax_id && order.tax_id) mPatch.tax_id = order.tax_id;
      }
      if (!member.phone && phone) mPatch.phone = phone;
      if (!member.full_name && order.customer_name) mPatch.full_name = order.customer_name;
      Db.update(SHEET.MEMBERS, 'member_id', member.member_id, mPatch);
    }
    return this.orderPatch_(order, member, phone, true);
  },

  ownsOrder_: function (member, order, matchedBy) {
    return !isTrue_(member.is_registered_member) || matchedBy.indexOf('MEMBER_LOGIN') >= 0 || matchedBy.indexOf('LINE_USER_ID') >= 0 ||
      String(member.customer_key) === normalizePhone_(order.phone);
  },

  orderPatch_: function (order, member, phone, owned) {
    var previous = Db.where(SHEET.ORDERS, function (o) {
      return String(o.member_id) === String(member.member_id) && String(o.order_id) !== String(order.order_id) &&
        !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT && o.order_status !== STATUS.CANCELLED;
    });

    var patch = {
      member_id: member.member_id,
      customer_key: member.customer_key || phone,
      is_repeat_customer: previous.length > 0 ? 'TRUE' : 'FALSE',
      previous_order_count: previous.length
    };
    if (owned && !order.notify_line_user_id && member.line_user_id) patch.notify_line_user_id = member.line_user_id;
    return patch;
  },

  /** คำนวณสถิติสะสมใหม่จากออเดอร์ที่ปิดงานแล้ว (แหล่งความจริงคือชีต Orders) */
  recalcStats: function (memberId) {
    if (!memberId) return null;
    var done = Db.where(SHEET.ORDERS, function (o) {
      return String(o.member_id) === String(memberId) && !isTrue_(o.is_deleted) && o.order_status === STATUS.COMPLETED;
    });
    var ids = {};
    var spent = 0;
    var last = '';
    done.forEach(function (o) {
      ids[o.order_id] = true;
      spent += orderGross_(o);   // ออเดอร์ที่ปิดงานแล้วนับตามน้ำหนักจริง
      if (String(o.updated_at) > last) last = String(o.updated_at);
    });
    var qty = 0;
    Db.all(SHEET.ITEMS).forEach(function (it) { if (ids[it.order_id]) qty += num_(it.quantity); });
    return Db.update(SHEET.MEMBERS, 'member_id', memberId, {
      total_orders_count: done.length,
      total_spent_amount: round2_(spent),
      total_quantity_ordered: round2_(qty),
      last_order_at: last,
      customer_segment: this.segmentOf(done.length, spent),
      updated_at: nowStr_()
    });
  },

  /** เรียกเมื่อออเดอร์ปิดงาน (COMPLETED): อัปเดต CRM + คะแนนสะสม (ถ้าเปิดใช้) */
  onOrderCompleted: function (order) {
    if (!order.member_id) return;
    var self = this;
    withLock_(function () {
      var member = self.recalcStats(order.member_id);
      if (!member || !Settings.flag('ENABLE_LOYALTY_POINTS')) return;
      var already = Db.where(SHEET.POINTS, function (p) {
        return String(p.order_id) === String(order.order_id) && num_(p.points_change) > 0;
      });
      if (already.length) return; // กันให้คะแนนซ้ำ
      var per = Settings.num('POINTS_BAHT_PER_POINT', 100) || 100;
      var points = Math.floor(orderGross_(order) / per);
      if (points <= 0) return;
      var balance = num_(member.points_balance) + points;
      Db.insert(SHEET.POINTS, {
        tx_id: newId_('PTS'), member_id: member.member_id, order_id: order.order_id,
        points_change: points, balance_after: balance,
        reason: 'สะสมจากออเดอร์ ' + order.tracking_code, created_at: nowStr_()
      });
      Db.update(SHEET.MEMBERS, 'member_id', member.member_id, { points_balance: balance });
    });
  },

  /** ป้ายสถานะลูกค้าในคิวออเดอร์ของแอดมิน */
  badge: function (member, order) {
    var count = member ? num_(member.total_orders_count) : 0;
    var spent = member ? num_(member.total_spent_amount) : 0;
    var prev = order ? num_(order.previous_order_count) : count;
    var segment = member ? (member.customer_segment || 'NEW') : 'NEW';
    if (segment === 'NEW' && prev > 0) segment = 'RETURNING';
    var label;
    if (segment === 'VIP') {
      label = '👑 VIP (' + Math.max(count, prev) + ' ครั้ง | ยอดสะสม ' + money_(spent) + ' บาท)';
    } else if (segment === 'RETURNING') {
      label = '🟡 เคยสั่งแล้ว (' + Math.max(count, prev) + ' ครั้ง | ยอดสะสม ' + money_(spent) + ' บาท)';
    } else {
      label = '🟢 ลูกค้าใหม่';
    }
    return { segment: segment, label: label, orders_count: Math.max(count, prev), total_spent: spent };
  },

  /** Customer 360° — ข้อมูลทั้งหมดของลูกค้า 1 ราย (เฉพาะแอดมิน) */
  customer360: function (memberId) {
    var m = Db.findOne(SHEET.MEMBERS, 'member_id', memberId);
    if (!m) fail_('NOT_FOUND', 'ไม่พบข้อมูลลูกค้า');
    var orders = Db.where(SHEET.ORDERS, function (o) {
      return String(o.member_id) === String(memberId) && !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT;
    }).sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });

    var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
    var docsBy = Db.groupBy(SHEET.DOCUMENTS, 'order_id');
    var trucks = {};
    var products = {};

    var orderViews = orders.map(function (o) {
      var items = itemsBy[o.order_id] || [];
      var counted = o.order_status !== STATUS.CANCELLED;
      if (o.truck_plate && counted) {
        var pk = normalizePlate_(o.truck_plate);
        trucks[pk] = trucks[pk] || { plate: o.truck_plate, driver_name: o.driver_name, driver_phone: o.driver_phone, count: 0, last_used: '' };
        trucks[pk].count++;
        if (String(o.created_at) > trucks[pk].last_used) trucks[pk].last_used = String(o.created_at);
      }
      items.forEach(function (it) {
        if (!counted) return;
        var k = it.product_name + '|' + it.unit;
        products[k] = products[k] || { product_name: it.product_name, unit: it.unit, quantity: 0, orders: 0 };
        products[k].quantity += num_(it.quantity);
        products[k].orders++;
      });
      var docs = (docsBy[o.order_id] || []).filter(function (d) { return !isTrue_(d.is_void); })
        .map(function (d) { return { doc_type: d.doc_type, doc_number: d.doc_number, url: d.drive_pdf_url }; });
      return {
        order_id: o.order_id, tracking_code: o.tracking_code, created_at: o.created_at,
        order_status: o.order_status, status_label: STATUS_LABEL[o.order_status] || o.order_status,
        total_amount: num_(o.total_amount), truck_plate: o.truck_plate,
        items_text: items.map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', '),
        documents: docs
      };
    });

    function values(map) { return Object.keys(map).map(function (k) { return map[k]; }); }

    return {
      member: {
        member_id: m.member_id, customer_key: m.customer_key, full_name: m.full_name || VerifiedEmail.of(m) || m.phone,
        company_name: m.company_name, tax_id: m.tax_id, phone: m.phone,
        billing_address: m.billing_address, default_delivery_address: m.default_delivery_address,
        line_linked: !!m.line_user_id, is_registered_member: isTrue_(m.is_registered_member),
        customer_segment: m.customer_segment || 'NEW', points_balance: num_(m.points_balance),
        tier: m.tier || 'STANDARD', created_at: m.created_at, last_order_at: m.last_order_at,
        admin_internal_notes: m.admin_internal_notes || '',
        saved_trucks: this.parseTrucks(m.saved_trucks_json),
        email: VerifiedEmail.of(m), can_use_pin: isTrue_(m.is_registered_member) && isValidPhone_(String(m.customer_key))
      },
      account: Account.view(m),
      ledger: Account.ledger(m.member_id, 100),
      badge: this.badge(m, null),
      stats: {
        total_orders_count: num_(m.total_orders_count),
        total_spent_amount: num_(m.total_spent_amount),
        total_quantity_ordered: num_(m.total_quantity_ordered),
        all_orders: orders.length,
        avg_order_value: num_(m.total_orders_count) > 0 ? round2_(num_(m.total_spent_amount) / num_(m.total_orders_count)) : 0
      },
      orders: orderViews,
      trucks_used: values(trucks).sort(function (a, b) { return b.count - a.count; }),
      top_products: values(products).sort(function (a, b) { return b.quantity - a.quantity; }).slice(0, 8)
        .map(function (p) { p.quantity = round2_(p.quantity); return p; })
    };
  },

  /** รายชื่อลูกค้าสำหรับหน้า CRM (ค้นหาได้) */
  list: function (q) {
    q = str_(q, 80).toLowerCase();
    var qPhone = normalizePhone_(q);
    var self = this;
    var rows = Db.all(SHEET.MEMBERS).filter(function (m) {
      if (!q) return true;
      var hay = [m.full_name, m.company_name, m.tax_id, m.phone, m.email, m.customer_key, m.saved_trucks_json].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0 || (qPhone.length >= 4 && hay.indexOf(qPhone) >= 0);
    });
    rows.sort(function (a, b) {
      return String(b.last_order_at || b.created_at).localeCompare(String(a.last_order_at || a.created_at));
    });
    return rows.slice(0, 300).map(function (m) {
      return {
        member_id: m.member_id, full_name: m.full_name || VerifiedEmail.of(m) || m.phone, company_name: m.company_name, phone: m.phone,
        customer_segment: m.customer_segment || 'NEW', badge: self.badge(m, null),
        total_orders_count: num_(m.total_orders_count), total_spent_amount: num_(m.total_spent_amount),
        last_order_at: m.last_order_at, is_registered_member: isTrue_(m.is_registered_member),
        line_linked: !!m.line_user_id, has_notes: !!m.admin_internal_notes
      };
    });
  }
};


/* ===================== gas/DocumentService.gs ===================== */
/**
 * ============================================================================
 *  DocumentService.gs — Modular Document Template Engine
 * ============================================================================
 *  เอกสารตามแบบฟอร์มจริงของ บริษัท ดับบลิว พัทธ์ จำกัด
 *    INVOICE         ใบแจ้งหนี้ / วางบิล                 (ออกเมื่อแอดมินยืนยันออเดอร์)
 *    RECEIPT         ใบเสร็จรับเงิน / ใบกำกับภาษี         (ออกเมื่อยืนยันรับเงิน — ต้นฉบับ + สำเนา)
 *    PICKUP_ORDER    ใบสั่งของ (ไม่แสดงราคา)             (ออกเมื่อยืนยันรับเงิน — ให้คนขับถือเข้าโรงโม่)
 *    QUARRY_DISPATCH ใบแจ้งคิวโรงโม่ (ไม่แสดงราคา)       (ออกเมื่อยืนยันรับเงิน — ส่งให้ฝ่ายโรงโม่)
 *    DELIVERY_NOTE   ใบส่งสินค้า (น้ำหนักเข้า/ออก/สุทธิ)   (ออกเมื่อชั่งน้ำหนักปล่อยรถ — ออเดอร์หลายเที่ยวออกเที่ยวละ 1 ใบ)
 *
 *  ออเดอร์หลายคัน/หลายเที่ยว: ใบสั่งของและใบแจ้งคิวมี "ตารางเที่ยวรถ" ({{{TRIP_ROWS}}}) ส่วนใบเสร็จยังเป็นใบเดียวทั้งออเดอร์
 *
 *  ลำดับการหา Template:  (1) ไฟล์ชื่อเดียวกันในโฟลเดอร์ Drive 07_Templates_And_Assets
 *                        (2) BASE_URL/templates/<ไฟล์>   (3) Template สำรองในโค้ด
 *  Placeholder:  {{KEY}} = ข้อความ (Escape HTML อัตโนมัติ)   {{{KEY}}} = HTML ดิบ
 *                <!--IF:KEY--> ... <!--ENDIF:KEY-->            = แสดงเมื่อ KEY มีค่า
 *                <!--COPY_START--> ... <!--COPY_END-->          = ทำซ้ำตามจำนวนสำเนา
 */

var DOC_DEF = {
  INVOICE: {
    file: 'invoice-template.html', folder: 'INVOICES', prefix: 'INV', title: 'ใบแจ้งหนี้ / วางบิล',
    financial: true,
    copies: [{ COPY_LABEL: '(ไม่ใช่ใบกำกับภาษี)', COPY_FOR: 'สำหรับลูกค้า' }, { COPY_LABEL: '(ไม่ใช่ใบกำกับภาษี)', COPY_FOR: 'สำหรับบริษัท' }]
  },
  RECEIPT: {
    file: 'receipt-template.html', folder: 'RECEIPTS', prefix: 'RCP', title: 'ใบเสร็จรับเงิน / ใบกำกับภาษี',
    financial: true,
    copies: [{ COPY_LABEL: 'ต้นฉบับ / ORIGINAL', COPY_FOR: 'สำหรับลูกค้า' }, { COPY_LABEL: 'สำเนา / COPY', COPY_FOR: 'สำหรับบัญชี' }]
  },
  PICKUP_ORDER: {
    file: 'pickup-order-template.html', folder: 'PICKUP', prefix: 'PKP', title: 'ใบสั่งของ',
    financial: false, copies: [{ COPY_LABEL: '', COPY_FOR: '' }]
  },
  QUARRY_DISPATCH: {
    file: 'quarry-dispatch-template.html', folder: 'DISPATCH', prefix: 'DSP', title: 'ใบแจ้งคิวโรงโม่',
    financial: false, copies: [{ COPY_LABEL: '', COPY_FOR: '' }]
  },
  DELIVERY_NOTE: {
    file: 'delivery-note-template.html', folder: 'EVIDENCE', prefix: 'DLV', title: 'ใบส่งสินค้า',
    financial: false, copies: [{ COPY_LABEL: '', COPY_FOR: '' }]
  }
};

var Docs = {

  /* ---------------- เลขที่เอกสาร: PREFIX + ปี พ.ศ. 2 หลัก + เดือน + ลำดับ (เช่น RE6911001) ---------------- */
  nextNumber: function (docType) {
    return withLock_(function () {
      var prefix = Settings.get('DOC_PREFIX_' + docType, docType.substring(0, 2));
      var now = new Date();
      var be = (Number(fmtDate_(now, 'yyyy')) + 543) % 100;
      var period = ('0' + be).slice(-2) + fmtDate_(now, 'MM');
      var cur = Settings.get('DOC_SEQ_' + docType, '');
      var seq = cur.indexOf(period + ':') === 0 ? (Number(cur.split(':')[1]) || 0) : 0;
      var number;
      do {
        seq++;
        number = prefix + period + (seq < 1000 ? ('00' + seq).slice(-3) : String(seq));
      } while (Db.findOne(SHEET.DOCUMENTS, 'doc_number', number));
      Settings.set('DOC_SEQ_' + docType, period + ':' + seq, 'DOC_RUNNING', 'เลขรันล่าสุด (ระบบจัดการเอง)');
      return number;
    });
  },

  /* ---------------- โหลด Template ---------------- */
  loadTemplate: function (fileName) {
    var cache = CacheService.getScriptCache();
    var key = 'tpl:' + fileName;
    var hit = cache.get(key);
    if (hit) return hit;
    var html = '';
    try {
      var it = DriveApp.getFolderById(Settings.get('DRIVE_FOLDER_TEMPLATES', '')).getFilesByName(fileName);
      if (it.hasNext()) html = it.next().getBlob().getDataAsString('UTF-8');
    } catch (e) { /* ไม่มีไฟล์ใน Drive */ }
    if (!html) {
      var url = Urls.page('templates/' + fileName);
      if (url) {
        try {
          var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
          if (res.getResponseCode() === 200) html = res.getContentText('UTF-8');
        } catch (e2) { /* ใช้ Template สำรอง */ }
      }
    }
    if (!html || html.indexOf('{{') < 0) return ''; // ให้ผู้เรียกใช้ Template สำรอง
    if (html.length < 90000) cache.put(key, html, 600);
    return html;
  },

  /** ล้าง Cache ของ Template (เรียกหลังอัปโหลดแบบฟอร์มใหม่) */
  clearTemplateCache: function () {
    var keys = ['logo'];
    Object.keys(DOC_DEF).forEach(function (t) { keys.push('tpl:' + DOC_DEF[t].file); });
    CacheService.getScriptCache().removeAll(keys);
  },

  /** โลโก้เป็น Data URI (ฝังใน PDF) — หาใน Drive ก่อน แล้วจึงดึงจากหน้าเว็บ */
  logoDataUri: function () {
    var cache = CacheService.getScriptCache();
    var hit = cache.get('logo');
    if (hit) return hit;
    var blob = null;
    try {
      var folder = DriveApp.getFolderById(Settings.get('DRIVE_FOLDER_TEMPLATES', ''));
      var names = ['logo-wpat.png', 'logo-wpat-192.png', 'logo.png'];
      for (var i = 0; i < names.length && !blob; i++) {
        var it = folder.getFilesByName(names[i]);
        if (it.hasNext()) blob = it.next().getBlob();
      }
    } catch (e) { /* ignore */ }
    if (!blob) {
      var url = Urls.page('assets/logo-wpat-192.png');
      if (url) {
        try {
          var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
          if (res.getResponseCode() === 200) blob = res.getBlob();
        } catch (e2) { /* ignore */ }
      }
    }
    if (!blob) return '';
    var uri = 'data:' + (blob.getContentType() || 'image/png') + ';base64,' + Utilities.base64Encode(blob.getBytes());
    if (uri.length < 95000) cache.put('logo', uri, 21600);
    return uri;
  },

  /** รูป QR (รหัสออเดอร์เท่านั้น ไม่มีข้อมูลลับ) สำหรับพิมพ์ลง PDF */
  qrDataUri: function (text) {
    var api = Settings.get('QR_API_URL', '');
    if (!api || !text) return '';
    try {
      var res = UrlFetchApp.fetch(api + encodeURIComponent(text), { muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) return '';
      return 'data:image/png;base64,' + Utilities.base64Encode(res.getBlob().getBytes());
    } catch (e) {
      return '';
    }
  },

  /* ---------------- ผสานข้อมูลเข้ากับ Template ---------------- */
  render: function (tpl, data) {
    var out = tpl.replace(/<!--IF:([A-Z0-9_]+)-->([\s\S]*?)<!--ENDIF:\1-->/g, function (m, k, inner) {
      var v = data[k];
      return (v === undefined || v === null || v === '' || v === false) ? '' : inner;
    });
    out = out.replace(/\{\{\{\s*([A-Z0-9_]+)\s*\}\}\}/g, function (m, k) {
      return data[k] === undefined || data[k] === null ? '' : String(data[k]);
    });
    out = out.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, function (m, k) {
      return data[k] === undefined || data[k] === null ? '' : escHtml_(data[k]);
    });
    return out;
  },

  renderWithCopies: function (tpl, data, copies) {
    var m = tpl.match(/<!--COPY_START-->([\s\S]*?)<!--COPY_END-->/);
    if (!m) return this.render(tpl, data);
    var self = this;
    var blocks = copies.map(function (c) {
      var d = {};
      for (var k in data) d[k] = data[k];
      for (var j in c) d[j] = c[j];
      return self.render(m[1], d);
    });
    var merged = tpl.replace(m[0], function () {
      return blocks.join('<div style="page-break-before: always;"></div>');
    });
    return this.render(merged, data);
  },

  /* ---------------- เตรียมข้อมูลตามชนิดเอกสาร (Whitelist — เอกสารโรงโม่/คนขับไม่มีข้อมูลราคา) ---------------- */
  buildData: function (order, docType, docNumber, extra) {
    extra = extra || {};
    var def = DOC_DEF[docType];
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id) || {};
    var items = orderItems_(order.order_id);
    var products = Db.indexBy(SHEET.PRODUCTS, 'product_id');
    var member = order.member_id ? Db.findOne(SHEET.MEMBERS, 'member_id', order.member_id) : null;
    // เที่ยวรถ: เอกสารรายเที่ยว (extra.pickup_id) ใช้ข้อมูลของเที่ยวนั้น — เอกสารทั้งออเดอร์ใช้เที่ยวแรก
    var trips = Trips.list(order);
    var multi = trips.length > 1;
    var trip = extra.pickup_id ? (trips.filter(function (t) { return String(t.pickup_id) === String(extra.pickup_id); })[0] || trips[0]) : trips[0];
    var pickup = trip.row || {};
    var today = todayStr_();

    var d = {
      DOC_TITLE: def.title,
      DOC_NUMBER: docNumber,
      DOC_DATE: thaiDate_(today),
      COMPANY_NAME: Settings.get('COMPANY_NAME', 'W PAT CO.,LTD.'),
      COMPANY_NAME_TH: Settings.get('COMPANY_NAME_TH', ''),
      COMPANY_BRANCH: Settings.get('COMPANY_BRANCH', ''),
      COMPANY_ADDRESS: Settings.get('COMPANY_ADDRESS', ''),
      COMPANY_TAX_ID: Settings.get('COMPANY_TAX_ID', ''),
      COMPANY_PHONE: Settings.get('COMPANY_PHONE', ''),
      COMPANY_WEBSITE: Settings.get('COMPANY_WEBSITE', ''),
      LOGO_DATA_URI: this.logoDataUri(),
      ORDER_CODE: order.tracking_code,
      CUSTOMER_CODE: member ? ensureCustomerCode_(member) : '',
      CUSTOMER_NAME: order.company_name || order.customer_name,
      CONTACT_NAME: order.customer_name,
      TRUCK_PLATE: order.truck_plate,
      DRIVER_NAME: order.driver_name,
      DRIVER_PHONE: order.driver_phone,
      SCHEDULED_DATE: thaiDate_(order.scheduled_date),
      SCHEDULED_SLOT: order.scheduled_time_slot ? order.scheduled_time_slot + ' น.' : '',
      PICKUP_PLACE: quarry.name || '',
      QUARRY_NAME: quarry.name || '',
      QUARRY_ADDRESS: quarry.address || '',
      QUARRY_PHONE: quarry.contact_phone || '',
      QUARRY_HOURS: quarry.operating_hours || '',
      QUARRY_RULES: quarry.truck_rules || '',
      QUARRY_MAP_URL: quarry.google_maps_url || '',
      DELIVERY_TYPE_LABEL: order.delivery_type === DELIVERY.STORE_DELIVERY ? 'ร้านจัดส่งถึงหน้างาน' : 'ลูกค้านำรถมารับเอง',
      DELIVERY_ADDRESS: order.delivery_type === DELIVERY.STORE_DELIVERY ? order.delivery_address : '',
      PRODUCT_CODES: items.map(function (it) { return (products[it.product_id] || {}).sku || ''; }).filter(String).join(', '),
      PRODUCT_NAMES: items.map(function (it) { return it.product_name; }).join(', '),
      ITEMS_TEXT: items.map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', '),
      QUANTITY_TEXT: items.map(function (it) { return qty_(it.quantity) + ' ' + it.unit; }).join(', '),
      ITEM_ROWS_NOPRICE: items.map(function (it, i) {
        return '<tr><td class="c">' + (i + 1) + '</td><td class="c">' + escHtml_((products[it.product_id] || {}).sku || '') +
          '</td><td>' + escHtml_(it.product_name + (it.size_spec ? ' (' + it.size_spec + ')' : '')) +
          '</td><td class="r">' + qty_(it.quantity) + '</td><td class="c">' + escHtml_(it.unit) + '</td></tr>';
      }).join('')
    };

    if (multi) {
      d.TRIP_COUNT = String(trips.length);
      if (docType === 'DELIVERY_NOTE') {
        // ใบส่งสินค้าของเที่ยวนี้: รถและหินของเที่ยวนั้น
        var tItems = Trips.itemsOf(trip, items);
        d.TRIP_LABEL = 'เที่ยวที่ ' + trip.trip_no + ' / ' + trips.length;
        d.TRUCK_PLATE = trip.truck_plate;
        d.DRIVER_NAME = trip.driver_name;
        d.DRIVER_PHONE = trip.driver_phone;
        d.PRODUCT_NAMES = tItems.map(function (it) { return it.product_name; }).join(', ');
        if (trip.product_id) d.PRODUCT_CODES = (products[trip.product_id] || {}).sku || '';
        d.ITEMS_TEXT = tItems.map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', ');
        d.QUANTITY_TEXT = tItems.map(function (it) { return qty_(it.quantity) + ' ' + it.unit; }).join(', ');
      } else {
        d.TRUCK_PLATE = trips.length + ' เที่ยว';
        d.DRIVER_NAME = 'ดูตารางเที่ยวรถ';
        d.DRIVER_PHONE = '';
        d.TRIP_ROWS = trips.map(function (t) {
          var ti = Trips.itemsOf(t, items)[0] || {};
          return '<tr><td class="c">' + t.trip_no + '</td><td><b>' + escHtml_(t.truck_plate || '-') + '</b></td><td>' +
            escHtml_(t.driver_name || '') + (t.driver_phone ? ' ' + escHtml_(t.driver_phone) : '') + '</td><td>' +
            escHtml_((ti.product_name || '') + (ti.size_spec ? ' (' + ti.size_spec + ')' : '')) + '</td><td class="r">' +
            qty_(ti.quantity) + ' ' + escHtml_(ti.unit || '') + '</td></tr>';
        }).join('');
      }
    } else if (docType === 'DELIVERY_NOTE' && trip.row) {
      d.TRUCK_PLATE = trip.truck_plate || order.truck_plate;
    }

    if (docType === 'PICKUP_ORDER' || docType === 'QUARRY_DISPATCH') {
      d.PAYMENT_NOTE = Money.note(order);   // โรงโม่/คนขับต้องรู้ว่าต้องเก็บเงินหรือไม่ (ไม่มีตัวเลข)
      d.QR_DATA_URI = this.qrDataUri(order.tracking_code);
      d.NOTE = Settings.get('TPL_PICKUP_NOTE', '');
      if (docType === 'QUARRY_DISPATCH') d.CUSTOMER_PHONE = order.phone;
    }

    if (docType === 'DELIVERY_NOTE') {
      d.TIME_IN = pickup.arrived_at ? thaiDate_(pickup.arrived_at, true) : '';
      d.TIME_OUT = (pickup.released_at || pickup.completed_at) ? thaiDate_(pickup.released_at || pickup.completed_at, true) : '';
      d.WEIGHT_IN = pickup.weight_in !== '' && pickup.weight_in !== undefined ? qty_(pickup.weight_in) + ' ตัน' : '';
      d.WEIGHT_OUT = pickup.weight_out !== '' && pickup.weight_out !== undefined ? qty_(pickup.weight_out) + ' ตัน' : '';
      d.NET_WEIGHT = pickup.weighbridge_weight !== '' && pickup.weighbridge_weight !== undefined ? qty_(pickup.weighbridge_weight) + ' ตัน' : '';
    }

    if (def.financial) {
      var totals = calcTotals_(order.subtotal, order.delivery_fee, order.discount);
      var grand = num_(order.total_amount);
      var rows = items.map(function (it, i) {
        return '<tr><td class="c">' + (i + 1) + '</td><td>' + escHtml_(it.product_name + (it.size_spec ? ' (' + it.size_spec + ')' : '')) +
          '</td><td class="r">' + qty_(it.quantity) + ' ' + escHtml_(it.unit) + '</td><td class="r">' + money_(it.unit_price) +
          '</td><td class="r">' + money_(it.line_total) + '</td></tr>';
      });
      var n = items.length;
      if (num_(order.delivery_fee) > 0) {
        rows.push('<tr><td class="c">' + (++n) + '</td><td>ค่าขนส่ง</td><td class="r">1 เที่ยว</td><td class="r">' +
          money_(order.delivery_fee) + '</td><td class="r">' + money_(order.delivery_fee) + '</td></tr>');
      }
      if (num_(order.discount) > 0) {
        rows.push('<tr><td class="c"></td><td>ส่วนลด</td><td></td><td></td><td class="r">-' + money_(order.discount) + '</td></tr>');
      }
      for (var pad = rows.length; pad < 8; pad++) {
        rows.push('<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td></tr>');
      }
      d.ITEM_ROWS = rows.join('');
      d.CUSTOMER_ADDRESS = order.billing_address || (member ? member.billing_address : '') || '';
      // บุคคลธรรมดา: เลข 13 หลักคือเลขประจำตัวประชาชน และไม่มีสำนักงานใหญ่/สาขา
      var personBuyer = order.tax_buyer_type === 'PERSON';
      d.CUSTOMER_TAX_ID = order.tax_id || '';
      d.CUSTOMER_TAX_LABEL = personBuyer ? 'เลขประจำตัวประชาชน' : 'เลขประจำตัวผู้เสียภาษี';
      d.CUSTOMER_BRANCH = (!personBuyer && order.tax_id) ? (order.tax_branch || 'สำนักงานใหญ่') : '';
      d.CUSTOMER_PHONE = order.phone;
      d.SUBTOTAL = money_(totals.net_amount);
      d.VAT_RATE = String(totals.vat_rate);
      d.VAT_AMOUNT = totals.vat_mode === 'NONE' ? '' : money_(order.vat_amount !== '' ? order.vat_amount : totals.vat_amount);
      d.GRAND_TOTAL = money_(grand);
      d.TOTAL_TEXT = bahtText_(grand);
      d.VAT_INCLUDED_NOTE = totals.vat_mode === 'INCLUDED' ? 'ราคาสินค้ารวมภาษีมูลค่าเพิ่มแล้ว' : '';
      /* รูปแบบใบกำกับภาษีของใบเสร็จ
       *   เต็มรูป (มาตรา 86/4)  : ลูกค้าระบุชื่อ-ที่อยู่ผู้ซื้อ (tax_buyer_type = COMPANY / PERSON)
       *   อย่างย่อ (มาตรา 86/6) : ไม่ระบุผู้ซื้อ — ต้องมีคำว่า "ใบกำกับภาษีอย่างย่อ" และข้อความว่าราคารวมภาษีมูลค่าเพิ่มแล้ว */
      var fullTax = order.tax_buyer_type === 'COMPANY' || order.tax_buyer_type === 'PERSON' || (!order.tax_buyer_type && !!order.tax_id);
      d.FULL_TAX = fullTax ? '1' : '';
      d.RECEIPT_TITLE = fullTax ? 'ใบเสร็จรับเงิน / ใบกำกับภาษี' : 'ใบเสร็จรับเงิน / ใบกำกับภาษีอย่างย่อ';
      d.RECEIPT_TITLE_EN = fullTax ? 'RECEIPT / TAX INVOICE' : 'RECEIPT / ABBREVIATED TAX INVOICE';
      if (!fullTax) d.VAT_INCLUDED_NOTE = 'จำนวนเงินทั้งสิ้นเป็นราคาที่รวมภาษีมูลค่าเพิ่มแล้ว';
      d.BANK_NAME = Settings.get('BANK_NAME', '');
      d.BANK_ACCOUNT_NAME = Settings.get('BANK_ACCOUNT_NAME', '');
      d.BANK_ACCOUNT_NO = Settings.get('BANK_ACCOUNT_NO', '');
      d.PROMPTPAY_ID = Settings.get('PROMPTPAY_ID', '');
      d.FOOTER_NOTE = Settings.get('TPL_RECEIPT_FOOTER', '');
      d.SIGN_COMPANY = 'ในนาม ' + (d.COMPANY_NAME_TH || d.COMPANY_NAME);

      if (docType === 'RECEIPT') {
        var inv = this.activeDoc(order.order_id, 'INVOICE');
        d.INVOICE_NUMBER = inv ? inv.doc_number : '';
        d.INVOICE_DATE = inv ? thaiDate_(inv.issued_at) : '';
        var pay = extra.payment || latestPayment_(order.order_id, 'APPROVED') || {};
        var method = pay.payment_method || 'TRANSFER';
        d.PAY_CASH_MARK = method === 'CASH' ? 'X' : '';
        d.PAY_TRANSFER_MARK = method === 'TRANSFER' ? 'X' : '';
        d.PAY_CHEQUE_MARK = method === 'CHEQUE' ? 'X' : '';
        d.PAY_CASH_AMOUNT = method === 'CASH' ? money_(grand) : '';
        d.PAY_TRANSFER_AMOUNT = method === 'TRANSFER' ? money_(grand) : '';
        d.PAY_CHEQUE_AMOUNT = method === 'CHEQUE' ? money_(grand) : '';
        d.PAID_AT = pay.transfer_datetime ? thaiDate_(pay.transfer_datetime, true) : thaiDate_(nowStr_(), true);

        /* ใบเสร็จของเงิน 1 ก้อน (extra.payment_id): รับบางส่วน / เก็บหน้าโรงโม่หลังชั่งหนัก
         *   เก็บครบทั้งเที่ยว → แสดงน้ำหนักจริง x ราคาต่อหน่วยของเที่ยวนั้น | นอกนั้น → แสดงเป็นรายการ "ชำระค่าสินค้า" ตามจำนวนเงินที่รับ */
        if (extra.payment_id) {
          var pr = Db.findOne(SHEET.PAYMENTS, 'payment_id', extra.payment_id) || {};
          var got = num_(pr.amount_paid);
          var sp = splitGross_(got);
          var pTrip = pr.pickup_id ? Db.findOne(SHEET.PICKUPS, 'pickup_id', pr.pickup_id) : null;
          var tripTxt = pTrip ? (multi ? ' เที่ยวที่ ' + tripNo_(pTrip) + '/' + trips.length : '') + ' ทะเบียน ' + (pTrip.truck_plate || '-') : '';
          var pRows = [];
          var ta = pTrip && hasValue_(pTrip.charge_amount) ? Money.tripAmount(order, pTrip, items, true) : null;
          // เงินก้อนนี้เป็น "มัดจำ" หรือไม่: แบบมัดจำ และเงินที่รับก่อนหน้านี้ยังไม่ถึงยอดมัดจำ
          var isDeposit = false;
          if (Money.terms(order) === PAY_TERMS.DEPOSIT && !pr.pickup_id) {
            var cumBefore = 0;
            Db.where(SHEET.PAYMENTS, function (x) { return String(x.order_id) === String(order.order_id) && x.verify_status === 'APPROVED'; })
              .some(function (x) { if (String(x.payment_id) === String(pr.payment_id)) return true; cumBefore += num_(x.amount_paid); return false; });
            isDeposit = cumBefore < Money.deposit(order) - Money.tol();
          }
          // เก็บส่วนที่เหลือของเที่ยวหลังหักเงินที่จ่ายไว้ก่อน (มัดจำ/โอนล่วงหน้า): แสดงน้ำหนักจริง แล้วหักเงินที่ชำระแล้ว
          var prepaidCut = ta && ta.product_name && got > 0 && got < ta.gross - Money.tol() && pTrip.pay_status === 'PAID' &&
            Math.abs(num_(pTrip.collected_amount) - got) <= Money.tol();
          if (prepaidCut) {
            pRows.push('<tr><td class="c">1</td><td>' + escHtml_(ta.product_name + (ta.size_spec ? ' (' + ta.size_spec + ')' : '')) +
              '<br><span class="small">น้ำหนักสุทธิที่ชั่งได้' + escHtml_(tripTxt) + '</span></td><td class="r">' + qty_(ta.qty) + ' ' + escHtml_(ta.unit) +
              '</td><td class="r">' + money_(ta.unit_price) + '</td><td class="r">' + money_(ta.ex) + '</td></tr>');
            if (ta.ex - ta.net > 0.005) {
              pRows.push('<tr><td class="c"></td><td>ส่วนลด</td><td></td><td></td><td class="r">-' + money_(ta.ex - ta.net) + '</td></tr>');
            }
            pRows.push('<tr><td class="c"></td><td>หัก ' + (Money.terms(order) === PAY_TERMS.DEPOSIT ? 'เงินมัดจำ' : 'เงินที่ชำระไว้ก่อน') +
              '<br><span class="small">ออกใบเสร็จแล้วเมื่อรับเงิน</span></td><td></td><td></td><td class="r">-' + money_(round2_(ta.net - sp.net)) + '</td></tr>');
            d.TRUCK_PLATE = pTrip.truck_plate || d.TRUCK_PLATE;
          } else if (ta && ta.product_name && Math.abs(ta.gross - got) <= Money.tol()) {
            pRows.push('<tr><td class="c">1</td><td>' + escHtml_(ta.product_name + (ta.size_spec ? ' (' + ta.size_spec + ')' : '')) +
              '<br><span class="small">น้ำหนักสุทธิที่ชั่งได้' + escHtml_(tripTxt) + '</span></td><td class="r">' + qty_(ta.qty) + ' ' + escHtml_(ta.unit) +
              '</td><td class="r">' + money_(ta.unit_price) + '</td><td class="r">' + money_(ta.ex) + '</td></tr>');
            if (ta.ex - ta.net > 0.005) {
              pRows.push('<tr><td class="c"></td><td>ส่วนลด</td><td></td><td></td><td class="r">-' + money_(ta.ex - ta.net) + '</td></tr>');
            }
            sp = { net: ta.net, vat: round2_(got - ta.net), mode: sp.mode, rate: sp.rate };
            d.TRUCK_PLATE = pTrip.truck_plate || d.TRUCK_PLATE;
          } else {
            pRows.push('<tr><td class="c">1</td><td>' + (isDeposit ? 'เงินมัดจำค่าสินค้า' : 'ชำระค่าสินค้า') + ' ออเดอร์ ' + escHtml_(order.tracking_code) +
              '<br><span class="small">' + escHtml_(d.ITEMS_TEXT + tripTxt) + '</span></td><td class="r">1 รายการ</td><td class="r">' +
              money_(sp.net) + '</td><td class="r">' + money_(sp.net) + '</td></tr>');
          }
          for (var pp = pRows.length; pp < 8; pp++) pRows.push('<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td></tr>');
          d.ITEM_ROWS = pRows.join('');
          d.SUBTOTAL = money_(sp.net);
          d.VAT_AMOUNT = sp.mode === 'NONE' ? '' : money_(sp.vat);
          d.GRAND_TOTAL = money_(got);
          d.TOTAL_TEXT = bahtText_(got);
          var pm = pr.payment_method || 'CASH';
          d.PAY_CASH_MARK = pm === 'CASH' ? 'X' : '';
          d.PAY_TRANSFER_MARK = pm === 'TRANSFER' ? 'X' : '';
          d.PAY_CHEQUE_MARK = pm === 'CHEQUE' ? 'X' : '';
          d.PAY_CASH_AMOUNT = pm === 'CASH' ? money_(got) : '';
          d.PAY_TRANSFER_AMOUNT = pm === 'TRANSFER' ? money_(got) : '';
          d.PAY_CHEQUE_AMOUNT = pm === 'CHEQUE' ? money_(got) : '';
          d.PAID_AT = thaiDate_(pr.verified_at || pr.transfer_datetime || nowStr_(), true);
        }
      }
    }
    return d;
  },

  /* ---------------- ออกเอกสาร 1 ฉบับ: รันเลข → PDF → Drive → ลงทะเบียน ---------------- */
  issue: function (order, docType, actorId, extra) {
    var def = DOC_DEF[docType];
    if (!def) throw new Error('ไม่รู้จักชนิดเอกสาร ' + docType);
    // เอกสารรายเที่ยว (ใบส่งสินค้า): ผูกกับเที่ยวรถด้วย ref_id — ออกใบของเที่ยวใหม่ต้องไม่ยกเลิกใบของเที่ยวอื่น
    // (แถวคิวรุ่นเก่าที่ไม่มี trip_no ใช้ ref_id ว่างเหมือนเดิม)
    var ref = '';
    if (extra && extra.payment_id) {
      ref = 'PAY:' + extra.payment_id;   // ใบเสร็จของเงินแต่ละก้อน (รับเป็นงวด / เก็บหน้าโรงโม่) — อยู่ร่วมกันได้หลายใบ
    } else if (extra && extra.pickup_id) {
      var tripRow = Db.findOne(SHEET.PICKUPS, 'pickup_id', extra.pickup_id);
      ref = (tripRow && hasValue_(tripRow.trip_no)) ? String(tripRow.pickup_id) : '';
    }
    var docNumber = this.nextNumber(docType);
    var data = this.buildData(order, docType, docNumber, extra);
    var tpl = this.loadTemplate(def.file) || builtinTemplate_(docType);
    var html = this.renderWithCopies(tpl, data, def.copies);
    var file = DriveSvc.savePdfFromHtml({
      key: def.folder, category: docType, baseName: def.prefix + '_' + docNumber + '_' + order.order_id,
      html: html, orderId: order.order_id, uploadedBy: actorId || 'SYSTEM', isPublic: true
    });
    return withLock_(function () {
      var version = 1;
      Db.where(SHEET.DOCUMENTS, function (r) {
        return String(r.order_id) === String(order.order_id) && r.doc_type === docType && String(r.ref_id || '') === ref;
      }).forEach(function (r) {
        version = Math.max(version, num_(r.version) + 1);
        if (!isTrue_(r.is_void)) Db.update(SHEET.DOCUMENTS, 'doc_id', r.doc_id, { is_void: 'TRUE' });
      });
      return Db.insert(SHEET.DOCUMENTS, {
        doc_id: newId_('DOC'), order_id: order.order_id, doc_type: docType, doc_number: docNumber,
        version: version, drive_file_id: file.file_id, drive_pdf_url: file.view_url,
        drive_hyperlink: hyperlink_(file.view_url, 'เปิด PDF'), issued_by: actorId || 'SYSTEM',
        issued_at: nowStr_(), sent_to_customer_at: '', sent_to_quarry_at: '', is_void: 'FALSE', ref_id: ref
      });
    });
  },

  /** เอกสารฉบับล่าสุดที่ยังไม่ถูกยกเลิก */
  activeDoc: function (orderId, docType) {
    var list = Db.where(SHEET.DOCUMENTS, function (r) {
      return String(r.order_id) === String(orderId) && r.doc_type === docType && !isTrue_(r.is_void);
    });
    return list.length ? list[list.length - 1] : null;
  },

  /** เอกสารทั้งหมดของออเดอร์ที่ยังไม่ถูกยกเลิก (ใบส่งสินค้าอาจมีหลายใบ — เที่ยวละใบ) */
  activeList: function (orderId) {
    return Db.where(SHEET.DOCUMENTS, function (r) {
      return String(r.order_id) === String(orderId) && !isTrue_(r.is_void);
    });
  },

  activeDocs: function (orderId) {
    var out = {};
    Db.all(SHEET.DOCUMENTS).forEach(function (r) {
      if (String(r.order_id) === String(orderId) && !isTrue_(r.is_void)) out[r.doc_type] = r;
    });
    return out;
  },

  markSent: function (orderId, types, field) {
    var docs = this.activeDocs(orderId);
    types.forEach(function (t) {
      if (docs[t]) {
        var patch = {};
        patch[field] = nowStr_();
        Db.update(SHEET.DOCUMENTS, 'doc_id', docs[t].doc_id, patch);
      }
    });
  }
};

/** รหัสลูกค้า (C0001, C0002, ...) — ออกให้ครั้งแรกที่ต้องพิมพ์ลงเอกสาร */
function ensureCustomerCode_(member) {
  if (member.customer_code) return String(member.customer_code);
  return withLock_(function () {
    var fresh = Db.findOne(SHEET.MEMBERS, 'member_id', member.member_id);
    if (fresh && fresh.customer_code) return String(fresh.customer_code);
    var seq = Settings.num('CUSTOMER_CODE_SEQ', 0);
    var code;
    do {
      seq++;
      code = 'C' + ('000' + seq).slice(-4);
    } while (Db.findOne(SHEET.MEMBERS, 'customer_code', code));
    Settings.set('CUSTOMER_CODE_SEQ', String(seq), 'DOC_RUNNING', 'เลขรันรหัสลูกค้าล่าสุด');
    Db.update(SHEET.MEMBERS, 'member_id', member.member_id, { customer_code: code });
    return code;
  });
}

/** จำนวนเงินเป็นตัวอักษรไทย เช่น 26750 → สองหมื่นหกพันเจ็ดร้อยห้าสิบบาทถ้วน */
function bahtText_(amount) {
  amount = round2_(amount);
  var baht = Math.floor(amount);
  var satang = Math.round((amount - baht) * 100);
  if (satang >= 100) { baht += 1; satang = 0; }
  if (baht === 0 && satang === 0) return 'ศูนย์บาทถ้วน';
  var txt = '';
  if (baht > 0) txt += thaiNumText_(baht, false) + 'บาท';
  txt += satang > 0 ? thaiNumText_(satang, false) + 'สตางค์' : 'ถ้วน';
  return txt;
}

function thaiNumText_(n, hasHigher) {
  var digits = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  var units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  n = Math.floor(n);
  if (n === 0) return '';
  var out = '';
  if (n >= 1000000) {
    out += thaiNumText_(Math.floor(n / 1000000), false) + 'ล้าน';
    n = n % 1000000;
    hasHigher = true;
    if (n === 0) return out;
  }
  var s = String(n);
  var len = s.length;
  for (var i = 0; i < len; i++) {
    var dg = Number(s.charAt(i));
    var pos = len - i - 1;
    if (dg === 0) continue;
    if (pos === 0 && dg === 1 && (len > 1 || hasHigher)) out += 'เอ็ด';
    else if (pos === 1 && dg === 2) out += 'ยี่สิบ';
    else if (pos === 1 && dg === 1) out += 'สิบ';
    else out += digits[dg] + units[pos];
  }
  return out;
}

/** Template สำรอง (ใช้เมื่อยังไม่ได้ตั้ง BASE_URL หรือหาไฟล์ Template ไม่เจอ) */
function builtinTemplate_(docType) {
  var def = DOC_DEF[docType];
  var head = '<html><head><meta charset="UTF-8"><style>' +
    '@page{size:A4;margin:14mm}body{font-family:Sarabun,"TH Sarabun New",Tahoma,sans-serif;font-size:11pt;color:#1E293B}' +
    'h1{font-size:15pt;color:#0B234A;margin:0}h2{font-size:13pt;text-align:center;margin:12px 0;color:#0B234A}' +
    'table{width:100%;border-collapse:collapse}td,th{padding:5px 7px;vertical-align:top}' +
    '.b td,.b th{border:1px solid #94A3B8}th{background:#0B234A;color:#fff}.r{text-align:right}.c{text-align:center}' +
    '.k{color:#64748B;width:28%}</style></head><body><!--COPY_START-->' +
    '<table><tr><td style="width:70px"><!--IF:LOGO_DATA_URI--><img src="{{{LOGO_DATA_URI}}}" width="64"><!--ENDIF:LOGO_DATA_URI--></td>' +
    '<td><h1>{{COMPANY_NAME_TH}}</h1><div>{{COMPANY_NAME}} ({{COMPANY_BRANCH}})</div><div>{{COMPANY_ADDRESS}}</div>' +
    '<div>เลขประจำตัวผู้เสียภาษี {{COMPANY_TAX_ID}} โทร {{COMPANY_PHONE}}</div></td>' +
    '<td class="r"><b>{{COPY_LABEL}}</b><br>{{COPY_FOR}}</td></tr></table>' +
    '<h2>{{DOC_TITLE}}</h2>' +
    '<table><tr><td class="k">เลขที่</td><td>{{DOC_NUMBER}}</td><td class="k">วันที่</td><td>{{DOC_DATE}}</td></tr>' +
    '<tr><td class="k">ชื่อลูกค้า</td><td>{{CUSTOMER_NAME}}</td><td class="k">รหัสออเดอร์</td><td>{{ORDER_CODE}}</td></tr>' +
    '<tr><td class="k">ทะเบียนรถ</td><td>{{TRUCK_PLATE}}</td><td class="k">พนักงานขับรถ</td><td>{{DRIVER_NAME}}</td></tr>' +
    '<tr><td class="k">วันที่รับสินค้า</td><td>{{SCHEDULED_DATE}} {{SCHEDULED_SLOT}}</td><td class="k">สถานที่รับ</td><td>{{PICKUP_PLACE}}</td></tr></table><br>';
  var body;
  if (def.financial) {
    body = '<table><tr><td class="k">ที่อยู่</td><td>{{CUSTOMER_ADDRESS}}</td></tr>' +
      '<tr><td class="k">{{CUSTOMER_TAX_LABEL}}</td><td>{{CUSTOMER_TAX_ID}} {{CUSTOMER_BRANCH}}</td></tr></table><br>' +
      '<table class="b"><tr><th>ลำดับ</th><th>รายการ</th><th>จำนวน</th><th>ราคา/หน่วย</th><th>จำนวนเงิน</th></tr>{{{ITEM_ROWS}}}' +
      '<tr><td colspan="3" rowspan="3">ตัวอักษร ({{TOTAL_TEXT}})</td><td class="r">รวมเงิน</td><td class="r">{{SUBTOTAL}}</td></tr>' +
      '<tr><td class="r">ภาษีมูลค่าเพิ่ม {{VAT_RATE}}%</td><td class="r">{{VAT_AMOUNT}}</td></tr>' +
      '<tr><td class="r"><b>จำนวนเงินทั้งสิ้น</b></td><td class="r"><b>{{GRAND_TOTAL}}</b></td></tr></table>';
  } else if (docType === 'DELIVERY_NOTE') {
    body = '<table class="b"><tr><td class="k">รหัสลูกค้า</td><td>{{CUSTOMER_CODE}}</td><td class="k">รหัสสินค้า</td><td>{{PRODUCT_CODES}}</td></tr>' +
      '<tr><td class="k">ชื่อสินค้า</td><td colspan="3">{{PRODUCT_NAMES}}</td></tr>' +
      '<!--IF:TRIP_LABEL--><tr><td class="k">เที่ยวรถ</td><td colspan="3"><b>{{TRIP_LABEL}}</b> &nbsp; {{QUANTITY_TEXT}}</td></tr><!--ENDIF:TRIP_LABEL-->' +
      '<tr><td class="k">เวลาเข้า</td><td>{{TIME_IN}}</td><td class="k">น้ำหนักเข้า</td><td>{{WEIGHT_IN}}</td></tr>' +
      '<tr><td class="k">เวลาออก</td><td>{{TIME_OUT}}</td><td class="k">น้ำหนักออก</td><td>{{WEIGHT_OUT}}</td></tr>' +
      '<tr><td class="k">น้ำหนักสุทธิ</td><td colspan="3"><b>{{NET_WEIGHT}}</b></td></tr></table>';
  } else {
    body = '<table class="b"><tr><th>ลำดับ</th><th>รหัส</th><th>สินค้า</th><th>จำนวน</th><th>หน่วย</th></tr>{{{ITEM_ROWS_NOPRICE}}}</table>' +
      '<!--IF:TRIP_ROWS--><p><b>ตารางเที่ยวรถ ({{TRIP_COUNT}} เที่ยว)</b></p><table class="b"><tr><th>เที่ยว</th><th>ทะเบียนรถ</th><th>พนักงานขับรถ</th>' +
      '<th>สินค้า</th><th>จำนวน</th></tr>{{{TRIP_ROWS}}}</table><!--ENDIF:TRIP_ROWS-->' +
      '<!--IF:PAYMENT_NOTE--><p><b>การชำระเงิน:</b> {{PAYMENT_NOTE}}</p><!--ENDIF:PAYMENT_NOTE-->' +
      '<p>{{QUARRY_ADDRESS}}<br>{{QUARRY_RULES}}</p><!--IF:QR_DATA_URI--><img src="{{{QR_DATA_URI}}}" width="130"><!--ENDIF:QR_DATA_URI--><p>{{NOTE}}</p>';
  }
  return head + body + '<!--COPY_END--></body></html>';
}


/* ===================== gas/DriveService.gs ===================== */
/**
 * ============================================================================
 *  DriveService.gs — คลังเก็บหลักฐานบน Google Drive (Document & Evidence Vault)
 * ============================================================================
 *  - แยกโฟลเดอร์ตามประเภท + ปี-เดือน (YYYY-MM) อัตโนมัติ
 *  - ทุกไฟล์ลงทะเบียนในชีต Drive_Files_Index พร้อมสูตร =HYPERLINK()
 *  - สลิปโอนเงิน: ไฟล์ส่วนตัว (แอดมินเปิดผ่าน API ที่ตรวจสิทธิ์)
 *  - PDF/รูปใบชั่งที่ลูกค้าต้องเปิดจาก LINE: แชร์แบบ "ทุกคนที่มีลิงก์ (ดูอย่างเดียว)"
 */

var DriveSvc = {

  IMAGE_MIMES: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },

  folderId: function (key) {
    var id = Settings.get('DRIVE_FOLDER_' + key, '');
    if (!id) fail_('DRIVE_NOT_READY', 'ยังไม่ได้สร้างโฟลเดอร์ Google Drive กรุณารัน setupDriveFolders()');
    return id;
  },

  /** โฟลเดอร์ย่อย YYYY-MM (สร้างอัตโนมัติเมื่อยังไม่มี) */
  monthFolder: function (key) {
    var ym = fmtDate_(new Date(), 'yyyy-MM');
    var cache = CacheService.getScriptCache();
    var cacheKey = 'mf:' + key + ':' + ym;
    var id = cache.get(cacheKey);
    if (id) {
      try { return { folder: DriveApp.getFolderById(id), path: 'W_PAT_Stone_System/' + DRIVE_FOLDERS[key] + '/' + ym }; } catch (e) { /* สร้างใหม่ */ }
    }
    var parent = DriveApp.getFolderById(this.folderId(key));
    var folder = withLock_(function () {
      var it = parent.getFoldersByName(ym);
      return it.hasNext() ? it.next() : parent.createFolder(ym);
    });
    cache.put(cacheKey, folder.getId(), 21600);
    return { folder: folder, path: 'W_PAT_Stone_System/' + DRIVE_FOLDERS[key] + '/' + ym };
  },

  flatFolder: function (key) {
    return { folder: DriveApp.getFolderById(this.folderId(key)), path: 'W_PAT_Stone_System/' + DRIVE_FOLDERS[key] };
  },

  /** ถอดรหัสและตรวจรูป Base64 (ชนิดไฟล์, ขนาด, Magic bytes) → Blob */
  decodeImage: function (base64, mime) {
    var data = String(base64 || '');
    var m = data.match(/^data:([a-zA-Z0-9\/\-\+\.]+);base64,/);
    if (m) {
      mime = m[1];
      data = data.substring(m[0].length);
    }
    mime = String(mime || '').toLowerCase();
    if (mime === 'image/jpg') mime = 'image/jpeg';
    if (!this.IMAGE_MIMES[mime]) fail_('BAD_FILE', 'รองรับเฉพาะไฟล์รูปภาพ JPG, PNG หรือ WEBP');
    if (!data) fail_('BAD_FILE', 'ไม่พบข้อมูลรูปภาพ');
    if (data.length > APP.MAX_UPLOAD_BYTES * 1.4) fail_('FILE_TOO_LARGE', 'ไฟล์รูปใหญ่เกินไป (สูงสุด 8 MB)');
    var bytes;
    try {
      bytes = Utilities.base64Decode(data);
    } catch (e) {
      fail_('BAD_FILE', 'ไฟล์รูปภาพเสียหาย กรุณาเลือกใหม่');
    }
    if (bytes.length > APP.MAX_UPLOAD_BYTES) fail_('FILE_TOO_LARGE', 'ไฟล์รูปใหญ่เกินไป (สูงสุด 8 MB)');
    function b(i) { return (bytes[i] + 256) % 256; }
    var okMagic =
      (mime === 'image/jpeg' && b(0) === 0xFF && b(1) === 0xD8) ||
      (mime === 'image/png' && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47) ||
      (mime === 'image/webp' && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46);
    if (!okMagic) fail_('BAD_FILE', 'ไฟล์ที่ส่งมาไม่ใช่รูปภาพที่ถูกต้อง');
    return { bytes: bytes, mime: mime, ext: this.IMAGE_MIMES[mime] };
  },

  /**
   * บันทึกรูป Base64 ลง Drive
   * opt: { key, baseName, base64, mime, orderId, uploadedBy, isPublic, monthly }
   */
  saveImage: function (opt) {
    var img = this.decodeImage(opt.base64, opt.mime);
    var name = opt.baseName + '.' + img.ext;
    var blob = Utilities.newBlob(img.bytes, img.mime, name);
    var target = opt.monthly === false ? this.flatFolder(opt.key) : this.monthFolder(opt.key);
    var file = target.folder.createFile(blob);
    return this._finish(file, opt, target.path, img.mime);
  },

  /**
   * แปลง HTML → PDF แล้วบันทึกลง Drive
   * opt: { key, baseName, html, orderId, uploadedBy, isPublic }
   */
  savePdfFromHtml: function (opt) {
    var pdf = Utilities.newBlob(opt.html, 'text/html', opt.baseName + '.html')
      .getAs('application/pdf').setName(opt.baseName + '.pdf');
    var target = this.monthFolder(opt.key);
    var file = target.folder.createFile(pdf);
    return this._finish(file, opt, target.path, 'application/pdf');
  },

  _finish: function (file, opt, folderPath, mime) {
    if (opt.isPublic) {
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {
        console.warn('ตั้งค่าแชร์ไฟล์ไม่สำเร็จ (นโยบายโดเมนอาจไม่อนุญาต): ' + e);
      }
    }
    var id = file.getId();
    var info = {
      file_id: id,
      name: file.getName(),
      view_url: Urls.driveView(id),
      image_url: mime.indexOf('image/') === 0 ? Urls.driveImage(id) : '',
      hyperlink: hyperlink_(Urls.driveView(id), 'เปิดดูไฟล์'),
      size: file.getSize(),
      mime: mime
    };
    Db.insert(SHEET.FILES, {
      file_index_id: newId_('FIL'), drive_file_id: id, file_name: info.name,
      category: opt.category || opt.key, ref_order_id: opt.orderId || '', folder_path: folderPath,
      mime_type: mime, file_size_bytes: info.size, drive_url: info.view_url,
      drive_hyperlink: info.hyperlink, uploaded_by: opt.uploadedBy || 'SYSTEM', uploaded_at: nowStr_()
    });
    return info;
  },

  /** อ่านไฟล์เป็น Base64 (ใช้ส่งรูปสลิปให้แอดมินที่ผ่านการตรวจสิทธิ์แล้วเท่านั้น) */
  readBase64: function (fileId) {
    var registered = Db.findOne(SHEET.FILES, 'drive_file_id', fileId);
    if (!registered) fail_('NOT_FOUND', 'ไม่พบไฟล์ในระบบ');
    var blob;
    try {
      blob = DriveApp.getFileById(fileId).getBlob();
    } catch (e) {
      fail_('NOT_FOUND', 'ไม่พบไฟล์บน Google Drive (อาจถูกลบไปแล้ว)');
    }
    return { mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()), name: blob.getName() };
  },

  /** ชื่อไฟล์ปลอดภัย + ประทับเวลา */
  stamp: function () {
    return fmtDate_(new Date(), 'yyyyMMdd_HHmmss');
  }
};


/* ===================== gas/LineWebhook.gs ===================== */
/**
 * ============================================================================
 *  LineWebhook.gs — แชทบอท LINE OA (Messaging API Webhook) + Rich Menu
 * ============================================================================
 *  Webhook URL = <Web App URL>?hook=<WEBHOOK_SECRET>
 *  (Apps Script อ่าน Header X-Line-Signature ไม่ได้ จึงใช้รหัสลับใน URL ยืนยันแทน)
 *
 *  ความสามารถ
 *   - ตอบราคาหินล่าสุด (Flex Carousel ดึงสดจากชีต Products)
 *   - แผนที่/เวลาเปิด-ปิดโรงโม่
 *   - พิมพ์รหัสออเดอร์ WP-xxxxxx-xxxxx → สถานะล่าสุด + ลิงก์ติดตาม (และผูก LINE รับแจ้งเตือนให้อัตโนมัติ)
 *   - "คุยกับแอดมิน" → สลับเป็น HUMAN_MODE หยุดบอทชั่วคราวและแจ้งเตือนแอดมิน
 *   - กลุ่มพนักงาน: เชิญบอทเข้ากลุ่ม แล้วพิมพ์ "ผูกกลุ่ม <รหัส 6 หลักจากหน้าแอดมิน>" เพื่อรับแจ้งเตือน (ดู LineGroups)
 *   - คำสั่งช่วยตั้งค่า (สำรอง): "myid" (ดู LINE User ID), "groupid" (ดู Group ID)
 */

var LineWebhook = {

  HUMAN_TTL: 21600, // HUMAN_MODE ค้างได้นานสุด 6 ชม. แล้วกลับเป็นบอทเอง

  handle: function (e, body) {
    var secret = Secrets.get('WEBHOOK_SECRET');
    var given = (e && e.parameter && e.parameter.hook) || '';
    if (!secret || !Auth.safeEqual(given, secret)) {
      return json_({ ok: false });
    }
    var self = this;
    (body.events || []).forEach(function (ev) {
      try {
        self.handleEvent(ev);
      } catch (err) {
        console.error('LINE webhook event error: ' + (err && err.stack || err));
      }
    });
    return json_({ ok: true });
  },

  handleEvent: function (ev) {
    var src = ev.source || {};
    var userId = src.userId || '';
    if (ev.type === 'follow') {
      return Line.reply(ev.replyToken, [this.textWithMenu(
        'สวัสดีครับ 🙏 ขอบคุณที่เพิ่ม W PAT CO.,LTD. เป็นเพื่อน\n' +
        'สั่งซื้อหินก่อสร้าง เช็กราคา และติดตามสถานะออเดอร์ได้จากเมนูด้านล่างเลยครับ')]);
    }
    // ---- บอทถูกเชิญเข้ากลุ่มพนักงาน → บอกวิธีผูกกลุ่ม (Reply ไม่นับโควตา) ----
    if (ev.type === 'join') {
      return Line.reply(ev.replyToken, [{
        type: 'text',
        text: src.type === 'group'
          ? 'สวัสดีครับ 🙏 บอทแจ้งเตือนของ W PAT เข้ากลุ่มแล้ว\n\n' +
            'ขั้นต่อไป: ให้ผู้บริหารเปิด หน้าแอดมิน > ตั้งค่า > การแจ้งเตือน LINE กด "ผูกกลุ่ม" แล้วนำรหัส 6 หลักมาพิมพ์ในกลุ่มนี้ เช่น\nผูกกลุ่ม 123456\n\n' +
            '(บอทจะไม่ตอบข้อความทั่วไปในกลุ่ม และจะไม่ส่งอะไรจนกว่าจะผูกกลุ่มสำเร็จ)'
          : 'บอทแจ้งเตือนของ W PAT ใช้ได้กับ "กลุ่ม LINE" เท่านั้นครับ กรุณาสร้างกลุ่มแล้วเชิญบอทเข้ากลุ่มอีกครั้ง'
      }]);
    }
    // ---- บอทถูกนำออกจากกลุ่ม → เลิกส่งแจ้งเตือนเข้ากลุ่มนั้น ----
    if (ev.type === 'leave') {
      if (src.groupId) LineGroups.onBotLeft(src.groupId);
      return;
    }
    if (ev.type !== 'message' || !ev.message || ev.message.type !== 'text') return;
    var text = String(ev.message.text || '').trim();
    var lower = text.toLowerCase();

    // ---- ในกลุ่ม: รับเฉพาะคำสั่งผูกกลุ่ม  "ผูกกลุ่ม 123456"  (ต้องมีคำนำหน้า กันตัวเลขในบทสนทนาทั่วไป) ----
    if (src.type === 'group' && src.groupId) {
      var pm = text.match(/^(?:ผูกกลุ่ม|ผูก|wpat|link)\s*[:：#]?\s*(\d{6})$/i);
      if (pm) {
        var pr = LineGroups.pairFromGroup(pm[1], src.groupId);
        return pr.text ? Line.reply(ev.replyToken, [{ type: 'text', text: pr.text }]) : false;
      }
    }

    // ---- คำสั่งช่วยตั้งค่า ----
    if (lower === 'myid') return Line.reply(ev.replyToken, [{ type: 'text', text: 'LINE User ID ของคุณ:\n' + userId }]);
    if (lower === 'groupid') {
      return Line.reply(ev.replyToken, [{ type: 'text', text: src.groupId ? 'Group ID:\n' + src.groupId : 'คำสั่งนี้ใช้ได้ในกลุ่ม LINE เท่านั้น' }]);
    }
    if (src.type !== 'user') return; // ในกลุ่ม/ห้อง บอทไม่ตอบข้อความทั่วไป

    // ---- โหมดคุยกับแอดมิน (Human Handoff) ----
    if (/^(บอท|bot|จบการสนทนา|กลับเมนู)$/i.test(text)) {
      this.setMode(userId, 'BOT');
      return Line.reply(ev.replyToken, [this.textWithMenu('กลับสู่ระบบตอบกลับอัตโนมัติแล้วครับ 🤖')]);
    }
    if (/คุยกับแอดมิน|ติดต่อแอดมิน|ติดต่อเจ้าหน้าที่|คุยกับเจ้าหน้าที่/.test(text)) {
      this.setMode(userId, 'HUMAN_MODE');
      Notify.admins('ลูกค้าต้องการคุยกับแอดมิน', ['ข้อความ: ' + text.substring(0, 200), '→ ตอบแชทใน LINE Official Account Manager']);
      return Line.reply(ev.replyToken, [{
        type: 'text',
        text: 'รับทราบครับ 🙋 แอดมินจะเข้ามาตอบในแชทนี้โดยเร็วที่สุด\n(บอทหยุดตอบชั่วคราว — พิมพ์ "บอท" เพื่อกลับสู่เมนูอัตโนมัติ)'
      }]);
    }
    if (this.getMode(userId) === 'HUMAN_MODE') return; // แอดมินกำลังดูแล บอทไม่แทรก

    // ---- พิมพ์รหัสออเดอร์ ----
    var m = text.toUpperCase().match(/WP-\d{6}-[A-Z0-9]{4,8}/);
    if (m) return this.replyOrderStatus(ev.replyToken, m[0], userId);
    if (/ติดตาม|สถานะ|เช็คออเดอร์|เช็กออเดอร์/.test(text)) {
      return Line.reply(ev.replyToken, [{ type: 'text', text: 'พิมพ์รหัสออเดอร์ของคุณ (เช่น WP-251129-AB2CD) เพื่อดูสถานะล่าสุดได้เลยครับ' }]);
    }

    // ---- FAQ จากชีต Chatbot_FAQ ----
    var faq = this.matchFaq(text);
    if (faq) {
      var msgs = this.buildFaqReply(faq);
      if (msgs.length) return Line.reply(ev.replyToken, msgs);
    }
    return Line.reply(ev.replyToken, [this.textWithMenu('ขออภัยครับ บอทยังไม่เข้าใจข้อความนี้ 🙏\nเลือกหัวข้อด้านล่าง หรือกด "คุยกับแอดมิน" ได้เลยครับ')]);
  },

  /* ---------------- โหมดแชท ---------------- */
  setMode: function (userId, mode) {
    if (!userId) return;
    var cache = CacheService.getScriptCache();
    if (mode === 'HUMAN_MODE') cache.put('chatmode:' + userId, mode, this.HUMAN_TTL);
    else cache.remove('chatmode:' + userId);
    var member = Db.findOne(SHEET.MEMBERS, 'line_user_id', userId);
    if (member) Db.update(SHEET.MEMBERS, 'member_id', member.member_id, { line_chat_mode: mode });
  },

  getMode: function (userId) {
    return CacheService.getScriptCache().get('chatmode:' + userId) === 'HUMAN_MODE' ? 'HUMAN_MODE' : 'BOT';
  },

  /* ---------------- ข้อความพร้อมปุ่มลัด (Quick Reply) ---------------- */
  textWithMenu: function (text) {
    function item(label, msg) { return { type: 'action', action: { type: 'message', label: label, text: msg } }; }
    var items = [item('💰 ราคาหิน', 'ราคา'), item('📍 แผนที่โรงโม่', 'แผนที่'), item('🕒 เวลาเปิด-ปิด', 'เวลาเปิด'), item('📦 ติดตามออเดอร์', 'ติดตามออเดอร์'), item('🙋 คุยกับแอดมิน', 'คุยกับแอดมิน')];
    var orderUrl = Urls.page('index.html');
    if (orderUrl) items.unshift({ type: 'action', action: { type: 'uri', label: '🪨 สั่งซื้อหิน', uri: orderUrl + '#order' } });
    return { type: 'text', text: text, quickReply: { items: items } };
  },

  /* ---------------- สถานะออเดอร์ ---------------- */
  replyOrderStatus: function (replyToken, code, userId) {
    var order = Db.findOne(SHEET.ORDERS, 'tracking_code', code);
    if (!order || isTrue_(order.is_deleted) || order.order_status === STATUS.DRAFT) {
      return Line.reply(replyToken, [{ type: 'text', text: 'ไม่พบออเดอร์รหัส ' + code + ' ครับ กรุณาตรวจสอบรหัสอีกครั้ง' }]);
    }
    var note = '';
    if (!order.notify_line_user_id && userId) {
      // ผูก LINE นี้กับออเดอร์ เพื่อรับแจ้งเตือนอัตโนมัติขั้นต่อ ๆ ไป
      Db.update(SHEET.ORDERS, 'order_id', order.order_id, { notify_line_user_id: userId, updated_at: nowStr_() });
      order = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
      TriggerEngine.log(order, 'ON_LINE_LINKED', 'ผูก LINE ผ่านแชทบอท', true, { role: 'CUSTOMER', id: order.phone });
      note = '✅ ผูก LINE นี้กับออเดอร์แล้ว ระบบจะแจ้งเตือนความคืบหน้าให้อัตโนมัติครับ';
    }
    var msgs = [Notify.buildCustomerMessage(order, 'STATUS')];
    if (note) msgs.push({ type: 'text', text: note });
    return Line.reply(replyToken, msgs);
  },

  /* ---------------- FAQ ---------------- */
  matchFaq: function (text) {
    var lower = text.toLowerCase();
    var rows = Db.where(SHEET.FAQ, function (f) { return isTrue_(f.is_active) && f.keyword; });
    for (var i = 0; i < rows.length; i++) {
      var f = rows[i];
      var kw = String(f.keyword).toLowerCase();
      if (f.match_type === 'EXACT' && lower === kw) return f;
      if (f.match_type === 'REGEX') {
        try { if (new RegExp(String(f.keyword), 'i').test(text)) return f; } catch (e) { /* regex ผิดรูปแบบ ข้าม */ }
      }
      if ((f.match_type === 'CONTAINS' || !f.match_type) && lower.indexOf(kw) >= 0) return f;
    }
    return null;
  },

  buildFaqReply: function (faq) {
    var payload = String(faq.reply_payload || '');
    if (payload.indexOf('{{PRICE_CAROUSEL}}') >= 0) return this.priceCarousel();
    if (payload.indexOf('{{QUARRY_LOCATIONS}}') >= 0) return this.quarryLocations();
    if (payload.indexOf('{{QUARRY_HOURS}}') >= 0) return [{ type: 'text', text: this.quarryHoursText() }];
    if (faq.reply_type === 'FLEX') {
      try {
        return [{ type: 'flex', altText: 'W PAT CO.,LTD.', contents: JSON.parse(payload) }];
      } catch (e) {
        return [{ type: 'text', text: payload.substring(0, 4500) }];
      }
    }
    if (faq.reply_type === 'LOCATION') {
      // รูปแบบ: ชื่อ|ที่อยู่|lat|lng
      var p = payload.split('|');
      if (p.length >= 4 && isFinite(Number(p[2])) && isFinite(Number(p[3]))) {
        return [{ type: 'location', title: p[0].substring(0, 100), address: p[1].substring(0, 100), latitude: Number(p[2]), longitude: Number(p[3]) }];
      }
    }
    return payload ? [{ type: 'text', text: payload.substring(0, 4500) }] : [];
  },

  /** Flex Carousel ราคาหินล่าสุด (ราคา1 — ราคาหน้าร้าน) */
  priceCarousel: function () {
    var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');
    var mode = Settings.get('VAT_MODE', 'EXCLUSIVE').toUpperCase();
    var vatNote = mode === 'EXCLUSIVE' ? 'ราคายังไม่รวม VAT ' + Settings.num('VAT_RATE', 7) + '%' : (mode === 'INCLUDED' ? 'ราคารวม VAT แล้ว' : '');
    var orderUrl = Urls.page('index.html');
    var products = Db.where(SHEET.PRODUCTS, function (p) { return isTrue_(p.is_active) && !isTrue_(p.is_deleted); })
      .sort(function (a, b) { return num_(a.sort_order) - num_(b.sort_order); }).slice(0, 12);
    if (!products.length) return [{ type: 'text', text: 'ขณะนี้ยังไม่มีรายการสินค้าครับ' }];
    var bubbles = products.map(function (p) {
      var price = num_(p.price_per_unit);
      var o = {
        badge: p.category || 'หินก่อสร้าง',
        title: p.name,
        subtitle: p.size_spec || p.description || '',
        rows: [
          ['ราคา', price > 0 ? money_(price) + ' บาท/' + p.unit : 'สอบถามแอดมิน', true],
          ['ขั้นต่ำ', qty_(p.min_order || 1) + ' ' + p.unit],
          ['รับที่', (quarryBy[p.quarry_id] || {}).name || '']
        ],
        note: vatNote,
        buttons: orderUrl ? [{ label: 'สั่งซื้อสินค้านี้', uri: orderUrl + '?product=' + encodeURIComponent(p.product_id) + '#order', primary: true }] : []
      };
      var bubble = flexBubble_(o);
      if (p.image_url && /^https:\/\//.test(p.image_url)) {
        bubble.hero = { type: 'image', url: p.image_url, size: 'full', aspectRatio: '20:13', aspectMode: 'cover' };
      }
      return bubble;
    });
    return [{ type: 'flex', altText: 'ราคาหินก่อสร้างล่าสุด W PAT', contents: { type: 'carousel', contents: bubbles } }];
  },

  quarryLocations: function () {
    var msgs = [];
    Db.where(SHEET.QUARRIES, function (q) { return isTrue_(q.is_active); }).slice(0, 4).forEach(function (q) {
      if (q.lat && q.lng && isFinite(Number(q.lat)) && isFinite(Number(q.lng))) {
        msgs.push({
          type: 'location', title: String(q.name).substring(0, 100),
          address: String(q.address || q.operating_hours || '-').substring(0, 100),
          latitude: Number(q.lat), longitude: Number(q.lng)
        });
      }
    });
    msgs.push({ type: 'text', text: this.quarryHoursText() });
    return msgs.slice(0, 5);
  },

  quarryHoursText: function () {
    var lines = Db.where(SHEET.QUARRIES, function (q) { return isTrue_(q.is_active); }).map(function (q) {
      return '📍 ' + q.name + '\n🕒 ' + (q.operating_hours || '-') +
        (q.contact_phone ? '\n📞 ' + q.contact_phone : '') +
        (q.google_maps_url ? '\n🗺 ' + q.google_maps_url : '');
    });
    return lines.length ? lines.join('\n\n') : 'ยังไม่มีข้อมูลโรงโม่ครับ';
  }
};

/* ============================================================================
 * Rich Menu 6 ปุ่ม — รันจาก Editor หลังอัปโหลดรูป richmenu-wpat.png ไว้ในโฟลเดอร์
 * Drive 07_Templates_And_Assets (ขนาด 2500x1686 px)
 * ========================================================================== */
function richMenuDefinition_() {
  var base = Urls.base();
  if (!base) throw new Error('กรุณากรอก BASE_URL ในชีต Settings_Templates ก่อน');
  var liffId = Settings.get('LIFF_ID', '');
  // ถ้ามี LIFF ให้เปิดผ่าน LIFF เพื่อให้ล็อกอินอัตโนมัติ
  function page(hash) {
    return liffId ? 'https://liff.line.me/' + liffId + '?go=' + hash : base + '/index.html#' + hash;
  }
  var W = 2500, H = 1686, cw = Math.floor(W / 3), ch = H / 2;
  function area(col, row, action) {
    return { bounds: { x: col * cw, y: row * ch, width: col === 2 ? W - 2 * cw : cw, height: ch }, action: action };
  }
  return {
    size: { width: W, height: H },
    selected: true,
    name: 'W PAT Main Menu',
    chatBarText: 'เมนู W PAT',
    areas: [
      area(0, 0, { type: 'uri', label: 'สั่งซื้อหินก่อสร้าง', uri: page('order') }),
      area(1, 0, { type: 'uri', label: 'สมัครสมาชิก / ข้อมูลฉัน', uri: page('profile') }),
      area(2, 0, { type: 'uri', label: 'ติดตามสถานะออเดอร์', uri: page('track') }),
      area(0, 1, { type: 'message', label: 'เช็กราคา & แผนที่โรงโม่', text: 'ราคา' }),
      area(1, 1, { type: 'uri', label: 'ประวัติสั่งซื้อ & เอกสาร', uri: page('history') }),
      area(2, 1, { type: 'message', label: 'คุยกับแอดมินโดยตรง', text: 'คุยกับแอดมิน' })
    ]
  };
}

/** สร้าง Rich Menu + อัปโหลดรูป + ตั้งเป็นเมนูเริ่มต้นของทุกคน */
function setupRichMenu() {
  var token = Secrets.get('LINE_CHANNEL_ACCESS_TOKEN');
  if (!token) throw new Error('ยังไม่ได้ตั้ง Script Property: LINE_CHANNEL_ACCESS_TOKEN');
  var folder = DriveApp.getFolderById(Settings.get('DRIVE_FOLDER_TEMPLATES', ''));
  var it = folder.getFilesByName('richmenu-wpat.png');
  if (!it.hasNext()) throw new Error('ไม่พบไฟล์ richmenu-wpat.png ในโฟลเดอร์ 07_Templates_And_Assets');
  var image = it.next().getBlob();
  var auth = { Authorization: 'Bearer ' + token };

  var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/richmenu', {
    method: 'post', contentType: 'application/json', headers: auth,
    payload: JSON.stringify(richMenuDefinition_()), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('สร้าง Rich Menu ไม่สำเร็จ: ' + res.getContentText());
  var richMenuId = JSON.parse(res.getContentText()).richMenuId;

  res = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/richmenu/' + richMenuId + '/content', {
    method: 'post', contentType: 'image/png', headers: auth, payload: image.getBytes(), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('อัปโหลดรูป Rich Menu ไม่สำเร็จ: ' + res.getContentText());

  res = UrlFetchApp.fetch('https://api.line.me/v2/bot/user/all/richmenu/' + richMenuId, {
    method: 'post', headers: auth, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('ตั้ง Rich Menu เริ่มต้นไม่สำเร็จ: ' + res.getContentText());
  Logger.log('ตั้ง Rich Menu เรียบร้อย: ' + richMenuId);
  return richMenuId;
}


/* ===================== gas/MoneyService.gs ===================== */
/**
 * ============================================================================
 *  MoneyService.gs — เงื่อนไขการชำระเงิน, คิดเงินตามน้ำหนักจริง, เงินฝากลูกค้า
 * ============================================================================
 *  ออกแบบตามหน้างานจริงของโรงโม่:
 *    รถเข้า → ชั่งรถเปล่า → ตักหิน → ชั่งหนัก → คนขับรับใบส่งสินค้า / จ่ายเงิน (ถ้าเป็นลูกค้าเงินสด) → ออกรถ
 *    น้ำหนักที่ตักจริงมักไม่เท่ากับที่สั่ง (สั่ง 30 ได้ 31–32 ตัน) → ค่าหินคิดจาก "น้ำหนักสุทธิที่ชั่งได้" ของแต่ละเที่ยว
 *
 *  เงื่อนไขการชำระเงินของออเดอร์ (Orders.payment_terms)
 *    BEFORE    โอนก่อนเข้ารับหิน      — ชำระครบแล้วจึงปล่อยคิว (ขั้นตอนเดิม) ส่วนต่างน้ำหนักเก็บ/คืนภายหลัง
 *    ON_PICKUP จ่ายที่โรงโม่เมื่อรับหิน — แอดมินยืนยันแล้วปล่อยคิวทันที เก็บเงินหลังชั่งหนักตามน้ำหนักจริง (โอนล่วงหน้าบางส่วนได้)
 *    DEPOSIT   โอนมัดจำก่อน           — ได้รับมัดจำครบ (Orders.deposit_amount) จึงปล่อยคิว จากนั้นทำงานเหมือน ON_PICKUP:
 *                                        มัดจำถูกหักจากค่าหินของเที่ยวแรก ๆ ส่วนที่เหลือเก็บที่โรงโม่ตามน้ำหนักจริง
 *    ACCOUNT   ตัดจากเงินฝาก / เครดิต  — ลูกค้าที่วางเงินไว้เป็นก้อนแล้วทยอยรับ ระบบตัดยอดทุกเที่ยว ไม่ต้องเก็บเงินที่โรงโม่
 *
 *  ตัวเลขของออเดอร์ (คำนวณสดจากชีต ไม่เชื่อค่าที่ส่งมาจากหน้าเว็บ)
 *    charged     = ค่าหินของเที่ยวที่ชั่งแล้ว (ตามน้ำหนักจริง รวม VAT)
 *    paid        = เงินที่รับแล้ว (Payments ที่ APPROVED)
 *    due_now     = รับหินไปแล้วแต่ยังไม่ได้จ่าย = charged − paid  → ยอดที่โรงโม่ต้องเก็บจากคนขับ
 *    outstanding = ยอดที่ยังต้องจ่ายทั้งออเดอร์ (รวมเที่ยวที่ยังไม่มารับ ตามแผน)
 *  สถานะออเดอร์ (order_status) บอกเรื่อง "ของ" ส่วน payment_status บอกเรื่อง "เงิน" — แยกจากกัน
 */

var PAY_TERMS = { BEFORE: 'BEFORE', ON_PICKUP: 'ON_PICKUP', DEPOSIT: 'DEPOSIT', ACCOUNT: 'ACCOUNT' };
var PAY_TERMS_LABEL = {
  BEFORE: 'โอนก่อนเข้ารับหิน',
  ON_PICKUP: 'จ่ายที่โรงโม่เมื่อรับหิน',
  DEPOSIT: 'โอนมัดจำก่อน ที่เหลือจ่ายที่โรงโม่',
  ACCOUNT: 'ตัดจากเงินฝาก / เครดิต'
};
var PAY_METHOD_LABEL = { CASH: 'เงินสด', TRANSFER: 'เงินโอน', CHEQUE: 'เช็ค', OTHER: 'อื่น ๆ' };

/** ออเดอร์ปล่อยคิวเข้าโรงโม่แล้วหรือยัง */
function isReleased_(status) {
  return [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY, STATUS.COMPLETED].indexOf(status) >= 0;
}

/** แยกยอดรวมออกเป็น ยอดก่อน VAT + VAT ตามโหมด VAT ของร้าน */
function splitGross_(gross) {
  var mode = Settings.get('VAT_MODE', 'EXCLUSIVE').toUpperCase();
  var rate = Settings.num('VAT_RATE', 7);
  gross = round2_(gross);
  if (mode === 'NONE' || !(rate > 0)) return { net: gross, vat: 0, rate: rate, mode: mode };
  var vat = round2_(gross * rate / (100 + rate));
  return { net: round2_(gross - vat), vat: vat, rate: rate, mode: mode };
}

/** มูลค่าออเดอร์ที่ใช้ในรายงาน/CRM: ออเดอร์ที่ปิดงานแล้วใช้ยอดตามน้ำหนักจริง */
function orderGross_(o) {
  return (o.order_status === STATUS.COMPLETED && num_(o.charged_amount) > 0) ? num_(o.charged_amount) : num_(o.total_amount);
}
function orderVat_(o) {
  return (o.order_status === STATUS.COMPLETED && num_(o.charged_amount) > 0) ? splitGross_(o.charged_amount).vat : num_(o.vat_amount);
}

var Money = {

  tol: function () { return Math.max(Settings.num('PAYMENT_TOLERANCE_BAHT', 1), 0); },

  terms: function (order) { return PAY_TERMS[String(order.payment_terms || '')] || PAY_TERMS.BEFORE; },

  /** ปล่อยคิวได้โดยยังไม่ต้องชำระครบ — แบบมัดจำ: ต้องได้รับมัดจำครบก่อน */
  payLater: function (order) {
    var t = this.terms(order);
    if (t === PAY_TERMS.BEFORE) return false;
    if (t !== PAY_TERMS.DEPOSIT || isReleased_(order.order_status)) return true;
    return this.paidApproved(order.order_id) >= this.deposit(order) - this.tol();
  },

  /* ---- มัดจำ ---- */
  depositPercent: function () { return Math.min(Math.max(Settings.num('DEPOSIT_PERCENT', 30), 0), 100); },
  depositEnabled: function () { return isTrue_(Settings.get('ALLOW_DEPOSIT', 'TRUE')) && this.depositPercent() > 0; },
  /** มัดจำตั้งต้น = % ของยอดโดยประมาณ ปัดขึ้นเป็นหลักร้อย (ไม่เกินยอดรวม) */
  depositDefault: function (total) {
    total = round2_(total);
    if (!(total > 0)) return 0;
    return Math.min(Math.ceil(round2_(total * this.depositPercent() / 100) / 100) * 100, total);
  },
  /** มัดจำของออเดอร์นี้ (0 ถ้าไม่ใช่แบบมัดจำ) — แอดมินกำหนดเองได้ตอนยืนยันออเดอร์ */
  deposit: function (order) {
    if (this.terms(order) !== PAY_TERMS.DEPOSIT) return 0;
    var d = hasValue_(order.deposit_amount) ? num_(order.deposit_amount) : 0;
    if (!(d > 0)) d = this.depositDefault(order.total_amount);
    return Math.min(round2_(d), num_(order.total_amount));
  },
  paidApproved: function (orderId) {
    var sum = 0;
    Db.where(SHEET.PAYMENTS, function (p) { return String(p.order_id) === String(orderId) && p.verify_status === 'APPROVED'; })
      .forEach(function (p) { sum += num_(p.amount_paid); });
    return round2_(sum);
  },

  byActual: function () { return isTrue_(Settings.get('CHARGE_BY_ACTUAL_WEIGHT', 'TRUE')); },

  quarryCollects: function () { return isTrue_(Settings.get('QUARRY_COLLECTS_PAYMENT', 'TRUE')); },

  /** ตรวจเงื่อนไขการชำระที่ขอมา — คืนค่าที่ใช้ได้ หรือ fail */
  assertTerms: function (terms, order, member) {
    terms = PAY_TERMS[String(terms || '')];
    if (!terms) fail_('BAD_INPUT', 'เงื่อนไขการชำระเงินไม่ถูกต้อง');
    if (terms === PAY_TERMS.ACCOUNT && !Account.enabled(member)) {
      fail_('BAD_INPUT', 'ลูกค้ารายนี้ยังไม่ได้เปิดบัญชีเงินฝาก/เครดิต (เปิดได้ที่หน้าลูกค้า CRM)');
    }
    if ((terms === PAY_TERMS.ON_PICKUP || terms === PAY_TERMS.DEPOSIT) && order && order.delivery_type === DELIVERY.STORE_DELIVERY) {
      fail_('BAD_INPUT', 'ออเดอร์ที่ร้านจัดส่งเองใช้ "จ่ายที่โรงโม่" หรือ "มัดจำ" ไม่ได้ กรุณาเลือกโอนก่อน หรือตัดจากเงินฝาก');
    }
    return terms;
  },

  /**
   * ค่าหินของเที่ยวรถ 1 เที่ยว (รวม VAT)
   *   useActual = true และชั่งแล้ว → น้ำหนักสุทธิจริง x ราคาต่อตัน (เฉพาะหินที่ขายเป็นตัน)
   *   นอกนั้น → ตามจำนวนในแผน
   * ส่วนลดของออเดอร์คิดเป็นสัดส่วนเดียวกันทุกเที่ยว | เที่ยวเดียวทั้งออเดอร์ที่มีหินหลายชนิด = ยอดตามที่สั่ง (แยกน้ำหนักรายชนิดไม่ได้)
   */
  tripAmount: function (order, row, items, useActual) {
    var line = row.product_id
      ? (items.filter(function (it) { return String(it.product_id) === String(row.product_id); })[0] || null)
      : (items.length === 1 ? items[0] : null);
    var sub = num_(order.subtotal);
    var ratio = sub > 0 ? Math.min(Math.max(num_(order.discount) / sub, 0), 1) : 0;
    var fee = order.delivery_type === DELIVERY.STORE_DELIVERY ? num_(order.delivery_fee) : 0;
    var out = { qty: '', unit: '', unit_price: '', actual: false };
    var ex;
    if (line) {
      var planned = hasValue_(row.planned_qty) ? num_(row.planned_qty) : num_(line.quantity);
      var actual = !!useActual && this.byActual() && String(line.unit) === 'ตัน' && hasValue_(row.weighbridge_weight) && num_(row.weighbridge_weight) > 0;
      out.qty = actual ? num_(row.weighbridge_weight) : planned;
      out.unit = line.unit;
      out.unit_price = num_(line.unit_price);
      out.actual = actual;
      out.product_name = line.product_name;
      out.size_spec = line.size_spec;
      ex = round2_(out.qty * out.unit_price);
    } else {
      ex = sub;
    }
    out.ex = ex;
    out.net = round2_(ex * (1 - ratio) + fee);
    out.gross = calcTotals_(out.net, 0, 0).total_amount;
    return out;
  },

  /** ตัวเลขการเงินของออเดอร์ ณ ตอนนี้ */
  state: function (order) {
    var self = this;
    var terms = this.terms(order);
    var tol = this.tol();
    var rows = Trips.rows(order.order_id);
    var items = orderItems_(order.order_id);
    var paid = 0, pending = 0;
    Db.where(SHEET.PAYMENTS, function (p) { return String(p.order_id) === String(order.order_id); }).forEach(function (p) {
      if (p.verify_status === 'APPROVED') paid += num_(p.amount_paid);
      else if (p.verify_status === 'PENDING') pending += num_(p.amount_paid);
    });
    var charged = 0, cash = 0, account = 0, planned = 0, done = 0;
    rows.forEach(function (r) {
      if (TRIP_DONE.indexOf(r.pickup_status) >= 0) {
        done++;
        // เที่ยวที่ชั่งก่อนมีระบบคิดเงินตามน้ำหนักจริง (ไม่มี charge_amount) ถือยอดตามที่สั่ง
        var c = hasValue_(r.charge_amount) ? num_(r.charge_amount) : self.tripAmount(order, r, items, false).gross;
        charged += c;
        if (r.pay_status === 'ACCOUNT') account += c; else cash += c;
      } else {
        planned += self.tripAmount(order, r, items, false).gross;
      }
    });
    var allDone = rows.length > 0 && done === rows.length;
    var expected = rows.length ? round2_(charged + planned) : num_(order.total_amount);
    var accountPart = account + (terms === PAY_TERMS.ACCOUNT ? planned : 0);
    function clip(n) { n = round2_(n); return n > tol ? n : 0; }
    // มัดจำ: ยอดที่ต้องโอนก่อนปล่อยคิว (ปล่อยคิวแล้ว = 0 ส่วนที่เหลือเก็บตามน้ำหนักจริง)
    var deposit = this.deposit(order);
    var depositDue = (terms === PAY_TERMS.DEPOSIT && !isReleased_(order.order_status)) ? clip(Math.min(deposit, expected) - paid) : 0;
    var outstandingAll = clip(expected - accountPart - paid);
    return {
      deposit: deposit, deposit_due: depositDue,
      pay_now: depositDue > 0 ? depositDue : outstandingAll,   // ยอดที่ควรโอนตอนนี้
      terms: terms, tol: tol, paid: round2_(paid), pending: round2_(pending),
      charged: round2_(charged), cash_charged: round2_(cash), account_charged: round2_(account),
      expected: expected, ordered: num_(order.total_amount),
      due_now: terms === PAY_TERMS.ACCOUNT && !cash ? 0 : clip(cash - paid),
      outstanding: clip(expected - accountPart - paid),
      overpaid: allDone ? clip(paid - cash) : 0,
      all_done: allDone, trips: rows.length, done: done
    };
  },

  /**
   * คำนวณใหม่แล้วบันทึกลงชีต: ยอดรับ/ยอดคิดเงินของออเดอร์ และสถานะการชำระของแต่ละเที่ยว
   * เงินที่รับมาแล้วถูกตัดให้เที่ยวที่ชั่งแล้วตามลำดับเวลา → รู้ว่าเที่ยวไหนยังต้องเก็บเงิน (pay_status = DUE)
   */
  sync: function (orderId) {
    var self = this;
    return withLock_(function () {
      var order = Db.findOne(SHEET.ORDERS, 'order_id', orderId);
      if (!order) return null;
      var st = self.state(order);
      var items = orderItems_(orderId);
      var left = st.paid;
      Trips.rows(orderId).filter(function (r) { return TRIP_DONE.indexOf(r.pickup_status) >= 0; })
        .sort(function (a, b) { return String(a.released_at || a.completed_at).localeCompare(String(b.released_at || b.completed_at)) || (tripNo_(a) - tripNo_(b)); })
        .forEach(function (r) {
          if (r.pay_status === 'ACCOUNT') return;
          var fresh = hasValue_(r.charge_amount);
          var c = fresh ? num_(r.charge_amount) : self.tripAmount(order, r, items, false).gross;
          var cover = Math.min(c, Math.max(left, 0));
          left = round2_(left - cover);
          if (!fresh) return;
          var due = round2_(c - cover);
          var ps = due <= st.tol ? 'PAID' : 'DUE';
          var pd = ps === 'DUE' ? due : 0;
          if (r.pay_status !== ps || num_(r.pay_due) !== pd) Db.update(SHEET.PICKUPS, 'pickup_id', r.pickup_id, { pay_status: ps, pay_due: pd });
        });
      var patch = {};
      if (num_(order.paid_amount) !== st.paid || !hasValue_(order.paid_amount)) patch.paid_amount = st.paid;
      if (num_(order.charged_amount) !== st.charged || !hasValue_(order.charged_amount)) patch.charged_amount = st.charged;
      if (isReleased_(order.order_status)) {
        var ps2 = st.outstanding <= 0 ? ((st.terms === PAY_TERMS.ACCOUNT && st.paid <= st.tol) ? 'ACCOUNT' : 'PAID')
          : (st.paid > st.tol ? 'PARTIAL' : 'UNPAID');
        if (order.payment_status !== ps2) patch.payment_status = ps2;
      }
      if (Object.keys(patch).length) Db.update(SHEET.ORDERS, 'order_id', orderId, patch);
      return st;
    });
  },

  /** ข้อมูลการเงินสำหรับหน้าเว็บของลูกค้า/แอดมิน */
  view: function (order, st) {
    st = st || this.state(order);
    return {
      terms: st.terms, terms_label: PAY_TERMS_LABEL[st.terms],
      by_actual: this.byActual(),
      ordered_total: st.ordered, expected_total: st.expected, charged: st.charged,
      paid: st.paid, pending: st.pending, due_now: st.due_now, outstanding: st.outstanding, overpaid: st.overpaid,
      deposit: st.deposit, deposit_due: st.deposit_due, pay_now: st.pay_now,
      all_done: st.all_done
    };
  },

  /** ข้อความสั้นเรื่องการชำระเงิน (ไม่มีตัวเลข — ใช้กับฝ่ายโรงโม่/เอกสารที่ห้ามมีราคา) */
  note: function (order, st) {
    st = st || this.state(order);
    if (st.terms === PAY_TERMS.ACCOUNT) return 'ลูกค้าเงินฝาก/เครดิต — ไม่ต้องเก็บเงินที่โรงโม่';
    if (st.outstanding <= 0 && st.paid > 0) return 'ชำระเงินแล้ว';
    if (st.terms === PAY_TERMS.DEPOSIT && st.deposit_due > 0) return 'รอโอนมัดจำ';
    if (st.terms === PAY_TERMS.ON_PICKUP || st.terms === PAY_TERMS.DEPOSIT) {
      return (st.paid > st.tol ? (st.terms === PAY_TERMS.DEPOSIT ? 'มัดจำแล้ว' : 'ชำระแล้วบางส่วน') + ' — เก็บส่วนที่เหลือ' : 'ยังไม่ชำระ — เก็บเงิน') + 'เมื่อรับหิน (คิดตามน้ำหนักจริง)';
    }
    return st.paid > st.tol ? 'ชำระแล้วบางส่วน' : 'รอชำระเงิน';
  },

  /**
   * สิ่งที่ต้องทำเรื่องเงินของแต่ละเที่ยว (สำหรับหน้าโรงโม่และบัตรคิวคนขับ) — คืน { เลขเที่ยว: pay }
   *   mode: PAID = ชำระแล้ว | COLLECT = ต้องเก็บเงินจากคนขับ | ACCOUNT = ตัดยอดเงินฝาก/เครดิต
   *   est = ยอดโดยประมาณก่อนชั่ง | due = ยอดที่ต้องเก็บหลังชั่ง (ตามน้ำหนักจริง)
   * ตัวเลขถูกส่งเฉพาะเที่ยวที่ต้องเก็บเงินหรือเก็บเงินที่โรงโม่แล้วเท่านั้น และเฉพาะเมื่อ showAmounts
   */
  tripPays: function (order, trips, st, showAmounts) {
    var self = this;
    st = st || this.state(order);
    var items = orderItems_(order.order_id);
    var out = {};
    var left = round2_(st.paid - st.cash_charged);   // เงินจ่ายล่วงหน้าที่ยังไม่ได้ใช้ → ตัดให้เที่ยวที่ยังไม่มารับตามลำดับ
    trips.forEach(function (t) {
      var r = t.row;
      if (!r) return;
      var pay;
      if (TRIP_DONE.indexOf(t.status) >= 0) {
        if (r.pay_status === 'ACCOUNT') pay = { mode: 'ACCOUNT', weighed: true };
        else if (r.pay_status === 'DUE') pay = { mode: 'COLLECT', weighed: true, due: num_(r.pay_due) };
        else pay = { mode: 'PAID', weighed: true };
        if (hasValue_(r.collected_amount) && num_(r.collected_amount) > 0) {
          pay.collected = num_(r.collected_amount);
          pay.method = r.collected_method || '';
          pay.method_label = PAY_METHOD_LABEL[r.collected_method] || '';
        }
      } else if (st.terms === PAY_TERMS.ACCOUNT) {
        pay = { mode: 'ACCOUNT', weighed: false };
      } else {
        var planned = self.tripAmount(order, r, items, false).gross;
        var cover = Math.min(planned, Math.max(left, 0));
        left = round2_(left - cover);
        var est = round2_(planned - cover);
        pay = est <= st.tol ? { mode: 'PAID', weighed: false } : { mode: 'COLLECT', weighed: false, est: est };
      }
      pay.label = pay.mode === 'ACCOUNT' ? 'ลูกค้าเงินฝาก/เครดิต — ไม่ต้องเก็บเงิน'
        : pay.mode === 'PAID' ? (pay.collected ? 'เก็บเงินแล้ว' : 'ชำระแล้ว')
          : (pay.weighed ? 'ต้องเก็บเงินจากคนขับ' : 'เก็บเงินเมื่อรับหิน');
      // วิธีชำระของออเดอร์ (ไม่มีตัวเลข): โรงโม่รู้ว่าเป็น จ่ายที่โรงโม่ / มัดจำแล้ว / โอนเต็ม / เงินฝาก
      pay.terms = st.terms;
      pay.terms_label = st.terms === PAY_TERMS.DEPOSIT ? 'มัดจำแล้ว ที่เหลือจ่ายที่โรงโม่' : (st.terms === PAY_TERMS.BEFORE ? 'โอนก่อนเข้ารับหิน' : PAY_TERMS_LABEL[st.terms]);
      if (!showAmounts) { delete pay.est; delete pay.due; delete pay.collected; }
      out[t.trip_no] = pay;
    });
    return out;
  }
};

/* ============================================================================
 * เงินฝาก / เครดิตของลูกค้า (Account_Ledger)
 *   ลูกค้าวางเงินไว้เป็นก้อน → DEPOSIT (+) | รับหินแต่ละเที่ยว → CHARGE (−) ตามน้ำหนักจริง
 *   ยอดคงเหลือติดลบได้ไม่เกินวงเงินเครดิต (credit_limit) — เกินแล้วระบบแจ้งแอดมิน แต่ไม่ขวางรถที่ชั่งแล้ว
 * ========================================================================== */
var Account = {

  enabled: function (member) { return !!member && isTrue_(member.account_enabled); },

  view: function (member) {
    if (!member) return { enabled: false, balance: 0, credit_limit: 0, available: 0 };
    var bal = round2_(member.account_balance), limit = Math.max(round2_(member.credit_limit), 0);
    return { enabled: isTrue_(member.account_enabled), balance: bal, credit_limit: limit, available: round2_(bal + limit) };
  },

  /** ลงรายการในบัญชีลูกค้า (amount บวก = เงินเข้า, ลบ = ตัดยอด) — คืนยอดคงเหลือใหม่ */
  post: function (memberId, type, amount, ref, actorId) {
    ref = ref || {};
    amount = round2_(amount);
    if (!amount) return null;
    return withLock_(function () {
      var m = Db.findOne(SHEET.MEMBERS, 'member_id', memberId);
      if (!m) fail_('NOT_FOUND', 'ไม่พบข้อมูลลูกค้า');
      var balance = round2_(num_(m.account_balance) + amount);
      Db.insert(SHEET.LEDGER, {
        entry_id: newId_('LED'), member_id: m.member_id, order_id: ref.order_id || '', pickup_id: ref.pickup_id || '',
        entry_type: type, amount: amount, balance_after: balance, method: ref.method || '',
        note: str_(ref.note, 300), created_by: actorId || 'SYSTEM', created_at: nowStr_()
      });
      Db.update(SHEET.MEMBERS, 'member_id', m.member_id, { account_balance: balance, updated_at: nowStr_() });
      return balance;
    });
  },

  ledger: function (memberId, limit) {
    var orderBy = Db.indexBy(SHEET.ORDERS, 'order_id');
    return Db.where(SHEET.LEDGER, function (e) { return String(e.member_id) === String(memberId); })
      .slice(-(limit || 200)).reverse().map(function (e) {
        return {
          entry_type: e.entry_type, amount: num_(e.amount), balance_after: num_(e.balance_after), method: e.method || '',
          note: e.note || '', created_at: e.created_at, tracking_code: e.order_id && orderBy[e.order_id] ? orderBy[e.order_id].tracking_code : ''
        };
      });
  }
};


/* ===================== gas/NotificationService.gs ===================== */
/**
 * ============================================================================
 *  NotificationService.gs — แจ้งเตือนอัตโนมัติผ่าน LINE (Flex Message) + อีเมลสำรองสำหรับแอดมิน
 * ============================================================================
 *  - ทุกข้อความถึงลูกค้าแนบลิงก์ติดตามสถานะ (ทั้งปุ่มกดและ URL)
 *  - ปุ่มลัดตามบริบท: อัปโหลดสลิป / เปิดใบเสร็จ PDF / เปิดใบสั่งของ PDF / แชร์ลิงก์ให้คนขับ / รูปใบชั่ง
 *  - ค่าลับ LINE_CHANNEL_ACCESS_TOKEN อยู่ใน Script Properties
 *
 *  ช่องทางแจ้งเตือนพนักงาน (ใช้ LINE OA ตัวเดียวกับที่ลูกค้าใช้)
 *   - กลุ่ม LINE แอดมิน 1 กลุ่ม  : ออเดอร์ใหม่ / สลิปรอตรวจ / รถไม่มาตามนัด / สรุปประจำวัน (มียอดเงิน)
 *   - กลุ่ม LINE โรงโม่ 1 กลุ่มต่อโรงโม่ : แจ้งเตรียมหิน / รถกำลังมา / สรุปคิววันนี้-พรุ่งนี้ (ไม่มีข้อมูลราคา)
 *   เชิญ OA เข้ากลุ่ม แล้วพิมพ์รหัสผูกกลุ่ม 6 หลักจากหน้าแอดมิน (ดู LineGroups) — เพิ่ม/ลดคนรับแจ้งเตือน = เชิญเข้า/ออกจากกลุ่ม
 *
 *  หมายเหตุโควตา: Push นับตามจำนวนผู้รับ (ส่งเข้ากลุ่ม 5 คน = 5 ข้อความ) ส่วน Reply ไม่นับ
 */

var Line = {
  token: function () { return Secrets.get('LINE_CHANNEL_ACCESS_TOKEN'); },
  enabled: function () { return !!this.token(); },

  /** เรียก Messaging API — คืน { ok, code, data } เสมอ (ไม่โยน error ออกไปรบกวนงานหลัก) */
  _call: function (method, path, payload) {
    if (!this.enabled()) return { ok: false, code: 0, data: null };
    try {
      var opt = { method: method, headers: { Authorization: 'Bearer ' + this.token() }, muteHttpExceptions: true };
      if (payload !== undefined) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
      var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/' + path, opt);
      var code = res.getResponseCode();
      var data = null;
      try { data = JSON.parse(res.getContentText() || 'null'); } catch (e) { data = null; }
      if (code !== 200) console.warn('LINE ' + path + ' ล้มเหลว ' + code + ' ' + res.getContentText());
      return { ok: code === 200, code: code, data: data };
    } catch (e) {
      console.error('LINE ' + path + ' error: ' + e);
      return { ok: false, code: 0, data: null };
    }
  },

  _post: function (path, payload) {
    return this._call('post', 'message/' + path, payload).ok;
  },

  /** ชื่อกลุ่ม + จำนวนสมาชิก (ไม่นับบอท) — ใช้แสดงในหน้าตั้งค่าและประมาณการโควตา */
  groupInfo: function (groupId) {
    var id = encodeURIComponent(String(groupId));
    var s = this._call('get', 'group/' + id + '/summary');
    var c = this._call('get', 'group/' + id + '/members/count');
    return {
      ok: s.ok,
      name: s.ok && s.data ? String(s.data.groupName || '') : '',
      members: c.ok && c.data ? num_(c.data.count) : 0
    };
  },

  /** โควตาข้อความของเดือนนี้ — คืน null ถ้าอ่านไม่ได้ */
  quota: function () {
    var q = this._call('get', 'message/quota');
    if (!q.ok || !q.data) return null;
    var u = this._call('get', 'message/quota/consumption');
    return {
      limited: q.data.type === 'limited',
      limit: num_(q.data.value),
      used: u.ok && u.data ? num_(u.data.totalUsage) : null
    };
  },

  push: function (to, messages) {
    if (!to) return false;
    return this._post('push', { to: String(to), messages: messages });
  },

  multicast: function (ids, messages) {
    ids = (ids || []).filter(String);
    if (!ids.length) return false;
    if (ids.length === 1) return this.push(ids[0], messages);
    return this._post('multicast', { to: ids.slice(0, 500), messages: messages });
  },

  reply: function (replyToken, messages) {
    if (!replyToken) return false;
    return this._post('reply', { replyToken: replyToken, messages: messages.slice(0, 5) });
  }
};

/** ตัดข้อความปุ่มให้ไม่เกิน 20 ตัวอักษร (ข้อจำกัดของ LINE) */
function lineLabel_(s) {
  s = String(s || '');
  return s.length > 20 ? s.substring(0, 20) : s;
}

/** สร้าง Flex Bubble มาตรฐานของ W PAT */
function flexBubble_(o) {
  var body = [{ type: 'text', text: String(o.title || '-'), weight: 'bold', size: 'lg', color: '#0B234A', wrap: true }];
  if (o.subtitle) body.push({ type: 'text', text: String(o.subtitle), size: 'sm', color: '#475569', wrap: true, margin: 'sm' });
  var rows = (o.rows || []).filter(function (r) { return r && r[1] !== '' && r[1] !== null && r[1] !== undefined; });
  if (rows.length) {
    body.push({ type: 'separator', margin: 'md' });
    body.push({
      type: 'box', layout: 'vertical', margin: 'md', spacing: 'sm',
      contents: rows.map(function (r) {
        return {
          type: 'box', layout: 'baseline', spacing: 'sm', contents: [
            { type: 'text', text: String(r[0]), color: '#64748B', size: 'sm', flex: 4 },
            { type: 'text', text: String(r[1]), color: '#1E293B', size: 'sm', flex: 7, wrap: true, weight: r[2] ? 'bold' : 'regular' }
          ]
        };
      })
    });
  }
  if (o.note) body.push({ type: 'text', text: String(o.note), size: 'xs', color: '#64748B', wrap: true, margin: 'md' });
  if (o.url && /^https:\/\//.test(o.url)) {
    body.push({
      type: 'text', text: o.url, size: 'xxs', color: '#2563EB', wrap: true, margin: 'md',
      action: { type: 'uri', label: 'เปิดลิงก์', uri: o.url }
    });
  }
  var bubble = {
    type: 'bubble',
    header: {
      type: 'box', layout: 'horizontal', backgroundColor: '#0B234A', paddingAll: '14px',
      contents: [
        { type: 'text', text: 'W PAT CO.,LTD.', color: '#FFFFFF', weight: 'bold', size: 'sm', flex: 5 },
        { type: 'text', text: String(o.badge || 'แจ้งเตือน'), color: '#EAB338', weight: 'bold', size: 'xs', align: 'end', flex: 6, wrap: true }
      ]
    },
    body: { type: 'box', layout: 'vertical', contents: body }
  };
  if (o.hero && /^https:\/\//.test(o.hero)) {
    bubble.hero = { type: 'image', url: o.hero, size: 'full', aspectRatio: '20:13', aspectMode: 'cover' };
  }
  var buttons = (o.buttons || []).filter(function (b) { return b && b.uri && /^https:\/\//.test(b.uri); }).slice(0, 4)
    .map(function (b) {
      var btn = { type: 'button', height: 'sm', style: b.primary ? 'primary' : 'secondary', action: { type: 'uri', label: lineLabel_(b.label), uri: b.uri } };
      if (b.primary) btn.color = '#0B234A';
      return btn;
    });
  if (buttons.length) bubble.footer = { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons };
  return bubble;
}

function flexMessage_(alt, bubble) {
  return { type: 'flex', altText: String(alt).substring(0, 380), contents: bubble };
}

/**
 * ลิงก์สำหรับพนักงาน — เปิดในเบราว์เซอร์หลักของเครื่อง (ไม่ใช่เบราว์เซอร์ในแอป LINE)
 * เพื่อให้ยังล็อกอินค้างอยู่ และใช้กล้องสแกน QR / ถ่ายรูปใบชั่งได้ปกติ
 */
function staffLink_(url) {
  url = String(url || '');
  if (!/^https:\/\//.test(url)) return '';
  var i = url.indexOf('#');
  var base = i >= 0 ? url.substring(0, i) : url;
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'openExternalBrowser=1' + (i >= 0 ? url.substring(i) : '');
}

/**
 * Flex Message สำหรับพนักงาน (กลุ่มแอดมิน / กลุ่มโรงโม่): หัวเรื่อง + รายการบรรทัด + ปุ่มเปิดหน้างาน
 * บรรทัดที่ขึ้นต้นด้วย "→" คือสิ่งที่ต้องทำต่อ (แสดงตัวหนา)
 * altText (ข้อความที่เด้งบนหน้าจอล็อก) ใส่หัวเรื่อง + บรรทัดแรก ๆ เพื่อให้อ่านรู้เรื่องโดยไม่ต้องเปิดแชท
 */
function staffMessage_(o) {
  var MAX_LINES = 30;
  var lines = (o.lines || []).map(String).filter(String);
  var more = lines.length > MAX_LINES ? lines.length - MAX_LINES : 0;
  if (more) lines = lines.slice(0, MAX_LINES).concat(['…และอีก ' + more + ' รายการ (ดูทั้งหมดในหน้าเว็บ)']);
  var body = [{ type: 'text', text: String(o.title || '-').substring(0, 300), weight: 'bold', size: 'md', color: '#0B234A', wrap: true }];
  lines.forEach(function (ln, i) {
    var todo = ln.indexOf('→') === 0;
    body.push({
      type: 'text', text: ln.substring(0, 500), size: 'sm', wrap: true, margin: i === 0 ? 'md' : 'sm',
      color: todo ? '#B45309' : '#1E293B', weight: todo ? 'bold' : 'regular'
    });
  });
  var bubble = {
    type: 'bubble',
    header: {
      type: 'box', layout: 'horizontal', backgroundColor: '#0B234A', paddingAll: '12px',
      contents: [
        { type: 'text', text: 'W PAT', color: '#FFFFFF', weight: 'bold', size: 'sm', flex: 3 },
        { type: 'text', text: String(o.badge || 'แจ้งเตือน'), color: '#EAB338', weight: 'bold', size: 'sm', align: 'end', flex: 8, wrap: true }
      ]
    },
    body: { type: 'box', layout: 'vertical', contents: body }
  };
  var buttons = (o.buttons || []).filter(function (b) { return b && b.uri && /^https:\/\//.test(b.uri); }).slice(0, 3)
    .map(function (b) {
      var btn = { type: 'button', height: 'sm', style: b.primary ? 'primary' : 'secondary', action: { type: 'uri', label: lineLabel_(b.label), uri: b.uri } };
      if (b.primary) btn.color = '#0B234A';
      return btn;
    });
  if (buttons.length) bubble.footer = { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons };
  return flexMessage_((o.icon ? o.icon + ' ' : '') + String(o.title || '') + (lines.length ? '\n' + lines.slice(0, 4).join('\n') : ''), bubble);
}

/* ============================================================================
 * LineGroups — ผูกกลุ่ม LINE ของพนักงานกับระบบด้วยรหัส 6 หลัก (ไม่ต้องคัดลอก Group ID เอง)
 *   เป้าหมาย (target):  'ADMIN'  หรือ  'QUARRY:<quarry_id>'
 *   1) ผู้บริหารกด "ผูกกลุ่ม" ในหน้าแอดมิน → ได้รหัส 6 หลัก (ใช้ได้ครั้งเดียว หมดอายุใน 15 นาที)
 *   2) เชิญ LINE OA เข้ากลุ่ม แล้วพิมพ์  ผูกกลุ่ม 123456  ในกลุ่มนั้น
 *   3) บอทตอบยืนยัน และกลุ่มเริ่มรับแจ้งเตือนทันที
 *   กลุ่มหนึ่งผูกได้เป้าหมายเดียว — กันการผูกกลุ่มโรงโม่เป็นกลุ่มแอดมินโดยไม่ตั้งใจ (ข้อความแอดมินมียอดเงิน)
 * ========================================================================== */
var LineGroups = {
  CODE_TTL: 900,      // รหัสผูกกลุ่มใช้ได้ 15 นาที
  MAX_BAD_TRIES: 5,   // พิมพ์รหัสผิดได้ 5 ครั้งต่อกลุ่มใน 10 นาที

  /** ตรวจและแปลงรหัสเป้าหมาย → { key, label, quarry } */
  target: function (target) {
    target = String(target || '');
    if (target === 'ADMIN') return { key: 'ADMIN', label: 'กลุ่มแอดมิน', quarry: null };
    var m = target.match(/^QUARRY:(.+)$/);
    var q = m ? Db.findOne(SHEET.QUARRIES, 'quarry_id', m[1]) : null;
    if (!q) fail_('BAD_INPUT', 'ไม่พบปลายทางการแจ้งเตือนที่เลือก');
    return { key: 'QUARRY:' + q.quarry_id, label: 'กลุ่มโรงโม่ ' + q.name, quarry: q };
  },

  /** Group ID ที่ผูกไว้กับเป้าหมาย ('' = ยังไม่ผูก) */
  get: function (target) {
    if (target === 'ADMIN') return Settings.get('ADMIN_LINE_GROUP_ID', '');
    var m = String(target || '').match(/^QUARRY:(.+)$/);
    var q = m ? Db.findOne(SHEET.QUARRIES, 'quarry_id', m[1]) : null;
    return q && q.line_group_id ? String(q.line_group_id) : '';
  },

  /** กลุ่มนี้ผูกกับเป้าหมายใดอยู่ ('' = ยังไม่ผูก) */
  findByGroup: function (groupId) {
    groupId = String(groupId || '');
    if (!groupId) return '';
    if (Settings.get('ADMIN_LINE_GROUP_ID', '') === groupId) return 'ADMIN';
    var q = Db.findOne(SHEET.QUARRIES, 'line_group_id', groupId);
    return q ? 'QUARRY:' + q.quarry_id : '';
  },

  /** สร้างรหัสผูกกลุ่ม (เรียกจากหน้าแอดมิน เฉพาะผู้บริหาร) */
  createCode: function (target) {
    var t = this.target(target);
    var cache = CacheService.getScriptCache();
    var code = '';
    for (var i = 0; i < 5; i++) {
      var n = parseInt(Utilities.getUuid().replace(/-/g, '').substring(0, 8), 16) % 1000000;
      code = ('000000' + n).slice(-6);
      if (!cache.get('linepair:' + code)) break;
    }
    cache.put('linepair:' + code, t.key, this.CODE_TTL);
    return { code: code, command: 'ผูกกลุ่ม ' + code, expires_minutes: Math.round(this.CODE_TTL / 60), target: t.key, label: t.label };
  },

  /**
   * มีคนพิมพ์รหัสในกลุ่ม LINE → ผูกกลุ่มนั้นกับเป้าหมายของรหัส
   * คืน { ok, text } — text คือข้อความที่บอทตอบในกลุ่ม ('' = ไม่ตอบ)
   */
  pairFromGroup: function (code, groupId) {
    var cache = CacheService.getScriptCache();
    var badKey = 'linepair-bad:' + groupId;
    var bad = Number(cache.get(badKey) || 0);
    if (bad >= this.MAX_BAD_TRIES) return { ok: false, text: '' }; // เงียบไว้ กันเดารหัส
    var target = cache.get('linepair:' + String(code));
    if (!target) {
      cache.put(badKey, String(bad + 1), 600);
      return { ok: false, text: '❌ รหัสผูกกลุ่มไม่ถูกต้องหรือหมดอายุแล้ว\nสร้างรหัสใหม่ได้ที่ หน้าแอดมิน > ตั้งค่า > การแจ้งเตือน LINE' };
    }
    var t;
    try { t = this.target(target); } catch (e) { return { ok: false, text: '❌ ไม่พบปลายทางของรหัสนี้แล้ว กรุณาสร้างรหัสใหม่' }; }
    var current = this.findByGroup(groupId);
    if (current && current !== t.key) {
      return {
        ok: false,
        text: '⚠️ กลุ่มนี้ผูกเป็น "' + this.target(current).label + '" อยู่แล้ว\n' +
          'กลุ่มหนึ่งรับแจ้งเตือนได้ประเภทเดียว (กันข้อมูลยอดเงินไปถึงฝ่ายโรงโม่)\nกรุณาใช้กลุ่มอื่น หรือยกเลิกการผูกเดิมในหน้าแอดมินก่อน'
      };
    }
    cache.remove('linepair:' + String(code));
    this.link(t.key, groupId);
    var got = t.key === 'ADMIN'
      ? 'ออเดอร์ใหม่ • สลิปรอตรวจ • รถไม่มาตามนัด • สรุปนัดรับประจำวัน\n⚠️ ข้อความในกลุ่มนี้มียอดเงิน — เชิญเฉพาะแอดมินและผู้บริหาร'
      : 'แจ้งเตรียมหิน • รถกำลังมา/ถึงแล้ว • สรุปคิววันนี้และพรุ่งนี้\n(ไม่มีข้อมูลราคาและยอดเงิน)';
    return { ok: true, target: t.key, text: '✅ ผูกกลุ่มนี้เป็น "' + t.label + '" เรียบร้อยแล้ว\nกลุ่มนี้จะได้รับ: ' + got };
  },

  /** บันทึกการผูก (อ่านชื่อกลุ่มจาก LINE มาเก็บไว้แสดงในหน้าตั้งค่า) */
  link: function (target, groupId) {
    var t = this.target(target);
    var info = Line.groupInfo(groupId);
    withLock_(function () {
      if (t.key === 'ADMIN') {
        Settings.set('ADMIN_LINE_GROUP_ID', String(groupId), 'LINE', 'Group ID ของกลุ่ม LINE แอดมิน (ระบบกรอกให้เมื่อผูกกลุ่มจากหน้าแอดมิน)');
        Settings.set('ADMIN_LINE_GROUP_NAME', info.name || '', 'LINE', 'ชื่อกลุ่ม LINE แอดมิน (ระบบกรอกให้)');
      } else {
        Db.update(SHEET.QUARRIES, 'quarry_id', t.quarry.quarry_id, { line_group_id: String(groupId), line_group_name: info.name || '' });
      }
    });
    CacheService.getScriptCache().remove('line-status');
    return t;
  },

  /** ยกเลิกการผูก (บอทยังอยู่ในกลุ่ม แต่ระบบจะไม่ส่งแจ้งเตือนเข้ากลุ่มนั้นอีก) */
  unlink: function (target) {
    var t = this.target(target);
    withLock_(function () {
      if (t.key === 'ADMIN') {
        Settings.set('ADMIN_LINE_GROUP_ID', '');
        Settings.set('ADMIN_LINE_GROUP_NAME', '');
      } else {
        Db.update(SHEET.QUARRIES, 'quarry_id', t.quarry.quarry_id, { line_group_id: '', line_group_name: '' });
      }
    });
    CacheService.getScriptCache().remove('line-status');
    return t;
  },

  /** บอทถูกนำออกจากกลุ่ม → ล้างการผูกของกลุ่มนั้น และแจ้งทางอีเมลสำรอง (ถ้าตั้งไว้) */
  onBotLeft: function (groupId) {
    var target = this.findByGroup(groupId);
    if (!target) return '';
    var t = this.unlink(target);
    var emails = Settings.get('ADMIN_NOTIFY_EMAILS', '');
    if (emails) {
      try {
        MailApp.sendEmail({
          to: emails, subject: '[W PAT] LINE OA ถูกนำออกจาก' + t.label,
          body: 'ระบบจะไม่ส่งแจ้งเตือนเข้า "' + t.label + '" จนกว่าจะเชิญ LINE OA กลับเข้ากลุ่มและผูกกลุ่มใหม่ที่ หน้าแอดมิน > ตั้งค่า > การแจ้งเตือน LINE'
        });
      } catch (e) { console.warn('ส่งอีเมลแจ้งเตือนไม่สำเร็จ: ' + e); }
    }
    return target;
  },

  /** สถานะทั้งหมดสำหรับหน้าตั้งค่า (จำนวนสมาชิก/โควตาอ่านจาก LINE สด — แคช 5 นาที) */
  status: function (fresh) {
    var cache = CacheService.getScriptCache();
    if (!fresh) {
      var hit = cache.get('line-status');
      if (hit) { try { return JSON.parse(hit); } catch (e) { /* อ่านใหม่ */ } }
    }
    var configured = Line.enabled();
    function row(key, label, groupId, name) {
      var info = configured && groupId ? Line.groupInfo(groupId) : { ok: false, name: '', members: 0 };
      return {
        target: key, label: label, linked: !!groupId,
        group_name: (info.ok && info.name) || name || '',
        members: info.members || 0,
        reachable: !groupId || !configured ? null : info.ok   // false = บอทอาจถูกนำออกจากกลุ่มแล้ว
      };
    }
    var out = {
      configured: configured,
      admin: row('ADMIN', 'กลุ่มแอดมิน', Settings.get('ADMIN_LINE_GROUP_ID', ''), Settings.get('ADMIN_LINE_GROUP_NAME', '')),
      quarries: Db.where(SHEET.QUARRIES, function (q) { return isTrue_(q.is_active); }).map(function (q) {
        var r = row('QUARRY:' + q.quarry_id, 'กลุ่มโรงโม่ ' + q.name, q.line_group_id ? String(q.line_group_id) : '', q.line_group_name);
        r.quarry_id = q.quarry_id;
        r.quarry_name = q.name;
        return r;
      }),
      quota: configured ? Line.quota() : null,
      email_backup: !!Settings.get('ADMIN_NOTIFY_EMAILS', '')
    };
    cache.put('line-status', JSON.stringify(out), 300);
    return out;
  }
};

var Notify = {

  /** ข้อความแชร์ลิงก์บัตรคิวให้คนขับรถ (ไม่มีข้อมูลราคา) */
  driverShareText: function (order) {
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id) || {};
    return '🪨 บัตรคิวรับหิน W PAT\n' +
      'ออเดอร์ ' + order.tracking_code + '\n' +
      'รายการ: ' + itemsText_(order.order_id) + '\n' +
      (Trips.count(order) > 1 ? 'เที่ยวรถ: ' : 'ทะเบียนรถ: ') + (Trips.truckText(order) || '-') + '\n' +
      'นัดรับ: ' + thaiDate_(order.scheduled_date) + ' ' + (order.scheduled_time_slot || '') + '\n' +
      'สถานที่: ' + (quarry.name || '-') + '\n' +
      (isReleased_(order.order_status) && (Money.terms(order) === PAY_TERMS.ON_PICKUP || Money.terms(order) === PAY_TERMS.DEPOSIT) && Money.state(order).outstanding > 0
        ? 'การชำระเงิน: จ่าย' + (Money.terms(order) === PAY_TERMS.DEPOSIT ? 'ส่วนที่เหลือ' : '') + 'ที่โรงโม่เมื่อรับหิน (คิดตามน้ำหนักจริง)\n' : '') + '\n' +
      'เปิดบัตรคิว + แผนที่นำทาง 👉 ' + Urls.pickup(order.tracking_code, order.driver_pass_key);
  },

  /**
   * สร้าง Flex Message สำหรับลูกค้าตามเหตุการณ์
   * kind: SUBMITTED | CONFIRMED | SLIP_REJECTED | DOCS_ISSUED | EN_ROUTE | AT_QUARRY | COMPLETED |
   *       OUT_FOR_DELIVERY | DELIVERED | CANCELLED | PAYMENT_REMINDER | PICKUP_TODAY | STATUS
   */
  buildCustomerMessage: function (order, kind, extra) {
    extra = extra || {};
    var code = order.tracking_code;
    var track = Urls.track(code);
    var docs = Docs.activeDocs(order.order_id);
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id) || {};
    // เที่ยวรถ: ออเดอร์หลายเที่ยวแสดงรถทุกคัน และสรุปน้ำหนักรวมเมื่อครบทุกเที่ยว
    var tripRows = Trips.rows(order.order_id);
    var multiTrip = Trips.count(order) > 1;
    var pickup = tripRows[0] || {};
    var truckKey = multiTrip ? 'เที่ยวรถ' : 'ทะเบียนรถ';
    var truckTxt = Trips.truckText(order);
    var itemsTxt = itemsText_(order.order_id);
    var schedule = thaiDate_(order.scheduled_date) + (order.scheduled_time_slot ? ' ' + order.scheduled_time_slot + ' น.' : '');
    var trackBtn = { label: 'ติดตามสถานะออเดอร์', uri: track };
    var shareBtn = order.driver_pass_key ? { label: 'แชร์ลิงก์ให้คนขับรถ', uri: Urls.lineShare(this.driverShareText(order)) } : null;
    var receiptBtn = docs.RECEIPT ? { label: 'เปิดใบเสร็จ PDF', uri: docs.RECEIPT.drive_pdf_url } : null;
    var pickupBtn = docs.PICKUP_ORDER ? { label: 'เปิดใบสั่งของ PDF', uri: docs.PICKUP_ORDER.drive_pdf_url } : null;
    var o;
    // มัดจำที่ยังต้องโอนก่อนปล่อยคิว (0 = ไม่ใช่แบบมัดจำ หรือได้รับมัดจำแล้ว)
    var depTerms = Money.terms(order) === PAY_TERMS.DEPOSIT;
    var depDue = depTerms && !isReleased_(order.order_status) ? Money.state(order).deposit_due : 0;
    var payRow = depDue > 0 ? ['มัดจำที่ต้องโอน', money_(depDue) + ' บาท', true] : ['ยอดชำระ', money_(order.total_amount) + ' บาท', true];

    if (kind === 'STATUS') {
      var map = {
        SUBMITTED: 'SUBMITTED', CONFIRMED: 'CONFIRMED', SLIP_UPLOADED: 'SLIP_WAIT', PAID_RECEIPT: 'SLIP_WAIT',
        PICKUP_ISSUED: Money.payLater(order) ? 'RELEASED' : 'DOCS_ISSUED', AT_QUARRY_LOADING: 'AT_QUARRY', OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
        COMPLETED: order.delivery_type === DELIVERY.STORE_DELIVERY ? 'DELIVERED' : 'COMPLETED', CANCELLED: 'CANCELLED'
      };
      kind = map[order.order_status] || 'SUBMITTED';
    }

    switch (kind) {
      case 'SUBMITTED':
        o = {
          badge: 'รับคำสั่งซื้อแล้ว', title: 'ได้รับคำสั่งซื้อ ' + code,
          subtitle: 'ขอบคุณที่สั่งซื้อครับ แอดมินกำลังตรวจสอบและจะยืนยันยอดชำระให้เร็วที่สุด',
          rows: [['รายการ', itemsTxt], ['นัดรับ', schedule], [truckKey, truckTxt], ['ยอดโดยประมาณ', money_(order.total_amount) + ' บาท', true]],
          buttons: [{ label: 'ติดตามสถานะออเดอร์', uri: track, primary: true }]
        };
        break;
      case 'CONFIRMED':
      case 'PAYMENT_REMINDER':
        o = {
          badge: kind === 'CONFIRMED' ? 'ยืนยันออเดอร์แล้ว' : 'เตือนชำระเงิน',
          title: kind === 'CONFIRMED' ? 'ยืนยันออเดอร์ ' + code : (depDue > 0 ? 'รอโอนมัดจำ ออเดอร์ ' : 'รอชำระเงิน ออเดอร์ ') + code,
          subtitle: depDue > 0 ? 'กรุณาโอนมัดจำแล้วอัปโหลดสลิปเพื่อรับใบสั่งของ — ส่วนที่เหลือชำระที่โรงโม่เมื่อรับหิน'
            : 'กรุณาโอนเงินแล้วอัปโหลดสลิปเพื่อรับใบเสร็จและใบสั่งของ',
          rows: [
            payRow,
            depDue > 0 ? ['ยอดรวมโดยประมาณ', money_(order.total_amount) + ' บาท'] : null,
            ['ธนาคาร', Settings.get('BANK_NAME', '')],
            ['เลขที่บัญชี', Settings.get('BANK_ACCOUNT_NO', ''), true],
            ['ชื่อบัญชี', Settings.get('BANK_ACCOUNT_NAME', '')],
            ['พร้อมเพย์', Settings.get('PROMPTPAY_ID', '')],
            ['นัดรับ', schedule]
          ],
          buttons: [
            { label: 'อัปโหลดสลิปโอนเงิน', uri: track ? track + '#slip' : '', primary: true },
            docs.INVOICE ? { label: 'เปิดใบแจ้งหนี้ PDF', uri: docs.INVOICE.drive_pdf_url } : null,
            trackBtn
          ]
        };
        break;
      case 'SLIP_WAIT':
        o = {
          badge: 'รอตรวจสอบสลิป', title: 'ได้รับสลิปแล้ว ออเดอร์ ' + code,
          subtitle: 'แอดมินกำลังตรวจสอบยอดโอน เมื่อเรียบร้อยระบบจะส่งใบเสร็จและใบสั่งของให้ทันที',
          rows: [payRow], buttons: [trackBtn]
        };
        break;
      case 'SLIP_REJECTED':
        o = {
          badge: 'สลิปไม่ผ่านการตรวจสอบ', title: 'กรุณาอัปโหลดสลิปใหม่ ออเดอร์ ' + code,
          subtitle: 'เหตุผล: ' + (extra.reason || 'ข้อมูลในสลิปไม่ตรงกับยอดชำระ'),
          rows: [payRow],
          buttons: [{ label: 'อัปโหลดสลิปใหม่', uri: track ? track + '#slip' : '', primary: true }, trackBtn]
        };
        break;
      case 'DOCS_ISSUED':
      case 'PICKUP_TODAY':
        o = {
          badge: kind === 'DOCS_ISSUED' ? 'ชำระเงินเรียบร้อย' : 'นัดรับหินวันนี้',
          title: kind === 'DOCS_ISSUED' ? 'ออกใบเสร็จและใบสั่งของแล้ว' : 'วันนี้มีนัดรับหิน ออเดอร์ ' + code,
          subtitle: kind === 'DOCS_ISSUED'
            ? 'ออเดอร์ ' + code + ' พร้อมเข้ารับหิน กดแชร์ลิงก์บัตรคิวให้คนขับรถได้เลย (คนขับจะไม่เห็นราคา)'
            : 'อย่าลืมแชร์ลิงก์บัตรคิวให้คนขับรถก่อนออกเดินทาง',
          rows: [['รายการ', itemsTxt], ['นัดรับ', schedule], [truckKey, truckTxt], ['สถานที่รับ', quarry.name]],
          buttons: [
            shareBtn ? { label: shareBtn.label, uri: shareBtn.uri, primary: true } : null,
            receiptBtn, pickupBtn, trackBtn
          ]
        };
        break;
      case 'RELEASED':
        // จ่ายที่โรงโม่ / ตัดเงินฝาก: ยืนยันแล้วเข้ารับหินได้เลย ยังไม่ต้องโอนเงิน
        var acct = Money.terms(order) === PAY_TERMS.ACCOUNT;
        var depSt = depTerms ? Money.state(order) : null;   // มัดจำ: บอกยอดที่รับแล้วและยอดคงเหลือโดยประมาณ
        o = {
          badge: depSt ? 'ได้รับมัดจำแล้ว' : 'ยืนยันออเดอร์แล้ว', title: 'พร้อมเข้ารับหิน ออเดอร์ ' + code,
          subtitle: acct ? 'ค่าหินตัดจากเงินฝาก/เครดิตของคุณตามน้ำหนักที่ชั่งได้จริง — แชร์ลิงก์บัตรคิวให้คนขับรถได้เลย'
            : depSt ? 'ส่วนที่เหลือชำระที่โรงโม่เมื่อรับหิน (เงินสดหรือโอน) คิดตามน้ำหนักที่ชั่งได้จริง — แชร์ลิงก์บัตรคิวให้คนขับรถได้เลย'
              : 'ชำระเงินที่โรงโม่เมื่อรับหิน (เงินสดหรือโอน) คิดตามน้ำหนักที่ชั่งได้จริง — แชร์ลิงก์บัตรคิวให้คนขับรถได้เลย',
          rows: [['รายการ', itemsTxt], ['นัดรับ', schedule], [truckKey, truckTxt], ['สถานที่รับ', quarry.name]].concat(
            acct ? [['การชำระเงิน', 'ตัดจากเงินฝาก/เครดิต']]
              : depSt ? [['มัดจำที่รับแล้ว', money_(depSt.paid) + ' บาท'], ['คงเหลือโดยประมาณ', money_(depSt.outstanding) + ' บาท', true]]
                : [['ยอดโดยประมาณ', money_(order.total_amount) + ' บาท', true]]),
          buttons: [
            shareBtn ? { label: shareBtn.label, uri: shareBtn.uri, primary: true } : null,
            depSt ? receiptBtn : null, pickupBtn, trackBtn
          ]
        };
        break;
      case 'PAYMENT_RECEIVED':
        o = {
          badge: 'ได้รับชำระเงิน', title: 'ได้รับเงิน ' + money_(extra.amount) + ' บาท',
          subtitle: 'ออเดอร์ ' + code + ' — ขอบคุณครับ',
          rows: [['จำนวนที่รับ', money_(extra.amount) + ' บาท', true],
            ['ยอดค้างชำระ', num_(extra.outstanding) > 0 ? money_(extra.outstanding) + ' บาท' : 'ไม่มี (ชำระครบแล้ว)']],
          buttons: [extra.receipt_url ? { label: 'เปิดใบเสร็จ PDF', uri: extra.receipt_url, primary: true } : null, trackBtn]
        };
        break;
      case 'EN_ROUTE':
        o = {
          badge: 'คนขับกำลังเดินทาง', title: 'รถกำลังเดินทางไปโรงโม่',
          subtitle: 'ออเดอร์ ' + code + (extra.trip_label ? ' • ' + extra.trip_label : ''),
          rows: [['ทะเบียนรถ', extra.truck_plate || order.truck_plate], ['สถานที่รับ', quarry.name]], buttons: [trackBtn]
        };
        break;
      case 'AT_QUARRY':
        // รถคันที่อยู่ในโรงโม่ตอนนี้ (ออเดอร์หลายเที่ยวอาจไม่ใช่เที่ยวแรกในแผน)
        var inside = tripRows.filter(function (r) { return r.pickup_status === 'AT_QUARRY' || r.pickup_status === 'LOADING'; })[0] || pickup;
        o = {
          badge: 'รถเข้าโรงโม่แล้ว', title: 'รถเข้าลานโรงโม่ / กำลังตักหิน',
          subtitle: 'ออเดอร์ ' + code + (multiTrip ? ' • รถคันแรกจาก ' + tripRows.length + ' เที่ยว' : ''),
          rows: [['ทะเบียนรถ', inside.truck_plate || order.truck_plate], ['สถานที่', quarry.name], ['เวลาเข้า', inside.arrived_at ? thaiDate_(inside.arrived_at, true) : '']],
          buttons: [trackBtn]
        };
        break;
      case 'COMPLETED':
        o = {
          badge: 'รับหินเรียบร้อย', title: 'รับหินเสร็จสิ้น ออเดอร์ ' + code,
          subtitle: 'ขอบคุณที่ใช้บริการ W PAT ครับ 🙏',
          rows: multiTrip
            ? [['รายการ', itemsTxt], ['น้ำหนักสุทธิรวม', Trips.netTotal(order.order_id) !== '' ? qty_(Trips.netTotal(order.order_id)) + ' ตัน (' + tripRows.length + ' เที่ยว)' : '', true], [truckKey, truckTxt]]
            : [['รายการ', itemsTxt], ['น้ำหนักสุทธิ', pickup.weighbridge_weight !== '' && pickup.weighbridge_weight !== undefined ? qty_(pickup.weighbridge_weight) + ' ตัน' : '', true], ['ทะเบียนรถ', order.truck_plate]],
          hero: (!multiTrip && pickup.weighbridge_drive_id) ? Urls.driveImage(pickup.weighbridge_drive_id) : '',
          buttons: multiTrip ? [
            { label: 'ดูน้ำหนักและใบส่งสินค้าทุกเที่ยว', uri: track, primary: true }, receiptBtn
          ] : [
            pickup.weighbridge_url ? { label: 'ดูรูปใบชั่งน้ำหนัก', uri: pickup.weighbridge_url, primary: true } : null,
            docs.DELIVERY_NOTE ? { label: 'เปิดใบส่งสินค้า PDF', uri: docs.DELIVERY_NOTE.drive_pdf_url } : null,
            receiptBtn, trackBtn
          ]
        };
        break;
      case 'OUT_FOR_DELIVERY':
        o = {
          badge: 'กำลังจัดส่ง', title: 'รถกำลังออกเดินทางไปส่งหน้างาน',
          subtitle: 'ออเดอร์ ' + code,
          rows: [['รายการ', itemsTxt], ['น้ำหนักสุทธิ', pickup.weighbridge_weight !== '' && pickup.weighbridge_weight !== undefined ? qty_(pickup.weighbridge_weight) + ' ตัน' : ''], ['ปลายทาง', order.delivery_address]],
          buttons: [trackBtn]
        };
        break;
      case 'DELIVERED':
        o = {
          badge: 'จัดส่งเรียบร้อย', title: 'จัดส่งถึงหน้างานแล้ว ออเดอร์ ' + code,
          subtitle: 'ขอบคุณที่ใช้บริการ W PAT ครับ 🙏',
          rows: [['รายการ', itemsTxt], ['ผู้รับ', pickup.receiver_name]],
          hero: pickup.pod_drive_id ? Urls.driveImage(pickup.pod_drive_id) : '',
          buttons: [pickup.pod_url ? { label: 'ดูรูปส่งมอบ', uri: pickup.pod_url, primary: true } : null, receiptBtn, trackBtn]
        };
        break;
      case 'CANCELLED':
        o = {
          badge: 'ยกเลิกออเดอร์', title: 'ออเดอร์ ' + code + ' ถูกยกเลิก',
          subtitle: extra.reason ? 'เหตุผล: ' + extra.reason : 'หากมีข้อสงสัยกรุณาติดต่อแอดมิน', buttons: [trackBtn]
        };
        break;
      default:
        o = { badge: STATUS_LABEL[order.order_status] || 'อัปเดตสถานะ', title: 'ออเดอร์ ' + code, rows: [['สถานะ', STATUS_LABEL[order.order_status]]], buttons: [trackBtn] };
    }
    o.url = track;
    o.note = o.note || 'รหัสติดตาม: ' + code;
    return flexMessage_('[W PAT] ' + o.title, flexBubble_(o));
  },

  /** ส่งแจ้งเตือนลูกค้า — คืน true เมื่อส่งสำเร็จ */
  customer: function (order, kind, extra) {
    if (!order.notify_line_user_id || !Line.enabled()) return false;
    return Line.push(order.notify_line_user_id, [this.buildCustomerMessage(order, kind, extra)]);
  },

  /**
   * แจ้งเตือนแอดมิน/ผู้บริหาร: เข้ากลุ่ม LINE แอดมิน (ถ้าผูกไว้) ไม่เช่นนั้นส่งรายบุคคลตาม LINE ID ในบัญชีผู้ใช้ + อีเมลสำรอง
   * opts: { badge, icon, button, url }  — url = ลิงก์ของปุ่ม (ถ้าไม่ระบุใช้พารามิเตอร์ url)
   */
  admins: function (title, lines, url, opts) {
    opts = opts || {};
    lines = (lines || []).filter(String);
    var link = opts.url || url || '';
    var msg = staffMessage_({
      badge: opts.badge || 'แจ้งแอดมิน', icon: opts.icon || '🔔', title: title, lines: lines,
      buttons: [{ label: opts.button || 'เปิดหน้าแอดมิน', uri: staffLink_(link), primary: true }]
    });
    var sent = false;
    var groupId = LineGroups.get('ADMIN');
    if (groupId) {
      sent = Line.push(groupId, [msg]) || sent;
    } else {
      var ids = Db.where(SHEET.USERS, function (u) {
        return isTrue_(u.is_active) && u.line_user_id && (u.role === ROLE.SUPER_ADMIN || u.role === ROLE.COORDINATOR);
      }).map(function (u) { return String(u.line_user_id); });
      sent = Line.multicast(ids, [msg]) || sent;
    }
    var emails = Settings.get('ADMIN_NOTIFY_EMAILS', '');
    if (emails) {
      try {
        MailApp.sendEmail({ to: emails, subject: '[W PAT] ' + title, body: (title + '\n' + lines.join('\n') + (link ? '\n' + link : '')).substring(0, 4500) });
        sent = true;
      } catch (e) { console.warn('ส่งอีเมลแจ้งเตือนไม่สำเร็จ: ' + e); }
    }
    return sent;
  },

  /**
   * แจ้งเตือนฝ่ายโรงโม่ (เฉพาะโรงโม่นั้น ๆ): เข้ากลุ่ม LINE ของโรงโม่ (ถ้าผูกไว้) ไม่เช่นนั้นส่งรายบุคคล
   * ห้ามใส่ราคา/ยอดเงินใน title และ lines — ฝ่ายโรงโม่ไม่มีสิทธิ์เห็นข้อมูลการเงิน
   */
  quarryStaff: function (quarryId, title, lines, opts) {
    opts = opts || {};
    var msg = staffMessage_({
      badge: opts.badge || 'แจ้งโรงโม่', icon: opts.icon || '🚛', title: title, lines: (lines || []).filter(String),
      buttons: [{ label: 'เปิดคิวโรงโม่', uri: staffLink_(Urls.page('quarry.html')), primary: true }]
    });
    var groupId = LineGroups.get('QUARRY:' + quarryId);
    if (groupId) return Line.push(groupId, [msg]);
    var ids = Db.where(SHEET.USERS, function (u) {
      return isTrue_(u.is_active) && u.line_user_id && u.role === ROLE.QUARRY_STAFF && String(u.quarry_id) === String(quarryId);
    }).map(function (u) { return String(u.line_user_id); });
    if (!ids.length) return false;
    return Line.multicast(ids, [msg]);
  },

  /** แจ้งคนขับรถของร้าน (อนาคต — โหมด STORE_DELIVERY) */
  storeDriver: function (driverUserId, title, lines) {
    var u = Db.findOne(SHEET.USERS, 'user_id', driverUserId);
    if (!u || !u.line_user_id) return false;
    var text = '🚚 ' + title + '\n' + (lines || []).filter(String).join('\n');
    var url = Urls.page('driver.html');
    if (url) text += '\n' + url;
    return Line.push(u.line_user_id, [{ type: 'text', text: text }]);
  }
};


/* ===================== gas/OrderService.gs ===================== */
/**
 * ============================================================================
 *  OrderService.gs — สร้างคำสั่งซื้อ + "มุมมองข้อมูล" แยกตามบทบาท (Server-Side Data Filtering)
 * ============================================================================
 *  viewCustomer   : ลูกค้า (เห็นราคา/เอกสารของออเดอร์ตัวเอง)
 *  viewPickupCard : คนขับรถฝั่งลูกค้า  — ไม่มีราคา ยอดเงิน สลิป ใบเสร็จ
 *  viewQueue      : ฝ่ายโรงโม่หิน      — ไม่มีราคา ยอดเงิน สลิป ใบเสร็จ
 *  viewDriverJob  : คนขับรถของร้าน (อนาคต) — ไม่มีราคา
 *  viewAdmin      : แอดมิน/ผู้บริหาร   — เห็นทั้งหมด
 *  มุมมองของโรงโม่/คนขับใช้วิธี "Whitelist" คือหยิบเฉพาะฟิลด์ที่อนุญาตเท่านั้น
 */

var DOC_LABEL = {
  INVOICE: 'ใบแจ้งหนี้ / วางบิล',
  RECEIPT: 'ใบเสร็จรับเงิน / ใบกำกับภาษี',
  PICKUP_ORDER: 'ใบสั่งของ',
  QUARRY_DISPATCH: 'ใบแจ้งคิวโรงโม่',
  DELIVERY_NOTE: 'ใบส่งสินค้า',
  PO: 'ใบสั่งซื้อ'
};

function orderItems_(orderId) {
  return Db.where(SHEET.ITEMS, function (it) { return String(it.order_id) === String(orderId); });
}

function itemsTextOf_(items) {
  return items.map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', ');
}

/** ร้านอนุญาตให้ออกใบกำกับภาษีอย่างย่อหรือไม่ (ไม่มีแถวตั้งค่า = อนุญาต) */
function abbrTaxInvoiceAllowed_() {
  return isTrue_(Settings.get('ALLOW_ABBREVIATED_TAX_INVOICE', 'TRUE'));
}

function itemsText_(orderId) {
  return itemsTextOf_(orderItems_(orderId));
}

/** ป้ายสถานะออเดอร์ — ออเดอร์หลายเที่ยวที่กำลังทยอยรับ บอกจำนวนเที่ยวที่เสร็จแล้ว */
function orderStatusLabel_(order, trips) {
  if (trips && trips.length > 1 && order.order_status === STATUS.AT_QUARRY_LOADING) {
    var done = trips.filter(function (t) { return TRIP_DONE.indexOf(t.status) >= 0; }).length;
    return 'กำลังทยอยรับหิน (เสร็จ ' + done + '/' + trips.length + ' เที่ยว)';
  }
  // จ่ายที่โรงโม่ / ตัดเงินฝาก: ปล่อยคิวโดยยังไม่ออกใบเสร็จ → ห้ามบอกลูกค้าว่าออกใบเสร็จแล้ว
  if (order.order_status === STATUS.PICKUP_ISSUED && Money.payLater(order)) return 'ออกใบสั่งของแล้ว พร้อมรับหิน';
  if (order.order_status === STATUS.CONFIRMED && Money.terms(order) === PAY_TERMS.DEPOSIT) return 'ยืนยันออเดอร์แล้ว รอโอนมัดจำ';
  return STATUS_LABEL[order.order_status] || order.order_status;
}

/** ขั้นของรถ 1 เที่ยวบนกระดานภาพรวมแอดมิน (ดู OrderSvc.adminBoard) */
function boardStage_(order, trip) {
  var s = order.order_status;
  if (s === STATUS.CANCELLED) return 'CANCELLED';
  if (s === STATUS.SUBMITTED) return 'NEW';
  if (s === STATUS.CONFIRMED || s === STATUS.SLIP_UPLOADED || s === STATUS.PAID_RECEIPT) return 'PAYMENT';
  if (!trip.row) return s === STATUS.COMPLETED || s === STATUS.OUT_FOR_DELIVERY ? 'DONE' : (s === STATUS.AT_QUARRY_LOADING ? 'LOADING' : 'READY');
  if (TRIP_DONE.indexOf(trip.status) >= 0) return 'DONE';
  if (trip.status === 'LOADING') return 'LOADING';
  if (trip.status === 'AT_QUARRY') return 'ARRIVED';
  if (trip.status === 'DRIVER_EN_ROUTE') return 'EN_ROUTE';
  return 'READY';
}

var OrderSvc = {

  timeSlots: function () {
    return Settings.get('TIME_SLOTS', '08:00-12:00,13:00-17:00').split(',')
      .map(function (s) { return s.trim(); }).filter(String);
  },

  findByCode: function (code) {
    code = str_(code, 30).toUpperCase();
    if (!/^WP-\d{6}-[A-Z0-9]{4,8}$/.test(code)) fail_('NOT_FOUND', 'รหัสออเดอร์ไม่ถูกต้อง (รูปแบบ WP-xxxxxx-xxxxx)');
    var order = Db.findOne(SHEET.ORDERS, 'tracking_code', code);
    if (!order || isTrue_(order.is_deleted) || order.order_status === STATUS.DRAFT) {
      fail_('NOT_FOUND', 'ไม่พบคำสั่งซื้อรหัส ' + code);
    }
    return order;
  },

  /** ค่าขนส่งโดยประมาณ (อนาคต): ระยะเส้นตรง x ตัวคูณถนน x ค่าต่อกม. ไม่ต่ำกว่าค่าขั้นต่ำ */
  deliveryFee: function (quarry, latLng) {
    var base = Settings.num('DELIVERY_FEE_BASE', 0);
    var m = String(latLng || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!m || !quarry.lat || !quarry.lng) return base;
    var toRad = Math.PI / 180;
    var lat1 = num_(quarry.lat) * toRad, lat2 = num_(m[1]) * toRad;
    var dLat = lat2 - lat1, dLng = (num_(m[2]) - num_(quarry.lng)) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * Settings.num('DELIVERY_ROAD_FACTOR', 1.3);
    return Math.max(base, Math.ceil(km * Settings.num('DELIVERY_FEE_PER_KM', 0) / 10) * 10);
  },

  /* ------------------------------------------------------------------------
   * สร้างคำสั่งซื้อ (Guest หรือ Member) → ยิง ON_ORDER_SUBMIT
   * ---------------------------------------------------------------------- */
  create: function (p, session) {
    var member = (session && session.user_type === 'MEMBER') ? Db.findOne(SHEET.MEMBERS, 'member_id', session.user_id) : null;
    var name = str_(p.customer_name, 120) || (member ? member.full_name : '');
    var phone = normalizePhone_(p.phone || (member ? member.phone : ''));
    if (!name) fail_('BAD_INPUT', 'กรุณากรอกชื่อผู้สั่งซื้อ');
    if (!isValidPhone_(phone)) fail_('BAD_INPUT', 'เบอร์โทรศัพท์ไม่ถูกต้อง');

    // จำกัดความถี่: กันสแปมคำสั่งซื้อ
    var cache = CacheService.getScriptCache();
    var rateKey = 'ordrate:' + phone;
    var used = Number(cache.get(rateKey) || 0);
    if (used >= 8) fail_('RATE_LIMITED', 'สั่งซื้อถี่เกินไป กรุณาลองใหม่ภายหลังหรือติดต่อแอดมิน');

    var reqItems = Object.prototype.toString.call(p.items) === '[object Array]' ? p.items : [];
    if (!reqItems.length) fail_('BAD_INPUT', 'กรุณาเลือกสินค้าอย่างน้อย 1 รายการ');
    if (reqItems.length > 10) fail_('BAD_INPUT', 'สั่งได้สูงสุด 10 รายการต่อออเดอร์');

    var products = Db.indexBy(SHEET.PRODUCTS, 'product_id');
    var tier = member ? (Math.round(num_(member.price_tier)) || 1) : 1;
    var quarryId = null;
    var lines = [];
    var subtotal = 0;
    var seen = {};
    reqItems.forEach(function (ri) {
      var prod = products[String(ri.product_id)];
      if (!prod || isTrue_(prod.is_deleted) || !isTrue_(prod.is_active)) {
        fail_('BAD_INPUT', 'ไม่พบสินค้าบางรายการ หรือสินค้าปิดการขายแล้ว กรุณารีเฟรชหน้า');
      }
      if (seen[prod.product_id]) fail_('BAD_INPUT', 'มีสินค้า ' + prod.name + ' ซ้ำในรายการ');
      seen[prod.product_id] = true;
      var q = round2_(ri.quantity);
      var price = priceForTier_(prod, tier);
      if (price <= 0) fail_('BAD_INPUT', 'สินค้า ' + prod.name + ' ยังไม่ได้กำหนดราคา กรุณาติดต่อแอดมิน');
      if (q <= 0 || q > 100000) fail_('BAD_INPUT', 'ปริมาณของ ' + prod.name + ' ไม่ถูกต้อง');
      if (q < num_(prod.min_order)) fail_('BAD_INPUT', prod.name + ' สั่งขั้นต่ำ ' + qty_(prod.min_order) + ' ' + prod.unit);
      if (quarryId === null) quarryId = String(prod.quarry_id);
      else if (quarryId !== String(prod.quarry_id)) fail_('BAD_INPUT', 'สินค้าในออเดอร์เดียวกันต้องรับจากโรงโม่เดียวกัน กรุณาแยกออเดอร์');
      var lineTotal = round2_(q * price);
      subtotal += lineTotal;
      lines.push({
        product_id: prod.product_id, product_name: prod.name, size_spec: prod.size_spec, quantity: q,
        unit: prod.unit, unit_price: price, line_total: lineTotal,
        unit_cost: prod.cost_per_unit === '' ? '' : num_(prod.cost_per_unit)
      });
    });
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', quarryId);
    if (!quarry || !isTrue_(quarry.is_active)) fail_('BAD_INPUT', 'โรงโม่ของสินค้านี้ปิดให้บริการชั่วคราว');

    // รูปแบบการรับสินค้า
    var deliveryType = p.delivery_type === DELIVERY.STORE_DELIVERY ? DELIVERY.STORE_DELIVERY : DELIVERY.SELF_PICKUP;
    var deliveryFee = 0, deliveryAddress = '', latLng = '';
    if (deliveryType === DELIVERY.STORE_DELIVERY) {
      if (!Settings.flag('ENABLE_STORE_DELIVERY')) fail_('FEATURE_DISABLED', 'ยังไม่เปิดบริการจัดส่งโดยรถของร้าน');
      deliveryAddress = str_(p.delivery_address, 400);
      if (!deliveryAddress) fail_('BAD_INPUT', 'กรุณากรอกที่อยู่หน้างานสำหรับจัดส่ง');
      latLng = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(String(p.delivery_lat_lng || '')) ? String(p.delivery_lat_lng).replace(/\s/g, '') : '';
      deliveryFee = this.deliveryFee(quarry, latLng);
    }
    var truckPlate = str_(p.truck_plate, 30);
    var driverName = str_(p.driver_name, 80);
    var driverPhone = normalizePhone_(p.driver_phone);
    // แผนเที่ยวรถ (ออเดอร์เดียวหลายคัน/หลายเที่ยว) — ไม่ส่งมา หรือมีเที่ยวเดียว = เที่ยวเดียวทั้งออเดอร์เหมือนเดิม
    var tripPlan = [];
    if (deliveryType === DELIVERY.SELF_PICKUP && isArray_(p.trips) && p.trips.length) {
      tripPlan = Trips.normalizePlan(p.trips, lines.map(function (ln) {
        return { product_id: ln.product_id, product_name: ln.product_name, unit: ln.unit, quantity: ln.quantity };
      }), { truck_plate: truckPlate, driver_name: driverName, driver_phone: driverPhone }, true).trips;
      truckPlate = tripPlan[0].truck_plate;   // รถหลักของออเดอร์ = รถของเที่ยวแรก
      driverName = tripPlan[0].driver_name;
      driverPhone = tripPlan[0].driver_phone;
      if (tripPlan.length < 2) tripPlan = [];
    }
    if (deliveryType === DELIVERY.SELF_PICKUP && !truckPlate) fail_('BAD_INPUT', 'กรุณากรอกทะเบียนรถที่จะเข้ารับหิน');

    // วันเวลานัด
    var date = assertDate_(p.scheduled_date);
    var today = todayStr_();
    if (date < today) fail_('BAD_INPUT', 'วันที่นัดรับต้องไม่ใช่วันที่ผ่านมาแล้ว');
    if (date > addDaysStr_(today, Settings.num('ORDER_ADVANCE_DAYS_MAX', 14))) fail_('BAD_INPUT', 'สั่งล่วงหน้าได้ไม่เกิน ' + Settings.num('ORDER_ADVANCE_DAYS_MAX', 14) + ' วัน');
    var slot = str_(p.scheduled_time_slot, 20);
    if (this.timeSlots().indexOf(slot) < 0) fail_('BAD_INPUT', 'กรุณาเลือกช่วงเวลานัดรับ');

    // LINE สำหรับรับแจ้งเตือน
    var lineId = member && member.line_user_id ? String(member.line_user_id) : '';
    if (!lineId && p.line_id_token) {
      try { lineId = Auth.verifyLineIdToken(p.line_id_token).sub; } catch (e) { lineId = ''; }
    }

    /* ผู้ซื้อบนใบกำกับภาษี (มาตรา 86/4 และประกาศอธิบดีฯ ภาษีมูลค่าเพิ่ม ฉบับที่ 199)
     *   COMPANY = นิติบุคคล หรือผู้ประกอบการจดทะเบียน VAT → ต้องมีเลขประจำตัวผู้เสียภาษี 13 หลัก + สำนักงานใหญ่/สาขา
     *   PERSON  = บุคคลธรรมดาที่ไม่ได้จด VAT → ต้องมีชื่อและที่อยู่ ส่วนเลขประจำตัวประชาชนไม่บังคับ (ถ้ากรอกมาต้องถูกต้อง)
     * หน้าเว็บรุ่นเก่าไม่ส่งประเภทมา: มีเลขผู้เสียภาษี = COMPANY */
    var taxId = str_(p.tax_id, 20).replace(/\D/g, '');
    var buyerType = p.tax_buyer_type === 'PERSON' ? 'PERSON' : ((p.tax_buyer_type === 'COMPANY' || taxId) ? 'COMPANY' : '');
    var billingAddress = str_(p.billing_address, 400);
    if (buyerType === 'COMPANY' && taxId.length !== 13) fail_('BAD_INPUT', 'เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก');
    if (buyerType === 'PERSON' && taxId && !validThaiId_(taxId)) fail_('BAD_INPUT', 'เลขประจำตัวประชาชนไม่ถูกต้อง กรุณาตรวจสอบ หรือเว้นว่างไว้ได้');
    if (p.tax_buyer_type && buyerType && !billingAddress) fail_('BAD_INPUT', 'กรุณากรอกที่อยู่สำหรับออกใบกำกับภาษี');
    // ไม่ระบุผู้ซื้อ = ใบกำกับภาษีอย่างย่อ (ร้านปิดตัวเลือกนี้ได้ ถ้าไม่เข้าข่ายกิจการค้าปลีกตามมาตรา 86/6)
    if (!buyerType && !abbrTaxInvoiceAllowed_()) fail_('BAD_INPUT', 'ร้านออกเฉพาะใบกำกับภาษีเต็มรูป กรุณากรอกชื่อและที่อยู่ของผู้ซื้อ');
    /* เงื่อนไขการชำระเงิน (ดู MoneyService.gs) — ไม่ส่งมา = โอนก่อนเข้ารับหิน (หน้าเว็บรุ่นเก่า)
     *   ตัดจากเงินฝาก/เครดิต ใช้ได้เฉพาะสมาชิกที่ล็อกอินและแอดมินเปิดบัญชีให้ (กันคนอื่นใช้เบอร์โทรสั่งในนามบัญชีของลูกค้า) */
    var payTerms = PAY_TERMS[String(p.payment_terms || '')] || PAY_TERMS.BEFORE;
    if (payTerms === PAY_TERMS.ON_PICKUP && !Settings.flag('ALLOW_PAY_ON_PICKUP')) fail_('FEATURE_DISABLED', 'ร้านยังไม่เปิดให้จ่ายที่โรงโม่ กรุณาเลือกโอนก่อนเข้ารับหิน');
    if (payTerms === PAY_TERMS.DEPOSIT && !Money.depositEnabled()) fail_('FEATURE_DISABLED', 'ร้านยังไม่เปิดให้โอนมัดจำ กรุณาเลือกวิธีชำระเงินอื่น');
    if ((payTerms === PAY_TERMS.ON_PICKUP || payTerms === PAY_TERMS.DEPOSIT) && deliveryType === DELIVERY.STORE_DELIVERY) payTerms = PAY_TERMS.BEFORE;
    if (payTerms === PAY_TERMS.ACCOUNT && !Account.enabled(member)) fail_('BAD_INPUT', 'บัญชีนี้ยังไม่ได้เปิดใช้เงินฝาก/เครดิต กรุณาเลือกวิธีชำระเงินอื่น หรือติดต่อแอดมิน');
    var totals = calcTotals_(subtotal, deliveryFee, 0);
    var depositAmt = payTerms === PAY_TERMS.DEPOSIT ? Money.depositDefault(totals.total_amount) : '';
    if (payTerms === PAY_TERMS.DEPOSIT) ensureSchemaCols_(SHEET.ORDERS);   // ชีตรุ่นก่อนมีมัดจำ: เติมคอลัมน์ deposit_amount

    var order = withLock_(function () {
      var code;
      do { code = 'WP-' + fmtDate_(new Date(), 'yyMMdd') + '-' + randCode_(5); }
      while (Db.findOne(SHEET.ORDERS, 'tracking_code', code));
      var orderId = newId_('ORD');
      var rec = Db.insert(SHEET.ORDERS, {
        order_id: orderId, tracking_code: code, tracking_url: Urls.track(code),
        driver_pass_key: '', driver_pass_url: '', member_id: member ? member.member_id : '',
        customer_key: phone, is_repeat_customer: 'FALSE', previous_order_count: 0,
        notify_line_user_id: lineId, customer_name: name, company_name: str_(p.company_name, 160),
        tax_id: taxId, phone: phone, delivery_type: deliveryType, delivery_address: deliveryAddress,
        delivery_lat_lng: latLng, assigned_driver_id: '', quarry_id: quarryId, truck_plate: truckPlate,
        driver_name: driverName, driver_phone: driverPhone,
        scheduled_date: date, scheduled_time_slot: slot, subtotal: round2_(subtotal),
        delivery_fee: deliveryFee, discount: 0, total_amount: totals.total_amount,
        payment_status: 'UNPAID', order_status: STATUS.DRAFT, last_trigger_event: '', admin_notes: '',
        is_deleted: 'FALSE', created_at: nowStr_(), updated_at: nowStr_(),
        customer_note: str_(p.customer_note, 500), billing_address: billingAddress,
        vat_amount: totals.vat_amount, tax_branch: buyerType === 'COMPANY' ? (str_(p.tax_branch, 60) || 'สำนักงานใหญ่') : '',
        price_tier: tier, tax_buyer_type: buyerType,
        trips_json: tripPlan.length ? Trips.toPlanJson(tripPlan) : '', trip_count: tripPlan.length || 1,
        payment_terms: payTerms, paid_amount: 0, charged_amount: 0, deposit_amount: depositAmt
      });
      lines.forEach(function (ln) {
        ln.item_id = newId_('ITM');
        ln.order_id = orderId;
        Db.insert(SHEET.ITEMS, ln);
      });
      return rec;
    });
    cache.put(rateKey, String(used + 1), 3600);

    var result = TriggerEngine.fire('ON_ORDER_SUBMIT', order.order_id, {
      actor: { role: member ? 'MEMBER' : 'GUEST', id: member ? member.member_id : phone }
    });
    return {
      tracking_code: order.tracking_code,
      tracking_url: Urls.track(order.tracking_code),
      order_status: result.to,
      total_amount: totals.total_amount,
      trip_count: tripPlan.length || 1,
      payment_terms: payTerms,
      deposit_amount: depositAmt === '' ? 0 : depositAmt,
      line_notified: !!lineId
    };
  },

  /* ------------------------------------------------------------------------
   * ไทม์ไลน์ (Stepper) — คำนวณจาก Order_Status_History
   * ---------------------------------------------------------------------- */
  steps: function (order, hist) {
    var delivery = order.delivery_type === DELIVERY.STORE_DELIVERY;
    var dep = Money.terms(order) === PAY_TERMS.DEPOSIT;   // มัดจำ: มีขั้นโอนมัดจำก่อนปล่อยคิว
    var later = !dep && Money.payLater(order);   // จ่ายที่โรงโม่ / ตัดเงินฝาก: ยืนยันแล้วปล่อยคิวเลย ไม่มีขั้นแนบสลิป
    var flow = dep ? [
      ['SUBMITTED', 'ส่งคำสั่งซื้อ'],
      ['CONFIRMED', 'ยืนยันออเดอร์'],
      ['SLIP_UPLOADED', 'โอนมัดจำ'],
      ['PICKUP_ISSUED', 'ออกใบสั่งของ พร้อมรับหิน'],
      ['AT_QUARRY_LOADING', 'รถเข้าโรงโม่ / ตักหิน']
    ] : later ? [
      ['SUBMITTED', 'ส่งคำสั่งซื้อ'],
      ['CONFIRMED', 'ยืนยันออเดอร์'],
      ['PICKUP_ISSUED', 'ออกใบสั่งของ พร้อมรับหิน'],
      ['AT_QUARRY_LOADING', 'รถเข้าโรงโม่ / ตักหิน']
    ] : [
      ['SUBMITTED', 'ส่งคำสั่งซื้อ'],
      ['CONFIRMED', 'ยืนยันออเดอร์'],
      ['SLIP_UPLOADED', 'แนบสลิปชำระเงิน'],
      ['PICKUP_ISSUED', 'ออกใบเสร็จ & ใบสั่งของ'],
      ['AT_QUARRY_LOADING', 'รถเข้าโรงโม่ / ตักหิน']
    ];
    if (delivery) flow.push(['OUT_FOR_DELIVERY', 'กำลังจัดส่งถึงหน้างาน']);
    flow.push(['COMPLETED', delivery ? 'ส่งมอบเรียบร้อย' : 'รับหินเสร็จสิ้น']);

    var at = {};
    hist.forEach(function (h) {
      if (h.to_status && h.from_status !== h.to_status) at[h.to_status] = h.timestamp;
    });
    var status = order.order_status;
    var reached = -1;
    var keys = flow.map(function (f) { return f[0]; });
    if (status === STATUS.CANCELLED) {
      keys.forEach(function (k, i) { if (at[k]) reached = Math.max(reached, i); });
      if (!at.SLIP_UPLOADED && reached > 1) reached = Math.max(reached, 1);
    } else if (status === STATUS.PAID_RECEIPT || (later && status === STATUS.SLIP_UPLOADED)) {
      reached = later ? keys.indexOf('CONFIRMED') : keys.indexOf('SLIP_UPLOADED');
    } else {
      reached = keys.indexOf(status);
    }
    return flow.map(function (f, i) {
      var state = 'todo';
      if (i <= reached) state = 'done';
      else if (i === reached + 1 && status !== STATUS.CANCELLED) state = 'current';
      return { key: f[0], label: f[1], at: (i <= reached && at[f[0]]) ? at[f[0]] : '', state: state };
    });
  },

  quarryPublic: function (q) {
    if (!q) return null;
    return {
      quarry_id: q.quarry_id, name: q.name, address: q.address, lat: q.lat, lng: q.lng,
      google_maps_url: q.google_maps_url || (q.lat && q.lng ? 'https://www.google.com/maps/search/?api=1&query=' + q.lat + ',' + q.lng : ''),
      contact_phone: q.contact_phone, operating_hours: q.operating_hours, truck_rules: q.truck_rules
    };
  },

  bankInfo: function () {
    return {
      bank_name: Settings.get('BANK_NAME', ''), account_name: Settings.get('BANK_ACCOUNT_NAME', ''),
      account_no: Settings.get('BANK_ACCOUNT_NO', ''), promptpay_id: Settings.get('PROMPTPAY_ID', '')
    };
  },

  docList: function (docs, types) {
    return types.filter(function (t) { return docs[t]; }).map(function (t) {
      return {
        doc_type: t, label: DOC_LABEL[t], doc_number: docs[t].doc_number,
        url: docs[t].drive_pdf_url, issued_at: docs[t].issued_at
      };
    });
  },

  /**
   * รายการเอกสารจากเอกสารที่ยังใช้งานทั้งหมดของออเดอร์ — ใบส่งสินค้าออกรายเที่ยวจึงมีได้หลายใบ
   * tripNoByRef: { pickup_id: เลขเที่ยว } (ส่งมาเฉพาะออเดอร์หลายเที่ยว เพื่อเติมคำว่า "เที่ยว N" ที่ชื่อเอกสาร)
   */
  docListOf: function (list, types, tripNoByRef) {
    var out = [];
    types.forEach(function (t) {
      var same = list.filter(function (d) { return d.doc_type === t; }).map(function (d) {
        var no = (tripNoByRef && d.ref_id) ? (tripNoByRef[String(d.ref_id)] || 0) : 0;
        return {
          doc_type: t, label: DOC_LABEL[t] + (no ? ' เที่ยว ' + no : ''), doc_number: d.doc_number,
          url: d.drive_pdf_url, issued_at: d.issued_at, trip_no: no || ''
        };
      });
      if (t !== 'DELIVERY_NOTE' && same.length > 1) same = [same[same.length - 1]];
      same.sort(function (a, b) { return num_(a.trip_no) - num_(b.trip_no); });
      out = out.concat(same);
    });
    return out;
  },

  /** ข้อมูลเที่ยวรถ 1 เที่ยวสำหรับลูกค้า (แผน + สถานะ + น้ำหนักจริง + ใบส่งสินค้า) */
  tripPublic: function (t, orderItems, noteByRef, driverUrl) {
    var r = t.row || {};
    var note = noteByRef ? noteByRef[String(t.pickup_id)] : null;
    return {
      trip_no: t.trip_no, truck_plate: t.truck_plate, driver_name: t.driver_name, driver_phone: t.driver_phone,
      product_name: t.product_name, planned_qty: t.planned_qty, unit: t.unit,
      items_text: Trips.itemsText(t, orderItems),
      status: t.status, status_label: TRIP_STATUS_LABEL[t.status] || t.status,
      done: TRIP_DONE.indexOf(t.status) >= 0,
      en_route_at: r.en_route_at || '', arrived_at: r.arrived_at || '', released_at: r.released_at || r.completed_at || '',
      weight_in: hasValue_(r.weight_in) ? r.weight_in : '', weight_out: hasValue_(r.weight_out) ? r.weight_out : '',
      weighbridge_weight: hasValue_(r.weighbridge_weight) ? r.weighbridge_weight : '',
      weighbridge_url: r.weighbridge_url || '',
      weighbridge_image: r.weighbridge_drive_id ? Urls.driveImage(r.weighbridge_drive_id) : '',
      loading_photo_url: r.loading_photo_url || '',
      // เงินของเที่ยวนี้ (ลูกค้า/แอดมินเห็น): ค่าหินตามน้ำหนักจริง + สถานะ PAID / DUE = รอเก็บเงิน / ACCOUNT = ตัดเงินฝาก
      charge_amount: hasValue_(r.charge_amount) ? num_(r.charge_amount) : '',
      pay_status: r.pay_status || '', pay_due: num_(r.pay_due),
      collected_amount: hasValue_(r.collected_amount) ? num_(r.collected_amount) : '',
      collected_method: r.collected_method || '',
      delivery_note: note ? { doc_number: note.doc_number, url: note.drive_pdf_url } : null,
      pickup_url: (driverUrl && t.row) ? driverUrl + '&trip=' + t.trip_no : ''
    };
  },

  /* ------------------------------------------------------------------------
   * มุมมองลูกค้า (หน้า track.html)
   * ---------------------------------------------------------------------- */
  viewCustomer: function (order) {
    var self = this;
    var hist = Db.where(SHEET.HISTORY, function (h) { return String(h.order_id) === String(order.order_id); });
    var docs = Docs.activeList(order.order_id);
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id);
    var trips = Trips.list(order);
    var pickup = trips[0].row;
    var orderItems = orderItems_(order.order_id);
    var noteBy = {}, tripNoBy = {};
    docs.forEach(function (d) { if (d.doc_type === 'DELIVERY_NOTE' && d.ref_id) noteBy[String(d.ref_id)] = d; });
    trips.forEach(function (t) { if (t.pickup_id) tripNoBy[String(t.pickup_id)] = t.trip_no; });
    var lastPay = latestPayment_(order.order_id);
    var status = order.order_status;
    var totals = calcTotals_(order.subtotal, order.delivery_fee, order.discount);
    // เงิน: แนบสลิปได้ทุกเมื่อที่ยังมียอดต้องชำระ (ก่อนรับหิน, ระหว่างทยอยรับ, หรือจ่ายส่วนต่างหลังรับครบ) ยกเว้นลูกค้าเงินฝาก/เครดิต
    var ms = Money.state(order);
    var canUpload = ms.terms !== PAY_TERMS.ACCOUNT &&
      (status === STATUS.CONFIRMED || status === STATUS.SLIP_UPLOADED || (isReleased_(status) && ms.outstanding > 0));
    var driverReady = !!order.driver_pass_key &&
      [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY, STATUS.COMPLETED].indexOf(status) >= 0 &&
      order.delivery_type === DELIVERY.SELF_PICKUP;
    var cancelNote = '';
    if (status === STATUS.CANCELLED) {
      hist.forEach(function (h) { if (h.to_status === STATUS.CANCELLED) cancelNote = h.note || ''; });
    }
    return {
      tracking_code: order.tracking_code,
      tracking_url: Urls.track(order.tracking_code),
      order_status: status,
      status_label: orderStatusLabel_(order, trips),
      payment_status: order.payment_status,
      delivery_type: order.delivery_type,
      delivery_address: order.delivery_address,
      customer_name: order.customer_name,
      company_name: order.company_name,
      phone_masked: maskPhone_(order.phone),
      scheduled_date: order.scheduled_date,
      scheduled_time_slot: order.scheduled_time_slot,
      truck_plate: order.truck_plate,
      driver_name: order.driver_name,
      driver_phone: order.driver_phone,
      customer_note: order.customer_note,
      items: orderItems.map(function (it) {
        return {
          product_name: it.product_name, size_spec: it.size_spec, quantity: num_(it.quantity), unit: it.unit,
          unit_price: num_(it.unit_price), line_total: num_(it.line_total)
        };
      }),
      subtotal: num_(order.subtotal),
      delivery_fee: num_(order.delivery_fee),
      discount: num_(order.discount),
      net_amount: totals.net_amount,
      vat_amount: order.vat_amount !== '' ? num_(order.vat_amount) : totals.vat_amount,
      vat_rate: totals.vat_rate,
      vat_mode: totals.vat_mode,
      total_amount: num_(order.total_amount),
      amount_locked: status !== STATUS.SUBMITTED,
      quarry: this.quarryPublic(quarry),
      steps: this.steps(order, hist),
      cancelled: status === STATUS.CANCELLED,
      cancel_note: cancelNote,
      payment: {
        can_upload_slip: canUpload,
        bank: canUpload ? this.bankInfo() : null,
        last_slip_status: lastPay ? lastPay.verify_status : '',
        reject_reason: lastPay && lastPay.verify_status === 'REJECTED' ? lastPay.reject_reason : ''
      },
      // เงื่อนไขการชำระ + ยอดตามน้ำหนักจริง + รับแล้ว/ค้างชำระ
      money: Money.view(order, ms),
      documents: this.docListOf(docs, ['INVOICE', 'RECEIPT', 'PICKUP_ORDER', 'DELIVERY_NOTE'], trips.length > 1 ? tripNoBy : null),
      driver_link: driverReady ? {
        url: Urls.pickup(order.tracking_code, order.driver_pass_key),
        share_text: Notify.driverShareText(order)
      } : null,
      pickup: pickup ? {
        pickup_status: pickup.pickup_status, arrived_at: pickup.arrived_at, completed_at: pickup.completed_at,
        released_at: pickup.released_at,
        weight_in: pickup.weight_in, weight_out: pickup.weight_out, weighbridge_weight: pickup.weighbridge_weight,
        weighbridge_url: pickup.weighbridge_url,
        weighbridge_image: pickup.weighbridge_drive_id ? Urls.driveImage(pickup.weighbridge_drive_id) : '',
        loading_photo_url: pickup.loading_photo_url,
        pod_url: pickup.pod_url, pod_image: pickup.pod_drive_id ? Urls.driveImage(pickup.pod_drive_id) : '',
        receiver_name: pickup.receiver_name
      } : null,
      // เที่ยวรถ: ออเดอร์เดียวหลายคัน/หลายเที่ยว (เที่ยวเดียว = 1 รายการ)
      trip_count: trips.length,
      trips_done: trips.filter(function (t) { return TRIP_DONE.indexOf(t.status) >= 0; }).length,
      net_total: Trips.netTotal(order.order_id),
      trips: trips.map(function (t) {
        return self.tripPublic(t, orderItems, noteBy, driverReady ? Urls.pickup(order.tracking_code, order.driver_pass_key) : '');
      }),
      line_linked: !!order.notify_line_user_id,
      created_at: order.created_at,
      updated_at: order.updated_at
    };
  },

  /** รายการออเดอร์ของสมาชิก (ประวัติ + คลังเอกสาร) */
  /** ประวัติของสมาชิก: เฉพาะออเดอร์ที่สั่งตอนล็อกอิน สั่งด้วยเบอร์ที่ใช้สมัคร หรือผูก LINE เดียวกัน (ไม่รวมที่ CRM จับคู่ด้วยทะเบียนรถ/เลขภาษี) */
  listForMember: function (memberId) {
    var m = Db.findOne(SHEET.MEMBERS, 'member_id', memberId) || {};
    var mine = {};
    Db.where(SHEET.HISTORY, function (h) { return h.trigger_event === 'ON_ORDER_SUBMIT' && String(h.changed_by_id) === String(memberId); })
      .forEach(function (h) { mine[h.order_id] = true; });
    return this.historyCards(Db.where(SHEET.ORDERS, function (o) {
      return String(o.member_id) === String(memberId) && !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT &&
        (mine[o.order_id] || normalizePhone_(o.phone) === String(m.customer_key) || (m.line_user_id && String(o.notify_line_user_id) === String(m.line_user_id)));
    }), 200);
  },

  /**
   * ประวัติตามเครื่อง (ลูกค้าที่ไม่ได้เป็นสมาชิก): หน้าเว็บส่งรหัสออเดอร์ที่จำไว้ในเครื่องมา → คืนการ์ดประวัติของรหัสที่มีจริง
   * รหัสออเดอร์คือกุญแจของแต่ละออเดอร์อยู่แล้ว (เหมือนหน้า Tracking) จึงไม่เปิดเผยข้อมูลเกินกว่าที่ผู้ถือรหัสดูได้เอง
   * กันการไล่เดารหัสเป็นชุด: นับรหัสที่ไม่มีจริงรวมทั้งระบบ ถ้าเกินเกณฑ์ใน 10 นาทีจะพักบริการนี้ชั่วคราว
   */
  listForCodes: function (codes) {
    var cache = CacheService.getScriptCache();
    if (Number(cache.get('devhist-miss') || 0) >= APP.DEVICE_HISTORY_MISS_LIMIT) {
      fail_('RATE_LIMITED', 'มีการเรียกดูประวัติผิดปกติ กรุณาลองใหม่ในอีก 10 นาที');
    }
    var want = {}, n = 0;
    (Object.prototype.toString.call(codes) === '[object Array]' ? codes : []).slice(0, APP.DEVICE_HISTORY_MAX).forEach(function (c) {
      c = str_(c, 30).toUpperCase();
      if (/^WP-\d{6}-[A-Z0-9]{4,8}$/.test(c) && !want[c]) { want[c] = 1; n++; }
    });
    if (!n) return [];
    var rows = this.historyCards(Db.where(SHEET.ORDERS, function (o) {
      return want[String(o.tracking_code).toUpperCase()] === 1 && !isTrue_(o.is_deleted) && o.order_status !== STATUS.DRAFT;
    }), APP.DEVICE_HISTORY_MAX);
    var miss = n - rows.length;
    if (miss > 0) cache.put('devhist-miss', String(Number(cache.get('devhist-miss') || 0) + miss), 600);
    return rows;
  },

  /** แปลงออเดอร์ชุดหนึ่งเป็นการ์ดประวัติ (มุมมองลูกค้า) เรียงใหม่สุดก่อน — ใช้กับสมาชิก, ประวัติตามเครื่อง และการดึงข้อมูลเดิมด้วยเบอร์โทร */
  historyCards: function (orders, limit) {
    var self = this;
    var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
    var docsBy = {};
    Db.all(SHEET.DOCUMENTS).forEach(function (d) {
      if (isTrue_(d.is_void)) return;
      (docsBy[d.order_id] = docsBy[d.order_id] || []).push(d);
    });
    var pickupsBy = Db.groupBy(SHEET.PICKUPS, 'order_id');
    return orders.slice().sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); })
      .slice(0, limit || 200).map(function (o) {
        var active = (pickupsBy[o.order_id] || []).filter(function (r) { return r.pickup_status !== 'CANCELLED'; });
        var tripCount = active.length || Math.round(num_(o.trip_count)) || 1;
        var tripNoBy = {};
        active.forEach(function (r) { tripNoBy[String(r.pickup_id)] = tripNo_(r); });
        var driverReady = !!o.driver_pass_key && o.delivery_type === DELIVERY.SELF_PICKUP &&
          [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING].indexOf(o.order_status) >= 0;
        return {
          tracking_code: o.tracking_code, created_at: o.created_at, order_status: o.order_status,
          status_label: STATUS_LABEL[o.order_status] || o.order_status, total_amount: num_(o.total_amount),
          scheduled_date: o.scheduled_date, scheduled_time_slot: o.scheduled_time_slot, truck_plate: o.truck_plate,
          trip_count: tripCount,
          trips_done: active.filter(function (r) { return TRIP_DONE.indexOf(r.pickup_status) >= 0; }).length,
          payment_terms: Money.terms(o), payment_status: o.payment_status,
          paid_amount: num_(o.paid_amount), charged_amount: num_(o.charged_amount),
          items_text: itemsTextOf_(itemsBy[o.order_id] || []),
          items: (itemsBy[o.order_id] || []).map(function (it) { return { product_id: it.product_id, quantity: num_(it.quantity) }; }),
          documents: self.docListOf(docsBy[o.order_id] || [], ['INVOICE', 'RECEIPT', 'PICKUP_ORDER', 'DELIVERY_NOTE'], tripCount > 1 ? tripNoBy : null),
          driver_link: driverReady ? { url: Urls.pickup(o.tracking_code, o.driver_pass_key), share_text: Notify.driverShareText(o) } : null
        };
      });
  },

  /* ------------------------------------------------------------------------
   * มุมมองคนขับรถฝั่งลูกค้า (pickup.html) — ไม่มีข้อมูลราคา/การเงิน
   * ---------------------------------------------------------------------- */
  /** เที่ยวรถที่บัตรคิวแสดง: ระบุเลขเที่ยวมา หรือเที่ยวถัดไปที่ยังรับไม่เสร็จ */
  cardTrip: function (order, tripNo) {
    var trips = Trips.list(order);
    var no = Math.round(num_(tripNo));
    var hit = no ? trips.filter(function (t) { return t.trip_no === no; })[0] : null;
    if (!hit) hit = trips.filter(function (t) { return TRIP_DONE.indexOf(t.status) < 0; })[0] || trips[trips.length - 1];
    return { trip: hit, trips: trips };
  },

  viewPickupCard: function (order, tripNo) {
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id);
    var sel = this.cardTrip(order, tripNo);
    var trip = sel.trip, trips = sel.trips;
    var multi = trips.length > 1;
    var pickup = trip.row || {};
    var doc = Docs.activeDoc(order.order_id, 'PICKUP_ORDER');
    var ps = pickup.pickup_status || 'SCHEDULED';
    var items = orderItems_(order.order_id);
    // ออเดอร์หลายเที่ยว: เที่ยวที่ยังไม่เข้าโรงโม่กดได้แม้ออเดอร์อยู่สถานะ "รถเข้าโรงโม่" แล้ว (จากรถคันก่อนหน้า)
    var live = order.order_status === STATUS.PICKUP_ISSUED || (multi && order.order_status === STATUS.AT_QUARRY_LOADING);
    var cardStatus = Trips.asOrderStatus(order, trip, multi);
    // เงิน: คนขับต้องรู้ว่าเที่ยวนี้ต้องจ่ายที่โรงโม่หรือไม่ (เห็นตัวเลขเฉพาะเที่ยวที่ต้องจ่าย — ออเดอร์ที่ชำระแล้วไม่มีข้อมูลราคา)
    var pays = Money.tripPays(order, trips, null, true);
    return {
      tracking_code: order.tracking_code,
      qr_text: multi ? order.tracking_code + '/' + trip.trip_no : order.tracking_code,
      order_status: cardStatus,
      status_label: STATUS_LABEL[cardStatus] || cardStatus,
      pickup_status: ps,
      customer_name: order.company_name || order.customer_name,
      truck_plate: trip.truck_plate || order.truck_plate,
      driver_name: multi ? trip.driver_name : (trip.driver_name || order.driver_name),
      scheduled_date: order.scheduled_date,
      scheduled_time_slot: order.scheduled_time_slot,
      items: Trips.itemsOf(trip, items),
      quarry: this.quarryPublic(quarry),
      pickup_order: doc ? { doc_number: doc.doc_number, url: doc.drive_pdf_url } : null,
      can_en_route: live && ps === 'SCHEDULED',
      can_arrive: live && (ps === 'SCHEDULED' || ps === 'DRIVER_EN_ROUTE'),
      en_route_at: pickup.en_route_at || '',
      arrived_at: pickup.arrived_at || '',
      completed_at: pickup.released_at || pickup.completed_at || '',
      weighbridge_weight: pickup.weighbridge_weight === undefined ? '' : pickup.weighbridge_weight,
      pay: pays[trip.trip_no] || null,
      // แชร์ตำแหน่ง: ขอได้เฉพาะเที่ยวที่ยังไม่เข้าโรงโม่ | sharing = เซิร์ฟเวอร์มีตำแหน่งของเที่ยวนี้อยู่
      location: {
        enabled: driverLocationEnabled_() && live && !!trip.row && (ps === 'SCHEDULED' || ps === 'DRIVER_EN_ROUTE'),
        sharing: !!pickup.loc_at, at: pickup.loc_at || ''
      },
      // เที่ยวรถ (ลิงก์เดียวใช้ได้ทุกเที่ยวของออเดอร์ — คนขับเลือกเที่ยว/คันของตัวเอง)
      trip_no: trip.trip_no,
      trip_count: trips.length,
      trips: multi ? trips.map(function (t) {
        return {
          trip_no: t.trip_no, truck_plate: t.truck_plate, driver_name: t.driver_name, items_text: Trips.itemsText(t, items),
          pickup_status: t.status, done: TRIP_DONE.indexOf(t.status) >= 0
        };
      }) : []
    };
  },

  /* ------------------------------------------------------------------------
   * มุมมองฝ่ายโรงโม่ (quarry.html) — เฉพาะคิวของโรงโม่ตัวเอง ไม่มีราคา/การเงิน
   * 1 คิว = รถ 1 เที่ยว (ออเดอร์หลายเที่ยวจึงมีหลายคิว) — order_status ในคิวคือสถานะของ "เที่ยวนั้น"
   * ---------------------------------------------------------------------- */
  viewQueue: function (order, trip, items, doc, tripCount, pay) {
    trip = trip || Trips.list(order)[0];
    var pickup = trip.row || {};
    var count = tripCount || 1;
    var multi = count > 1;
    var tripItems = Trips.itemsOf(trip, items || []);
    return {
      order_id: order.order_id,
      pickup_id: trip.pickup_id || '',
      trip_no: trip.trip_no,
      trip_count: count,
      tracking_code: order.tracking_code,
      customer_name: order.company_name || order.customer_name,
      truck_plate: trip.truck_plate || order.truck_plate,
      driver_name: multi ? trip.driver_name : (trip.driver_name || order.driver_name),
      driver_phone: multi ? trip.driver_phone : (trip.driver_phone || order.driver_phone),
      scheduled_date: order.scheduled_date,
      scheduled_time_slot: order.scheduled_time_slot,
      delivery_type: order.delivery_type,
      order_status: Trips.asOrderStatus(order, trip, multi),
      pickup_status: pickup.pickup_status || 'SCHEDULED',
      items: tripItems,
      items_text: tripItems.map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', '),
      en_route_at: pickup.en_route_at || '',
      arrived_at: pickup.arrived_at || '',
      released_at: pickup.released_at || pickup.completed_at || '',
      weight_in: pickup.weight_in === undefined ? '' : pickup.weight_in,
      weight_out: pickup.weight_out === undefined ? '' : pickup.weight_out,
      weighbridge_weight: pickup.weighbridge_weight === undefined ? '' : pickup.weighbridge_weight,
      weighbridge_url: pickup.weighbridge_url || '',
      quarry_notes: pickup.quarry_notes || '',
      // เงินของเที่ยวนี้: ชำระแล้ว / ต้องเก็บจากคนขับ (มียอดเฉพาะเมื่อร้านให้โรงโม่เก็บเงิน) / ลูกค้าเงินฝาก ไม่ต้องเก็บ
      pay: pay || null,
      loc: tripLocation_(pickup, Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id)),   // ตำแหน่งรถที่กำลังมา (ถ้าคนขับแชร์)
      dispatch: doc ? { doc_number: doc.doc_number, url: doc.drive_pdf_url } : null
    };
  },

  quarryQueue: function (quarryId) {
    var self = this;
    var today = todayStr_();
    var weekAgo = addDaysStr_(today, -7);
    var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
    var dispatchBy = {};
    Db.all(SHEET.DOCUMENTS).forEach(function (d) {
      if (d.doc_type === 'QUARRY_DISPATCH' && !isTrue_(d.is_void)) dispatchBy[d.order_id] = d;
    });
    var out = { today: [], upcoming: [], done: [] };
    var collects = Money.quarryCollects();
    Db.where(SHEET.ORDERS, function (o) {
      return String(o.quarry_id) === String(quarryId) && !isTrue_(o.is_deleted) &&
        [STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY, STATUS.COMPLETED].indexOf(o.order_status) >= 0;
    }).forEach(function (o) {
      var trips = Trips.list(o);
      var pays = Money.tripPays(o, trips, null, collects);
      trips.forEach(function (t) {
        var v = self.viewQueue(o, t, itemsBy[o.order_id], dispatchBy[o.order_id], trips.length, pays[t.trip_no]);
        // ชั่งออกแล้วแต่ยังไม่ได้เก็บเงิน → ค้างอยู่ในคิววันนี้จนกว่าจะกด "รับเงินแล้ว"
        v.needs_collect = collects && !!v.pay && v.pay.mode === 'COLLECT' && v.pay.weighed === true;
        if (v.needs_collect) {
          out.today.push(v);
        } else if (v.order_status === STATUS.AT_QUARRY_LOADING) {
          out.today.push(v);
        } else if (v.order_status === STATUS.PICKUP_ISSUED) {
          v.is_late = String(o.scheduled_date) < today;
          (String(o.scheduled_date) <= today ? out.today : out.upcoming).push(v);
        } else if (String(v.released_at).substring(0, 10) >= weekAgo) {
          out.done.push(v);
        }
      });
    });
    function bySchedule(a, b) {
      return (String(a.scheduled_date) + String(a.scheduled_time_slot)).localeCompare(String(b.scheduled_date) + String(b.scheduled_time_slot)) ||
        String(a.tracking_code).localeCompare(String(b.tracking_code)) || (num_(a.trip_no) - num_(b.trip_no));
    }
    function rank(v) { return v.needs_collect ? 0 : (v.order_status === STATUS.AT_QUARRY_LOADING ? 1 : 2); }
    out.today.sort(function (a, b) { return rank(a) - rank(b) || bySchedule(a, b); });
    out.upcoming.sort(bySchedule);
    out.done.sort(function (a, b) { return String(b.released_at).localeCompare(String(a.released_at)); });
    out.summary = {
      date: today,
      waiting: out.today.filter(function (v) { return v.order_status === STATUS.PICKUP_ISSUED; }).length,
      loading: out.today.filter(function (v) { return v.order_status === STATUS.AT_QUARRY_LOADING; }).length,
      collect: out.today.filter(function (v) { return v.needs_collect; }).length,
      quarry_collects: collects,
      done_today: out.done.filter(function (v) { return String(v.released_at).substring(0, 10) === today; }).length,
      upcoming: out.upcoming.length
    };
    return out;
  },

  /* ------------------------------------------------------------------------
   * มุมมองคนขับรถของร้าน (อนาคต) — เฉพาะงานที่ได้รับมอบหมาย ไม่มีราคา
   * ---------------------------------------------------------------------- */
  viewDriverJob: function (order, pickup, items) {
    pickup = pickup || {};
    var quarry = Db.findOne(SHEET.QUARRIES, 'quarry_id', order.quarry_id);
    var doc = Docs.activeDoc(order.order_id, 'PICKUP_ORDER');
    return {
      order_id: order.order_id, tracking_code: order.tracking_code, order_status: order.order_status,
      status_label: STATUS_LABEL[order.order_status] || order.order_status,
      receiver_name: order.customer_name, receiver_phone: order.phone, company_name: order.company_name,
      delivery_address: order.delivery_address, delivery_lat_lng: order.delivery_lat_lng,
      scheduled_date: order.scheduled_date, scheduled_time_slot: order.scheduled_time_slot,
      items_text: itemsTextOf_(items || []), quarry: this.quarryPublic(quarry),
      pickup_order: doc ? { doc_number: doc.doc_number, url: doc.drive_pdf_url } : null,
      weighbridge_weight: pickup.weighbridge_weight === undefined ? '' : pickup.weighbridge_weight,
      pod_url: pickup.pod_url || '', completed_at: pickup.completed_at || ''
    };
  },

  /* ------------------------------------------------------------------------
   * มุมมองแอดมิน (เห็นทั้งหมด)
   * ---------------------------------------------------------------------- */
  viewAdminLight: function (o, maps) {
    var items = maps.itemsBy[o.order_id] || [];
    var member = o.member_id ? maps.memberBy[o.member_id] : null;
    var quarry = maps.quarryBy[o.quarry_id];
    return {
      order_id: o.order_id, tracking_code: o.tracking_code, created_at: o.created_at, updated_at: o.updated_at,
      order_status: o.order_status, status_label: STATUS_LABEL[o.order_status] || o.order_status,
      payment_status: o.payment_status, last_trigger_event: o.last_trigger_event,
      customer_name: o.customer_name, company_name: o.company_name, phone: o.phone, tax_id: o.tax_id,
      member_id: o.member_id, badge: Crm.badge(member, o),
      is_registered_member: member ? isTrue_(member.is_registered_member) : false,
      line_linked: !!o.notify_line_user_id,
      delivery_type: o.delivery_type, delivery_address: o.delivery_address, assigned_driver_id: o.assigned_driver_id,
      quarry_id: o.quarry_id, quarry_name: quarry ? quarry.name : '',
      truck_plate: o.truck_plate, driver_name: o.driver_name, driver_phone: o.driver_phone,
      trip_count: Math.round(num_(o.trip_count)) || 1,
      payment_terms: Money.terms(o), paid_amount: num_(o.paid_amount), charged_amount: num_(o.charged_amount),
      // รับหินไปแล้วแต่เงินยังเข้าไม่ครบ (โดยประมาณจากยอดที่บันทึกไว้) — ใช้ติดป้าย "ค้างชำระ" ในคิวออเดอร์
      unpaid_due: (Money.terms(o) !== PAY_TERMS.ACCOUNT && isReleased_(o.order_status) && num_(o.charged_amount) - num_(o.paid_amount) > 1)
        ? round2_(num_(o.charged_amount) - num_(o.paid_amount)) : 0,
      scheduled_date: o.scheduled_date, scheduled_time_slot: o.scheduled_time_slot,
      subtotal: num_(o.subtotal), delivery_fee: num_(o.delivery_fee), discount: num_(o.discount),
      vat_amount: num_(o.vat_amount), total_amount: num_(o.total_amount),
      items_text: itemsTextOf_(items),
      has_pending_slip: !!maps.pendingPay[o.order_id],
      admin_notes: o.admin_notes, customer_note: o.customer_note
    };
  },

  adminMaps: function () {
    var pending = {};
    Db.all(SHEET.PAYMENTS).forEach(function (p) { if (p.verify_status === 'PENDING') pending[p.order_id] = true; });
    return {
      itemsBy: Db.groupBy(SHEET.ITEMS, 'order_id'),
      memberBy: Db.indexBy(SHEET.MEMBERS, 'member_id'),
      quarryBy: Db.indexBy(SHEET.QUARRIES, 'quarry_id'),
      pendingPay: pending
    };
  },

  /** คิวออเดอร์ของแอดมิน: ออเดอร์ที่ยังไม่จบทั้งหมด + ที่จบแล้วภายใน N วัน */
  adminList: function (f) {
    f = f || {};
    var self = this;
    var days = Math.min(Math.max(num_(f.days) || 30, 1), 730);
    var since = addDaysStr_(todayStr_(), -days);
    var q = str_(f.q, 80).toLowerCase();
    var qPlate = normalizePlate_(q);
    var maps = this.adminMaps();
    var rows = Db.where(SHEET.ORDERS, function (o) {
      if (isTrue_(o.is_deleted) || o.order_status === STATUS.DRAFT) return false;
      var closed = o.order_status === STATUS.COMPLETED || o.order_status === STATUS.CANCELLED;
      if (closed && !q && String(o.updated_at).substring(0, 10) < since) return false;
      if (f.status && o.order_status !== f.status) return false;
      if (q) {
        var hay = [o.tracking_code, o.customer_name, o.company_name, o.phone, o.tax_id, o.order_id].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0 && !(qPlate && normalizePlate_(o.truck_plate).indexOf(qPlate) >= 0)) return false;
      }
      return true;
    });
    rows.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    var counts = {};
    rows.forEach(function (o) { counts[o.order_status] = (counts[o.order_status] || 0) + 1; });
    return {
      orders: rows.slice(0, 500).map(function (o) { return self.viewAdminLight(o, maps); }),
      counts: counts,
      total: rows.length
    };
  },

  /**
   * กระดานภาพรวมของแอดมิน (admin.html → ภาพรวม): 1 แถว = รถ 1 เที่ยว
   *   f.from, f.to : 'yyyy-MM-dd' (ช่วงไม่เกิน 62 วัน) — คืนเที่ยวที่ "วันรับหิน" หรือ "วันที่สั่ง" อยู่ในช่วง
   *   pickup_date  : วันที่รถออก/เข้าโรงโม่จริง ถ้ายังไม่เข้า = วันนัด
   *                  เที่ยวที่เลยวันนัดแล้วรถยังไม่มา (ออเดอร์ยังไม่ปิด) ยกมาเป็นวันนี้ + is_late
   *   stage        : NEW รอยืนยัน | PAYMENT รอชำระ/ตรวจสลิป | READY พร้อมรับ | EN_ROUTE กำลังมา
   *                  | ARRIVED ถึงโรงโม่ | LOADING กำลังตัก | DONE รับหินแล้ว | CANCELLED
   */
  adminBoard: function (f) {
    f = f || {};
    var today = todayStr_();
    var dateRe = /^\d{4}-\d{2}-\d{2}$/;
    var from = dateRe.test(String(f.from || '')) ? String(f.from) : today;
    var to = dateRe.test(String(f.to || '')) ? String(f.to) : from;
    if (to < from) to = from;
    if (to > addDaysStr_(from, 62)) to = addDaysStr_(from, 62);
    function inRange(d) { return !!d && d >= from && d <= to; }
    function day(v) { return String(v || '').substring(0, 10); }
    var itemsBy = Db.groupBy(SHEET.ITEMS, 'order_id');
    var quarryBy = Db.indexBy(SHEET.QUARRIES, 'quarry_id');
    var out = [];
    Db.all(SHEET.ORDERS).forEach(function (o) {
      if (isTrue_(o.is_deleted) || o.order_status === STATUS.DRAFT) return;
      var ordered = day(o.created_at), sched = day(o.scheduled_date);
      var closed = o.order_status === STATUS.COMPLETED || o.order_status === STATUS.CANCELLED;
      // ตัดออเดอร์ที่ไม่เกี่ยวกับช่วงนี้แน่ ๆ ก่อนอ่านเที่ยวรถ (ออเดอร์ที่ปิดแล้วและทั้งวันสั่ง/วันนัด/วันปิด อยู่นอกช่วง)
      if (closed && !inRange(ordered) && !inRange(sched) && !inRange(day(o.updated_at))) return;
      if (!closed && !inRange(ordered) && !inRange(sched) && !(sched && sched < today && inRange(today))) return;
      var items = itemsBy[o.order_id] || [];
      var trips = Trips.list(o);
      var quarry = quarryBy[o.quarry_id];
      var terms = Money.terms(o);
      var unpaid = (terms !== PAY_TERMS.ACCOUNT && isReleased_(o.order_status) && num_(o.charged_amount) - num_(o.paid_amount) > 1)
        ? round2_(num_(o.charged_amount) - num_(o.paid_amount)) : 0;
      trips.forEach(function (t) {
        var r = t.row || {};
        var arrived = day(r.arrived_at), released = day(r.released_at || r.completed_at);
        var pd = released || arrived || sched, late = false;
        if (!released && !arrived && !closed && sched && sched < today) { late = true; pd = today; }
        if (!inRange(pd) && !inRange(ordered)) return;
        var ti = Trips.itemsOf(t, items);
        var qty = 0;
        ti.forEach(function (it) { qty += num_(it.quantity); });
        out.push({
          order_id: o.order_id, tracking_code: o.tracking_code, order_status: o.order_status,
          trip_no: t.trip_no, trip_count: trips.length, stage: boardStage_(o, t),
          customer: o.company_name || o.customer_name || '',
          plate: t.truck_plate || o.truck_plate || '', driver_name: t.driver_name || (trips.length > 1 ? '' : (o.driver_name || '')),
          product: ti.length === 1 ? ti[0].product_name : (ti.length ? 'หลายชนิด' : ''),
          product_id: t.product_id || (items.length === 1 ? items[0].product_id : ''),
          items_text: ti.map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', '),
          qty: round2_(qty), unit: ti.length ? ti[0].unit : '',
          net: hasValue_(r.weighbridge_weight) ? num_(r.weighbridge_weight) : '',
          ordered_at: o.created_at, ordered_date: ordered, sched_date: sched, slot: o.scheduled_time_slot || '',
          pickup_date: pd, is_late: late,
          en_route_at: r.en_route_at || '', arrived_at: r.arrived_at || '', released_at: r.released_at || r.completed_at || '',
          loc: tripLocation_(t.row, quarry),
          terms: terms, payment_status: o.payment_status || '', unpaid_due: unpaid, total_amount: num_(o.total_amount),
          quarry_id: o.quarry_id, quarry_name: quarry ? quarry.name : '', delivery_type: o.delivery_type
        });
      });
    });
    out.sort(function (a, b) {
      return (String(a.pickup_date) + String(a.slot)).localeCompare(String(b.pickup_date) + String(b.slot)) ||
        String(a.tracking_code).localeCompare(String(b.tracking_code)) || (a.trip_no - b.trip_no);
    });
    return { from: from, to: to, today: today, now: nowStr_(), trips: out.slice(0, 3000), total: out.length };
  },

  viewAdminFull: function (order) {
    var maps = this.adminMaps();
    var self = this;
    var v = this.viewAdminLight(order, maps);
    var trips = Trips.list(order);
    var pickup = trips[0].row;
    var tripNoBy = {};
    trips.forEach(function (t) { if (t.pickup_id) tripNoBy[String(t.pickup_id)] = t.trip_no; });
    v.status_label = orderStatusLabel_(order, trips);
    v.tracking_url = Urls.track(order.tracking_code);
    v.driver_pass_url = order.driver_pass_key ? Urls.pickup(order.tracking_code, order.driver_pass_key) : '';
    v.billing_address = order.billing_address;
    v.tax_branch = order.tax_branch;
    v.tax_buyer_type = order.tax_buyer_type || (order.tax_id ? 'COMPANY' : '');
    v.price_tier = num_(order.price_tier) || 1;
    v.delivery_lat_lng = order.delivery_lat_lng;
    v.items = (maps.itemsBy[order.order_id] || []).map(function (it) {
      return {
        product_id: it.product_id, product_name: it.product_name, size_spec: it.size_spec, quantity: num_(it.quantity),
        unit: it.unit, unit_price: num_(it.unit_price), line_total: num_(it.line_total)
      };
    });
    v.payments = Db.where(SHEET.PAYMENTS, function (p) { return String(p.order_id) === String(order.order_id); })
      .map(function (p) {
        return {
          payment_id: p.payment_id, amount_paid: num_(p.amount_paid), payment_method: p.payment_method,
          transfer_datetime: p.transfer_datetime, has_slip: !!p.slip_drive_file_id, slip_drive_url: p.slip_drive_url,
          is_evidence: !!p.slip_drive_file_id && (p.source || 'SLIP') !== 'SLIP',   // หลักฐานที่ผู้รับเงินแนบ (ไม่ใช่สลิปที่ลูกค้าส่งเอง)
          slip_check: SlipReader.check(p),
          verify_status: p.verify_status, verified_by: p.verified_by, verified_at: p.verified_at,
          reject_reason: p.reject_reason, created_at: p.created_at,
          source: p.source || '', note: p.note || '', trip_no: p.pickup_id ? (tripNoBy[String(p.pickup_id)] || '') : ''
        };
      }).reverse();
    var noteBy = {};
    v.documents = Db.where(SHEET.DOCUMENTS, function (d) { return String(d.order_id) === String(order.order_id); })
      .map(function (d) {
        var tripNo = (trips.length > 1 && d.ref_id) ? (tripNoBy[String(d.ref_id)] || 0) : 0;
        if (d.doc_type === 'DELIVERY_NOTE' && d.ref_id && !isTrue_(d.is_void)) noteBy[String(d.ref_id)] = d;
        return {
          doc_type: d.doc_type, label: (DOC_LABEL[d.doc_type] || d.doc_type) + (tripNo ? ' เที่ยว ' + tripNo : ''), doc_number: d.doc_number,
          version: num_(d.version), url: d.drive_pdf_url, issued_at: d.issued_at, is_void: isTrue_(d.is_void),
          sent_to_customer_at: d.sent_to_customer_at, sent_to_quarry_at: d.sent_to_quarry_at
        };
      }).reverse();
    v.history = Db.where(SHEET.HISTORY, function (h) { return String(h.order_id) === String(order.order_id); })
      .map(function (h) {
        return {
          trigger_event: h.trigger_event, from_status: h.from_status, to_status: h.to_status,
          to_label: STATUS_LABEL[h.to_status] || h.to_status, changed_by_role: h.changed_by_role,
          changed_by_id: h.changed_by_id, note: h.note, line_notified: isTrue_(h.line_notified), timestamp: h.timestamp
        };
      }).reverse();
    v.pickup = pickup ? {
      pickup_status: pickup.pickup_status, en_route_at: pickup.en_route_at, arrived_at: pickup.arrived_at,
      released_at: pickup.released_at, completed_at: pickup.completed_at, weight_in: pickup.weight_in,
      weight_out: pickup.weight_out, weighbridge_weight: pickup.weighbridge_weight,
      weighbridge_url: pickup.weighbridge_url,
      weighbridge_image: pickup.weighbridge_drive_id ? Urls.driveImage(pickup.weighbridge_drive_id) : '',
      loading_photo_url: pickup.loading_photo_url, pod_url: pickup.pod_url, receiver_name: pickup.receiver_name,
      quarry_notes: pickup.quarry_notes
    } : null;
    // เที่ยวรถ: เที่ยวเดียวเทียบน้ำหนักทันที / หลายเที่ยวเทียบยอดรวมเมื่อครบทุกเที่ยว
    var netTotal = Trips.netTotal(order.order_id);
    var allDone = trips.every(function (t) { return TRIP_DONE.indexOf(t.status) >= 0; });
    v.weight_variance = (netTotal !== '' && (trips.length < 2 || allDone)) ? weightVariance_(order, netTotal) : null;
    v.trip_count = trips.length;
    v.trips_done = trips.filter(function (t) { return TRIP_DONE.indexOf(t.status) >= 0; }).length;
    v.net_total = netTotal;
    var orderItems = maps.itemsBy[order.order_id] || [];
    // ---- เงิน ----
    var ms = Money.state(order);
    var member = order.member_id ? maps.memberBy[order.member_id] : null;
    v.money = Money.view(order, ms);
    v.account = member ? Account.view(member) : null;
    v.pay_rules = {
      quarry_collects: Money.quarryCollects(),
      can_record: [STATUS.CONFIRMED, STATUS.SLIP_UPLOADED, STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING, STATUS.OUT_FOR_DELIVERY, STATUS.COMPLETED].indexOf(order.order_status) >= 0 &&
        ms.terms !== PAY_TERMS.ACCOUNT,
      can_change_terms: [STATUS.SUBMITTED, STATUS.CONFIRMED, STATUS.SLIP_UPLOADED, STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING].indexOf(order.order_status) >= 0,
      can_cancel: order.order_status === STATUS.PICKUP_ISSUED && ms.paid <= ms.tol && !trips.some(function (t) { return TRIP_LOCKED.indexOf(t.status) >= 0; })
    };
    v.trips = trips.map(function (t) {
      var tv = self.tripPublic(t, orderItems, noteBy, order.driver_pass_key ? Urls.pickup(order.tracking_code, order.driver_pass_key) : '');
      tv.pickup_id = t.pickup_id;
      tv.product_id = t.product_id;
      tv.capacity = t.capacity || '';
      tv.locked = TRIP_LOCKED.indexOf(t.status) >= 0;
      tv.quarry_notes = t.row ? (t.row.quarry_notes || '') : '';
      return tv;
    });
    var tons = 0;
    orderItems.forEach(function (it) { if (String(it.unit) === 'ตัน') tons += num_(it.quantity); });
    v.trip_rules = {
      capacity_default: Trips.defaultCapacity(), max_trips: Trips.maxPerOrder(),
      can_edit: order.delivery_type === DELIVERY.SELF_PICKUP &&
        [STATUS.SUBMITTED, STATUS.CONFIRMED, STATUS.SLIP_UPLOADED, STATUS.PAID_RECEIPT, STATUS.PICKUP_ISSUED, STATUS.AT_QUARRY_LOADING].indexOf(order.order_status) >= 0,
      // สั่งเกินรถ 1 เที่ยวแต่ยังไม่ได้แบ่งเที่ยว → เตือนให้แอดมินช่วยจัด
      needs_plan: order.delivery_type === DELIVERY.SELF_PICKUP && trips.length < 2 && tons > Trips.defaultCapacity() * 1.1 &&
        [STATUS.COMPLETED, STATUS.CANCELLED].indexOf(order.order_status) < 0
    };
    v.steps = this.steps(order, Db.where(SHEET.HISTORY, function (h) { return String(h.order_id) === String(order.order_id); }));
    return v;
  }
};


/* ===================== gas/RecoveryService.gs ===================== */
/**
 * ============================================================================
 *  RecoveryService.gs — รหัส 6 หลักทางอีเมล: ลืมรหัสผ่าน / เข้าสู่ระบบ / ผูกอีเมล
 * ============================================================================
 *  - รหัสอายุ 10 นาที ใส่ผิดได้ 5 ครั้ง ใช้ได้ครั้งเดียว ขอใหม่ได้ทุก 1 นาที ไม่เกิน 5 ครั้งต่อชั่วโมง
 *  - รหัสอยู่ใน CacheService (เก็บเป็นแฮช) ไม่ลงชีต
 *  - ลืมรหัสผ่าน: ตอบเหมือนกันทุกกรณี ไม่บอกว่ามีบัญชีนี้หรือไม่
 *  - อีเมลในชีต (Members / Users_Admin) ต้องมีลายเซ็น email_sig ที่ระบบออกให้ จึงจะใช้กู้รหัสได้
 *    → คนที่แก้ชีตได้ เปลี่ยนอีเมลเป็นของตัวเองแล้วกดลืมรหัสผ่านเพื่อยึดบัญชีไม่ได้
 *  - ส่งด้วย MailApp ของบัญชีร้าน (Gmail ทั่วไปราว 100 ฉบับ/วัน) เหลือน้อยจะหยุดส่งรหัส เก็บไว้ให้การแจ้งเตือน
 */
var OTP_TTL_SEC = 600, OTP_MAX_TRY = 5, OTP_GAP_SEC = 60, OTP_PER_HOUR = 5, OTP_ALL_PER_HOUR = 60, MAIL_RESERVE = 10;

function normalizeEmail_(v) { return String(v || '').trim().toLowerCase().slice(0, 120); }
function isValidEmail_(e) { return /^[a-z0-9._%+\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$/.test(e); }
function emailLoginEnabled_() { return isTrue_(Settings.get('ENABLE_EMAIL_LOGIN', 'TRUE')); }
function pepperHash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text + ':' + Secrets.get('PASSWORD_PEPPER'), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

/** อีเมลที่ระบบยืนยันแล้ว */
var VerifiedEmail = {
  sign: function (id, email) { return pepperHash_('email:' + id + ':' + email); },
  /** อีเมลของแถวนี้ — '' ถ้าไม่มี หรือลายเซ็นไม่ตรง (ถูกแก้ในชีตโดยตรง) */
  of: function (row) {
    if (!row) return '';
    var e = normalizeEmail_(row.email);
    return e && row.email_sig && Auth.safeEqual(row.email_sig, this.sign(row.user_id || row.member_id, e)) ? e : '';
  },
  patch: function (id, email) { return { email: email, email_sig: email ? this.sign(id, email) : '' }; },
  find: function (sheet, email) {
    var self = this;
    if (!email) return null;
    return Db.where(sheet, function (r) { return normalizeEmail_(r.email) === email && self.of(r) === email; })[0] || null;
  }
};

var Otp = {
  _key: function (purpose, subject) { return pepperHash_('otp:' + purpose + ':' + subject).slice(0, 40); },

  /** ออกรหัสใหม่ — to ว่าง = ไม่ส่งจริง (บัญชีไม่มี/ไม่มีอีเมล) แต่จำกัดจำนวนครั้งเหมือนกันทุกประการ */
  send: function (purpose, subject, to, data, title) {
    var cache = CacheService.getScriptCache(), k = this._key(purpose, subject);
    var code = ('00000' + (parseInt(Utilities.getUuid().slice(0, 8), 16) % 1000000)).slice(-6);
    withLock_(function () {
      if (cache.get('otpc:' + k)) fail_('RATE_LIMITED', 'เพิ่งขอรหัสไป กรุณารอ 1 นาทีแล้วลองใหม่');
      var n = Number(cache.get('otpn:' + k) || 0), g = Number(cache.get('otpg') || 0);
      if (n >= OTP_PER_HOUR || g >= OTP_ALL_PER_HOUR) fail_('RATE_LIMITED', 'ขอรหัสบ่อยเกินไป กรุณาลองใหม่ในอีก 1 ชั่วโมง');
      cache.put('otpc:' + k, '1', OTP_GAP_SEC);
      cache.put('otpn:' + k, String(n + 1), 3600);
      if (to) cache.put('otpg', String(g + 1), 3600);
      cache.put('otp:' + k, JSON.stringify({ h: pepperHash_('code:' + k + ':' + code), n: 0, exp: Date.now() + OTP_TTL_SEC * 1000, data: to ? (data || {}) : null }), OTP_TTL_SEC);
    });
    if (!to) return;
    try {
      if (MailApp.getRemainingDailyQuota() <= MAIL_RESERVE) throw new Error('โควตาอีเมลวันนี้ใกล้หมด');
      MailApp.sendEmail({
        to: to, name: 'W PAT', subject: 'รหัส ' + code + ' — ' + title,
        body: title + '\n\nรหัสของคุณคือ ' + code + '\nใช้ได้ 10 นาที ห้ามบอกรหัสนี้กับใคร รวมถึงพนักงานของร้าน\n\nถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร',
        htmlBody: '<div style="font-family:sans-serif;max-width:420px;margin:auto;padding:24px;color:#0B234A"><div style="font-size:16px">' + escHtml_(title) +
          '</div><div style="font-size:36px;font-weight:700;letter-spacing:8px;margin:16px 0">' + code +
          '</div><div style="color:#475569;font-size:14px">ใช้ได้ 10 นาที ห้ามบอกรหัสนี้กับใคร รวมถึงพนักงานของร้าน<br>ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</div></div>'
      });
    } catch (e) {
      console.error('ส่งอีเมลรหัสไม่สำเร็จ: ' + e);
      cache.remove('otp:' + k);
      cache.remove('otpc:' + k);
      fail_('MAIL_FAILED', 'ส่งอีเมลไม่สำเร็จ กรุณาลองใหม่ภายหลัง หรือติดต่อแอดมิน');
    }
  },

  /** ตรวจรหัส (ใช้แล้วทิ้ง) — คืน data ที่ผูกไว้ตอนออกรหัส */
  verify: function (purpose, subject, code) {
    var cache = CacheService.getScriptCache(), k = this._key(purpose, subject);
    code = String(code || '').replace(/\D/g, '');
    return withLock_(function () {
      var rec = null;
      try { rec = JSON.parse(cache.get('otp:' + k) || 'null'); } catch (e) { rec = null; }
      var left = rec ? Math.floor((rec.exp - Date.now()) / 1000) : 0;
      if (!rec || left <= 0 || rec.n >= OTP_MAX_TRY) fail_('OTP_EXPIRED', 'รหัสหมดอายุหรือใส่ผิดหลายครั้ง กรุณาขอรหัสใหม่');
      var ok = Auth.safeEqual(pepperHash_('code:' + k + ':' + code), rec.h) && !!rec.data;
      if (!ok) {
        rec.n++;
        cache.put('otp:' + k, JSON.stringify(rec), Math.max(left, 1));
        fail_('OTP_WRONG', 'รหัสไม่ถูกต้อง');
      }
      cache.remove('otp:' + k);
      return rec.data;
    });
  }
};

var Recovery = {
  _ownerHook: null,

  /**
   * ช่องทางสำรองของผู้บริหารที่ยังไม่ได้ผูกอีเมล (แก้ในชีตไม่ได้ทั้งคู่)
   * 1) Script Property ชื่อ ADMIN_EMAIL  2) อีเมลเจ้าของชีตฐานข้อมูล
   */
  ownerEmail_: function () {
    var set = normalizeEmail_(Secrets.get('ADMIN_EMAIL'));
    if (set) {
      if (isValidEmail_(set)) return set;
      console.error('Script Property ADMIN_EMAIL ไม่ใช่อีเมลที่ถูกต้อง');
    }
    if (this._ownerHook) return this._ownerHook();
    try {
      var o = DriveApp.getFileById(Db.ss().getId()).getOwner();
      return o ? normalizeEmail_(o.getEmail()) : '';
    } catch (e) { console.error('หาอีเมลเจ้าของชีตไม่ได้: ' + e); return ''; }
  },

  /* ---------------- ลืมรหัสผ่าน ---------------- */
  staffOf_: function (id) {
    var u = Db.findOne(SHEET.USERS, 'username', id) || VerifiedEmail.find(SHEET.USERS, id);
    return u && isTrue_(u.is_active) ? u : null;
  },
  memberOf_: function (id) {
    var m = id.indexOf('@') >= 0 ? VerifiedEmail.find(SHEET.MEMBERS, id) : Db.findOne(SHEET.MEMBERS, 'customer_key', normalizePhone_(id));
    return m && isTrue_(m.is_registered_member) ? m : null;
  },
  subject_: function (staff, raw) {
    var id = str_(raw, 120).toLowerCase();
    if (!id) fail_('BAD_INPUT', staff ? 'กรุณากรอกชื่อผู้ใช้หรืออีเมล' : 'กรุณากรอกเบอร์โทรหรืออีเมล');
    return staff || id.indexOf('@') >= 0 ? id : normalizePhone_(id);
  },

  forgot: function (p) {
    var staff = p.realm === 'staff', id = this.subject_(staff, p.id), to = '', data = null;
    if (staff) {
      var u = this.staffOf_(id);
      if (u) { to = VerifiedEmail.of(u) || (u.role === ROLE.SUPER_ADMIN ? this.ownerEmail_() : ''); data = { id: u.user_id }; }
      // หน้าเว็บตอบเหมือนกันทุกกรณี เหตุผลจริงดูได้ในบันทึกการดำเนินการเท่านั้น
      if (!to) console.warn('ลืมรหัสผ่านพนักงาน: ไม่ได้ส่งอีเมล — ' + (u ? 'บัญชียังไม่มีอีเมลที่ยืนยันแล้ว' : 'ไม่พบบัญชีนี้หรือถูกปิดใช้งาน'));
    } else {
      var m = this.memberOf_(id);
      if (m) { to = VerifiedEmail.of(m); data = { id: m.member_id }; }
    }
    Otp.send(staff ? 'RESET_STAFF' : 'RESET_MEMBER', id, to, data, 'ตั้งรหัสผ่านใหม่ W PAT');
    return { sent: true };
  },

  reset: function (p) {
    var staff = p.realm === 'staff', id = this.subject_(staff, p.id);
    if (staff) Auth.assertStaffPassword(p.new_password); else Auth.assertMemberPassword(p.new_password);
    var data = Otp.verify(staff ? 'RESET_STAFF' : 'RESET_MEMBER', id, p.code);
    Auth.revokeUserSessions(data.id);
    if (!staff) {
      var m = Db.update(SHEET.MEMBERS, 'member_id', data.id, { password_hash: Auth._memberHash(String(p.new_password)), updated_at: nowStr_() });
      Auth.clearFail('member:' + m.customer_key);
      return Auth.memberSession_(m);
    }
    var u = Db.update(SHEET.USERS, 'user_id', data.id, Auth.staffPasswordPatch(p.new_password));
    Auth.clearFail('staff:' + u.username);
    var to = VerifiedEmail.of(u) || (u.role === ROLE.SUPER_ADMIN ? this.ownerEmail_() : '');
    try {
      if (to) MailApp.sendEmail({ to: to, name: 'W PAT', subject: 'รหัสผ่าน W PAT ถูกเปลี่ยนแล้ว', body: 'บัญชี ' + u.username + ' ตั้งรหัสผ่านใหม่เมื่อ ' + thaiDate_(nowStr_(), true) + '\nถ้าไม่ใช่คุณ กรุณาติดต่อผู้บริหารทันที' });
    } catch (e) { console.warn('แจ้งเปลี่ยนรหัสผ่านไม่สำเร็จ: ' + e); }
    return Auth.staffLogin(u.username, p.new_password, p.remember === true);
  },

  /* ---------------- ลูกค้า: เข้าสู่ระบบ/สมัครด้วยอีเมล (ไม่ต้องตั้งรหัสผ่าน) ---------------- */
  emailCode: function (p) {
    if (!emailLoginEnabled_()) fail_('FEATURE_DISABLED', 'ร้านยังไม่เปิดให้เข้าสู่ระบบด้วยอีเมล');
    var email = normalizeEmail_(p.email);
    if (!isValidEmail_(email)) fail_('BAD_INPUT', 'อีเมลไม่ถูกต้อง');
    Otp.send('LOGIN', email, email, {}, 'เข้าสู่ระบบ W PAT');
    return { sent: true };
  },

  emailLogin: function (p) {
    if (!emailLoginEnabled_()) fail_('FEATURE_DISABLED', 'ร้านยังไม่เปิดให้เข้าสู่ระบบด้วยอีเมล');
    var email = normalizeEmail_(p.email);
    Otp.verify('LOGIN', email, p.code);
    ensureSchemaCols_(SHEET.MEMBERS);
    var isNew = false;
    var member = withLock_(function () {
      var m = VerifiedEmail.find(SHEET.MEMBERS, email);
      if (m) return m;
      isNew = true;
      var id = newId_('MEM');
      return Db.insert(SHEET.MEMBERS, Object.assign(Auth.newMember_(id, 'EMAIL:' + email), VerifiedEmail.patch(id, email)));
    });
    var out = Auth.memberSession_(member);
    out.is_new = isNew;
    return out;
  },

  /* ---------------- ผูก/เปลี่ยนอีเมลของบัญชีที่ล็อกอินอยู่ ---------------- */
  linkEmail: function (p, s) {
    var email = normalizeEmail_(p.email), staff = s.user_type === 'STAFF';
    if (!isValidEmail_(email)) fail_('BAD_INPUT', 'อีเมลไม่ถูกต้อง');
    if (staff) {
      // อีเมลนี้ตั้งรหัสผ่านใหม่ได้ → พนักงานต้องยืนยันรหัสผ่านก่อน
      var u = Db.findOne(SHEET.USERS, 'user_id', s.user_id);
      Auth.checkThrottle('link:' + s.user_id);
      if (!u || !Auth.safeEqual(Auth.hash(String(p.password || ''), String(u.salt)), String(u.password_hash))) {
        Auth.recordFail('link:' + s.user_id);
        fail_('LOGIN_FAILED', 'รหัสผ่านไม่ถูกต้อง');
      }
    }
    Otp.send('LINK', s.user_type + ':' + s.user_id, email, { email: email }, 'ยืนยันอีเมลของคุณ W PAT');
    return { sent: true };
  },

  linkEmailConfirm: function (p, s) {
    var staff = s.user_type === 'STAFF', sheet = staff ? SHEET.USERS : SHEET.MEMBERS, pk = staff ? 'user_id' : 'member_id';
    var email = Otp.verify('LINK', s.user_type + ':' + s.user_id, p.code).email;
    ensureSchemaCols_(sheet);
    return withLock_(function () {
      var other = VerifiedEmail.find(sheet, email);
      if (other && String(other[pk]) !== String(s.user_id)) fail_('EMAIL_USED', 'อีเมลนี้ผูกกับบัญชีอื่นแล้ว');
      var row = Db.update(sheet, pk, s.user_id, VerifiedEmail.patch(s.user_id, email));
      return staff ? { user: Auth.staffView(row) } : { member: Crm.memberView(row) };
    });
  },

  /** แอดมินตั้ง PIN ชั่วคราวให้ลูกค้าที่ลืม PIN และไม่ได้ผูกอีเมล (แอดมินต้องยืนยันตัวลูกค้าเอง) */
  adminResetPin: function (p) {
    var m = Db.findOne(SHEET.MEMBERS, 'member_id', p.member_id);
    if (!m || !isTrue_(m.is_registered_member) || !isValidPhone_(String(m.customer_key))) fail_('BAD_INPUT', 'ลูกค้ารายนี้ไม่ได้เข้าสู่ระบบด้วยเบอร์โทร');
    var pin = ('00000' + (parseInt(Utilities.getUuid().slice(0, 8), 16) % 1000000)).slice(-6);
    Db.update(SHEET.MEMBERS, 'member_id', m.member_id, { password_hash: Auth._memberHash(pin), updated_at: nowStr_() });
    Auth.revokeUserSessions(m.member_id);
    Auth.clearFail('member:' + m.customer_key);
    return { pin: pin };
  }
};


/* ===================== gas/Setup.gs ===================== */
/**
 * ============================================================================
 *  Setup.gs — ติดตั้งระบบครั้งแรก
 *    setupAll()           : สร้าง 15 ชีต + โฟลเดอร์ Drive + ข้อมูลตั้งต้น + Time Triggers
 *    setupDatabase()      : สร้าง/ซ่อมโครงสร้างชีต (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
 *    setupDriveFolders()  : สร้างโครงสร้างโฟลเดอร์ W_PAT_Stone_System
 *    setupAutoTriggers()  : ติดตั้ง Time-based + onEdit Triggers
 *    resetStaffPassword() : ตั้งรหัสผ่านพนักงานใหม่จากหน้า Editor
 * ============================================================================
 */

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('⚙️ W PAT System')
      .addItem('1) ติดตั้งระบบทั้งหมด (setupAll)', 'setupAll')
      .addSeparator()
      .addItem('ซ่อมโครงสร้างชีต (setupDatabase)', 'setupDatabase')
      .addItem('สร้างโฟลเดอร์ Drive (setupDriveFolders)', 'setupDriveFolders')
      .addItem('ติดตั้ง Triggers ใหม่ (setupAutoTriggers)', 'setupAutoTriggers')
      .addSeparator()
      .addItem('ตรวจสุขภาพระบบ (healthCheck)', 'healthCheck')
      .addToUi();
  } catch (e) { /* เปิดจากบริบทที่ไม่มี UI */ }
}

/** ติดตั้งระบบทั้งหมดในคลิกเดียว (รันซ้ำได้อย่างปลอดภัย) */
function setupAll() {
  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    // สคริปต์แบบ Standalone: เปิดชีตจาก Script Property หรือค่าเริ่มต้นใน Config.gs
    var sheetId = props.getProperty('SPREADSHEET_ID') || APP.DEFAULT_SPREADSHEET_ID;
    if (!sheetId) throw new Error('ไม่พบ Google Sheets ฐานข้อมูล: ตั้ง Script Property ชื่อ SPREADSHEET_ID ก่อน');
    ss = SpreadsheetApp.openById(sheetId);
  }
  props.setProperty('SPREADSHEET_ID', ss.getId());
  if (!props.getProperty('PASSWORD_PEPPER')) props.setProperty('PASSWORD_PEPPER', newToken_());
  if (!props.getProperty('WEBHOOK_SECRET')) props.setProperty('WEBHOOK_SECRET', randCode_(24));
  Secrets._cache = null;
  Db._ss = ss;

  setupDatabase();
  seedSettings_();
  setupDriveFolders();
  var creds = seedMasterData_();
  setupAutoTriggers();

  var lines = [
    '✅ ติดตั้งระบบ W PAT Stone System เรียบร้อย',
    '',
    '• ชีตฐานข้อมูล: ' + Object.keys(SCHEMA).length + ' ชีต',
    '• โฟลเดอร์ Drive: W_PAT_Stone_System (' + Object.keys(DRIVE_FOLDERS).length + ' โฟลเดอร์ย่อย)',
    '• Time Triggers: ติดตั้งแล้ว',
    '• Webhook Secret (ใช้ต่อท้าย URL Webhook ของ LINE): ' + props.getProperty('WEBHOOK_SECRET')
  ];
  if (creds.length) {
    lines.push('');
    lines.push('🔑 บัญชีเริ่มต้น (จดไว้และเปลี่ยนรหัสผ่านทันทีหลังล็อกอินครั้งแรก — จะไม่แสดงอีก)');
    creds.forEach(function (c) {
      lines.push('   ' + c.role + '  →  username: ' + c.username + '   password: ' + c.password);
    });
  }
  lines.push('');
  lines.push('ขั้นต่อไป: Deploy > New deployment > Web app (Execute as: Me, Access: Anyone)');
  lines.push('แล้วกรอก BASE_URL และข้อมูลบริษัท/บัญชีธนาคารในชีต Settings_Templates');
  var msg = lines.join('\n');
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* รันจาก Editor */ }
  return msg;
}

/* ----------------------------------------------------------------------------
 * 1) ฐานข้อมูล 15 ชีต
 * -------------------------------------------------------------------------- */
function setupDatabase() {
  var ss = Db.ss();
  var names = Object.keys(SCHEMA);
  names.forEach(function (name, idx) {
    var def = SCHEMA[name];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name, idx);
    var lastCol = sh.getLastColumn();
    var existing = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
    var headers = existing.filter(function (h) { return h !== ''; });
    def.cols.forEach(function (c) { if (headers.indexOf(c) < 0) headers.push(c); });
    if (sh.getMaxColumns() < headers.length) {
      sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
    }
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    formatSheet_(sh, def, headers);
  });
  // ลบชีตว่างเริ่มต้น
  ['Sheet1', 'ชีต1', 'แผ่น1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  SpreadsheetApp.flush();
  Db.reset();
}

function formatSheet_(sh, def, headers) {
  var maxRows = Math.max(sh.getMaxRows(), 2);
  var body = maxRows - 1;
  sh.getRange(1, 1, 1, headers.length)
    .setBackground('#0B234A').setFontColor('#FFFFFF').setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(false);
  sh.setRowHeight(1, 32);
  sh.setFrozenRows(1);
  sh.setTabColor(def.pk === 'setting_key' ? '#EAB338' : '#0B234A');

  var numCols = def.num || [];
  var formulaCols = def.formula || [];
  var enums = def.enums || {};
  headers.forEach(function (h, i) {
    var range = sh.getRange(2, i + 1, body, 1);
    if (formulaCols.indexOf(h) >= 0) {
      range.setNumberFormat('General');
    } else if (numCols.indexOf(h) >= 0) {
      range.setNumberFormat('#,##0.##');
    } else {
      range.setNumberFormat('@');
    }
    if (enums[h]) {
      var rule = SpreadsheetApp.newDataValidation()
        .requireValueInList(enums[h], true)
        .setAllowInvalid(true)
        .setHelpText('ค่าที่ใช้ได้: ' + enums[h].join(', '))
        .build();
      range.setDataValidation(rule);
    }
    if (h === def.pk) sh.getRange(1, i + 1).setNote('Primary Key');
    sh.setColumnWidth(i + 1, /url|address|notes|payload|json|description|rules|hyperlink/.test(h) ? 220 : 140);
  });
}

/* ----------------------------------------------------------------------------
 * 2) ค่าตั้งต้น / Feature Flags / เกณฑ์ทริกเกอร์ (ชีต Settings_Templates)
 * -------------------------------------------------------------------------- */
function seedSettings_() {
  var rows = [
    // ---- ข้อมูลบริษัท ----
    ['COMPANY_NAME', 'W PAT CO.,LTD.', 'COMPANY', 'ชื่อบริษัท (ภาษาอังกฤษ) แสดงบนหัวเอกสารและหน้าเว็บ'],
    ['COMPANY_NAME_TH', 'บริษัท ดับบลิว พัทธ์ จำกัด', 'COMPANY', 'ชื่อบริษัทภาษาไทย (ตามหนังสือรับรอง)'],
    ['COMPANY_BRANCH', 'สำนักงานใหญ่', 'COMPANY', 'สำนักงานใหญ่ / สาขาที่ (แสดงบนใบกำกับภาษี)'],
    ['COMPANY_ADDRESS', '79/265 ซอยสามวา 29 ถนนสามวา แขวงบางชัน เขตคลองสามวา กรุงเทพมหานคร 10510', 'COMPANY', 'ที่อยู่บริษัทสำหรับหัวเอกสาร'],
    ['COMPANY_TAX_ID', '0105569206034', 'COMPANY', 'เลขประจำตัวผู้เสียภาษี 13 หลัก'],
    ['COMPANY_PHONE', '', 'COMPANY', 'เบอร์โทรติดต่อร้าน'],
    ['COMPANY_WEBSITE', '', 'COMPANY', 'เว็บไซต์ (แสดงบนหัวเอกสาร)'],
    ['LINE_OA_ID', '', 'COMPANY', 'LINE OA ID เช่น @wpat (ใช้ทำปุ่มเพิ่มเพื่อน)'],
    // ---- การชำระเงิน ----
    ['BANK_NAME', '', 'PAYMENT', 'ชื่อธนาคารสำหรับรับโอน'],
    ['BANK_ACCOUNT_NAME', '', 'PAYMENT', 'ชื่อบัญชี'],
    ['BANK_ACCOUNT_NO', '', 'PAYMENT', 'เลขที่บัญชี'],
    ['PROMPTPAY_ID', '', 'PAYMENT', 'พร้อมเพย์ (ถ้ามี)'],
    ['VAT_MODE', 'EXCLUSIVE', 'PAYMENT', 'EXCLUSIVE = ราคายังไม่รวม VAT (บวกเพิ่มตามแบบฟอร์มบริษัท) | INCLUDED = ราคารวม VAT แล้ว | NONE = ไม่คิด VAT'],
    ['VAT_RATE', '7', 'PAYMENT', 'อัตรา VAT (%)'],
    // ---- URL / LINE ----
    ['BASE_URL', '', 'URL', 'URL หน้าเว็บ GitHub Pages ไม่ต้องมี / ปิดท้าย เช่น https://username.github.io/wpat'],
    ['LIFF_ID', '', 'LINE', 'LIFF ID (ถ้าใช้ล็อกอินอัตโนมัติผ่าน LINE)'],
    ['LINE_LOGIN_CHANNEL_ID', '', 'LINE', 'Channel ID ของ LINE Login ที่ผูกกับ LIFF (ใช้ตรวจ ID Token)'],
    ['ADMIN_LINE_GROUP_ID', '', 'LINE', 'Group ID ของกลุ่ม LINE แอดมิน (ระบบกรอกให้เมื่อผูกกลุ่มจากหน้าแอดมิน > ตั้งค่า)'],
    ['ADMIN_LINE_GROUP_NAME', '', 'LINE', 'ชื่อกลุ่ม LINE แอดมิน (ระบบกรอกให้)'],
    ['ADMIN_NOTIFY_EMAILS', '', 'LINE', 'อีเมลแอดมินสำหรับรับแจ้งเตือนสำรอง (คั่นด้วย ,) — ใช้เมื่อโควตาข้อความ LINE หมด'],
    // ---- เลือกเหตุการณ์ที่จะแจ้งเตือน (เปิด/ปิดได้ในหน้าแอดมิน > ตั้งค่า > การแจ้งเตือน LINE) ----
    ['NOTIFY_QUARRY_ON_CONFIRM', 'TRUE', 'NOTIFY', 'แจ้งโรงโม่ล่วงหน้าเมื่อแอดมินยืนยันออเดอร์ (ลูกค้ายังไม่ชำระเงิน) เพื่อวางแผนเตรียมหิน'],
    ['NOTIFY_QUARRY_EVENING_SUMMARY', 'TRUE', 'NOTIFY', 'ส่งสรุปคิวของวันพรุ่งนี้ให้โรงโม่ทุกวันเวลา 17:00 น. (ยอดรวมหินที่ต้องเตรียม)'],
    ['NOTIFY_ADMIN_ON_COMPLETED', 'FALSE', 'NOTIFY', 'แจ้งแอดมินทุกครั้งที่รถรับหินเสร็จ (ปิดไว้ระบบจะแจ้งเฉพาะเมื่อน้ำหนักต่างจากที่สั่งเกินเกณฑ์)'],
    ['NOTIFY_CUSTOMER_EN_ROUTE', 'FALSE', 'NOTIFY', 'แจ้งลูกค้าเมื่อคนขับกด "กำลังเดินทางไปโรงโม่"'],
    // ---- Feature Flags ----
    ['ENABLE_STORE_DELIVERY', 'FALSE', 'FEATURE_FLAG', 'เปิดบริการจัดส่งหินโดยรถของร้าน (อนาคต)'],
    ['ENABLE_LOYALTY_POINTS', 'FALSE', 'FEATURE_FLAG', 'เปิดระบบสะสมคะแนนสมาชิก (อนาคต)'],
    // ---- เกณฑ์เวลาทริกเกอร์ ----
    ['PAYMENT_REMINDER_HOURS', '4', 'TRIGGER', 'ชั่วโมงหลังยืนยันออเดอร์ที่จะเริ่มเตือนชำระเงิน'],
    ['PAYMENT_REMINDER_MAX', '3', 'TRIGGER', 'จำนวนครั้งสูงสุดที่เตือนชำระเงินต่อออเดอร์'],
    ['OVERDUE_GRACE_HOURS', '1', 'TRIGGER', 'ชั่วโมงผ่อนผันหลังเลยช่วงเวลานัดรับ ก่อนแจ้งแอดมินว่ารถไม่มา'],
    // ---- การสั่งซื้อ ----
    ['TIME_SLOTS', '07:00-09:00,09:00-11:00,11:00-13:00,13:00-15:00,15:00-17:00', 'ORDER', 'ช่วงเวลานัดรับหิน (คั่นด้วย ,)'],
    ['ORDER_ADVANCE_DAYS_MAX', '14', 'ORDER', 'สั่งล่วงหน้าได้สูงสุดกี่วัน'],
    ['DEFAULT_TRUCK_CAPACITY', '30', 'ORDER', 'ความจุรถตั้งต้น (ตัน/เที่ยว) ที่ระบบใช้ช่วยแบ่งเที่ยวรถ เมื่อยังไม่รู้ว่ารถคันนั้นบรรทุกได้กี่ตัน'],
    ['MAX_TRIPS_PER_ORDER', '30', 'ORDER', 'จำนวนเที่ยวรถสูงสุดต่อ 1 ออเดอร์ (เกินกว่านี้ให้แยกออเดอร์)'],
    ['ISSUE_INVOICE_ON_CONFIRM', 'TRUE', 'ORDER', 'TRUE = ออก PDF ใบแจ้งหนี้/วางบิล เมื่อแอดมินยืนยันออเดอร์'],
    ['ALLOW_ABBREVIATED_TAX_INVOICE', 'TRUE', 'ORDER', 'TRUE = ลูกค้าเลือกใบกำกับภาษีอย่างย่อได้ (ไม่ต้องกรอกชื่อ-ที่อยู่ผู้ซื้อ) | FALSE = ทุกออเดอร์ต้องเป็นใบกำกับภาษีเต็มรูป — ใบกำกับภาษีอย่างย่อออกได้เฉพาะกิจการค้าปลีก (มาตรา 86/6) ควรให้ผู้ทำบัญชียืนยัน'],
    ['ENABLE_DRIVER_LOCATION', 'TRUE', 'ORDER', 'TRUE = บัตรคิวคนขับมีปุ่มขออนุญาตแชร์ตำแหน่งรถระหว่างเดินทางมาโรงโม่ (คนขับเลือกไม่แชร์ได้ และหยุดแชร์ได้ทุกเมื่อ) แอดมินและโรงโม่เห็นระยะทางของรถที่กำลังมา | FALSE = ไม่ขอตำแหน่ง'],
    ['ENABLE_EMAIL_LOGIN', 'TRUE', 'ORDER', 'TRUE = ลูกค้าสมัคร/เข้าสู่ระบบด้วยอีเมล (รับรหัส 6 หลัก ไม่ต้องตั้งรหัสผ่าน)'],
    ['ENABLE_GUEST_RECALL', 'TRUE', 'ORDER', 'TRUE = ลูกค้าที่ไม่ได้เป็นสมาชิกดึงข้อมูลและประวัติเดิมได้ด้วย เบอร์โทร + ทะเบียนรถที่เคยใช้ (หรือรหัสออเดอร์เดิม) | FALSE = ต้องสมัครสมาชิกเท่านั้น'],
    ['ALLOW_PAY_ON_PICKUP', 'TRUE', 'PAYMENT', 'TRUE = ลูกค้าเลือก "จ่ายที่โรงโม่เมื่อรับหิน" ได้ (ปล่อยคิวหลังแอดมินยืนยัน เก็บเงินหลังชั่งหนัก) | FALSE = ต้องโอนก่อนเข้ารับหินเท่านั้น (แอดมินยังเปลี่ยนให้รายออเดอร์ได้)'],
    ['SLIP_AUTO_READ', 'TRUE', 'PAYMENT', 'TRUE = อ่านยอดเงินและวันเวลาจากรูปสลิปอัตโนมัติ (OCR ของ Google Drive ในบัญชีร้าน) เพื่อช่วยกรอก — ไม่ใช่การยืนยันกับธนาคาร แอดมินยังต้องตรวจยอดเข้าบัญชี'],
    ['ALLOW_DEPOSIT', 'TRUE', 'PAYMENT', 'TRUE = ลูกค้าเลือก "โอนมัดจำก่อน" ได้ (ได้รับมัดจำแล้วจึงปล่อยคิว ส่วนที่เหลือเก็บที่โรงโม่ตามน้ำหนักจริง)'],
    ['DEPOSIT_PERCENT', '30', 'PAYMENT', 'มัดจำกี่ % ของยอดโดยประมาณ (ระบบปัดขึ้นเป็นหลักร้อย แอดมินแก้ยอดมัดจำของแต่ละออเดอร์ได้ตอนยืนยัน) | 0 = ปิดการมัดจำ'],
    ['DEFAULT_PAYMENT_TERMS', 'ON_PICKUP', 'PAYMENT', 'วิธีชำระเงินที่เลือกไว้ให้ในหน้าสั่งซื้อ: DEPOSIT = โอนมัดจำก่อน | ON_PICKUP = จ่ายที่โรงโม่เมื่อรับหิน | BEFORE = โอนก่อนเข้ารับหิน'],
    ['CHARGE_BY_ACTUAL_WEIGHT', 'TRUE', 'PAYMENT', 'TRUE = คิดค่าหินตามน้ำหนักสุทธิที่ชั่งได้จริงของแต่ละเที่ยว (สั่ง 30 ตัน ชั่งได้ 31.2 คิด 31.2) | FALSE = คิดตามจำนวนที่สั่ง'],
    ['QUARRY_COLLECTS_PAYMENT', 'TRUE', 'PAYMENT', 'TRUE = หน้าโรงโม่แสดงยอดที่ต้องเก็บจากคนขับ และกด "รับเงินแล้ว" ได้ | FALSE = หน้าโรงโม่เห็นเพียงสถานะ ชำระแล้ว/ยังไม่ชำระ (ไม่เห็นตัวเลข) แอดมินเป็นผู้บันทึกรับเงิน'],
    ['PAYMENT_TOLERANCE_BAHT', '1', 'PAYMENT', 'ส่วนต่างไม่เกินกี่บาทให้ถือว่าชำระครบ (ปัดเศษ)'],
    ['PAYMENT_OVERDUE_HOURS', '2', 'PAYMENT', 'รถชั่งน้ำหนักออกไปแล้วยังไม่ได้รับเงินเกินกี่ชั่วโมง ให้แจ้งเตือนแอดมิน (วันละครั้งต่อออเดอร์)'],
    ['WEIGHT_VARIANCE_ALERT_PCT', '3', 'ORDER', 'แจ้งเตือนแอดมินเมื่อน้ำหนักสุทธิจริงต่างจากปริมาณที่สั่งเกินกี่ %'],
    // ---- CRM ----
    ['VIP_MIN_ORDERS', '10', 'CRM', 'จำนวนออเดอร์สะสมขั้นต่ำที่นับเป็น VIP'],
    ['VIP_MIN_SPENT', '500000', 'CRM', 'ยอดซื้อสะสมขั้นต่ำ (บาท) ที่นับเป็น VIP'],
    // ---- คะแนนสะสม (อนาคต) ----
    ['POINTS_BAHT_PER_POINT', '100', 'LOYALTY', 'ยอดซื้อกี่บาทได้ 1 คะแนน'],
    // ---- บริการจัดส่ง (อนาคต) ----
    ['DELIVERY_FEE_BASE', '500', 'DELIVERY', 'ค่าขนส่งขั้นต่ำต่อเที่ยว (บาท)'],
    ['DELIVERY_FEE_PER_KM', '35', 'DELIVERY', 'ค่าขนส่งต่อกิโลเมตร (บาท)'],
    ['DELIVERY_ROAD_FACTOR', '1.3', 'DELIVERY', 'ตัวคูณแปลงระยะเส้นตรงเป็นระยะถนนโดยประมาณ'],
    // ---- เลขรันเอกสาร ----
    ['DOC_PREFIX_INVOICE', 'IV', 'DOC_RUNNING', 'คำนำหน้าเลขที่ใบแจ้งหนี้/วางบิล (รูปแบบ IV + ปี พ.ศ. 2 หลัก + เดือน + ลำดับ 3 หลัก เช่น IV6911001)'],
    ['DOC_PREFIX_RECEIPT', 'RE', 'DOC_RUNNING', 'คำนำหน้าเลขที่ใบเสร็จรับเงิน/ใบกำกับภาษี เช่น RE6911001'],
    ['DOC_PREFIX_PICKUP_ORDER', 'SO', 'DOC_RUNNING', 'คำนำหน้าเลขที่ใบสั่งของ'],
    ['DOC_PREFIX_QUARRY_DISPATCH', 'QD', 'DOC_RUNNING', 'คำนำหน้าเลขที่ใบแจ้งคิวโรงโม่'],
    ['DOC_PREFIX_DELIVERY_NOTE', 'DN', 'DOC_RUNNING', 'คำนำหน้าเลขที่ใบส่งสินค้า'],
    ['DOC_SEQ_INVOICE', '', 'DOC_RUNNING', 'เลขรันล่าสุด (ระบบจัดการเอง รูปแบบ yyMM:ลำดับ)'],
    ['DOC_SEQ_RECEIPT', '', 'DOC_RUNNING', 'เลขรันล่าสุด (ระบบจัดการเอง)'],
    ['DOC_SEQ_PICKUP_ORDER', '', 'DOC_RUNNING', 'เลขรันล่าสุด (ระบบจัดการเอง)'],
    ['DOC_SEQ_QUARRY_DISPATCH', '', 'DOC_RUNNING', 'เลขรันล่าสุด (ระบบจัดการเอง)'],
    ['DOC_SEQ_DELIVERY_NOTE', '', 'DOC_RUNNING', 'เลขรันล่าสุด (ระบบจัดการเอง)'],
    ['CUSTOMER_CODE_SEQ', '0', 'DOC_RUNNING', 'เลขรันรหัสลูกค้าล่าสุด (C0001, C0002, ...)'],
    // ---- ตัวแปร Template เอกสาร ----
    ['TPL_RECEIPT_FOOTER', 'ขอบคุณที่ใช้บริการ', 'TEMPLATE', 'ข้อความท้ายใบเสร็จ'],
    ['TPL_PICKUP_NOTE', 'กรุณาแสดงเอกสารนี้หรือบัตรคิวดิจิทัล (QR Code) ต่อเจ้าหน้าที่หน้าโรงโม่', 'TEMPLATE', 'หมายเหตุท้ายใบสั่งของ'],
    ['QR_API_URL', 'https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=4&data=', 'TEMPLATE', 'บริการสร้างรูป QR สำหรับพิมพ์ลง PDF (เว้นว่าง = ไม่พิมพ์ QR) ส่งเฉพาะรหัสออเดอร์เท่านั้น']
  ];
  rows.forEach(function (r) { Settings.ensure(r[0], r[1], r[2], r[3]); });
}

/* ----------------------------------------------------------------------------
 * 3) โฟลเดอร์ Google Drive
 * -------------------------------------------------------------------------- */
function setupDriveFolders() {
  var root = null;
  var rootId = Settings.get('DRIVE_ROOT_ID', '');
  if (rootId) {
    try {
      root = DriveApp.getFolderById(rootId);
      if (root.isTrashed()) root = null;
    } catch (e) { root = null; }
  }
  if (!root) {
    root = DriveApp.createFolder('W_PAT_Stone_System');
    Settings.set('DRIVE_ROOT_ID', root.getId(), 'DRIVE', 'โฟลเดอร์หลัก W_PAT_Stone_System');
  }
  Object.keys(DRIVE_FOLDERS).forEach(function (k) {
    var name = DRIVE_FOLDERS[k];
    var it = root.getFoldersByName(name);
    var f = it.hasNext() ? it.next() : root.createFolder(name);
    Settings.set('DRIVE_FOLDER_' + k, f.getId(), 'DRIVE', 'Folder ID ของ ' + name);
  });
  return root.getUrl();
}

/* ----------------------------------------------------------------------------
 * 4) ข้อมูลหลักตัวอย่าง + บัญชีผู้ใช้เริ่มต้น (สร้างเฉพาะเมื่อชีตยังว่าง)
 * -------------------------------------------------------------------------- */
function seedMasterData_() {
  var creds = [];
  var quarryId = '';

  if (Db.all(SHEET.QUARRIES).length === 0) {
    quarryId = 'QRY-001';
    Db.insert(SHEET.QUARRIES, {
      quarry_id: quarryId,
      name: 'โรงโม่หินตัวอย่าง (แก้ไขเป็นข้อมูลจริง)',
      address: 'ระบุที่อยู่โรงโม่',
      lat: '14.5289', lng: '100.9103',
      google_maps_url: 'https://www.google.com/maps/search/?api=1&query=14.5289,100.9103',
      contact_name: 'เจ้าหน้าที่โรงโม่', contact_phone: '',
      operating_hours: 'จันทร์–เสาร์ 07:00–17:00 น.',
      truck_rules: 'คลุมผ้าใบทุกคัน • จำกัดความเร็วในลาน 20 กม./ชม. • สวมหมวกนิรภัยเมื่อลงจากรถ • ห้ามบรรทุกเกินพิกัด',
      is_active: 'TRUE'
    });
  } else {
    quarryId = Db.all(SHEET.QUARRIES)[0].quarry_id;
  }

  if (Db.all(SHEET.PRODUCTS).length === 0) {
    // รหัสสินค้าจริงจากไฟล์ "แบบฟอร์มการค้า" (ราคา1-ราคา4 ยังไม่ได้กำหนด — กรอกในหน้าแอดมินหรือในชีตนี้)
    var samples = [
      ['R01', 'หิน 1/2', 'หินก่อสร้าง', '', 'งานคอนกรีตและงานก่อสร้างทั่วไป'],
      ['R02', 'หิน 3/4', 'หินก่อสร้าง', '3/4 นิ้ว', 'ผสมคอนกรีตโครงสร้างทั่วไป เสา คาน พื้น'],
      ['R03', 'หิน 3/8', 'หินก่อสร้าง', '3/8 นิ้ว', 'ผสมคอนกรีตงานบาง งานแอสฟัลต์ งานบล็อก'],
      ['R04', 'หินคลุก', 'หินถม/รองพื้น', 'คละขนาด', 'รองพื้นถนน ลานจอดรถ บดอัดแน่นได้ดี'],
      ['R05', 'หินฝุ่น', 'หินถม/รองพื้น', 'ละเอียด', 'ปรับระดับ ปูบล็อก ผสมแอสฟัลต์'],
      ['R06', 'หินลิปแลป', 'หินพิเศษ', '', 'เรียงกันน้ำเซาะ ป้องกันตลิ่งและลาดคันทาง'],
      ['R07', 'หินใหญ่', 'หินพิเศษ', '', 'งานถม งานเขื่อน ฐานราก']
    ];
    samples.forEach(function (s, i) {
      Db.insert(SHEET.PRODUCTS, {
        product_id: 'PRD-' + s[0], sku: s[0], name: s[1], category: s[2], size_spec: s[3], unit: 'ตัน',
        price_per_unit: 0, min_order: 1, quarry_id: quarryId,
        image_drive_id: '', image_url: '', is_active: 'TRUE', is_deleted: 'FALSE',
        updated_at: nowStr_(), description: s[4], cost_per_unit: '', sort_order: i + 1,
        price_2: '', price_3: '', price_4: ''
      });
    });
  }

  if (Db.all(SHEET.USERS).length === 0) {
    var seedUsers = [
      { username: 'admin', full_name: 'ผู้บริหาร (Super Admin)', role: ROLE.SUPER_ADMIN, quarry_id: '' },
      { username: 'coordinator', full_name: 'แอดมินประสานงาน', role: ROLE.COORDINATOR, quarry_id: '' },
      { username: 'quarry01', full_name: 'เจ้าหน้าที่โรงโม่ 1', role: ROLE.QUARRY_STAFF, quarry_id: quarryId }
    ];
    seedUsers.forEach(function (u) {
      var pw = randCode_(10);
      var salt = Auth.makeSalt();
      Db.insert(SHEET.USERS, {
        user_id: newId_('USR'), username: u.username, password_hash: Auth.hash(pw, salt), salt: salt,
        full_name: u.full_name, role: u.role, quarry_id: u.quarry_id, phone: '', line_user_id: '',
        is_active: 'TRUE', last_login_at: ''
      });
      creds.push({ role: u.role, username: u.username, password: pw });
    });
  }

  if (Db.all(SHEET.FAQ).length === 0) {
    var faqs = [
      ['ราคา', 'CONTAINS', 'FLEX', '{{PRICE_CAROUSEL}}'],
      ['เช็กราคา', 'CONTAINS', 'FLEX', '{{PRICE_CAROUSEL}}'],
      ['แผนที่', 'CONTAINS', 'LOCATION', '{{QUARRY_LOCATIONS}}'],
      ['โรงโม่', 'CONTAINS', 'LOCATION', '{{QUARRY_LOCATIONS}}'],
      ['เวลาเปิด', 'CONTAINS', 'TEXT', '{{QUARRY_HOURS}}'],
      ['เปิดกี่โมง', 'CONTAINS', 'TEXT', '{{QUARRY_HOURS}}'],
      ['วิธีสั่ง', 'CONTAINS', 'TEXT', 'ขั้นตอนสั่งซื้อหิน 🪨\n1) กดเมนู "สั่งซื้อหินก่อสร้าง" เลือกชนิดและปริมาณ\n2) รอแอดมินยืนยันออเดอร์และยอดชำระ\n3) โอนเงินแล้วอัปโหลดสลิปในลิงก์ติดตาม\n4) รับใบเสร็จ + ใบสั่งของ แล้วแชร์ลิงก์บัตรคิวให้คนขับรถ\n5) นำรถเข้ารับหินที่โรงโม่ตามวันเวลานัด'],
      ['สวัสดี', 'CONTAINS', 'TEXT', 'สวัสดีครับ 🙏 W PAT CO., LTD. ยินดีให้บริการ\nพิมพ์ "ราคา" เพื่อดูราคาหินล่าสุด หรือพิมพ์รหัสออเดอร์ (WP-xxxxxx-xxxxx) เพื่อเช็กสถานะได้เลยครับ']
    ];
    faqs.forEach(function (f, i) {
      Db.insert(SHEET.FAQ, {
        faq_id: 'FAQ-' + ('00' + (i + 1)).slice(-3), keyword: f[0], match_type: f[1],
        reply_type: f[2], reply_payload: f[3], is_active: 'TRUE'
      });
    });
  }
  return creds;
}

/* ----------------------------------------------------------------------------
 * 5) Time-based & Sheet Triggers
 * -------------------------------------------------------------------------- */
function setupAutoTriggers() {
  var handlers = ['jobPaymentReminder', 'jobPickupMorningAlert', 'jobQuarryTomorrowSummary', 'jobStuckOrderDetector', 'jobCleanupSessions', 'onSheetEdit'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  // Payment Reminder — ทุก 1 ชั่วโมง
  ScriptApp.newTrigger('jobPaymentReminder').timeBased().everyHours(1).create();
  // Pickup Morning Alert — ทุกวัน 07:00 น.
  ScriptApp.newTrigger('jobPickupMorningAlert').timeBased().atHour(7).nearMinute(0).everyDays(1).inTimezone(APP.TZ).create();
  // สรุปคิววันพรุ่งนี้ให้โรงโม่เตรียมหิน — ทุกวัน 17:00 น.
  ScriptApp.newTrigger('jobQuarryTomorrowSummary').timeBased().atHour(17).nearMinute(0).everyDays(1).inTimezone(APP.TZ).create();
  // Stuck/Overdue Detector — ทุก 2 ชั่วโมง
  ScriptApp.newTrigger('jobStuckOrderDetector').timeBased().everyHours(2).create();
  // ล้าง Session หมดอายุ — ทุกวัน 03:00 น.
  ScriptApp.newTrigger('jobCleanupSessions').timeBased().atHour(3).everyDays(1).inTimezone(APP.TZ).create();
  // Sheet Sync — เมื่อมีการแก้ไขชีตโดยตรง
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(Db.ss()).onEdit().create();
  return ScriptApp.getProjectTriggers().length;
}

/* ----------------------------------------------------------------------------
 * เครื่องมือดูแลระบบ (รันจากหน้า Apps Script Editor)
 * -------------------------------------------------------------------------- */

/** ตั้งรหัสผ่านใหม่ให้พนักงาน เช่น resetStaffPassword('admin', 'MyNewPass#2025') */
function resetStaffPassword(username, newPassword) {
  if (!username || !newPassword || String(newPassword).length < 8) {
    throw new Error('ต้องระบุ username และรหัสผ่านใหม่อย่างน้อย 8 ตัวอักษร');
  }
  var user = Db.findOne(SHEET.USERS, 'username', String(username).toLowerCase());
  if (!user) throw new Error('ไม่พบผู้ใช้ ' + username);
  Db.update(SHEET.USERS, 'user_id', user.user_id, Auth.staffPasswordPatch(newPassword));
  Auth.revokeUserSessions(user.user_id);
  Logger.log('ตั้งรหัสผ่านใหม่ให้ ' + username + ' เรียบร้อย');
}

/**
 * ลืมรหัสผ่านแอดมิน: เลือกฟังก์ชันนี้ในหน้า Editor แล้วกด Run (ไม่ต้องแก้โค้ด)
 * ระบบสุ่มรหัสใหม่ให้ แสดงใน "บันทึกการดำเนินการ" และออกจากระบบทุกเครื่องของบัญชี admin
 */
function resetAdminPassword() {
  var pw = newToken_().slice(0, 12);
  resetStaffPassword('admin', pw);
  Auth.clearFail('staff:admin');
  Logger.log('ชื่อผู้ใช้: admin   รหัสผ่านใหม่: ' + pw + '   (ล็อกอินแล้วเปลี่ยนเป็นรหัสของคุณเองทันที)');
}

/**
 * อีเมลลืมรหัสผ่านไม่มา: เลือกฟังก์ชันนี้ในหน้า Editor แล้วกด Run
 * บอกว่ารหัสของ admin จะส่งไปที่ไหน แล้วส่งอีเมลทดสอบไปที่นั่น 1 ฉบับ (ดูผลในบันทึกการดำเนินการ)
 */
function checkAdminEmail() {
  var out = [], u = Db.findOne(SHEET.USERS, 'username', 'admin');
  out.push(u ? '✅ พบบัญชี admin บทบาท ' + u.role + (isTrue_(u.is_active) ? '' : ' — ❌ ถูกปิดใช้งาน') : '❌ ไม่พบบัญชี admin ในชีต ' + SHEET.USERS);
  var own = u ? VerifiedEmail.of(u) : '', to = own || (u && u.role === ROLE.SUPER_ADMIN ? Recovery.ownerEmail_() : '');
  if (u && u.email && !own) out.push('⚠️ อีเมลในชีตยังไม่ผ่านการยืนยัน จึงไม่ถูกใช้ (ผูกที่หน้าแอดมิน > ตั้งค่า > บัญชีของฉัน)');
  out.push(to ? '✅ รหัสจะส่งไปที่ ' + to + (own ? ' (ผูกไว้กับบัญชี)' : ' (ช่องทางสำรอง)') : '❌ ไม่มีอีเมลปลายทาง — ตั้ง Script Property ชื่อ ADMIN_EMAIL');
  try {
    var q = MailApp.getRemainingDailyQuota();
    out.push((q > MAIL_RESERVE ? '✅' : '❌') + ' โควตาอีเมลวันนี้เหลือ ' + q + ' ฉบับ (ต้องเหลือเกิน ' + MAIL_RESERVE + ')');
    if (to && q > MAIL_RESERVE) {
      MailApp.sendEmail({ to: to, name: 'W PAT', subject: 'ทดสอบอีเมล W PAT', body: 'ถ้าเห็นข้อความนี้ ระบบส่งรหัสลืมรหัสผ่านมาที่อีเมลนี้ได้' });
      out.push('✅ ส่งอีเมลทดสอบแล้ว (ถ้าไม่เห็น ดูในอีเมลขยะ)');
    }
  } catch (e) { out.push('❌ ส่งอีเมลไม่ได้: ' + e); }
  Logger.log(out.join('\n'));
  return out.join('\n');
}

/** ตรวจสุขภาพระบบ: ชีต, ค่าตั้งต้นสำคัญ, ค่าลับ, Triggers */
function healthCheck() {
  var out = [];
  var ss = Db.ss();
  Object.keys(SCHEMA).forEach(function (n) {
    out.push((ss.getSheetByName(n) ? '✅' : '❌') + ' ชีต ' + n);
  });
  ['BASE_URL', 'BANK_ACCOUNT_NO', 'DRIVE_ROOT_ID', 'COMPANY_NAME'].forEach(function (k) {
    out.push((Settings.get(k, '') ? '✅' : '⚠️ ยังไม่ได้กรอก') + ' Settings.' + k);
  });
  ['PASSWORD_PEPPER', 'WEBHOOK_SECRET', 'LINE_CHANNEL_ACCESS_TOKEN', 'LINE_CHANNEL_SECRET'].forEach(function (k) {
    out.push((Secrets.get(k) ? '✅' : '⚠️ ยังไม่ได้ตั้ง') + ' Script Property: ' + k);
  });
  out.push('⏱ Triggers ที่ติดตั้ง: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '));
  var msg = out.join('\n');
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* no UI */ }
  return msg;
}


/* ===================== gas/SlipService.gs ===================== */
/**
 * ============================================================================
 *  SlipService.gs — อ่านข้อมูลจากสลิปโอนเงิน เพื่อช่วยกรอกและช่วยตรวจ
 * ============================================================================
 *  สิ่งที่ระบบทำได้เอง (ไม่ต้องพึ่งบริการภายนอก)
 *    1) QR บนสลิป (mini QR ของธนาคารไทย) → ธนาคารผู้โอน + เลขอ้างอิงรายการ
 *       หน้าเว็บอ่าน QR จากรูปแล้วส่งข้อความใน QR มาพร้อมรูป (p.slip_qr)
 *    2) เลขอ้างอิงซ้ำกับสลิปที่เคยแนบ → เตือนแอดมินว่า "สลิปนี้เคยใช้แล้ว"
 *    3) อ่านตัวอักษรในรูป (OCR ของ Google Drive ในบัญชีของร้านเอง) → ยอดเงิน วันเวลาโอน
 *       และดูว่าเลขบัญชีผู้รับที่เห็นในสลิปเข้ากับบัญชีของร้านหรือไม่
 *
 *  สิ่งที่ระบบ "ไม่ได้" ทำ: ยืนยันกับธนาคารว่าเงินเข้าจริง — QR ในสลิปไม่มียอดเงิน และรูปสลิปปลอมแปลงได้
 *  ผลการอ่านจึงเป็นตัวช่วยกรอก/ตัวเตือนเท่านั้น แอดมินยังต้องตรวจยอดเข้าบัญชีก่อนกดยืนยันรับเงิน
 *  (ถ้าต้องการยืนยันกับธนาคารอัตโนมัติ ต้องต่อบริการตรวจสลิปที่เชื่อมกับธนาคาร ซึ่งมีค่าใช้จ่ายและต้องมีบัญชีผู้ใช้ของร้าน)
 *
 *  ค่าตั้ง SLIP_AUTO_READ = FALSE ปิดการอ่านตัวอักษร (ข้อ 3) — QR และการตรวจซ้ำยังทำงาน
 *  ข้อความที่อ่านได้จากสลิปไม่ถูกเก็บ เก็บเฉพาะ ยอดเงิน เวลา ธนาคาร และเลขอ้างอิง
 */

var SLIP_BANKS = {
  '002': 'กรุงเทพ', '004': 'กสิกรไทย', '006': 'กรุงไทย', '011': 'ทีทีบี', '014': 'ไทยพาณิชย์', '022': 'ซีไอเอ็มบี ไทย',
  '024': 'ยูโอบี', '025': 'กรุงศรีอยุธยา', '030': 'ออมสิน', '033': 'อาคารสงเคราะห์', '034': 'ธ.ก.ส.', '067': 'ทิสโก้',
  '069': 'เกียรตินาคินภัทร', '070': 'ไอซีบีซี (ไทย)', '071': 'ไทยเครดิต', '073': 'แลนด์ แอนด์ เฮ้าส์'
};

var SlipReader = {

  /** ตัวอ่านตัวอักษรแทนที่ (ใช้ในโหมดเดโม/ชุดทดสอบ ซึ่งไม่มี Google Drive จริง) */
  _ocrHook: null,

  ocrEnabled: function () { return isTrue_(Settings.get('SLIP_AUTO_READ', 'TRUE')); },

  /** แกะข้อมูลแบบ tag(2) + ความยาว(2) + ค่า — คืน null ถ้ารูปแบบไม่ถูก */
  tlv_: function (s) {
    var out = {}, i = 0;
    s = String(s || '');
    while (i < s.length) {
      var tag = s.substr(i, 2), len = parseInt(s.substr(i + 2, 2), 10);
      if (!/^\d{2}$/.test(tag) || isNaN(len) || i + 4 + len > s.length) return null;
      out[tag] = s.substr(i + 4, len);
      i += 4 + len;
    }
    return out;
  },

  /** ข้อความใน QR ของสลิป → { ref, bank_code, bank } | null ถ้าไม่ใช่ QR ของสลิปโอนเงิน */
  parseQr: function (text) {
    text = String(text || '').trim();
    if (text.length < 30 || text.length > 200) return null;
    var top = this.tlv_(text);
    if (!top || !top['00']) return null;
    var sub = this.tlv_(top['00']);
    if (!sub || !/^\d{3}$/.test(sub['01'] || '') || !/^[A-Za-z0-9]{10,40}$/.test(sub['02'] || '')) return null;
    return { ref: sub['02'], bank_code: sub['01'], bank: SLIP_BANKS[sub['01']] || ('ธนาคารรหัส ' + sub['01']) };
  },

  /** ข้อความที่อ่านได้จากรูปสลิป → { amount, time, account_match } (หาไม่เจอ = 0 / '' / null — ไม่เดา) */
  parseText: function (text) {
    var out = { amount: 0, time: '', account_match: null };
    text = String(text || '').replace(/ /g, ' ').replace(/[๐-๙]/g, function (d) { return String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)); });
    if (!text.trim()) return out;
    var lines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l; });

    // ---- ยอดเงิน: ตัวเลขทศนิยม 2 ตำแหน่งที่มีป้าย "จำนวน/ยอดเงิน/Amount" (ไม่นับค่าธรรมเนียมและยอดคงเหลือ) ----
    var KEY = /(จำนวน|จํานวน|ยอดเงิน|ยอดโอน|ยอดชำระ|ยอดชําระ|amount|total)/i;
    var BAD = /(ธรรมเนียม|fee|คงเหลือ|balance|available|ใช้ได้)/i;
    var keyed = [], unit = [];
    lines.forEach(function (line, i) {
      var re = /(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)/g, m;
      while ((m = re.exec(line))) {
        var v = Number(m[1].replace(/,/g, '') + '.' + m[2]);
        if (!(v > 0) || v > 50000000) continue;
        var own = KEY.test(line) || BAD.test(line);
        var label = own ? line : (lines[i - 1] || '');   // ป้ายอยู่บรรทัดเดียวกัน หรือบรรทัดก่อนหน้า
        if (BAD.test(label)) continue;
        if (KEY.test(label)) keyed.push(v);
        else if (/^\s*(บาท|thb|baht)/i.test(line.slice(m.index + m[0].length))) unit.push(v);
      }
    });
    out.amount = keyed.length ? keyed[0] : (unit.length === 1 ? unit[0] : 0);

    // ---- วันเวลาโอน ----
    var months = [
      ['ม\\.?\\s?ค\\.?|มกราคม|jan[a-z]*'], ['ก\\.?\\s?พ\\.?|กุมภาพันธ์|feb[a-z]*'], ['มี\\.?\\s?ค\\.?|มีนาคม|mar[a-z]*'],
      ['เม\\.?\\s?ย\\.?|เมษายน|apr[a-z]*'], ['พ\\.?\\s?ค\\.?|พฤษภาคม|may'], ['มิ\\.?\\s?ย\\.?|มิถุนายน|jun[a-z]*'],
      ['ก\\.?\\s?ค\\.?|กรกฎาคม|jul[a-z]*'], ['ส\\.?\\s?ค\\.?|สิงหาคม|aug[a-z]*'], ['ก\\.?\\s?ย\\.?|กันยายน|sep[a-z]*'],
      ['ต\\.?\\s?ค\\.?|ตุลาคม|oct[a-z]*'], ['พ\\.?\\s?ย\\.?|พฤศจิกายน|nov[a-z]*'], ['ธ\\.?\\s?ค\\.?|ธันวาคม|dec[a-z]*']
    ];
    var flat = lines.join(' \n ');
    var best = null;
    function consider(idx, end, d, mo, y) {
      d = Number(d); mo = Number(mo); y = Number(y);
      if (y < 100) y = y >= 43 ? 1957 + y : 2000 + y;   // 69 = พ.ศ. 2569 | 26 = ค.ศ. 2026
      else if (y > 2400) y -= 543;
      if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2015 && y <= 2100)) return;
      if (!best || idx < best.idx) best = { idx: idx, end: end, d: d, mo: mo, y: y };
    }
    months.forEach(function (mm, i) {
      var re = new RegExp('(\\d{1,2})\\s*(?:' + mm[0] + ')\\.?,?\\s*(\\d{4}|\\d{2})(?!\\d)', 'gi'), m;
      while ((m = re.exec(flat))) consider(m.index, m.index + m[0].length, m[1], i + 1, m[2]);
    });
    var reNum = /(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4}|\d{2})(?!\d)/g, mn;
    while ((mn = reNum.exec(flat))) consider(mn.index, mn.index + mn[0].length, mn[1], mn[2], mn[3]);
    if (best) {
      var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
      out.time = best.y + '-' + p2(best.mo) + '-' + p2(best.d);
      var tm = flat.slice(best.end, best.end + 40).match(/(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([AaPp])\.?[Mm])?/);
      if (tm && Number(tm[1]) < 24 && Number(tm[2]) < 60) {
        var hh = Number(tm[1]);
        if (tm[3]) hh = hh % 12 + (/p/i.test(tm[3]) ? 12 : 0);   // 3:41 PM → 15:41
        out.time += ' ' + p2(hh) + ':' + tm[2];
      }
    }

    // ---- เลขบัญชีผู้รับ: สลิปปิดบางหลักไว้ (xxx-x-x1234-x) → เทียบเฉพาะหลักที่มองเห็นกับบัญชีของร้าน ----
    var acct = String(Settings.get('BANK_ACCOUNT_NO', '')).replace(/\D/g, '');
    if (acct.length >= 8) {
      var masked = 0, hit = false;
      (text.match(/[xX×*\d][xX×*\d\- ]{6,24}[xX×*\d]/g) || []).forEach(function (tok) {
        var c = tok.replace(/[\- ]/g, '');
        if (c.length !== acct.length) return;
        var digits = c.replace(/\D/g, '').length;
        if (digits < 3 || (digits === c.length && c !== acct)) return;   // เลขล้วนที่ไม่ใช่บัญชีร้าน = เลขอื่น (เบอร์โทร/เลขอ้างอิง)
        masked++;
        var same = true;
        for (var k = 0; k < c.length; k++) if (/\d/.test(c[k]) && c[k] !== acct[k]) { same = false; break; }
        if (same) hit = true;
      });
      out.account_match = hit ? true : (masked ? false : null);
    }
    return out;
  },

  /**
   * อ่านตัวอักษรจากรูปด้วย OCR ของ Google Drive: อัปโหลดรูปเป็น Google Docs ชั่วคราว → ดึงข้อความ → ลบทิ้ง
   * ใช้ Drive ของบัญชีร้านเอง ไม่ส่งรูปให้บริการภายนอก | ล้มเหลว = คืน '' (ไม่ขวางการแนบสลิป)
   */
  ocrText_: function (bytes, mime) {
    if (this._ocrHook) return String(this._ocrHook(bytes, mime) || '');
    if (typeof ScriptApp === 'undefined' || typeof ScriptApp.getOAuthToken !== 'function') return '';
    var auth = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
    var boundary = 'wpat' + Utilities.getUuid().replace(/-/g, '');
    var meta = JSON.stringify({ name: 'SLIP_OCR_TMP_' + Date.now(), mimeType: 'application/vnd.google-apps.document' });
    var head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
      '\r\n--' + boundary + '\r\nContent-Type: ' + mime + '\r\n\r\n';
    var payload = Utilities.newBlob(head).getBytes().concat(bytes).concat(Utilities.newBlob('\r\n--' + boundary + '--').getBytes());
    var up = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=th&fields=id', {
      method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload: payload, headers: auth, muteHttpExceptions: true
    });
    if (up.getResponseCode() >= 300) {
      console.warn('OCR สลิป: อัปโหลดไม่สำเร็จ ' + up.getResponseCode() + ' ' + String(up.getContentText()).slice(0, 300));
      return '';
    }
    var id = JSON.parse(up.getContentText()).id;
    try {
      var txt = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=text/plain', { headers: auth, muteHttpExceptions: true });
      return txt.getResponseCode() < 300 ? txt.getContentText('UTF-8') : '';
    } finally {
      try {
        var del = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id, { method: 'delete', headers: auth, muteHttpExceptions: true });
        if (del.getResponseCode() >= 300) DriveApp.getFileById(id).setTrashed(true);
      } catch (e) { console.warn('OCR สลิป: ลบไฟล์ชั่วคราวไม่สำเร็จ ' + e); }
    }
  },

  /**
   * อ่านสลิป 1 ใบ — opt: { base64, mime, qr }
   * คืน { read, qr, ref, bank, amount, time, account_match, ocr }
   */
  read: function (opt) {
    var out = { read: true, qr: false, ref: '', bank: '', amount: 0, time: '', account_match: null, ocr: false };
    var q = this.parseQr(opt.qr);
    if (q) { out.qr = true; out.ref = q.ref; out.bank = q.bank; }
    if (this.ocrEnabled() && opt.base64) {
      try {
        var img = DriveSvc.decodeImage(opt.base64, opt.mime);
        var text = this.ocrText_(img.bytes, img.mime);
        if (text && text.trim()) {
          var t = this.parseText(text);
          out.ocr = true;
          out.amount = t.amount;
          out.time = t.time;
          out.account_match = t.account_match;
        }
      } catch (e) {
        console.warn('อ่านสลิปอัตโนมัติไม่สำเร็จ: ' + (e && e.message || e));
      }
    }
    return out;
  },

  /** คอลัมน์ของ Payments ที่ได้จากการอ่านสลิป */
  fields: function (r) {
    if (!r || !r.read) return {};
    var flags = ['READ'];
    if (r.qr) flags.push('QR');
    if (r.ocr) flags.push('OCR');
    if (r.account_match === true) flags.push('ACC_OK');
    if (r.account_match === false) flags.push('ACC_NO');
    return {
      slip_ref: r.ref || '', slip_bank: r.bank || '', slip_read_amount: r.amount > 0 ? r.amount : '',
      slip_read_time: r.time || '', slip_flags: flags.join(',')
    };
  },

  /**
   * สลิปใบเดียวกัน (เลขอ้างอิงเดียวกัน) ที่เคยแนบไว้ → [รหัสติดตามของออเดอร์นั้น]
   * นับ: ออเดอร์อื่น (ที่ไม่ถูกตีกลับ) หรือออเดอร์เดียวกันที่รับเงินไปแล้ว — การส่งสลิปใบเดิมซ้ำแทนใบที่รอตรวจไม่นับ
   */
  duplicates: function (ref, orderId, exceptPaymentId) {
    if (!ref) return [];
    var seen = {}, out = [];
    Db.where(SHEET.PAYMENTS, function (p) {
      if (String(p.slip_ref || '') !== String(ref) || String(p.payment_id) === String(exceptPaymentId || '')) return false;
      if (String(p.order_id) === String(orderId)) return p.verify_status === 'APPROVED';
      return p.verify_status !== 'REJECTED';
    }).forEach(function (p) {
      if (seen[p.order_id]) return;
      seen[p.order_id] = true;
      var o = Db.findOne(SHEET.ORDERS, 'order_id', p.order_id);
      out.push(o ? o.tracking_code : String(p.order_id));
    });
    return out;
  },

  /** ผลการอ่านสลิปของรายการรับเงิน 1 แถว (สำหรับหน้าแอดมิน) — null ถ้าไม่มีรูปหรือยังไม่เคยอ่าน */
  check: function (p) {
    var flags = String(p.slip_flags || '').split(',');
    if (!p.slip_drive_file_id || flags.indexOf('READ') < 0) return null;
    return {
      qr: flags.indexOf('QR') >= 0, ocr: flags.indexOf('OCR') >= 0,
      ref: p.slip_ref || '', bank: p.slip_bank || '',
      read_amount: num_(p.slip_read_amount), read_time: p.slip_read_time || '',
      account_match: flags.indexOf('ACC_OK') >= 0 ? true : (flags.indexOf('ACC_NO') >= 0 ? false : null),
      duplicate_of: this.duplicates(p.slip_ref, p.order_id, p.payment_id)
    };
  }
};

/**
 * หลักฐานการรับเงิน (รูปสลิป / รูปเงินสด / ใบรับเงินที่เซ็นแล้ว) ที่แนบตอนบันทึกรับเงิน — โรงโม่หรือแอดมิน
 *   คืน { file, read } สำหรับส่งเข้า ON_PAYMENT_APPROVED (ctx.evidence) | ไม่มีรูป = null
 */
function paymentEvidence_(order, p, method, actorId) {
  if (!p || !p.evidence_image_base64) return null;
  ensureSchemaCols_(SHEET.PAYMENTS);
  var file = DriveSvc.saveImage({
    key: 'SLIPS', category: 'PAYMENT_EVIDENCE', baseName: 'PAYEV_' + order.order_id + '_' + DriveSvc.stamp(),
    base64: p.evidence_image_base64, mime: p.evidence_mime, orderId: order.order_id, uploadedBy: actorId, isPublic: false
  });
  // เงินโอน: รูปคือสลิป → อ่าน QR/ยอดให้ด้วย | เงินสด/เช็ค: เก็บรูปไว้เป็นหลักฐานเฉย ๆ
  var read = method === 'TRANSFER' ? SlipReader.read({ base64: p.evidence_image_base64, mime: p.evidence_mime, qr: p.slip_qr }) : null;
  return { file: file, read: read };
}


/* ===================== gas/TriggerEngine.gs ===================== */
/**
 * ============================================================================
 *  TriggerEngine.gs — ศูนย์กลาง State Machine + Event Triggers + Time Triggers + onEdit Sync
 * ============================================================================
 *  หลักการ: ไม่มีใครเลือก Dropdown เปลี่ยนสถานะเอง — สถานะเปลี่ยนจาก "เหตุการณ์จริง" เท่านั้น
 *
 *    ON_ORDER_SUBMIT          DRAFT → SUBMITTED
 *    ON_ADMIN_CONFIRM         SUBMITTED → CONFIRMED            (ออกใบแจ้งหนี้/วางบิล)
 *    ON_SLIP_UPLOADED         CONFIRMED → SLIP_UPLOADED
 *    ON_SLIP_REJECTED         SLIP_UPLOADED → CONFIRMED
 *    ON_PAYMENT_APPROVED      SLIP_UPLOADED/CONFIRMED → PAID_RECEIPT
 *      └─ Chain: ON_DOCUMENTS_ISSUED   PAID_RECEIPT → PICKUP_ISSUED  (ใบเสร็จ + ใบสั่งของ + ใบแจ้งคิว)
 *    ON_QUEUE_RELEASED        CONFIRMED → PICKUP_ISSUED        (จ่ายที่โรงโม่ / ตัดเงินฝาก: ปล่อยคิวโดยยังไม่ชำระครบ)
 *    เงินกับของแยกกัน: ออเดอร์ที่ปล่อยคิวแล้วยังแนบสลิป/รับเงินได้ทุกสถานะ โดยสถานะหลักไม่ถอยกลับ (ดู MoneyService.gs)
 *    ON_DRIVER_EN_ROUTE       PICKUP_ISSUED / AT_QUARRY_LOADING (ไม่เปลี่ยนสถานะหลัก)
 *    ON_TRUCK_CHECKIN         PICKUP_ISSUED → AT_QUARRY_LOADING
 *    ON_WEIGHBRIDGE_DONE      AT_QUARRY_LOADING → COMPLETED | OUT_FOR_DELIVERY (ออกใบส่งสินค้า)
 *                             ออเดอร์หลายเที่ยว: คงสถานะ AT_QUARRY_LOADING จนกว่าจะครบทุกเที่ยว (ดู TripService.gs)
 *    ON_ALL_TRIPS_DONE        AT_QUARRY_LOADING → COMPLETED    (แอดมินยกเลิกเที่ยวที่เหลือ = ปิดงาน)
 *    ON_DELIVERY_POD_UPLOADED OUT_FOR_DELIVERY → COMPLETED     (อนาคต)
 *    ON_ORDER_CANCELLED       SUBMITTED/CONFIRMED/SLIP_UPLOADED → CANCELLED
 *
 *  แต่ละ Handler มี 3 จังหวะ
 *    prepare(order, ctx) : งานช้านอก Lock (เช่น อัปโหลดรูปลง Drive)
 *    apply(order, ctx, prep) : เขียนข้อมูลภายใน Lock — คืน patch ของ Orders
 *    after(order, ctx, result, prep) : Auto Actions หลังเปลี่ยนสถานะ (ออกเอกสาร/แจ้งเตือน) — คืน true เมื่อแจ้ง LINE ลูกค้าสำเร็จ
 */

var TRIGGER_RULES = {
  ON_ORDER_SUBMIT: { from: ['DRAFT'], to: 'SUBMITTED' },
  ON_ADMIN_CONFIRM: { from: ['SUBMITTED'], to: 'CONFIRMED' },
  // เงิน: ก่อนปล่อยคิวเปลี่ยนสถานะตามขั้นตอนเดิม / หลังปล่อยคิวแล้ว Handler คงสถานะเดิมไว้ (patch.__to)
  ON_SLIP_UPLOADED: { from: ['CONFIRMED', 'SLIP_UPLOADED', 'PICKUP_ISSUED', 'AT_QUARRY_LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED'], to: 'SLIP_UPLOADED' },
  ON_SLIP_REJECTED: { from: ['SLIP_UPLOADED', 'PICKUP_ISSUED', 'AT_QUARRY_LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED'], to: 'CONFIRMED' },
  ON_PAYMENT_APPROVED: { from: ['SLIP_UPLOADED', 'CONFIRMED', 'PICKUP_ISSUED', 'AT_QUARRY_LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED'], to: 'PAID_RECEIPT' },
  ON_DOCUMENTS_ISSUED: { from: ['PAID_RECEIPT'], to: 'PICKUP_ISSUED' },
  ON_QUEUE_RELEASED: { from: ['CONFIRMED', 'SLIP_UPLOADED'], to: 'PICKUP_ISSUED' },
  ON_DRIVER_EN_ROUTE: { from: ['PICKUP_ISSUED', 'AT_QUARRY_LOADING'], to: 'KEEP' },
  ON_TRUCK_CHECKIN: { from: ['PICKUP_ISSUED', 'AT_QUARRY_LOADING'], to: 'AT_QUARRY_LOADING' },
  ON_WEIGHBRIDGE_DONE: { from: ['AT_QUARRY_LOADING'], to: 'BY_DELIVERY_TYPE' },
  ON_ALL_TRIPS_DONE: { from: ['AT_QUARRY_LOADING'], to: 'COMPLETED' },
  ON_DELIVERY_POD_UPLOADED: { from: ['OUT_FOR_DELIVERY'], to: 'COMPLETED' },
  ON_ORDER_CANCELLED: { from: ['SUBMITTED', 'CONFIRMED', 'SLIP_UPLOADED', 'PICKUP_ISSUED'], to: 'CANCELLED' }
};

var SYSTEM_ACTOR = { role: 'SYSTEM', id: 'TRIGGER_ENGINE' };

var TriggerEngine = {

  /**
   * ยิงเหตุการณ์ → ตรวจสถานะ → เปลี่ยนสถานะ + ลงประวัติ (ใน Lock) → Auto Actions
   * ctx.actor = { role, id } ผู้ก่อเหตุการณ์
   */
  fire: function (event, orderId, ctx) {
    ctx = ctx || {};
    var actor = ctx.actor || SYSTEM_ACTOR;
    var rule = TRIGGER_RULES[event];
    if (!rule) fail_('UNKNOWN_EVENT', 'ไม่รู้จักเหตุการณ์ ' + event);
    var handler = TriggerHandlers[event] || {};

    // ตรวจเบื้องต้นก่อนทำงานช้า (ตรวจซ้ำอีกครั้งภายใน Lock)
    var pre = Db.findOne(SHEET.ORDERS, 'order_id', orderId);
    if (!pre || isTrue_(pre.is_deleted)) fail_('NOT_FOUND', 'ไม่พบคำสั่งซื้อ');
    this._assertFrom(rule, pre.order_status);
    var prep = handler.prepare ? handler.prepare(pre, ctx) : null;

    var result = withLock_(function () {
      var order = Db.findOne(SHEET.ORDERS, 'order_id', orderId);
      if (!order || isTrue_(order.is_deleted)) fail_('NOT_FOUND', 'ไม่พบคำสั่งซื้อ');
      TriggerEngine._assertFrom(rule, order.order_status);
      var from = order.order_status;
      var to = rule.to;
      if (to === 'KEEP') to = from;
      if (to === 'BY_DELIVERY_TYPE') {
        to = order.delivery_type === DELIVERY.STORE_DELIVERY ? STATUS.OUT_FOR_DELIVERY : STATUS.COMPLETED;
      }
      var patch = (handler.apply ? handler.apply(order, ctx, prep) : null) || {};
      if (patch.__to) { to = patch.__to; delete patch.__to; }   // Handler กำหนดสถานะปลายทางเอง (เช่น ยังเหลือเที่ยวรถ)
      patch.order_status = to;
      patch.last_trigger_event = event;
      patch.updated_at = nowStr_();
      Db.update(SHEET.ORDERS, 'order_id', orderId, patch);
      var hist = Db.insert(SHEET.HISTORY, {
        history_id: newId_('HIS'), order_id: orderId, trigger_event: event, from_status: from, to_status: to,
        changed_by_role: actor.role, changed_by_id: actor.id, note: str_(ctx.note, 500),
        line_notified: 'FALSE', notified_at: '', timestamp: nowStr_()
      });
      return { event: event, order_id: orderId, from: from, to: to, history_id: hist.history_id };
    });

    // Auto Actions (นอก Lock) — ถ้าพลาดจะไม่ย้อนสถานะ แต่รายงานกลับให้แอดมินกดทำซ้ำได้
    var order = Db.findOne(SHEET.ORDERS, 'order_id', orderId);
    try {
      var notified = handler.after ? handler.after(order, ctx, result, prep) : false;
      if (notified === true) {
        Db.update(SHEET.HISTORY, 'history_id', result.history_id, { line_notified: 'TRUE', notified_at: nowStr_() });
      }
    } catch (err) {
      console.error('Auto action ของ ' + event + ' ล้มเหลว (' + orderId + '): ' + (err && err.stack || err));
      result.warning = (err instanceof ApiError) ? err.userMessage : 'การทำงานอัตโนมัติบางขั้นตอนไม่สำเร็จ กรุณากด "ออกเอกสาร/แจ้งเตือนอีกครั้ง"';
    }
    var latest = Db.findOne(SHEET.ORDERS, 'order_id', orderId);
    result.order_status = latest ? latest.order_status : result.to;
    return result;
  },

  _assertFrom: function (rule, status) {
    if (rule.from.indexOf(status) < 0) {
      fail_('INVALID_TRANSITION', 'ทำรายการไม่ได้ เพราะสถานะปัจจุบันคือ "' + (STATUS_LABEL[status] || status) + '"');
    }
  },

  /** บันทึกเหตุการณ์ที่ไม่เปลี่ยนสถานะ (เตือนชำระ/เตือนรับหิน/แจ้งเตือนซ้ำ) ลงไทม์ไลน์ */
  log: function (order, event, note, notified, actor) {
    actor = actor || SYSTEM_ACTOR;
    return Db.insert(SHEET.HISTORY, {
      history_id: newId_('HIS'), order_id: order.order_id, trigger_event: event,
      from_status: order.order_status, to_status: order.order_status,
      changed_by_role: actor.role, changed_by_id: actor.id, note: str_(note, 500),
      line_notified: notified ? 'TRUE' : 'FALSE', notified_at: notified ? nowStr_() : '', timestamp: nowStr_()
    });
  },

  /**
   * Chain Trigger หลังยืนยันรับเงิน: ออกเอกสาร 3 ฉบับ → สร้างคิวโรงโม่ → ON_DOCUMENTS_ISSUED
   * (เรียกซ้ำได้จากปุ่ม "ออกเอกสารอีกครั้ง" ของแอดมิน)
   */
  issueDocumentsAndRelease: function (order, actor) {
    actor = actor || SYSTEM_ACTOR;
    order = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id) || order;
    Trips.ensureRows(order);   // สร้างคิวโรงโม่ เที่ยวละ 1 แถว
    // ใบเสร็จทั้งออเดอร์ออกเฉพาะแบบ "โอนก่อนรับหิน" ที่ชำระครบในครั้งเดียว — เงินที่รับเป็นงวด/เก็บหน้าโรงโม่ มีใบเสร็จของเงินแต่ละก้อนอยู่แล้ว
    var approved = Db.where(SHEET.PAYMENTS, function (p) { return String(p.order_id) === String(order.order_id) && p.verify_status === 'APPROVED'; });
    if (!Money.payLater(order)) {
      if (approved.length > 1) Docs.issue(order, 'RECEIPT', actor.id, { payment_id: approved[approved.length - 1].payment_id });
      else Docs.issue(order, 'RECEIPT', actor.id);
    }
    Docs.issue(order, 'PICKUP_ORDER', actor.id);
    Docs.issue(order, 'QUARRY_DISPATCH', actor.id);
    var fresh = Db.findOne(SHEET.ORDERS, 'order_id', order.order_id);
    if (Money.payLater(fresh) && (fresh.order_status === STATUS.CONFIRMED || fresh.order_status === STATUS.SLIP_UPLOADED)) {
      return this.fire('ON_QUEUE_RELEASED', order.order_id, { actor: SYSTEM_ACTOR, note: 'ปล่อยคิว: ' + PAY_TERMS_LABEL[Money.terms(fresh)] });
    }
    if (fresh.order_status === STATUS.PAID_RECEIPT) {
      return this.fire('ON_DOCUMENTS_ISSUED', order.order_id, { actor: SYSTEM_ACTOR, note: 'Chain Trigger: ออกเอกสารครบชุด' });
    }
    // กรณีออกเอกสารใหม่หลังปล่อยคิวแล้ว → แจ้งลูกค้าอีกครั้งพร้อมเอกสารฉบับใหม่
    var ok = Notify.customer(fresh, Money.payLater(fresh) ? 'RELEASED' : 'DOCS_ISSUED');
    this.log(fresh, 'ON_DOCUMENTS_REISSUED', 'ออกเอกสารชุดใหม่ (ฉบับเดิมถูกยกเลิก)', ok, actor);
    return { event: 'ON_DOCUMENTS_REISSUED', order_id: order.order_id, order_status: fresh.order_status };
  }
};

/* ============================================================================
 * Handlers ของแต่ละ Event
 * ========================================================================== */
var TriggerHandlers = {

  /* ---- 1) ลูกค้ากดยืนยันสั่งซื้อ ---- */
  ON_ORDER_SUBMIT: {
    apply: function (order) {
      return Crm.attachToOrder(order); // ตรวจจับลูกค้าเก่า + ผูก CRM
    },
    after: function (order) {
      var member = order.member_id ? Db.findOne(SHEET.MEMBERS, 'member_id', order.member_id) : null;
      var badge = Crm.badge(member, order);
      Notify.admins('ออเดอร์ใหม่ ' + order.tracking_code, [
        badge.label,
        'ลูกค้า: ' + (order.company_name || order.customer_name) + ' (' + order.phone + ')',
        'รายการ: ' + itemsText_(order.order_id),
        'นัดรับ: ' + thaiDate_(order.scheduled_date) + ' ' + (order.scheduled_time_slot || ''),
        tripAdminLine_(order),
        'ยอดรวม: ' + money_(order.total_amount) + ' บาท',
        '→ เข้าไปกด "ยืนยันรับคำสั่งซื้อ"'
      ], adminOrderUrl_(order), { badge: 'ออเดอร์ใหม่', icon: '🆕', button: 'เปิดออเดอร์นี้' });
      return Notify.customer(order, 'SUBMITTED');
    }
  },

  /* ---- 2) แอดมินกด "ยืนยันรับคำสั่งซื้อ" → ล็อกคิวและยอดชำระ ---- */
  ON_ADMIN_CONFIRM: {
    prepare: function (order, ctx) {
      var t = (ctx.adjust && ctx.adjust.payment_terms) || order.payment_terms;
      if (t === PAY_TERMS.DEPOSIT) ensureSchemaCols_(SHEET.ORDERS);   // ชีตรุ่นก่อนมีมัดจำ
      return null;
    },
    apply: function (order, ctx) {
      var adj = ctx.adjust || {};
      var patch = { payment_status: 'AWAITING_PAYMENT' };
      // แอดมินเปลี่ยนเงื่อนไขการชำระได้ตอนยืนยัน (เช่น ลูกค้าขอจ่ายที่โรงโม่ หรือให้ตัดจากเงินฝาก)
      var terms = Money.terms(order);
      if (adj.payment_terms !== undefined && adj.payment_terms !== '') {
        terms = Money.assertTerms(adj.payment_terms, order, order.member_id ? Db.findOne(SHEET.MEMBERS, 'member_id', order.member_id) : null);
        patch.payment_terms = terms;
      }
      if (terms !== PAY_TERMS.BEFORE && terms !== PAY_TERMS.DEPOSIT) patch.payment_status = 'UNPAID';
      var deliveryFee = adj.delivery_fee !== undefined ? Math.max(num_(adj.delivery_fee), 0) : num_(order.delivery_fee);
      var discount = adj.discount !== undefined ? Math.max(num_(adj.discount), 0) : num_(order.discount);
      if (discount > num_(order.subtotal) + deliveryFee) fail_('BAD_INPUT', 'ส่วนลดมากกว่ายอดสินค้า');
      var totals = calcTotals_(order.subtotal, deliveryFee, discount);
      patch.delivery_fee = deliveryFee;
      patch.discount = discount;
      patch.vat_amount = totals.vat_amount;
      patch.total_amount = totals.total_amount;
      if (terms === PAY_TERMS.DEPOSIT) {
        // มัดจำ: แอดมินกำหนดยอดเองได้ ไม่กำหนด = % ที่ตั้งไว้ของยอดล่าสุด
        var dep = hasValue_(adj.deposit_amount) && num_(adj.deposit_amount) > 0 ? round2_(adj.deposit_amount) : Money.depositDefault(totals.total_amount);
        if (dep > totals.total_amount) fail_('BAD_INPUT', 'มัดจำมากกว่ายอดรวมของออเดอร์');
        if (!(dep > 0)) fail_('BAD_INPUT', 'กรุณาระบุยอดมัดจำ');
        patch.deposit_amount = dep;
      }
      if (adj.scheduled_date) patch.scheduled_date = assertDate_(adj.scheduled_date);
      if (adj.scheduled_time_slot) patch.scheduled_time_slot = str_(adj.scheduled_time_slot, 20);
      if (Trips.count(order) < 2) {   // ออเดอร์หลายเที่ยวแก้รถที่ "แผนเที่ยวรถ" เท่านั้น
        if (adj.truck_plate !== undefined && str_(adj.truck_plate, 30)) patch.truck_plate = str_(adj.truck_plate, 30);
        if (adj.driver_name !== undefined) patch.driver_name = str_(adj.driver_name, 80);
        if (adj.driver_phone !== undefined) patch.driver_phone = normalizePhone_(adj.driver_phone);
      }
      if (adj.admin_notes !== undefined) patch.admin_notes = str_(adj.admin_notes, 1000);
      return patch;
    },
    after: function (order, ctx, result) {
      if (Settings.flag('ISSUE_INVOICE_ON_CONFIRM')) {
        var doc = Docs.issue(order, 'INVOICE', (ctx.actor || SYSTEM_ACTOR).id);
        Db.update(SHEET.DOCUMENTS, 'doc_id', doc.doc_id, { sent_to_customer_at: nowStr_() });
      }
      if (Money.payLater(order)) {
        // จ่ายที่โรงโม่ / ตัดเงินฝาก: ไม่ต้องรอชำระเงิน → ออกใบสั่งของและปล่อยคิวเข้าโรงโม่ทันที
        var chain = TriggerEngine.issueDocumentsAndRelease(order, ctx.actor || SYSTEM_ACTOR);
        if (chain && chain.warning) result.warning = chain.warning;
        return false;   // การแจ้งลูกค้าเกิดใน ON_QUEUE_RELEASED
      }
      if (Settings.flag('NOTIFY_QUARRY_ON_CONFIRM')) {
        // แจ้งล่วงหน้าให้โรงโม่วางแผน — ยังไม่ใช่คำสั่งให้ตัก (ลูกค้ายังไม่ชำระเงิน) และไม่มีข้อมูลราคา
        Notify.quarryStaff(order.quarry_id, 'แจ้งล่วงหน้า ' + order.tracking_code, quarryOrderLines_(order).concat([
          'สถานะ: รอลูกค้าชำระเงิน — ยังไม่ต้องตัก',
          '→ ระบบจะแจ้ง "เตรียมหิน" อีกครั้งเมื่อยืนยันแล้ว'
        ]), { badge: 'แจ้งล่วงหน้า (รอชำระเงิน)', icon: '🕒' });
      }
      return Notify.customer(order, 'CONFIRMED');
    }
  },

  /* ---- 3) ลูกค้าอัปโหลดสลิป ---- */
  ON_SLIP_UPLOADED: {
    prepare: function (order, ctx) {
      ensureSchemaCols_(SHEET.PAYMENTS);   // ชีตรุ่นก่อนมีการอ่านสลิป
      var file = DriveSvc.saveImage({
        key: 'SLIPS', category: 'PAYMENT_SLIP', baseName: 'SLIP_' + order.order_id + '_' + DriveSvc.stamp(),
        base64: ctx.image_base64, mime: ctx.mime, orderId: order.order_id,
        uploadedBy: (ctx.actor || SYSTEM_ACTOR).id, isPublic: false
      });
      // อ่านสลิปอัตโนมัติ: QR (ธนาคาร + เลขอ้างอิง) และยอดเงิน/วันเวลา — ช่วยกรอก ไม่ใช่การยืนยันกับธนาคาร
      file.slip = SlipReader.read({ base64: ctx.image_base64, mime: ctx.mime, qr: ctx.slip_qr });
      return file;
    },
    apply: function (order, ctx, file) {
      // สลิปเดิมที่ยังรอตรวจ → ถือว่าถูกแทนที่
      Db.where(SHEET.PAYMENTS, function (p) {
        return String(p.order_id) === String(order.order_id) && p.verify_status === 'PENDING';
      }).forEach(function (p) {
        Db.update(SHEET.PAYMENTS, 'payment_id', p.payment_id, {
          verify_status: 'REJECTED', reject_reason: 'ลูกค้าอัปโหลดสลิปใหม่แทน', verified_at: nowStr_(), verified_by: 'SYSTEM'
        });
      });
      var st = Money.state(order);
      var owed = st.pay_now > 0 ? st.pay_now : num_(order.total_amount);
      ctx.is_deposit = st.deposit_due > 0;
      var rd = file.slip || {};
      ctx.slip_read = rd;
      ctx.slip_dup = SlipReader.duplicates(rd.ref, order.order_id);
      Db.insert(SHEET.PAYMENTS, Object.assign({
        payment_id: newId_('PAY'), order_id: order.order_id,
        amount_paid: ctx.amount ? round2_(ctx.amount) : (rd.amount > 0 ? rd.amount : owed),   // ยอดที่อ่านได้จากสลิป (แอดมินแก้ได้ตอนยืนยัน)
        payment_method: 'TRANSFER', transfer_datetime: str_(ctx.transfer_datetime, 30) || rd.time || '',
        slip_drive_file_id: file.file_id, slip_drive_url: file.view_url, slip_hyperlink: file.hyperlink,
        verify_status: 'PENDING', verified_by: '', verified_at: '', reject_reason: '', created_at: nowStr_(),
        source: 'SLIP'
      }, SlipReader.fields(rd)));
      ctx.owed = owed;
      // ปล่อยคิวแล้ว (จ่ายที่โรงโม่ / จ่ายส่วนต่าง): สถานะหลักไม่ถอยกลับ — สลิปรอตรวจแสดงเป็นป้ายในคิวของแอดมิน
      if (isReleased_(order.order_status)) return { __to: order.order_status };
      return { payment_status: 'SLIP_UPLOADED' };
    },
    after: function (order, ctx) {
      Notify.admins('มีสลิปรอตรวจสอบ ' + order.tracking_code, [
        'ลูกค้า: ' + (order.company_name || order.customer_name),
        (ctx.is_deposit ? 'มัดจำที่ต้องโอน: ' : 'ยอดที่ต้องชำระ: ') + money_(ctx.owed || order.total_amount) + ' บาท',
        slipReadLine_(ctx.slip_read, ctx.owed),
        ctx.slip_dup && ctx.slip_dup.length ? '⚠️ สลิปนี้เคยแนบกับออเดอร์ ' + ctx.slip_dup.join(', ') + ' แล้ว' : '',
        '→ เข้าไปตรวจสลิปและกด "ยืนยันรับเงิน"'
      ], adminOrderUrl_(order), { badge: 'สลิปรอตรวจ', icon: '💸', button: 'เปิดตรวจสลิป' });
      return false; // ไม่ส่ง Push หาลูกค้าในขั้นนี้ (ประหยัดโควตา) — หน้า Tracking แสดงสถานะให้แล้ว
    }
  },

  /* ---- 3B) แอดมินตีกลับสลิป ---- */
  ON_SLIP_REJECTED: {
    apply: function (order, ctx) {
      var pay = latestPayment_(order.order_id, 'PENDING');
      if (pay) {
        Db.update(SHEET.PAYMENTS, 'payment_id', pay.payment_id, {
          verify_status: 'REJECTED', reject_reason: str_(ctx.reason, 300),
          verified_by: (ctx.actor || SYSTEM_ACTOR).id, verified_at: nowStr_()
        });
      }
      if (isReleased_(order.order_status)) { Money.sync(order.order_id); return { __to: order.order_status }; }
      return { payment_status: 'REJECTED' };
    },
    after: function (order, ctx) {
      return Notify.customer(order, 'SLIP_REJECTED', { reason: str_(ctx.reason, 300) });
    }
  },

  /* ---- 4) แอดมินกด "ยืนยันรับเงิน" → Chain Trigger ออกเอกสารครบชุด ---- */
  ON_PAYMENT_APPROVED: {
    /*
     * รับเงิน 1 ก้อน: ctx.amount = จำนวนที่รับ (ไม่ระบุ = ยอดค้างทั้งหมด) | ctx.manual = บันทึกเอง ไม่ผูกกับสลิปที่รอตรวจ
     *   ctx.pickup_id = เงินที่เก็บหน้าโรงโม่ของเที่ยวนั้น | ctx.source = ADMIN / QUARRY
     * ก่อนปล่อยคิว (โอนก่อนรับหิน): ครบ → PAID_RECEIPT แล้วออกเอกสารปล่อยคิว | ยังไม่ครบ → กลับไปรอชำระส่วนที่เหลือ
     * ปล่อยคิวแล้ว: สถานะหลักคงเดิม ระบบคำนวณยอดค้างของแต่ละเที่ยวใหม่
     */
    apply: function (order, ctx) {
      var actorId = (ctx.actor || SYSTEM_ACTOR).id;
      var released = isReleased_(order.order_status);
      var st = Money.state(order);
      var pay = ctx.manual ? null : latestPayment_(order.order_id, 'PENDING');
      var depositFlow = st.terms === PAY_TERMS.DEPOSIT && !released;   // ยังไม่ปล่อยคิว: รับมัดจำครบ = ปล่อยคิว
      var amount = (ctx.amount !== undefined && ctx.amount !== null && ctx.amount !== '' && num_(ctx.amount) > 0) ? round2_(ctx.amount)
        : (depositFlow && st.deposit_due > 0 ? st.deposit_due : (st.outstanding > 0 ? st.outstanding : (pay ? num_(pay.amount_paid) : 0)));
      if (!(amount > 0)) fail_('BAD_INPUT', 'ออเดอร์นี้ไม่มียอดค้างชำระ กรุณาระบุจำนวนเงินที่รับ');
      if (amount > 50000000) fail_('BAD_INPUT', 'จำนวนเงินสูงผิดปกติ กรุณาตรวจสอบ');
      var method = ['CASH', 'CHEQUE', 'TRANSFER', 'OTHER'].indexOf(ctx.payment_method) >= 0 ? ctx.payment_method : 'CASH';
      var payId;
      if (pay) {
        payId = pay.payment_id;
        Db.update(SHEET.PAYMENTS, 'payment_id', pay.payment_id, {
          verify_status: 'APPROVED', verified_by: actorId, verified_at: nowStr_(), amount_paid: amount
        });
      } else {
        // รับเงินสด/เช็ค หรือยืนยันโดยไม่มีสลิปในระบบ
        payId = newId_('PAY');
        var ev = ctx.evidence || null;   // หลักฐานที่ผู้รับเงินแนบ (รูปสลิป / รูปเงินสด / ใบรับเงิน) — ดู paymentEvidence_
        Db.insert(SHEET.PAYMENTS, Object.assign({
          payment_id: payId, order_id: order.order_id, amount_paid: amount,
          payment_method: method, transfer_datetime: (ev && ev.read && ev.read.time) || nowStr_(),
          slip_drive_file_id: ev ? ev.file.file_id : '', slip_drive_url: ev ? ev.file.view_url : '',
          slip_hyperlink: ev ? ev.file.hyperlink : '', verify_status: 'APPROVED', verified_by: actorId, verified_at: nowStr_(),
          reject_reason: '', created_at: nowStr_(),
          pickup_id: ctx.pickup_id || '', source: ctx.source || 'ADMIN', note: str_(ctx.pay_note, 200)
        }, ev && ev.read ? SlipReader.fields(ev.read) : {}));
      }
      ctx.payment_id = payId;
      ctx.paid_now = amount;
      if (ctx.pickup_id) {
        var row = Db.findOne(SHEET.PICKUPS, 'pickup_id', ctx.pickup_id);
        if (row) {
          Db.update(SHEET.PICKUPS, 'pickup_id', row.pickup_id, {
            collected_amount: round2_(num_(row.collected_amount) + amount), collected_method: method,
            collected_by: actorId, collected_at: nowStr_()
          });
        }
      }
      if (released) {
        Money.sync(order.order_id);
        return { __to: order.order_status };
      }
      var paidAfter = round2_(st.paid + amount);
      if (depositFlow) {
        if (paidAfter < st.deposit - st.tol) ctx.partial = true;   // มัดจำยังไม่ครบ: รอส่วนที่เหลือ
        else ctx.deposit_met = true;                               // มัดจำครบ: ออกใบสั่งของและปล่อยคิวใน after
        return { __to: STATUS.CONFIRMED, payment_status: 'PARTIAL', paid_amount: paidAfter };
      }
      if (paidAfter < num_(order.total_amount) - st.tol) {
        // ชำระบางส่วน: ยังไม่ปล่อยคิว (แอดมินเลือก "ปล่อยคิว เก็บส่วนที่เหลือที่โรงโม่" ได้)
        ctx.partial = true;
        return { __to: STATUS.CONFIRMED, payment_status: 'PARTIAL', paid_amount: paidAfter };
      }
      var patch = { payment_status: 'PAID', paid_amount: paidAfter };
      if (!order.driver_pass_key) {
        patch.driver_pass_key = randCode_(24);
        patch.driver_pass_url = Urls.pickup(order.tracking_code, patch.driver_pass_key);
      }
      return patch;
    },
    after: function (order, ctx, result) {
      var actor = ctx.actor || SYSTEM_ACTOR;
      if (ctx.deposit_met) {
        // ใบเสร็จของเงินมัดจำ → ใบสั่งของ → ปล่อยคิว (ลูกค้าได้ข้อความเดียวตอนปล่อยคิว พร้อมปุ่มเปิดใบเสร็จ)
        Docs.issue(order, 'RECEIPT', actor.id, { payment_id: ctx.payment_id });
        var chainD = TriggerEngine.issueDocumentsAndRelease(order, actor);
        if (chainD && chainD.warning) result.warning = chainD.warning;
        return false;
      }
      if (result.to === STATUS.PAID_RECEIPT) {
        var chain = TriggerEngine.issueDocumentsAndRelease(order, actor);
        if (chain && chain.warning) result.warning = chain.warning;
        return false; // การแจ้งลูกค้าเกิดใน ON_DOCUMENTS_ISSUED
      }
      // รับเงินบางส่วน หรือรับเงินของออเดอร์ที่ปล่อยคิวแล้ว → ออกใบเสร็จของเงินก้อนนี้ แล้วแจ้งลูกค้า
      var doc = Docs.issue(order, 'RECEIPT', actor.id, { payment_id: ctx.payment_id });
      var st = Money.state(order);
      var ok = Notify.customer(order, 'PAYMENT_RECEIVED', { amount: ctx.paid_now, outstanding: st.outstanding, receipt_url: doc.drive_pdf_url });
      if (ok) Db.update(SHEET.DOCUMENTS, 'doc_id', doc.doc_id, { sent_to_customer_at: nowStr_() });
      return ok;
    }
  },

  /* ---- 4C) ปล่อยคิวโดยยังไม่ชำระครบ (จ่ายที่โรงโม่ / ตัดเงินฝาก) ---- */
  ON_QUEUE_RELEASED: {
    apply: function (order) {
      var st = Money.state(order);
      var patch = { payment_status: st.terms === PAY_TERMS.ACCOUNT ? 'ACCOUNT' : (st.paid > st.tol ? (st.outstanding <= 0 ? 'PAID' : 'PARTIAL') : 'UNPAID') };
      if (!order.driver_pass_key) {
        patch.driver_pass_key = randCode_(24);
        patch.driver_pass_url = Urls.pickup(order.tracking_code, patch.driver_pass_key);
      }
      return patch;
    },
    after: function (order) {
      var ok = Notify.customer(order, 'RELEASED');
      if (ok) Docs.markSent(order.order_id, ['PICKUP_ORDER'], 'sent_to_customer_at');
      var sentQuarry = Notify.quarryStaff(order.quarry_id, 'เตรียมหิน ' + order.tracking_code, quarryOrderLines_(order).concat([
        '→ ยืนยันแล้ว เตรียมหินตามรายการได้เลย'
      ]), { badge: 'ยืนยันแล้ว — เตรียมหิน', icon: '✅' });
      if (sentQuarry) Docs.markSent(order.order_id, ['QUARRY_DISPATCH'], 'sent_to_quarry_at');
      if (Money.terms(order) === PAY_TERMS.ACCOUNT) accountLowAlert_(order);
      return ok;
    }
  },

  /* ---- 4B) Chain: เอกสารครบ → ปล่อยคิวเข้าโรงโม่ + ส่ง LINE ให้ลูกค้า ---- */
  ON_DOCUMENTS_ISSUED: {
    after: function (order) {
      var ok = Notify.customer(order, 'DOCS_ISSUED');
      if (ok) Docs.markSent(order.order_id, ['RECEIPT', 'PICKUP_ORDER'], 'sent_to_customer_at');
      var sentQuarry = Notify.quarryStaff(order.quarry_id, 'เตรียมหิน ' + order.tracking_code, quarryOrderLines_(order).concat([
        '→ ยืนยันแล้ว เตรียมหินตามรายการได้เลย'
      ]), { badge: 'ยืนยันแล้ว — เตรียมหิน', icon: '✅' });
      if (sentQuarry) Docs.markSent(order.order_id, ['QUARRY_DISPATCH'], 'sent_to_quarry_at');
      return ok;
    }
  },

  /* ---- 5A) คนขับกด "กำลังเดินทางไปโรงโม่" ---- */
  ON_DRIVER_EN_ROUTE: {
    apply: function (order, ctx) {
      var pk = Trips.pick(order, ctx, 'ON_DRIVER_EN_ROUTE');
      if (pk.pickup_status !== 'SCHEDULED') fail_('INVALID_TRANSITION', 'บันทึกสถานะกำลังเดินทางของรถเที่ยวนี้ไปแล้ว');
      Db.update(SHEET.PICKUPS, 'pickup_id', pk.pickup_id, { pickup_status: 'DRIVER_EN_ROUTE', en_route_at: nowStr_() });
      tripCtx_(order, pk, ctx);
      return {};
    },
    after: function (order, ctx) {
      var t = ctx.trip || {};
      Notify.quarryStaff(order.quarry_id, 'รถกำลังเดินทางมา ' + order.tracking_code + (t.label ? ' (' + t.label + ')' : ''), [
        'ทะเบียนรถ: ' + (t.truck_plate || order.truck_plate || '-'), 'รายการ: ' + (t.items_text || itemsText_(order.order_id))
      ], { badge: 'รถกำลังมา', icon: '🚛' });
      return Settings.flag('NOTIFY_CUSTOMER_EN_ROUTE') ? Notify.customer(order, 'EN_ROUTE', { truck_plate: t.truck_plate, trip_label: t.label }) : false;
    }
  },

  /* ---- 5B) คนขับกด "ถึงโรงโม่" หรือ ฝ่ายโรงโม่สแกน QR/กด "รับรถเข้าตักหิน" ---- */
  ON_TRUCK_CHECKIN: {
    apply: function (order, ctx) {
      var pk = Trips.pick(order, ctx, 'ON_TRUCK_CHECKIN');
      if (TRIP_DONE.indexOf(pk.pickup_status) >= 0) fail_('INVALID_TRANSITION', 'รถเที่ยวนี้ชั่งน้ำหนักและปล่อยออกจากโรงโม่แล้ว');
      var patch = { loc_lat: '', loc_lng: '', loc_acc: '', loc_at: '' };   // ถึงโรงโม่แล้ว ไม่ต้องใช้ตำแหน่งอีก → ลบทิ้ง
      ctx.first_arrival = !pk.arrived_at;
      if (!pk.arrived_at) patch.arrived_at = nowStr_();
      if (ctx.source === 'QUARRY') {
        patch.pickup_status = 'LOADING';
        patch.quarry_staff_id = (ctx.actor || SYSTEM_ACTOR).id;
        if (ctx.weight_in !== undefined && ctx.weight_in !== '' && num_(ctx.weight_in) > 0) patch.weight_in = round2_(ctx.weight_in);
      } else if (pk.pickup_status !== 'LOADING') {
        patch.pickup_status = 'AT_QUARRY';
      }
      Db.update(SHEET.PICKUPS, 'pickup_id', pk.pickup_id, patch);
      tripCtx_(order, pk, ctx);
      return {};
    },
    after: function (order, ctx, result) {
      var t = ctx.trip || {};
      // รถเที่ยวนี้เช็กอินไปแล้ว (เช่น โรงโม่กด "เริ่มตักหิน" หลังคนขับเช็กอินเอง) → ไม่แจ้งซ้ำ
      if (!ctx.first_arrival && result.from !== STATUS.PICKUP_ISSUED) return false;
      if (ctx.source !== 'QUARRY') {
        Notify.quarryStaff(order.quarry_id, 'รถถึงหน้าโรงโม่แล้ว ' + order.tracking_code + (t.label ? ' (' + t.label + ')' : ''), [
          'ทะเบียนรถ: ' + (t.truck_plate || order.truck_plate || '-'), 'รายการ: ' + (t.items_text || itemsText_(order.order_id)), '→ กด "รับรถเข้าตักหิน"'
        ], { badge: 'รถถึงหน้าโรงโม่', icon: '📍' });
      }
      // แจ้งลูกค้าเฉพาะรถคันแรกของออเดอร์ (ประหยัดโควตา LINE) — เที่ยวถัดไปดูได้ที่หน้าติดตามสถานะ
      return result.from === STATUS.PICKUP_ISSUED ? Notify.customer(order, 'AT_QUARRY') : false;
    }
  },

  /* ---- 6) ฝ่ายโรงโม่กรอกน้ำหนักจริง + อัปโหลดรูปใบชั่ง (ปล่อยรถออก) ---- */
  ON_WEIGHBRIDGE_DONE: {
    prepare: function (order, ctx) {
      var wIn = ctx.weight_in !== undefined && ctx.weight_in !== '' ? num_(ctx.weight_in) : null;
      var wOut = ctx.weight_out !== undefined && ctx.weight_out !== '' ? num_(ctx.weight_out) : null;
      var net = ctx.net_weight !== undefined && ctx.net_weight !== '' ? num_(ctx.net_weight) : null;
      if (net === null && wIn !== null && wOut !== null) net = round2_(wOut - wIn);
      if (net === null || net <= 0) fail_('BAD_INPUT', 'กรุณากรอกน้ำหนักเข้า-ออก หรือน้ำหนักสุทธิ (ตัน) ให้ถูกต้อง');
      if (net > 200) fail_('BAD_INPUT', 'น้ำหนักสุทธิสูงผิดปกติ กรุณาตรวจสอบหน่วย (ตัน)');
      if (!ctx.weigh_image_base64) fail_('BAD_INPUT', 'กรุณาแนบรูปใบชั่งน้ำหนัก');
      var pk = weighTrip_(order, ctx);
      ctx.pickup_id = pk.pickup_id;   // ล็อกเที่ยวรถที่เลือกไว้ให้ apply ใช้ตัวเดียวกัน
      var tag = Trips.rows(order.order_id).length > 1 ? '_T' + tripNo_(pk) : '';
      var actorId = (ctx.actor || SYSTEM_ACTOR).id;
      var out = { weight_in: wIn, weight_out: wOut, net: round2_(net) };
      out.weigh = DriveSvc.saveImage({
        key: 'EVIDENCE', category: 'WEIGHBRIDGE', baseName: 'WEIGH_' + order.order_id + tag,
        base64: ctx.weigh_image_base64, mime: ctx.weigh_mime, orderId: order.order_id, uploadedBy: actorId, isPublic: true
      });
      if (ctx.load_image_base64) {
        out.load = DriveSvc.saveImage({
          key: 'EVIDENCE', category: 'LOADING_PHOTO', baseName: 'LOAD_' + order.order_id + tag,
          base64: ctx.load_image_base64, mime: ctx.load_mime, orderId: order.order_id, uploadedBy: actorId, isPublic: true
        });
      }
      return out;
    },
    apply: function (order, ctx, prep) {
      var pk = weighTrip_(order, ctx);
      var delivery = order.delivery_type === DELIVERY.STORE_DELIVERY;
      var patch = {
        pickup_status: delivery ? 'OUT_FOR_DELIVERY' : 'COMPLETED',
        weighbridge_weight: prep.net,
        weighbridge_drive_id: prep.weigh.file_id, weighbridge_url: prep.weigh.view_url,
        quarry_staff_id: (ctx.actor || SYSTEM_ACTOR).id, quarry_notes: str_(ctx.notes, 500),
        released_at: nowStr_(),
        loc_lat: '', loc_lng: '', loc_acc: '', loc_at: ''
      };
      if (prep.weight_in !== null) patch.weight_in = round2_(prep.weight_in);
      if (prep.weight_out !== null) patch.weight_out = round2_(prep.weight_out);
      if (prep.load) { patch.loading_photo_drive_id = prep.load.file_id; patch.loading_photo_url = prep.load.view_url; }
      if (!delivery) patch.completed_at = nowStr_();
      if (!pk.arrived_at) patch.arrived_at = nowStr_();
      Db.update(SHEET.PICKUPS, 'pickup_id', pk.pickup_id, patch);
      // ---- เงินของเที่ยวนี้: คิดตามน้ำหนักสุทธิที่ชั่งได้จริง ----
      pk = Db.findOne(SHEET.PICKUPS, 'pickup_id', pk.pickup_id);
      var amt = Money.tripAmount(order, pk, orderItems_(order.order_id), true);
      var byAccount = Money.terms(order) === PAY_TERMS.ACCOUNT && !!order.member_id;
      Db.update(SHEET.PICKUPS, 'pickup_id', pk.pickup_id, {
        charge_qty: amt.qty, charge_amount: amt.gross, pay_status: byAccount ? 'ACCOUNT' : 'DUE', pay_due: byAccount ? 0 : amt.gross
      });
      var t = tripCtx_(order, pk, ctx);
      if (byAccount) {
        // ลูกค้าเงินฝาก/เครดิต: ตัดยอดทันที ไม่ต้องเก็บเงินที่โรงโม่
        ctx.account_balance = Account.post(order.member_id, 'CHARGE', -amt.gross, {
          order_id: order.order_id, pickup_id: pk.pickup_id,
          note: order.tracking_code + (t.label ? ' ' + t.label : '') + ' • ' + (amt.product_name ? amt.product_name + ' ' + qty_(amt.qty) + ' ' + amt.unit : t.items_text) + ' • ' + t.truck_plate
        }, (ctx.actor || SYSTEM_ACTOR).id);
      }
      var ms = Money.sync(order.order_id);   // เงินที่จ่ายไว้แล้วตัดให้เที่ยวนี้ก่อน → เหลือยอดที่ต้องเก็บจากคนขับ (ถ้ามี)
      var after = Db.findOne(SHEET.PICKUPS, 'pickup_id', pk.pickup_id);
      ctx.money = { charge: amt.gross, due: after.pay_status === 'DUE' ? num_(after.pay_due) : 0, by_account: byAccount, state: ms };
      // ออเดอร์หลายเที่ยว: ยังเหลือรถที่ต้องมารับ → ออเดอร์ยังไม่จบ
      return t.left > 0 ? { __to: STATUS.AT_QUARRY_LOADING } : {};
    },
    after: function (order, ctx, result, prep) {
      var t = ctx.trip || {};
      Docs.issue(order, 'DELIVERY_NOTE', (ctx.actor || SYSTEM_ACTOR).id, { pickup_id: t.pickup_id }); // ใบส่งสินค้าของเที่ยวนี้ (น้ำหนักเข้า/ออก/สุทธิ)
      var money = ctx.money || {};
      // ส่วนต่างน้ำหนัก: เที่ยวเดียวเทียบทันที / หลายเที่ยวเทียบยอดรวมเมื่อครบทุกเที่ยว
      // (คิดเงินตามน้ำหนักจริงแล้ว ระบบคำนวณยอดค้าง/ยอดเกินให้เอง จึงเตือนเฉพาะเมื่อยังคิดเงินตามจำนวนที่สั่ง)
      if (!Money.byActual()) {
        if (!t.multi) alertWeightVariance_(order, prep.net);
        else if (result.to === STATUS.COMPLETED) alertWeightVariance_(order, Trips.netTotal(order.order_id));
      }
      if (money.by_account) accountLowAlert_(order);
      // ปิดงานแล้วแต่เงินยังไม่ลงตัว → บอกแอดมิน (ค้างชำระ = ต้องตามเก็บ / ชำระเกิน = ต้องคืนหรือยกไปเป็นเงินฝาก)
      if (result.to !== STATUS.AT_QUARRY_LOADING && money.state) {
        var fin = Money.state(order);
        // ยอดค้างที่โรงโม่กำลังจะเก็บจากคนขับยังไม่ต้องเตือน (ถ้าเก็บไม่ได้ งานตรวจยอดค้างจะเตือนภายหลัง)
        if (fin.overpaid > 0 || (fin.due_now > 0 && !Money.quarryCollects())) {
          Notify.admins((fin.due_now > 0 ? 'รับหินครบแล้ว ยังค้างชำระ ' : 'รับหินครบแล้ว ลูกค้าชำระเกิน ') + order.tracking_code, [
            'ลูกค้า: ' + (order.company_name || order.customer_name) + ' (' + order.phone + ')',
            'ค่าหินตามน้ำหนักจริง: ' + money_(fin.charged) + ' บาท | รับแล้ว ' + money_(fin.paid) + ' บาท',
            fin.due_now > 0 ? 'ค้างชำระ: ' + money_(fin.due_now) + ' บาท → เก็บเงินแล้วกด "บันทึกรับเงิน"'
              : 'ชำระเกิน: ' + money_(fin.overpaid) + ' บาท → คืนเงิน หรือโอนเข้าเงินฝากของลูกค้า'
          ], adminOrderUrl_(order), { badge: fin.due_now > 0 ? 'ค้างชำระ' : 'ชำระเกิน', icon: '💰', button: 'เปิดออเดอร์นี้' });
        }
      }
      if (Settings.flag('NOTIFY_ADMIN_ON_COMPLETED')) {
        Notify.admins('รถรับหินเสร็จแล้ว ' + order.tracking_code + (t.label ? ' (' + t.label + ')' : ''), [
          'ลูกค้า: ' + (order.company_name || order.customer_name),
          'รายการ: ' + (t.items_text || itemsText_(order.order_id)),
          'น้ำหนักสุทธิ: ' + qty_(prep.net) + ' ตัน | ทะเบียนรถ: ' + (t.truck_plate || order.truck_plate || '-'),
          t.multi ? 'รับแล้ว ' + t.done + '/' + t.trip_count + ' เที่ยว' + (t.left ? ' — เหลืออีก ' + t.left + ' เที่ยว' : ' — ครบทุกเที่ยว') : ''
        ], adminOrderUrl_(order), { badge: 'รับหินเสร็จ', icon: '📦', button: 'เปิดออเดอร์นี้' });
      }
      if (result.to === STATUS.AT_QUARRY_LOADING) return false;   // ยังเหลือเที่ยวรถ — แจ้งลูกค้าครั้งเดียวเมื่อครบทุกเที่ยว
      if (result.to === STATUS.COMPLETED) {
        Crm.onOrderCompleted(order);
        return Notify.customer(order, 'COMPLETED');
      }
      if (order.assigned_driver_id) {
        Notify.storeDriver(order.assigned_driver_id, 'งานจัดส่งพร้อมออกเดินทาง ' + order.tracking_code, [
          'ปลายทาง: ' + order.delivery_address, 'ผู้รับ: ' + order.customer_name + ' ' + order.phone
        ]);
      }
      return Notify.customer(order, 'OUT_FOR_DELIVERY');
    }
  },

  /* ---- 6A) แอดมินปิดงานเที่ยวรถ: ยกเลิกเที่ยวที่ยังไม่มา ทำให้ทุกเที่ยวที่เหลือเสร็จครบแล้ว ---- */
  ON_ALL_TRIPS_DONE: {
    after: function (order) {
      Crm.onOrderCompleted(order);
      return Notify.customer(order, 'COMPLETED');
    }
  },

  /* ---- 6B) (อนาคต) คนขับรถของร้านอัปโหลดรูปส่งมอบหน้างาน (POD) ---- */
  ON_DELIVERY_POD_UPLOADED: {
    prepare: function (order, ctx) {
      if (!Settings.flag('ENABLE_STORE_DELIVERY')) fail_('FEATURE_DISABLED', 'ยังไม่เปิดบริการจัดส่งโดยรถของร้าน');
      if (!ctx.pod_image_base64) fail_('BAD_INPUT', 'กรุณาแนบรูปส่งมอบหน้างาน');
      return DriveSvc.saveImage({
        key: 'EVIDENCE', category: 'POD', baseName: 'POD_' + order.order_id, base64: ctx.pod_image_base64,
        mime: ctx.pod_mime, orderId: order.order_id, uploadedBy: (ctx.actor || SYSTEM_ACTOR).id, isPublic: true
      });
    },
    apply: function (order, ctx, file) {
      var pk = ensurePickupRow_(order);
      Db.update(SHEET.PICKUPS, 'pickup_id', pk.pickup_id, {
        pickup_status: 'COMPLETED', pod_drive_id: file.file_id, pod_url: file.view_url,
        receiver_name: str_(ctx.receiver_name, 120), completed_at: nowStr_()
      });
      return {};
    },
    after: function (order) {
      Crm.onOrderCompleted(order);
      return Notify.customer(order, 'DELIVERED');
    }
  },

  /* ---- ยกเลิกออเดอร์ (ก่อนรับชำระเงินเท่านั้น) ---- */
  ON_ORDER_CANCELLED: {
    prepare: function (order) {
      // ปล่อยคิวแล้ว (จ่ายที่โรงโม่): ยกเลิกได้เมื่อยังไม่ได้รับเงิน — ถ้ารับเงินแล้วต้องคืนเงินให้เรียบร้อยก่อน
      if (order.order_status !== STATUS.PICKUP_ISSUED) return null;
      if (Money.state(order).paid > Money.tol()) {
        fail_('INVALID_TRANSITION', 'ออเดอร์นี้รับชำระเงินแล้ว ยกเลิกในระบบไม่ได้ — กรุณาคืนเงิน/ตกลงกับลูกค้า แล้วปิดงานด้วยการแก้แผนเที่ยวรถ');
      }
      return null;
    },
    apply: function (order, ctx) {
      var reason = str_(ctx.reason, 300);
      // คิวโรงโม่ของออเดอร์นี้ถูกยกเลิกไปด้วย
      Trips.rows(order.order_id).forEach(function (r) {
        if (TRIP_LOCKED.indexOf(r.pickup_status) >= 0) fail_('INVALID_TRANSITION', 'มีรถของออเดอร์นี้เข้าโรงโม่แล้ว ยกเลิกไม่ได้');
        Db.update(SHEET.PICKUPS, 'pickup_id', r.pickup_id, { pickup_status: 'CANCELLED' });
      });
      Db.where(SHEET.PAYMENTS, function (p) {
        return String(p.order_id) === String(order.order_id) && p.verify_status === 'PENDING';
      }).forEach(function (p) {
        Db.update(SHEET.PAYMENTS, 'payment_id', p.payment_id, {
          verify_status: 'REJECTED', reject_reason: 'ออเดอร์ถูกยกเลิก', verified_at: nowStr_(), verified_by: 'SYSTEM'
        });
      });
      return {
        payment_status: 'CANCELLED',
        admin_notes: (order.admin_notes ? order.admin_notes + ' | ' : '') + 'ยกเลิก: ' + (reason || '-')
      };
    },
    after: function (order, ctx, result) {
      // โรงโม่ได้รับ "แจ้งล่วงหน้า" ไปแล้วตอนแอดมินยืนยัน → ต้องบอกด้วยว่าออเดอร์นี้ไม่มาแล้ว
      if (result.from === STATUS.PICKUP_ISSUED ||
        (Settings.flag('NOTIFY_QUARRY_ON_CONFIRM') && (result.from === STATUS.CONFIRMED || result.from === STATUS.SLIP_UPLOADED))) {
        Notify.quarryStaff(order.quarry_id, 'ยกเลิกออเดอร์ ' + order.tracking_code, quarryOrderLines_(order).concat([
          '→ ไม่ต้องเตรียมหินสำหรับออเดอร์นี้'
        ]), { badge: 'ยกเลิกแล้ว', icon: '❌' });
      }
      return Notify.customer(order, 'CANCELLED', { reason: str_(ctx.reason, 300) });
    }
  }
};

/* ============================================================================
 * ตัวช่วยของ Trigger Engine
 * ========================================================================== */

/** แถวคิวโรงโม่ (Quarry_Pickups) เที่ยวแรกของออเดอร์ — สร้างให้ถ้ายังไม่มี */
function ensurePickupRow_(order) {
  return Trips.ensureRows(order)[0];
}

/** เก็บข้อมูลเที่ยวรถที่เหตุการณ์นี้กระทำไว้ใน ctx (ใช้ในข้อความแจ้งเตือน) + หมายเหตุในไทม์ไลน์ของออเดอร์หลายเที่ยว */
function tripCtx_(order, row, ctx) {
  var t = Trips.snapshot(order, row);
  t.items_text = Trips.itemsText({
    product_id: row.product_id, product_name: row.product_name, planned_qty: row.planned_qty, unit: row.unit
  }, orderItems_(order.order_id));
  ctx.trip = t;
  if (t.multi && !ctx.note) ctx.note = t.label + ' • ' + t.truck_plate;
  return t;
}

/** เที่ยวรถที่จะชั่งน้ำหนักปล่อยออก — ออเดอร์หลายเที่ยวต้องเป็นเที่ยวที่เช็กอินเข้าโรงโม่แล้วเท่านั้น */
function weighTrip_(order, ctx) {
  var pk = Trips.pick(order, ctx, 'ON_WEIGHBRIDGE_DONE');
  if (TRIP_DONE.indexOf(pk.pickup_status) >= 0) fail_('INVALID_TRANSITION', 'รถเที่ยวนี้ชั่งน้ำหนักและปล่อยออกจากโรงโม่ไปแล้ว');
  if (Trips.rows(order.order_id).length > 1 && ['AT_QUARRY', 'LOADING'].indexOf(pk.pickup_status) < 0) {
    fail_('INVALID_TRANSITION', 'รถเที่ยวนี้ยังไม่ได้เช็กอินเข้าโรงโม่ กรุณากด "รับรถเข้าตักหิน" ก่อน');
  }
  return pk;
}

/** เงินฝากของลูกค้าติดลบเกินวงเงินเครดิต (หรือไม่พอสำหรับออเดอร์นี้) → แจ้งแอดมินให้ตามเติมเงิน */
function accountLowAlert_(order) {
  var m = order.member_id ? Db.findOne(SHEET.MEMBERS, 'member_id', order.member_id) : null;
  if (!m) return;
  var acc = Account.view(m);
  var st = Money.state(order);
  var need = round2_(st.expected - st.charged);   // ค่าหินของเที่ยวที่ยังไม่มารับ (โดยประมาณ)
  if (acc.available - need >= 0) return;
  Notify.admins('เงินฝากลูกค้าไม่พอ ' + order.tracking_code, [
    'ลูกค้า: ' + (order.company_name || order.customer_name) + ' (' + order.phone + ')',
    'เงินฝากคงเหลือ: ' + money_(acc.balance) + ' บาท' + (acc.credit_limit ? ' | วงเงินเครดิต ' + money_(acc.credit_limit) + ' บาท' : ''),
    need > 0 ? 'ยังเหลือหินรอรับอีกประมาณ ' + money_(need) + ' บาท' : '',
    '→ แจ้งลูกค้าเติมเงิน แล้วบันทึก "รับเงินฝาก" ที่หน้าลูกค้า'
  ], adminOrderUrl_(order), { badge: 'เงินฝากไม่พอ', icon: '💳', button: 'เปิดออเดอร์นี้' });
}

/** บรรทัดเรื่องเที่ยวรถในแจ้งเตือนออเดอร์ใหม่ของแอดมิน (ว่าง = เที่ยวเดียวปกติ) */
function tripAdminLine_(order) {
  if (order.delivery_type === DELIVERY.STORE_DELIVERY) return '';
  if (Trips.count(order) > 1) return 'รถ: ' + Trips.truckText(order);
  var cap = Trips.defaultCapacity();
  var tons = 0;
  orderItems_(order.order_id).forEach(function (it) { if (String(it.unit) === 'ตัน') tons += num_(it.quantity); });
  return tons > cap * 1.1 ? '⚠️ ' + qty_(tons) + ' ตัน เกินรถ 1 เที่ยว (' + qty_(cap) + ' ตัน) — ลูกค้ายังไม่ได้แบ่งเที่ยวรถ กรุณาช่วยจัดเที่ยว' : '';
}

/** บรรทัดสรุปผลการอ่านสลิปสำหรับแจ้งแอดมิน ('' ถ้าอ่านอะไรไม่ได้) */
function slipReadLine_(rd, expected) {
  if (!rd || !rd.read) return '';
  var parts = [];
  if (rd.amount > 0) {
    parts.push('ยอดในสลิป ' + money_(rd.amount) + ' บาท' + (num_(expected) > 0 && Math.abs(rd.amount - num_(expected)) > Money.tol() ? ' ⚠️ ไม่ตรงกับยอดที่ต้องได้รับ' : ''));
  }
  if (rd.bank) parts.push(rd.bank);
  if (rd.time) parts.push('โอน ' + thaiDate_(rd.time, rd.time.length > 10));
  if (!rd.qr) parts.push('ไม่พบ QR ของสลิป');
  if (rd.account_match === false) parts.push('⚠️ เลขบัญชีผู้รับไม่ตรงกับบัญชีร้าน');
  return parts.length ? 'อ่านจากสลิป: ' + parts.join(' • ') : '';
}

function latestPayment_(orderId, status) {
  var list = Db.where(SHEET.PAYMENTS, function (p) {
    return String(p.order_id) === String(orderId) && (!status || p.verify_status === status);
  });
  return list.length ? list[list.length - 1] : null;
}

function assertDate_(s) {
  s = str_(s, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !parseDate_(s)) fail_('BAD_INPUT', 'รูปแบบวันที่ไม่ถูกต้อง');
  return s;
}

/** ลิงก์เปิดออเดอร์นี้ในหน้าแอดมินโดยตรง (ใช้รหัสภายในของออเดอร์ ไม่มีข้อมูลลูกค้าใน URL) */
function adminOrderUrl_(order) {
  var page = Urls.page('admin.html');
  return page && order && order.order_id ? page + '?order=' + encodeURIComponent(order.order_id) : page;
}

/** บรรทัดข้อมูลออเดอร์สำหรับฝ่ายโรงโม่ — เฉพาะสิ่งที่ต้องใช้เตรียมหิน (ไม่มีราคา/ยอดเงิน) */
function quarryOrderLines_(order) {
  return [
    'รายการ: ' + itemsText_(order.order_id),
    'นัดรับ: ' + thaiDate_(order.scheduled_date) + (order.scheduled_time_slot ? ' ' + order.scheduled_time_slot + ' น.' : ''),
    Trips.count(order) > 1 ? 'เที่ยวรถ: ' + Trips.truckText(order)
      : 'ทะเบียนรถ: ' + (order.truck_plate || '-') + (order.driver_name ? ' (' + order.driver_name + ')' : ''),
    'ลูกค้า: ' + (order.company_name || order.customer_name),
    // ฝ่ายโรงโม่ต้องรู้ว่าต้องเก็บเงินจากคนขับหรือไม่ (บอกเฉพาะสถานะ ไม่มีตัวเลข)
    (isReleased_(order.order_status) || Money.payLater(order)) ? 'การชำระเงิน: ' + Money.note(order) : ''
  ];
}

/** ยอดรวมหินแต่ละชนิดของออเดอร์ชุดหนึ่ง เช่น ['หิน 3/4 60 ตัน', 'หินคลุก 20 ตัน'] */
function quarryLoadTotals_(orders) {
  var sum = {}, names = {}, keys = [];
  orders.forEach(function (o) {
    orderItems_(o.order_id).forEach(function (it) {
      var key = String(it.product_id || it.product_name) + '|' + it.unit;
      if (sum[key] === undefined) { sum[key] = 0; names[key] = [it.product_name, it.unit]; keys.push(key); }
      sum[key] += num_(it.quantity);
    });
  });
  return keys.map(function (k) { return names[k][0] + ' ' + qty_(round2_(sum[k])) + ' ' + names[k][1]; });
}

/** จำนวนเที่ยวรถรวมของออเดอร์ชุดหนึ่ง */
function tripTotal_(orders) {
  return orders.reduce(function (n, o) { return n + Trips.count(o); }, 0);
}

/** แจ้งแอดมินเมื่อน้ำหนักสุทธิจริงต่างจากปริมาณที่สั่ง (และชำระเงินไว้) เกินเกณฑ์ */
function alertWeightVariance_(order, netWeight) {
  var v = weightVariance_(order, netWeight);
  if (!v || Math.abs(v.diff_pct) < Settings.num('WEIGHT_VARIANCE_ALERT_PCT', 3)) return;
  Notify.admins('น้ำหนักจริงต่างจากที่สั่ง ' + order.tracking_code, [
    'สั่ง ' + qty_(v.ordered) + ' ตัน | ชั่งได้ ' + qty_(v.net) + ' ตัน (' + (v.diff > 0 ? '+' : '') + qty_(v.diff) + ' ตัน)',
    'มูลค่าส่วนต่างก่อน VAT ประมาณ ' + (v.diff_amount > 0 ? '+' : '') + money_(v.diff_amount) + ' บาท',
    '→ กรุณาตรวจสอบและเคลียร์ส่วนต่างกับลูกค้า'
  ], adminOrderUrl_(order), { badge: 'น้ำหนักต่างจากที่สั่ง', icon: '⚖️', button: 'เปิดออเดอร์นี้' });
}

/** ส่วนต่างน้ำหนัก (คำนวณได้เมื่อออเดอร์มีสินค้าชนิดเดียว หน่วยเป็นตัน) */
function weightVariance_(order, netWeight) {
  var items = orderItems_(order.order_id);
  if (items.length !== 1 || String(items[0].unit) !== 'ตัน') return null;
  var ordered = num_(items[0].quantity);
  var net = num_(netWeight);
  if (ordered <= 0 || net <= 0) return null;
  var diff = round2_(net - ordered);
  return {
    ordered: ordered, net: net, diff: diff,
    diff_pct: round2_(diff / ordered * 100),
    diff_amount: round2_(diff * num_(items[0].unit_price))
  };
}

/* ============================================================================
 * Time-Driven Triggers (ติดตั้งด้วย setupAutoTriggers)
 * ========================================================================== */

/** ทุก 1 ชม.: ออเดอร์ CONFIRMED เกินเวลาที่กำหนดแล้วยังไม่อัปโหลดสลิป → เตือนลูกค้า */
function jobPaymentReminder() {
  var hours = Settings.num('PAYMENT_REMINDER_HOURS', 4) || 4;
  var max = Settings.num('PAYMENT_REMINDER_MAX', 3);
  var now = Date.now();
  var histBy = Db.groupBy(SHEET.HISTORY, 'order_id');
  Db.where(SHEET.ORDERS, function (o) {
    return o.order_status === STATUS.CONFIRMED && !isTrue_(o.is_deleted) && o.notify_line_user_id;
  }).forEach(function (o) {
    var hist = histBy[o.order_id] || [];
    var confirmedAt = null;
    var reminders = 0;
    hist.forEach(function (h) {
      if (h.to_status === STATUS.CONFIRMED && h.trigger_event !== 'ON_PAYMENT_REMINDER') confirmedAt = parseDate_(h.timestamp);
      if (h.trigger_event === 'ON_PAYMENT_REMINDER') reminders++;
    });
    if (!confirmedAt || reminders >= max) return;
    var due = confirmedAt.getTime() + hours * 3600000 * (reminders + 1);
    if (now < due) return;
    var ok = Notify.customer(o, 'PAYMENT_REMINDER');
    TriggerEngine.log(o, 'ON_PAYMENT_REMINDER', 'เตือนชำระเงินครั้งที่ ' + (reminders + 1), ok);
  });
}

/** ทุกวัน 07:00 น.: เตือนลูกค้าที่มีนัดรับหินวันนี้ + ส่งสรุปคิวให้ฝ่ายโรงโม่ */
function jobPickupMorningAlert() {
  var today = todayStr_();
  var byQuarry = {};
  var unpaid = [];
  Db.where(SHEET.ORDERS, function (o) {
    return !isTrue_(o.is_deleted) && String(o.scheduled_date) === today;
  }).forEach(function (o) {
    if (o.order_status === STATUS.PICKUP_ISSUED) {
      var ok = Notify.customer(o, 'PICKUP_TODAY');
      TriggerEngine.log(o, 'ON_PICKUP_MORNING_ALERT', 'เตือนนัดรับหินวันนี้', ok);
      (byQuarry[o.quarry_id] = byQuarry[o.quarry_id] || []).push(o);
    } else if (o.order_status === STATUS.CONFIRMED || o.order_status === STATUS.SLIP_UPLOADED || o.order_status === STATUS.SUBMITTED) {
      unpaid.push(o);
    }
  });
  Object.keys(byQuarry).forEach(function (qid) {
    var list = byQuarry[qid].sort(function (a, b) { return String(a.scheduled_time_slot).localeCompare(String(b.scheduled_time_slot)); });
    Notify.quarryStaff(qid, 'สรุปคิวรถวันนี้ ' + tripTotal_(list) + ' คัน (' + thaiDate_(today) + ')',
      ['รวมที่ต้องเตรียม: ' + quarryLoadTotals_(list).join(' • ')].concat(list.map(function (o) {
        return '• ' + (o.scheduled_time_slot || '-') + ' | ' + (Trips.truckText(o) || '-') + ' | ' + itemsText_(o.order_id);
      })), { badge: 'สรุปคิววันนี้', icon: '🌅' });
  });
  var total = Object.keys(byQuarry).reduce(function (n, k) { return n + tripTotal_(byQuarry[k]); }, 0);
  if (total || unpaid.length) {
    Notify.admins('สรุปนัดรับหินวันนี้ (' + thaiDate_(today) + ')', [
      'พร้อมรับหิน: ' + total + ' คัน',
      unpaid.length ? 'ยังไม่ชำระ/รอยืนยัน: ' + unpaid.map(function (o) { return o.tracking_code; }).join(', ') : ''
    ], Urls.page('admin.html'), { badge: 'สรุปนัดรับวันนี้', icon: '🌅' });
  }
}

/**
 * ทุกวัน 17:00 น.: สรุปคิวของ "วันพรุ่งนี้" ให้แต่ละโรงโม่ เพื่อเตรียมหินล่วงหน้า
 * นับเฉพาะออเดอร์ที่ชำระเงินแล้ว (พร้อมรับหิน) และบอกจำนวนที่ยังรอชำระแยกไว้ — ไม่มีข้อมูลราคา
 * คืนจำนวนโรงโม่ที่ส่งสรุปสำเร็จ
 */
function jobQuarryTomorrowSummary() {
  if (!Settings.flag('NOTIFY_QUARRY_EVENING_SUMMARY')) return 0;
  var tomorrow = fmtDate_(new Date(Date.now() + 86400000), 'yyyy-MM-dd');
  var ready = {}, pending = {};
  Db.where(SHEET.ORDERS, function (o) {
    return !isTrue_(o.is_deleted) && String(o.scheduled_date) === tomorrow;
  }).forEach(function (o) {
    if (o.order_status === STATUS.PICKUP_ISSUED) (ready[o.quarry_id] = ready[o.quarry_id] || []).push(o);
    else if (o.order_status === STATUS.CONFIRMED || o.order_status === STATUS.SLIP_UPLOADED) (pending[o.quarry_id] = pending[o.quarry_id] || []).push(o);
  });
  var sent = 0;
  Object.keys(ready).concat(Object.keys(pending).filter(function (k) { return !ready[k]; })).forEach(function (qid) {
    var list = (ready[qid] || []).sort(function (a, b) { return String(a.scheduled_time_slot).localeCompare(String(b.scheduled_time_slot)); });
    var wait = pending[qid] || [];
    var lines = [];
    if (list.length) {
      lines.push('รวมที่ต้องเตรียม: ' + quarryLoadTotals_(list).join(' • '));
      list.forEach(function (o) { lines.push('• ' + (o.scheduled_time_slot || '-') + ' | ' + (Trips.truckText(o) || '-') + ' | ' + itemsText_(o.order_id)); });
    }
    if (wait.length) lines.push('รอชำระเงินอีก ' + wait.length + ' ออเดอร์ (' + quarryLoadTotals_(wait).join(' • ') + ') — ยังไม่ยืนยัน');
    var ok = Notify.quarryStaff(qid, 'คิวพรุ่งนี้ ' + tripTotal_(list) + ' คัน (' + thaiDate_(tomorrow) + ')', lines,
      { badge: 'เตรียมหินสำหรับพรุ่งนี้', icon: '📋' });
    if (ok) sent++;
  });
  return sent;
}

/**
 * รถชั่งน้ำหนักออกไปแล้วแต่ยังไม่ได้เก็บเงิน (เกิน PAYMENT_OVERDUE_HOURS ชั่วโมง) → แจ้งแอดมินวันละครั้งต่อออเดอร์
 * คืนจำนวนออเดอร์ที่แจ้ง
 */
function unpaidAlert_() {
  var hours = Settings.num('PAYMENT_OVERDUE_HOURS', 2);
  var now = Date.now();
  var today = todayStr_();
  var histBy = Db.groupBy(SHEET.HISTORY, 'order_id');
  var orderBy = Db.indexBy(SHEET.ORDERS, 'order_id');
  var dueBy = {};
  Db.where(SHEET.PICKUPS, function (r) { return r.pay_status === 'DUE' && num_(r.pay_due) > 0; }).forEach(function (r) {
    var at = parseDate_(r.released_at || r.completed_at);
    if (!at || now < at.getTime() + hours * 3600000) return;
    dueBy[r.order_id] = round2_((dueBy[r.order_id] || 0) + num_(r.pay_due));
  });
  var list = Object.keys(dueBy).map(function (id) { return orderBy[id]; }).filter(function (o) {
    return o && !isTrue_(o.is_deleted) && o.order_status !== STATUS.CANCELLED && !(histBy[o.order_id] || []).some(function (h) {
      return h.trigger_event === 'ON_UNPAID_ALERT' && String(h.timestamp).substring(0, 10) === today;
    });
  });
  if (!list.length) return 0;
  Notify.admins('รับหินแล้วยังไม่ได้ชำระ ' + list.length + ' ออเดอร์', list.map(function (o) {
    return '• ' + o.tracking_code + ' | ' + (o.company_name || o.customer_name) + ' ' + o.phone + ' | ค้าง ' + money_(dueBy[o.order_id]) + ' บาท';
  }).concat(['→ ตามเก็บเงิน แล้วกด "บันทึกรับเงิน" ในออเดอร์']), Urls.page('admin.html'), { badge: 'ค้างชำระ', icon: '💰' });
  list.forEach(function (o) { TriggerEngine.log(o, 'ON_UNPAID_ALERT', 'รับหินแล้วยังค้างชำระ ' + money_(dueBy[o.order_id]) + ' บาท — แจ้งแอดมิน', false); });
  return list.length;
}

/** ทุก 2 ชม.: ออเดอร์เลยเวลานัดรับแล้วยังไม่เช็กอิน → แจ้งแอดมินโทรติดตาม (วันละครั้งต่อออเดอร์) + ตรวจยอดค้างชำระ */
function jobStuckOrderDetector() {
  try { unpaidAlert_(); } catch (err) { console.error('unpaidAlert_: ' + (err && err.stack || err)); }
  var grace = Settings.num('OVERDUE_GRACE_HOURS', 1);
  var now = Date.now();
  var today = todayStr_();
  var histBy = Db.groupBy(SHEET.HISTORY, 'order_id');
  var overdue = [];
  Db.where(SHEET.ORDERS, function (o) {
    return o.order_status === STATUS.PICKUP_ISSUED && !isTrue_(o.is_deleted) && o.scheduled_date;
  }).forEach(function (o) {
    var end = String(o.scheduled_time_slot || '').split('-')[1] || '17:00';
    var deadline = parseDate_(o.scheduled_date + ' ' + end.trim() + ':00');
    if (!deadline || now < deadline.getTime() + grace * 3600000) return;
    var alertedToday = (histBy[o.order_id] || []).some(function (h) {
      return h.trigger_event === 'ON_OVERDUE_ALERT' && String(h.timestamp).substring(0, 10) === today;
    });
    if (alertedToday) return;
    overdue.push(o);
  });
  if (!overdue.length) return;
  var ok = Notify.admins('รถยังไม่เข้ารับหินตามนัด ' + overdue.length + ' รายการ', overdue.map(function (o) {
    return '• ' + o.tracking_code + ' | ' + (o.company_name || o.customer_name) + ' ' + o.phone + ' | นัด ' +
      thaiDate_(o.scheduled_date) + ' ' + (o.scheduled_time_slot || '') + ' | ' + (Trips.truckText(o) || '-');
  }).concat(['→ กรุณาโทรติดตามลูกค้า']), Urls.page('admin.html'), { badge: 'รถไม่มาตามนัด', icon: '⏰' });
  overdue.forEach(function (o) {
    TriggerEngine.log(o, 'ON_OVERDUE_ALERT', 'เลยเวลานัดรับแล้วยังไม่เช็กอิน — แจ้งแอดมิน', false);
  });
  return ok;
}

/* ============================================================================
 * Sheet Sync Trigger (onEdit แบบ Installable)
 * เมื่อมีคนแก้ข้อมูลในชีตโดยตรง → ประทับ updated_at และลงประวัติการแก้สถานะ
 * ========================================================================== */
function onSheetEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    var name = sh.getName();
    var def = SCHEMA[name];
    var row = e.range.getRow();
    if (!def || row < 2 || name === SHEET.HISTORY || name === SHEET.SESSIONS) return;
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var editedCols = [];
    for (var c = e.range.getColumn(); c <= e.range.getLastColumn(); c++) editedCols.push(headers[c - 1]);
    var updatedCol = headers.indexOf('updated_at');
    if (updatedCol >= 0 && editedCols.indexOf('updated_at') < 0) {
      sh.getRange(row, updatedCol + 1, e.range.getNumRows(), 1).setValue(nowStr_());
    }
    if (name !== SHEET.ORDERS) return;
    var editor = '';
    try { editor = e.user ? e.user.getEmail() : ''; } catch (err) { editor = ''; }
    var idCol = headers.indexOf('order_id');
    var statusCol = headers.indexOf('order_status');
    for (var r = row; r < row + e.range.getNumRows(); r++) {
      var orderId = sh.getRange(r, idCol + 1).getValue();
      if (!orderId) continue;
      var statusEdited = editedCols.indexOf('order_status') >= 0;
      var current = sh.getRange(r, statusCol + 1).getValue();
      Db.insert(SHEET.HISTORY, {
        history_id: newId_('HIS'), order_id: orderId, trigger_event: 'ON_SHEET_EDIT',
        from_status: statusEdited && e.range.getNumRows() === 1 && e.range.getNumColumns() === 1 ? (e.oldValue || '') : current,
        to_status: current, changed_by_role: 'SHEET_EDITOR', changed_by_id: editor || 'unknown',
        note: 'แก้ไขในชีตโดยตรง: ' + editedCols.join(', '), line_notified: 'FALSE', notified_at: '', timestamp: nowStr_()
      });
    }
  } catch (err2) {
    console.error('onSheetEdit: ' + err2);
  }
}


/* ===================== gas/TripService.gs ===================== */
/**
 * ============================================================================
 *  TripService.gs — ออเดอร์เดียว รับหินหลายคัน / หลายเที่ยว
 * ============================================================================
 *  หลักการ
 *    - ออเดอร์ยังเป็น "ใบเดียว จ่ายครั้งเดียว ใบเสร็จใบเดียว" เหมือนเดิม
 *    - "เที่ยวรถ" (Trip) = รถ 1 คันเข้ารับหิน 1 ครั้ง — 1 เที่ยวบรรทุกหินชนิดเดียว
 *    - แผนเที่ยวรถเก็บที่ Orders.trips_json ตั้งแต่สั่งซื้อ (ลูกค้าจัดเอง หรือแอดมินจัดให้)
 *      เมื่อชำระเงินและปล่อยคิวแล้ว ระบบสร้างแถวใน Quarry_Pickups เที่ยวละ 1 แถว (trip_no)
 *      จากนั้นแถวใน Quarry_Pickups คือข้อมูลจริงของแต่ละเที่ยว (สถานะ น้ำหนัก รูปใบชั่ง)
 *    - ออเดอร์ที่ไม่มีแผน (trips_json ว่าง) = เที่ยวเดียวทั้งออเดอร์ ทำงานเหมือนเดิมทุกอย่าง
 *    - สถานะออเดอร์: PICKUP_ISSUED → AT_QUARRY_LOADING (รถคันแรกเข้า) → COMPLETED (ครบทุกเที่ยว)
 */

var TRIP_LOCKED = ['AT_QUARRY', 'LOADING', 'OUT_FOR_DELIVERY', 'COMPLETED'];   // รถเข้าโรงโม่แล้ว → แก้ไขเที่ยวนี้ไม่ได้
var TRIP_DONE = ['COMPLETED', 'OUT_FOR_DELIVERY'];                             // ชั่งน้ำหนักและปล่อยรถแล้ว
var TRIP_STATUS_LABEL = {
  PLANNED: 'รอชำระเงิน',
  SCHEDULED: 'รอเข้ารับหิน',
  DRIVER_EN_ROUTE: 'กำลังเดินทาง',
  AT_QUARRY: 'ถึงโรงโม่แล้ว',
  LOADING: 'กำลังตักหิน',
  COMPLETED: 'รับหินแล้ว',
  OUT_FOR_DELIVERY: 'ออกจัดส่ง',
  CANCELLED: 'ยกเลิก'
};

function isArray_(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
function hasValue_(v) { return v !== '' && v !== null && v !== undefined; }
function tripNo_(row) { return Math.round(num_(row.trip_no)) || 1; }

var Trips = {

  maxPerOrder: function () {
    return Math.min(Math.max(Math.round(Settings.num('MAX_TRIPS_PER_ORDER', 30)) || 30, 1), 60);
  },

  /** ความจุรถตั้งต้น (ตัน/เที่ยว) ที่ใช้ช่วยแบ่งเที่ยวเมื่อยังไม่รู้ความจุของรถคันนั้น */
  defaultCapacity: function () {
    var n = Settings.num('DEFAULT_TRUCK_CAPACITY', 30);
    return n > 0 && n <= 200 ? n : 30;
  },

  /** แผนเที่ยวรถที่เก็บไว้กับออเดอร์ (ก่อนปล่อยคิว) */
  plan: function (order) {
    try {
      var a = JSON.parse(order.trips_json || '[]');
      return isArray_(a) ? a : [];
    } catch (e) {
      return [];
    }
  },

  /** แถวเที่ยวรถจริงของออเดอร์ (หลังปล่อยคิว) เรียงตามลำดับเที่ยว — ไม่รวมเที่ยวที่ยกเลิก */
  rows: function (orderId) {
    return Db.where(SHEET.PICKUPS, function (r) {
      return String(r.order_id) === String(orderId) && r.pickup_status !== 'CANCELLED';
    }).sort(function (a, b) { return tripNo_(a) - tripNo_(b); });
  },

  /**
   * ตรวจและจัดรูปแผนเที่ยวรถที่ส่งเข้ามา
   *   req   : [{ truck_plate, driver_name, driver_phone, product_id, qty, capacity }]
   *   lines : รายการสินค้าของออเดอร์ [{ product_id, product_name, unit, quantity }]
   *   base  : รถหลักของออเดอร์ (ใช้เมื่อเที่ยวนั้นไม่ได้ระบุรถ)
   *   strict: true = ยอดรวมของแต่ละชนิดหินต้องเท่ากับที่สั่ง (ลูกค้าจัดเอง)
   * คืน { trips: [...], mismatch: [ข้อความยอดไม่ตรง] }
   */
  normalizePlan: function (req, lines, base, strict) {
    var list = isArray_(req) ? req : [];
    var out = { trips: [], mismatch: [] };
    if (!list.length) return out;
    var max = this.maxPerOrder();
    if (list.length > max) fail_('BAD_INPUT', 'แบ่งได้สูงสุด ' + max + ' เที่ยวต่อออเดอร์ กรุณาแยกออเดอร์ หรือติดต่อแอดมิน');
    base = base || {};
    var byId = {};
    lines.forEach(function (l) { byId[String(l.product_id)] = l; });
    var basePlate = str_(base.truck_plate, 30);
    var sum = {};
    out.trips = list.map(function (t, i) {
      t = t || {};
      var no = i + 1;
      var plate = str_(t.truck_plate, 30) || basePlate;
      if (!plate) fail_('BAD_INPUT', 'กรุณากรอกทะเบียนรถของเที่ยวที่ ' + no);
      var line = t.product_id ? byId[String(t.product_id)] : (lines.length === 1 ? lines[0] : null);
      if (!line) fail_('BAD_INPUT', 'เที่ยวที่ ' + no + ' ยังไม่ได้เลือกชนิดหิน (หรือเป็นหินที่ไม่มีในออเดอร์นี้)');
      var q = round2_(t.qty);
      if (!(q > 0)) fail_('BAD_INPUT', 'กรุณากรอกจำนวนหินของเที่ยวที่ ' + no);
      if (q > 200) fail_('BAD_INPUT', 'เที่ยวที่ ' + no + ' บรรทุกเกิน 200 ' + line.unit + ' กรุณาตรวจสอบ');
      sum[line.product_id] = round2_((sum[line.product_id] || 0) + q);
      var same = normalizePlate_(plate) === normalizePlate_(basePlate);
      var cap = round2_(t.capacity);
      var trip = {
        no: no, truck_plate: plate,
        driver_name: str_(t.driver_name, 80) || (same ? str_(base.driver_name, 80) : ''),
        driver_phone: normalizePhone_(t.driver_phone) || (same ? normalizePhone_(base.driver_phone) : ''),
        product_id: line.product_id, product_name: line.product_name, unit: line.unit, qty: q
      };
      if (cap > 0 && cap <= 200) trip.capacity = cap;
      if (t.pickup_id) trip.pickup_id = str_(t.pickup_id, 40);
      return trip;
    });
    lines.forEach(function (l) {
      var s = sum[l.product_id] || 0;
      if (Math.abs(s - num_(l.quantity)) > 0.005) {
        out.mismatch.push(l.product_name + ' จัดลงเที่ยวรถ ' + qty_(s) + ' ' + l.unit + ' แต่สั่ง ' + qty_(l.quantity) + ' ' + l.unit);
      }
    });
    if (strict && out.mismatch.length) {
      fail_('BAD_INPUT', 'แผนเที่ยวรถยังไม่ครบตามที่สั่ง: ' + out.mismatch.join(' / ') + ' กรุณาจัดให้ครบ');
    }
    return out;
  },

  /** รูปแบบที่เก็บลง Orders.trips_json */
  toPlanJson: function (trips) {
    return JSON.stringify(trips.map(function (t, i) {
      var o = {
        no: t.no || (i + 1), truck_plate: t.truck_plate || '', driver_name: t.driver_name || '', driver_phone: t.driver_phone || '',
        product_id: t.product_id || '', product_name: t.product_name || '', unit: t.unit || '', qty: num_(t.qty)
      };
      if (t.capacity) o.capacity = num_(t.capacity);
      return o;
    }));
  },

  /** สร้างแถวเที่ยวรถใน Quarry_Pickups เมื่อปล่อยคิว (เรียกซ้ำได้ — มีแล้วไม่สร้างใหม่) */
  ensureRows: function (order) {
    var existing = this.rows(order.order_id);
    if (existing.length) return existing;
    var self = this;
    return withLock_(function () {
      var again = self.rows(order.order_id);
      if (again.length) return again;
      var plan = order.delivery_type === DELIVERY.STORE_DELIVERY ? [] : self.plan(order);
      if (plan.length < 2) {
        plan = [{ truck_plate: order.truck_plate, driver_name: order.driver_name, driver_phone: order.driver_phone }];
      }
      return plan.map(function (t, i) {
        return Db.insert(SHEET.PICKUPS, {
          pickup_id: newId_('PKU'), order_id: order.order_id, quarry_id: order.quarry_id,
          truck_plate: t.truck_plate || order.truck_plate, driver_name: t.driver_name || '', driver_phone: t.driver_phone || '',
          pickup_status: 'SCHEDULED', trip_no: i + 1,
          product_id: t.product_id || '', product_name: t.product_name || '',
          planned_qty: t.product_id ? num_(t.qty) : '', unit: t.unit || ''
        });
      });
    });
  },

  /**
   * รายการเที่ยวรถของออเดอร์ในรูปแบบเดียวกันทุกช่วง
   *   หลังปล่อยคิว = จากแถวจริง | ก่อนปล่อยคิว = จากแผน (สถานะ PLANNED) | ไม่มีแผน = เที่ยวเดียวทั้งออเดอร์
   */
  list: function (order) {
    var rows = this.rows(order.order_id);
    if (rows.length) {
      return rows.map(function (r) {
        return {
          pickup_id: r.pickup_id, trip_no: tripNo_(r), truck_plate: r.truck_plate || order.truck_plate,
          driver_name: r.driver_name || '', driver_phone: r.driver_phone || '',
          product_id: r.product_id || '', product_name: r.product_name || '',
          planned_qty: hasValue_(r.planned_qty) ? num_(r.planned_qty) : '', unit: r.unit || '',
          status: r.pickup_status || 'SCHEDULED', row: r
        };
      });
    }
    var plan = order.delivery_type === DELIVERY.STORE_DELIVERY ? [] : this.plan(order);
    if (plan.length > 1) {
      return plan.map(function (t, i) {
        return {
          pickup_id: '', trip_no: i + 1, truck_plate: t.truck_plate || order.truck_plate,
          driver_name: t.driver_name || '', driver_phone: t.driver_phone || '',
          product_id: t.product_id || '', product_name: t.product_name || '',
          planned_qty: num_(t.qty), unit: t.unit || '', capacity: t.capacity || '', status: 'PLANNED', row: null
        };
      });
    }
    return [{
      pickup_id: '', trip_no: 1, truck_plate: order.truck_plate, driver_name: order.driver_name || '',
      driver_phone: order.driver_phone || '', product_id: '', product_name: '', planned_qty: '', unit: '',
      status: 'PLANNED', row: null
    }];
  },

  count: function (order) {
    var rows = this.rows(order.order_id);
    if (rows.length) return rows.length;
    var n = order.delivery_type === DELIVERY.STORE_DELIVERY ? 0 : this.plan(order).length;
    return n > 1 ? n : 1;
  },

  label: function (tripNo, count) {
    return 'เที่ยว ' + tripNo + '/' + count;
  },

  /** ข้อความทะเบียนรถของทั้งออเดอร์ เช่น "3 เที่ยว: 70-1234 กทม ×2, 82-5678 สบ" (เที่ยวเดียว = ทะเบียนรถ) */
  truckText: function (order) {
    var trips = this.list(order);
    if (trips.length < 2) return trips[0].truck_plate || order.truck_plate || '';
    var n = {}, keys = [];
    trips.forEach(function (t) {
      var k = normalizePlate_(t.truck_plate) || '-';
      if (!n[k]) { n[k] = { plate: t.truck_plate || '-', count: 0 }; keys.push(k); }
      n[k].count++;
    });
    return trips.length + ' เที่ยว: ' + keys.map(function (k) { return n[k].plate + (n[k].count > 1 ? ' ×' + n[k].count : ''); }).join(', ');
  },

  /** รายการหินของเที่ยวนี้ (เที่ยวเดียวทั้งออเดอร์ = ทุกรายการของออเดอร์) */
  itemsOf: function (trip, orderItems) {
    if (!trip.product_id) {
      return (orderItems || []).map(function (it) {
        return { product_name: it.product_name, size_spec: it.size_spec, quantity: num_(it.quantity), unit: it.unit };
      });
    }
    var src = (orderItems || []).filter(function (it) { return String(it.product_id) === String(trip.product_id); })[0] || {};
    return [{
      product_name: trip.product_name || src.product_name || '', size_spec: src.size_spec || '',
      quantity: num_(trip.planned_qty), unit: trip.unit || src.unit || ''
    }];
  },

  itemsText: function (trip, orderItems) {
    return this.itemsOf(trip, orderItems).map(function (it) { return it.product_name + ' ' + qty_(it.quantity) + ' ' + it.unit; }).join(', ');
  },

  /** สถานะของเที่ยวรถ แปลงเป็นค่าเดียวกับสถานะออเดอร์ (หน้าโรงโม่/บัตรคิวใช้ตัดสินปุ่มที่แสดง) */
  asOrderStatus: function (order, trip, multi) {
    if (!multi || !trip.row) return order.order_status;
    var s = trip.status;
    if (s === 'COMPLETED') return STATUS.COMPLETED;
    if (s === 'OUT_FOR_DELIVERY') return STATUS.OUT_FOR_DELIVERY;
    if (s === 'AT_QUARRY' || s === 'LOADING') return STATUS.AT_QUARRY_LOADING;
    return STATUS.PICKUP_ISSUED;
  },

  /**
   * เลือกเที่ยวรถที่เหตุการณ์นี้กระทำ
   *   ref.pickup_id / ref.trip_no ระบุเที่ยวตรง ๆ — ถ้าไม่ระบุ ระบบเลือกให้เฉพาะเมื่อไม่กำกวม
   */
  pick: function (order, ref, event) {
    ref = ref || {};
    var rows = this.ensureRows(order);
    var hit;
    if (ref.pickup_id) {
      hit = rows.filter(function (r) { return String(r.pickup_id) === String(ref.pickup_id); })[0];
      if (!hit) fail_('NOT_FOUND', 'ไม่พบเที่ยวรถนี้ในออเดอร์ (อาจถูกแก้แผนเที่ยวรถแล้ว) กรุณารีเฟรช');
      return hit;
    }
    if (ref.trip_no) {
      hit = rows.filter(function (r) { return tripNo_(r) === Math.round(num_(ref.trip_no)); })[0];
      if (!hit) fail_('NOT_FOUND', 'ออเดอร์นี้ไม่มีเที่ยวที่ ' + Math.round(num_(ref.trip_no)));
      return hit;
    }
    if (rows.length === 1) return rows[0];
    function inStatus(list) { return rows.filter(function (r) { return list.indexOf(r.pickup_status) >= 0; }); }
    var cand;
    if (event === 'ON_WEIGHBRIDGE_DONE') {
      cand = inStatus(['LOADING']);
      if (!cand.length) cand = inStatus(['AT_QUARRY']);
      if (cand.length === 1) return cand[0];
      fail_('BAD_INPUT', 'ออเดอร์นี้มีหลายเที่ยว กรุณาเลือกเที่ยวรถที่จะปล่อย');
    }
    if (event === 'ON_DRIVER_EN_ROUTE') cand = inStatus(['SCHEDULED']);
    else {
      cand = inStatus(['AT_QUARRY']);
      if (!cand.length) cand = inStatus(['DRIVER_EN_ROUTE']);
      if (!cand.length) cand = inStatus(['SCHEDULED']);
    }
    return cand[0] || rows[rows.length - 1];
  },

  /** ข้อมูลย่อของเที่ยวรถสำหรับใช้ในข้อความแจ้งเตือน/ประวัติ */
  snapshot: function (order, row) {
    var rows = this.rows(order.order_id);
    var done = rows.filter(function (r) { return TRIP_DONE.indexOf(r.pickup_status) >= 0; }).length;
    var multi = rows.length > 1;
    return {
      pickup_id: row.pickup_id, trip_no: tripNo_(row), trip_count: rows.length, multi: multi, done: done,
      left: rows.length - done, truck_plate: row.truck_plate || order.truck_plate || '',
      label: multi ? this.label(tripNo_(row), rows.length) : '',
      ref_id: hasValue_(row.trip_no) ? row.pickup_id : ''   // แถวรุ่นเก่า (ไม่มี trip_no) ใช้เอกสารแบบไม่ผูกเที่ยวเหมือนเดิม
    };
  },

  /** น้ำหนักสุทธิรวมของทุกเที่ยวที่ชั่งแล้ว */
  netTotal: function (orderId) {
    var total = 0, any = false;
    this.rows(orderId).forEach(function (r) {
      if (hasValue_(r.weighbridge_weight)) { total += num_(r.weighbridge_weight); any = true; }
    });
    return any ? round2_(total) : '';
  },

  /**
   * แอดมินแก้แผนเที่ยวรถ (เรียกภายใน Lock)
   *   - ก่อนปล่อยคิว: เขียนแผนใหม่ลง Orders.trips_json
   *   - หลังปล่อยคิว: เที่ยวที่รถเข้าโรงโม่แล้วคงเดิม เที่ยวที่เหลือแก้/เพิ่ม/ยกเลิกได้
   * คืน { trip_count, mismatch[], all_done }
   */
  replan: function (order, reqTrips, allowMismatch) {
    var self = this;
    var items = orderItems_(order.order_id);
    var lines = items.map(function (it) {
      return { product_id: it.product_id, product_name: it.product_name, unit: it.unit, quantity: num_(it.quantity) };
    });
    var base = { truck_plate: order.truck_plate, driver_name: order.driver_name, driver_phone: order.driver_phone };
    var rows = this.rows(order.order_id);
    var locked = rows.filter(function (r) { return TRIP_LOCKED.indexOf(r.pickup_status) >= 0; });
    var editable = rows.filter(function (r) { return TRIP_LOCKED.indexOf(r.pickup_status) < 0; });
    var lockedIds = {};
    locked.forEach(function (r) { lockedIds[String(r.pickup_id)] = true; });
    var req = (isArray_(reqTrips) ? reqTrips : []).filter(function (t) { return !(t && t.pickup_id && lockedIds[String(t.pickup_id)]); });

    // ---- กลับเป็น "เที่ยวเดียวทั้งออเดอร์" ----
    var whole = !locked.length && req.length <= 1;
    var plan;
    var mismatch = [];
    if (whole) {
      var one = req[0] || {};
      plan = [{
        no: 1, truck_plate: str_(one.truck_plate, 30) || base.truck_plate,
        driver_name: one.truck_plate ? str_(one.driver_name, 80) : (base.driver_name || ''),
        driver_phone: one.truck_plate ? normalizePhone_(one.driver_phone) : (base.driver_phone || ''),
        product_id: '', product_name: '', unit: '', qty: '',
        pickup_id: one.pickup_id ? str_(one.pickup_id, 40) : (editable[0] ? editable[0].pickup_id : '')
      }];
      if (!plan[0].truck_plate) fail_('BAD_INPUT', 'กรุณากรอกทะเบียนรถ');
    } else {
      var wholeLocked = locked.filter(function (r) { return !r.product_id; })[0];
      if (wholeLocked && lines.length > 1) {
        fail_('INVALID_TRANSITION', 'รถของออเดอร์นี้เข้าโรงโม่แล้วแบบเที่ยวเดียว (มีหินหลายชนิด) จึงแบ่งเที่ยวเพิ่มไม่ได้');
      }
      var norm = this.normalizePlan(req, lines, base, false);
      plan = norm.trips;
      // ยอดรวม = เที่ยวที่ล็อกแล้ว (ตามแผน) + เที่ยวที่จัดใหม่
      var sum = {};
      plan.forEach(function (t) { sum[t.product_id] = round2_((sum[t.product_id] || 0) + num_(t.qty)); });
      locked.forEach(function (r) {
        if (r.product_id) sum[r.product_id] = round2_((sum[r.product_id] || 0) + num_(r.planned_qty));
      });
      if (wholeLocked) {
        // รถคันแรกเข้าโรงโม่แล้วโดยไม่ได้แบ่งเที่ยว → เที่ยวนั้นรับ "ส่วนที่เหลือ" จากเที่ยวที่เพิ่มใหม่
        var rest = round2_(num_(lines[0].quantity) - (sum[lines[0].product_id] || 0));
        if (rest <= 0) fail_('BAD_INPUT', 'เที่ยวที่เพิ่มใหม่รวมกันเกินจำนวนที่สั่งแล้ว (รถคันแรกเข้าโรงโม่อยู่) กรุณาลดจำนวน');
        Db.update(SHEET.PICKUPS, 'pickup_id', wholeLocked.pickup_id, {
          trip_no: tripNo_(wholeLocked), product_id: lines[0].product_id, product_name: lines[0].product_name,
          unit: lines[0].unit, planned_qty: rest
        });
        sum[lines[0].product_id] = round2_((sum[lines[0].product_id] || 0) + rest);
      }
      lines.forEach(function (l) {
        var s = sum[l.product_id] || 0;
        if (Math.abs(s - num_(l.quantity)) > 0.005) {
          mismatch.push(l.product_name + ' จัดลงเที่ยวรถรวม ' + qty_(s) + ' ' + l.unit + ' แต่สั่ง ' + qty_(l.quantity) + ' ' + l.unit);
        }
      });
      if (mismatch.length && !allowMismatch) {
        fail_('TRIP_SUM_MISMATCH', 'แผนเที่ยวรถไม่เท่ากับที่สั่ง: ' + mismatch.join(' / '));
      }
      if (!plan.length && !locked.length) fail_('BAD_INPUT', 'ต้องมีอย่างน้อย 1 เที่ยว');
      if (plan.length + locked.length > this.maxPerOrder()) {
        fail_('BAD_INPUT', 'แบ่งได้สูงสุด ' + this.maxPerOrder() + ' เที่ยวต่อออเดอร์');
      }
    }

    var patch = { updated_at: nowStr_() };
    if (!rows.length) {
      // ---- ยังไม่ปล่อยคิว: เก็บเป็นแผน ----
      var multi = !whole && plan.length > 1;
      patch.trips_json = multi ? this.toPlanJson(plan) : '';
      patch.trip_count = multi ? plan.length : 1;
      patch.truck_plate = plan[0].truck_plate;
      patch.driver_name = plan[0].driver_name || '';
      patch.driver_phone = plan[0].driver_phone || '';
      Db.update(SHEET.ORDERS, 'order_id', order.order_id, patch);
      return { trip_count: patch.trip_count, mismatch: mismatch, all_done: false };
    }

    // ---- ปล่อยคิวแล้ว: ปรับแถวจริง ----
    var used = {};
    locked.forEach(function (r) { used[tripNo_(r)] = true; });
    var next = 1;
    function takeNo() { while (used[next]) next++; used[next] = true; return next; }
    var editableBy = {};
    editable.forEach(function (r) { editableBy[String(r.pickup_id)] = r; });
    var kept = {};
    plan.forEach(function (t) {
      var no = takeNo();
      var fields = {
        truck_plate: t.truck_plate, driver_name: t.driver_name || '', driver_phone: t.driver_phone || '', trip_no: no,
        product_id: t.product_id || '', product_name: t.product_name || '',
        planned_qty: t.product_id ? num_(t.qty) : '', unit: t.unit || ''
      };
      var target = t.pickup_id ? editableBy[String(t.pickup_id)] : null;
      if (target && !kept[target.pickup_id]) {
        kept[target.pickup_id] = true;
        if (normalizePlate_(target.truck_plate) !== normalizePlate_(t.truck_plate) && target.pickup_status === 'DRIVER_EN_ROUTE') {
          fields.pickup_status = 'SCHEDULED';   // เปลี่ยนรถ → รถคันใหม่ยังไม่ได้ออกเดินทาง
          fields.en_route_at = '';
        }
        Db.update(SHEET.PICKUPS, 'pickup_id', target.pickup_id, fields);
      } else {
        fields.pickup_id = newId_('PKU');
        fields.order_id = order.order_id;
        fields.quarry_id = order.quarry_id;
        fields.pickup_status = 'SCHEDULED';
        Db.insert(SHEET.PICKUPS, fields);
      }
    });
    editable.forEach(function (r) {
      if (!kept[r.pickup_id]) Db.update(SHEET.PICKUPS, 'pickup_id', r.pickup_id, { pickup_status: 'CANCELLED' });
    });
    var active = this.rows(order.order_id);
    // ความจุรถที่ลูกค้าเคยระบุ (เก็บในแผนเดิม) ยังจำไว้ตามทะเบียน
    var capBy = {};
    this.plan(order).concat(plan).forEach(function (t) { if (t.capacity) capBy[normalizePlate_(t.truck_plate)] = t.capacity; });
    patch.trip_count = active.length;
    patch.trips_json = active.length > 1 || active[0].product_id ? this.toPlanJson(active.map(function (r) {
      return {
        no: tripNo_(r), truck_plate: r.truck_plate, driver_name: r.driver_name, driver_phone: r.driver_phone,
        product_id: r.product_id, product_name: r.product_name, unit: r.unit, qty: r.planned_qty,
        capacity: capBy[normalizePlate_(r.truck_plate)] || ''
      };
    })) : '';
    patch.truck_plate = active[0].truck_plate || order.truck_plate;
    patch.driver_name = active[0].driver_name || '';
    patch.driver_phone = active[0].driver_phone || '';
    Db.update(SHEET.ORDERS, 'order_id', order.order_id, patch);
    return {
      trip_count: active.length, mismatch: mismatch,
      all_done: active.every(function (r) { return TRIP_DONE.indexOf(r.pickup_status) >= 0; })
    };
  }
};


/* ===================== tools/demo-seed.js ===================== */
/**
 * demo-seed.js — ข้อมูลตัวอย่างสำหรับ "โหมดเดโม" (ถูกรวมเข้า web/js/demo-backend.js)
 * ทุกชื่อ/เบอร์โทร/ราคาในไฟล์นี้เป็นข้อมูลสมมุติเพื่อการสาธิตเท่านั้น
 * บัญชีเดโม:  admin / coordinator / quarry01  รหัสผ่าน demo1234
 *             สมาชิก 0812345678 รหัสผ่าน 123456
 */
var DEMO_TINY_PNG_ = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** รูปตัวอย่าง (สลิป/ใบชั่ง) วาดด้วย Canvas เมื่ออยู่ในเบราว์เซอร์ */
function demoImage_(title, lines, color) {
  if (typeof document === 'undefined') return DEMO_TINY_PNG_;
  try {
    var c = document.createElement('canvas');
    c.width = 480; c.height = 620;
    var g = c.getContext('2d');
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, 480, 620);
    g.fillStyle = color || '#0B234A'; g.fillRect(0, 0, 480, 96);
    g.fillStyle = '#FFFFFF'; g.font = 'bold 26px sans-serif'; g.fillText(title, 24, 58);
    g.fillStyle = '#1E293B'; g.font = '20px sans-serif';
    (lines || []).forEach(function (ln, i) { g.fillText(ln, 24, 150 + i * 40); });
    g.fillStyle = '#94A3B8'; g.font = '16px sans-serif'; g.fillText('ภาพตัวอย่างสำหรับโหมดเดโม', 24, 590);
    g.strokeStyle = '#EAB338'; g.lineWidth = 6; g.strokeRect(3, 3, 474, 614);
    return c.toDataURL('image/jpeg', 0.8);
  } catch (e) {
    return DEMO_TINY_PNG_;
  }
}

function demoSeed_(root) {
  setupAll();
  ['admin', 'coordinator', 'quarry01'].forEach(function (u) { resetStaffPassword(u, 'demo1234'); });
  Secrets.set('LINE_CHANNEL_ACCESS_TOKEN', 'DEMO');
  var settings = {
    BASE_URL: root.__WPAT_DEMO_BASE || '', COMPANY_PHONE: '02-000-0000',
    BANK_NAME: 'ธนาคารตัวอย่าง (เดโม)', BANK_ACCOUNT_NAME: 'บริษัท ดับบลิว พัทธ์ จำกัด',
    BANK_ACCOUNT_NO: '000-0-00000-0', QR_API_URL: ''
  };
  Object.keys(settings).forEach(function (k) { Settings.set(k, settings[k]); });

  var quarry = Db.all(SHEET.QUARRIES)[0];
  Db.update(SHEET.QUARRIES, 'quarry_id', quarry.quarry_id, {
    name: 'โรงโม่หินตัวอย่าง (เดโม)', address: 'ที่อยู่โรงโม่ตัวอย่าง จ.สระบุรี', contact_phone: '0800000000',
    // เดโม: ผูกกลุ่ม LINE ไว้ให้แล้ว เพื่อให้เห็นข้อความแจ้งเตือนในปุ่ม "LINE ที่ระบบส่ง" (รหัสกลุ่มจำลอง = ชื่อกลุ่ม)
    line_group_id: 'กลุ่ม LINE โรงโม่ (เดโม)', line_group_name: 'กลุ่ม LINE โรงโม่ (เดโม)'
  });
  Settings.set('ADMIN_LINE_GROUP_ID', 'กลุ่ม LINE แอดมิน (เดโม)');
  Settings.set('ADMIN_LINE_GROUP_NAME', 'กลุ่ม LINE แอดมิน (เดโม)');

  var prices = { R01: 380, R02: 420, R03: 430, R04: 290, R05: 260, R06: 350, R07: 330 };
  Object.keys(prices).forEach(function (sku) {
    var p = prices[sku];
    Db.update(SHEET.PRODUCTS, 'product_id', 'PRD-' + sku, {
      price_per_unit: p, price_2: p - 10, price_3: p - 20, price_4: p - 30, cost_per_unit: Math.round(p * 0.72), min_order: 5
    });
  });

  // ---------- ตัวสุ่มแบบกำหนด seed (ผลลัพธ์เหมือนเดิมทุกครั้ง) ----------
  var seed = 20251129;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

  var customers = [
    ['บจก. เอบีซี คอนสตรัคชั่น (ตัวอย่าง)', 'คุณสมชาย ตัวอย่าง', '0811110001', '70-1001 กทม', 3],
    ['หจก. รุ่งเรืองการโยธา (ตัวอย่าง)', 'คุณวิชัย ตัวอย่าง', '0811110002', '70-1002 สบ', 2],
    ['บจก. ไทยถมดิน (ตัวอย่าง)', 'คุณอนันต์ ตัวอย่าง', '0811110003', '71-2003 ปท', 2],
    ['', 'คุณประเสริฐ ตัวอย่าง', '0811110004', '82-3004 นบ', 1],
    ['บจก. สยามคอนกรีตเวิร์ค (ตัวอย่าง)', 'คุณมานะ ตัวอย่าง', '0811110005', '70-4005 กทม', 4],
    ['', 'คุณสุนีย์ ตัวอย่าง', '0811110006', '83-5006 อย', 1],
    ['หจก. เจริญทรัพย์ขนส่ง (ตัวอย่าง)', 'คุณธนา ตัวอย่าง', '0811110007', '72-6007 ฉช', 1],
    ['บจก. พัฒนาที่ดินไทย (ตัวอย่าง)', 'คุณกิตติ ตัวอย่าง', '0811110008', '70-7008 กทม', 2]
  ];
  var members = customers.map(function (c, i) {
    return Db.insert(SHEET.MEMBERS, {
      member_id: 'MEM-DEMO-' + (i + 1), customer_key: c[2], line_user_id: i % 2 === 0 ? 'UdemoLine' + (i + 1) : '',
      full_name: c[1], company_name: c[0], tax_id: c[0] ? '01055000000' + ('0' + (i + 1)).slice(-2) : '', phone: c[2],
      password_hash: '', billing_address: 'ที่อยู่ลูกค้าตัวอย่าง ' + (i + 1), default_delivery_address: '',
      saved_trucks_json: JSON.stringify([{ plate: c[3], driver_name: 'คนขับ ' + (i + 1), driver_phone: '08999900' + ('0' + (i + 1)).slice(-2) }]),
      total_orders_count: 0, total_spent_amount: 0, total_quantity_ordered: 0, last_order_at: '',
      customer_segment: 'NEW', admin_internal_notes: i === 0 ? 'ลูกค้าประจำ ชำระตรงเวลา' : '', points_balance: 0, tier: 'STANDARD',
      line_chat_mode: 'BOT', is_registered_member: 'FALSE', created_at: addDaysStr_(todayStr_(), -300) + ' 09:00:00',
      updated_at: nowStr_(), customer_code: 'C' + ('000' + (i + 1)).slice(-4), price_tier: c[4], tax_branch: c[0] ? 'สำนักงานใหญ่' : ''
    });
  });
  Settings.set('CUSTOMER_CODE_SEQ', String(customers.length));

  // ---------- ประวัติย้อนหลัง ~10 เดือน (ออเดอร์ที่ปิดงานแล้ว) ----------
  var products = Db.all(SHEET.PRODUCTS);
  var slots = OrderSvc.timeSlots();
  var today = todayStr_();
  var weights = [5, 5, 4, 3, 3, 2, 1, 1];
  var bag = [];
  weights.forEach(function (w, i) { for (var k = 0; k < w; k++) bag.push(i); });
  var seasonal = [1.15, 1.25, 1.3, 1.1, 0.9, 0.75, 0.7, 0.72, 0.8, 0.95, 1.1, 1.2]; // ช่วงหน้าแล้งงานก่อสร้างคึกคัก
  for (var back = 300; back >= 2; back--) {
    var day = addDaysStr_(today, -back);
    var monthIdx = Number(day.substring(5, 7)) - 1;
    var chance = 0.36 * seasonal[monthIdx] * (1 + (300 - back) / 600);
    if (rnd() > chance) continue;
    var ci = pick(bag);
    var cust = customers[ci], mem = members[ci];
    var prod = pick(products);
    var qty = 10 + Math.floor(rnd() * 23);
    var price = priceForTier_(prod, cust[4]);
    var sub = round2_(qty * price);
    var totals = calcTotals_(sub, 0, 0);
    var orderId = 'ORD-DEMO-' + back;
    var hh = ('0' + (8 + Math.floor(rnd() * 8))).slice(-2);
    var created = day + ' ' + hh + ':15:00';
    var doneAt = addDaysStr_(day, 1) + ' 10:30:00';
    Db.insert(SHEET.ORDERS, {
      order_id: orderId, tracking_code: 'WP-' + day.substring(2).replace(/-/g, '') + '-' + randCode_(5), tracking_url: '',
      driver_pass_key: randCode_(24), driver_pass_url: '', member_id: mem.member_id, customer_key: cust[2],
      is_repeat_customer: 'TRUE', previous_order_count: 1, notify_line_user_id: mem.line_user_id,
      customer_name: cust[1], company_name: cust[0], tax_id: mem.tax_id, phone: cust[2], delivery_type: 'SELF_PICKUP',
      delivery_address: '', delivery_lat_lng: '', assigned_driver_id: '', quarry_id: quarry.quarry_id, truck_plate: cust[3],
      driver_name: 'คนขับ ' + (ci + 1), driver_phone: '', scheduled_date: addDaysStr_(day, 1), scheduled_time_slot: pick(slots),
      subtotal: sub, delivery_fee: 0, discount: 0, total_amount: totals.total_amount, payment_status: 'PAID',
      order_status: 'COMPLETED', last_trigger_event: 'ON_WEIGHBRIDGE_DONE', admin_notes: '', is_deleted: 'FALSE',
      created_at: created, updated_at: doneAt, customer_note: '', billing_address: mem.billing_address,
      vat_amount: totals.vat_amount, tax_branch: mem.tax_branch, price_tier: cust[4]
    });
    Db.insert(SHEET.ITEMS, {
      item_id: 'ITM-DEMO-' + back, order_id: orderId, product_id: prod.product_id, product_name: prod.name,
      size_spec: prod.size_spec, quantity: qty, unit: prod.unit, unit_price: price, line_total: sub, unit_cost: num_(prod.cost_per_unit)
    });
    Db.insert(SHEET.PAYMENTS, {
      payment_id: 'PAY-DEMO-' + back, order_id: orderId, amount_paid: totals.total_amount, payment_method: 'TRANSFER',
      transfer_datetime: created, verify_status: 'APPROVED', verified_by: 'DEMO', verified_at: created, created_at: created
    });
    Db.insert(SHEET.PICKUPS, {
      pickup_id: 'PKU-DEMO-' + back, order_id: orderId, quarry_id: quarry.quarry_id, truck_plate: cust[3],
      driver_name: 'คนขับ ' + (ci + 1), pickup_status: 'COMPLETED', weighbridge_weight: round2_(qty + (rnd() - 0.5) * 0.6),
      arrived_at: addDaysStr_(day, 1) + ' 09:50:00', completed_at: doneAt, released_at: doneAt
    });
    [['ON_ORDER_SUBMIT', 'DRAFT', 'SUBMITTED', created], ['ON_DOCUMENTS_ISSUED', 'PAID_RECEIPT', 'PICKUP_ISSUED', created],
      ['ON_WEIGHBRIDGE_DONE', 'AT_QUARRY_LOADING', 'COMPLETED', doneAt]].forEach(function (h, hi) {
      Db.insert(SHEET.HISTORY, {
        history_id: 'HIS-DEMO-' + back + '-' + hi, order_id: orderId, trigger_event: h[0], from_status: h[1], to_status: h[2],
        changed_by_role: 'SYSTEM', changed_by_id: 'DEMO', note: '', line_notified: 'TRUE', notified_at: h[3], timestamp: h[3]
      });
    });
  }
  members.forEach(function (m) { Crm.recalcStats(m.member_id); });

  // ---------- สมาชิกเดโม (ล็อกอินได้) ----------
  var reg = Auth.memberRegister({
    phone: '0812345678', password: '123456', full_name: 'คุณสมาชิก ทดลอง', company_name: 'บจก. ทดลองก่อสร้าง (เดโม)', tax_id: '0105500000099'
  });
  Db.update(SHEET.MEMBERS, 'member_id', reg.member.member_id, {
    price_tier: 2, billing_address: '99/9 ถนนตัวอย่าง แขวงตัวอย่าง เขตตัวอย่าง กรุงเทพมหานคร 10000', tax_branch: 'สำนักงานใหญ่',
    saved_trucks_json: JSON.stringify([{ plate: '70-9999 กทม', driver_name: 'สมหมาย ขับดี', driver_phone: '0890000001' },
      { plate: '71-8888 กทม', driver_name: 'สมปอง ใจเย็น', driver_phone: '0890000002' }])
  });
  var memberSession = { user_type: 'MEMBER', user_id: reg.member.member_id, role: 'MEMBER' };

  // ---------- ออเดอร์ที่กำลังดำเนินการ (เดินผ่าน Trigger Engine จริงทุกขั้น) ----------
  var coordinator = Db.findOne(SHEET.USERS, 'username', 'coordinator');
  var quarryUser = Db.findOne(SHEET.USERS, 'username', 'quarry01');
  var admin = { role: 'COORDINATOR', id: coordinator.user_id };
  var qStaff = { role: 'QUARRY_STAFF', id: quarryUser.user_id };

  function place(ci, sku, qty, dayOffset, slotIdx, session, extra) {
    var c = ci === null ? null : customers[ci];
    var payload = {
      customer_name: c ? c[1] : extra.name, company_name: c ? c[0] : (extra.company || ''), phone: c ? c[2] : extra.phone,
      tax_id: c ? members[ci].tax_id : '', billing_address: c ? members[ci].billing_address : '',
      items: [{ product_id: 'PRD-' + sku, quantity: qty }], truck_plate: c ? c[3] : extra.plate,
      driver_name: c ? 'คนขับ ' + (ci + 1) : extra.driver, driver_phone: '0890000000',
      scheduled_date: addDaysStr_(today, dayOffset), scheduled_time_slot: slots[slotIdx % slots.length],
      customer_note: (extra && extra.note) || ''
    };
    var res = OrderSvc.create(payload, session || null);
    return Db.findOne(SHEET.ORDERS, 'tracking_code', res.tracking_code).order_id;
  }
  function fire(ev, id, ctx) { ctx = ctx || {}; ctx.actor = ctx.actor || admin; return TriggerEngine.fire(ev, id, ctx); }
  function toPaid(id) {
    fire('ON_ADMIN_CONFIRM', id);
    fire('ON_SLIP_UPLOADED', id, { actor: { role: 'CUSTOMER', id: 'demo' }, image_base64: demoImage_('สลิปโอนเงิน (ตัวอย่าง)', ['โอนเงินสำเร็จ', 'ไปยัง บริษัท ดับบลิว พัทธ์ จำกัด']) });
    fire('ON_PAYMENT_APPROVED', id);
  }

  // A) ออเดอร์ใหม่ รอแอดมินยืนยัน (ลูกค้าใหม่)
  place(null, 'R02', 15, 1, 1, null, { name: 'คุณลูกค้าใหม่ ทดลอง', phone: '0822220001', plate: '84-1111 สบ', driver: 'สมศักดิ์', note: 'ขอรับช่วงเช้า' });
  // B) ออเดอร์ของลูกค้าเก่า รอแอดมินยืนยัน
  place(4, 'R04', 30, 2, 0);
  // C) ยืนยันแล้ว รอชำระเงิน (ของสมาชิกเดโม)
  var c1 = place(null, 'R02', 20, 2, 2, memberSession, { name: 'คุณสมาชิก ทดลอง', company: 'บจก. ทดลองก่อสร้าง (เดโม)', phone: '0812345678', plate: '70-9999 กทม', driver: 'สมหมาย ขับดี' });
  fire('ON_ADMIN_CONFIRM', c1);
  // D) แนบสลิปแล้ว รอตรวจ
  var d1 = place(1, 'R03', 12, 1, 3);
  fire('ON_ADMIN_CONFIRM', d1);
  fire('ON_SLIP_UPLOADED', d1, { actor: { role: 'CUSTOMER', id: 'demo' }, image_base64: demoImage_('สลิปโอนเงิน (ตัวอย่าง)', ['โอนเงินสำเร็จ', 'จำนวน 5,521.20 บาท']) });
  // E) ออกเอกสารแล้ว นัดรับวันนี้ (ของสมาชิกเดโม) + นัดรับพรุ่งนี้
  var e1 = place(null, 'R05', 18, 0, 1, memberSession, { name: 'คุณสมาชิก ทดลอง', company: 'บจก. ทดลองก่อสร้าง (เดโม)', phone: '0812345678', plate: '71-8888 กทม', driver: 'สมปอง ใจเย็น' });
  toPaid(e1);
  toPaid(place(2, 'R07', 25, 1, 0));
  toPaid(place(0, 'R02', 22, 0, 3));
  // F) รถเข้าโรงโม่ กำลังตักหิน
  var f1 = place(0, 'R04', 28, 0, 0);
  toPaid(f1);
  fire('ON_TRUCK_CHECKIN', f1, { actor: qStaff, source: 'QUARRY', weight_in: 12.4 });
  // G) รับหินเสร็จวันนี้
  var g1 = place(4, 'R01', 16, 0, 0);
  toPaid(g1);
  fire('ON_TRUCK_CHECKIN', g1, { actor: qStaff, source: 'QUARRY', weight_in: 11.8 });
  fire('ON_WEIGHBRIDGE_DONE', g1, {
    actor: qStaff, weight_in: 11.8, weight_out: 28.05,
    weigh_image_base64: demoImage_('ใบชั่งน้ำหนัก (ตัวอย่าง)', ['น้ำหนักเข้า 11.80 ตัน', 'น้ำหนักออก 28.05 ตัน', 'น้ำหนักสุทธิ 16.25 ตัน'], '#334155')
  });

  PropertiesService.getScriptProperties().setProperty('DEMO_SEEDED', '2');
}


/* ในโหมดเดโม ไฟล์ "Google Drive" เปิดผ่าน demo-file.html และรูปส่งกลับเป็น Data URL */
Urls.driveView = function (id) { return id ? (root.__WPAT_DEMO_BASE || '') + '/demo-file.html?id=' + encodeURIComponent(id) : ''; };
Urls.driveImage = function (id) {
  var c = id ? __S._demo.fileContent(id) : '';
  return c && c.indexOf('data:image/') === 0 ? c : '';
};

var DEMO_SCHEMA_VERSION = '9';   // เพิ่มเลขเมื่อ SCHEMA หรือ seedSettings_ มีรายการใหม่
function resetCaches_() { Db._ss = null; Db.reset(); Secrets._cache = null; Api._routes = null; }

root.WPAT_DEMO = {
  /** ตรวจว่ามีข้อมูลเดโมแล้วหรือยัง ถ้ายังให้สร้างชุดใหม่ */
  ensureSeeded: function () {
    var loaded = __S._demo.load();
    resetCaches_();
    if (!loaded || PropertiesService.getScriptProperties().getProperty('DEMO_SEEDED') !== '2') { this.reset(); return; }
    // โครงสร้างชีต/ค่าตั้งต้นเพิ่มขึ้นจากรุ่นที่ผู้ใช้มีอยู่ → เติมคอลัมน์และค่าตั้งต้นที่ขาด โดยไม่ล้างข้อมูลเดโมเดิม
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('DEMO_SCHEMA') !== DEMO_SCHEMA_VERSION) {
      setupDatabase();
      seedSettings_();
      props.setProperty('DEMO_SCHEMA', DEMO_SCHEMA_VERSION);
      resetCaches_();
      __S._demo.save();
    }
  },
  reset: function () {
    __S._demo.wipe();
    resetCaches_();
    demoSeed_(root);
    PropertiesService.getScriptProperties().setProperty('DEMO_SCHEMA', DEMO_SCHEMA_VERSION);
    resetCaches_();
    __S._demo.state().lineUsage = 0;   // ข้อความที่เกิดระหว่างสร้างข้อมูลตัวอย่างไม่นับเป็นโควตาของเดือนนี้
    __S._demo.save();
  },
  /** เรียก API แบบเดียวกับ Web App จริง (ผ่าน doPost) */
  call: function (action, payload, token) {
    resetCaches_();
    var out = doPost({ postData: { contents: JSON.stringify({ action: action, payload: payload || {}, token: token || '' }) }, parameter: {} });
    __S._demo.save();
    return JSON.parse(out.getContent());
  },
  /** จำลอง Webhook จาก LINE (ใช้ในการทดสอบ) */
  webhook: function (events) {
    resetCaches_();
    var out = doPost({ postData: { contents: JSON.stringify({ destination: 'demo', events: events }) }, parameter: { hook: Secrets.get('WEBHOOK_SECRET') } });
    __S._demo.save();
    return JSON.parse(out.getContent());
  },
  runJob: function (name) {
    resetCaches_();
    var jobs = {
      jobPaymentReminder: jobPaymentReminder, jobPickupMorningAlert: jobPickupMorningAlert, jobQuarryTomorrowSummary: jobQuarryTomorrowSummary,
      jobStuckOrderDetector: jobStuckOrderDetector, jobCleanupSessions: jobCleanupSessions
    };
    if (!jobs[name]) throw new Error('unknown job ' + name);
    var r = jobs[name]();
    __S._demo.save();
    return r;
  },
  outbox: function () { return __S._demo.state().outbox.slice().reverse(); },
  file: function (id) { return { meta: __S._demo.fileMeta(id), content: __S._demo.fileContent(id) }; },
  sheet: function (name) { resetCaches_(); return Db.all(name); },
  bahtText: bahtText_,
  slip: SlipReader, verifiedEmail: function (row) { return VerifiedEmail.of(row); }
};
Recovery._ownerHook = function () { return 'owner@example.com'; };
/* โหมดเดโมไม่มี Google Drive จริง: ตัวอ่านตัวอักษรคืนข้อความที่ชุดทดสอบ/หน้าเดโมกำหนดไว้ (ไม่กำหนด = อ่านไม่ได้) */
SlipReader._ocrHook = function () { return root.__WPAT_SLIP_TEXT || ''; };
})(typeof window !== 'undefined' ? window : globalThis);
