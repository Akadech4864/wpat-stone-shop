/**
 * config.js — ค่าตั้งต้นฝั่งหน้าเว็บ (แก้ไฟล์นี้ไฟล์เดียวหลัง Deploy)
 *
 *  API_URL : URL ของ Google Apps Script Web App (ลงท้ายด้วย /exec)
 *            ⚠️ ถ้าเว้นว่าง หน้าเว็บจะทำงานใน "โหมดเดโม" (ข้อมูลตัวอย่างเก็บในเบราว์เซอร์ ไม่ได้ต่อระบบจริง)
 *  LIFF_ID : LIFF ID ของ LINE (ถ้าใช้ล็อกอินอัตโนมัติผ่าน LINE) เว้นว่างได้
 */
window.WPAT_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbwqvgJPJgZKdHIw6F34n7gOOtCrLi3P6ma3W23VSASUNXikcivBj3jC4CyjqrQCpJWZ/exec',
  LIFF_ID: '',
  COMPANY_NAME: 'W PAT CO.,LTD.',
  COMPANY_NAME_TH: 'บริษัท ดับบลิว พัทธ์ จำกัด',
  LOGO: 'assets/logo-wpat.png'
};

/* เปิดจากเครื่องตัวเอง (localhost) = โหมดเดโมเสมอ — การทดลองแก้หน้าเว็บจะไม่ไปแตะข้อมูลจริงของร้าน */
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || /\.localhost$/.test(location.hostname)) {
  window.WPAT_CONFIG.API_URL = '';
}
