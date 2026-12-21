/**
 * Rawash orders webhook — Google Apps Script side.
 *
 * The store's worker already POSTs every new order as JSON to the URL in its
 * ORDER_WEBHOOK binding. This script receives that POST, writes one row per
 * order to a sheet called "Rawash orders" (created on first use), and emails
 * the branch address as a fallback in case nobody is looking at the board.
 *
 * Deploy: Extensions-free standalone project at script.google.com ->
 *   paste this file -> Deploy -> New deployment -> type "Web app" ->
 *   Execute as: Me, Who has access: Anyone -> copy the /exec URL into the
 *   worker's ORDER_WEBHOOK binding and redeploy the worker.
 */

var SHEET_NAME = 'Rawash orders';

// Fill in the branch addresses you want the fallback email to reach.
// Anything missing falls back to DEFAULT_EMAIL.
var BRANCH_EMAIL = {
  'السويس': '',
  'التحرير': '',
  'الملاحة': '',
  'السلام': '',
  'مدينتي': ''
};
var DEFAULT_EMAIL = '';   // e.g. 'orders@example.com' — leave empty to skip email

function doPost(e) {
  var out = { ok: false };
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out.type = body.type || '';
    out.number = body.number || '';
    out.ref = body.ref || '';

    appendRow(body);
    out.row = true;

    if (body.type === 'order_new') {
      var sent = sendFallback(body);
      out.mail = sent;
    }
    out.ok = true;
  } catch (err) {
    out.error = String(err);
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, service: 'rawash-orders' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function sheet_() {
  var ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create(SHEET_NAME);
    props.setProperty('SHEET_ID', ss.getId());
  }
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(['وقت', 'النوع', 'رقم الطلب', 'المرجع', 'الفرع', 'التسليم', 'المنطقة',
                  'الإجمالي', 'الدفع', 'الاسم', 'الموبايل', 'العنوان', 'ملاحظات', 'الأصناف']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function appendRow(b) {
  var sh = sheet_();
  var c = b.customer || {};
  var items = (b.items || []).map(function (i) { return i.qty + ' × ' + i.name; }).join(' | ');
  sh.appendRow([
    new Date(),
    b.type || '',
    b.number || '',
    b.ref || '',
    b.branch || '',
    b.mode || '',
    b.area || '',
    b.amount_paid || b.subtotal || '',
    b.pay_method || '',
    c.name || '',
    c.phone || '',
    c.address || '',
    c.notes || '',
    items
  ]);
}

function sendFallback(b) {
  var to = BRANCH_EMAIL[b.branch] || DEFAULT_EMAIL;
  if (!to) return 'no address';
  var c = b.customer || {};
  var lines = (b.items || []).map(function (i) {
    return i.qty + ' × ' + i.name + ' = ' + i.total + ' ج';
  }).join('\n');
  var subject = 'طلب جديد ' + (b.number || '') + ' — ' + (b.branch || '');
  var body =
    'رقم الطلب: ' + (b.number || '') + '\n' +
    'الفرع: ' + (b.branch || '') + '\n' +
    (b.mode === 'delivery' ? 'توصيل — ' + (b.area || '') + '\n' : 'استلام من الفرع\n') +
    lines + '\n\n' +
    'الإجمالي: ' + (b.amount_paid || b.subtotal || '') + ' ج\n' +
    'الدفع: ' + (b.pay_method || '') + '\n' +
    'الاسم: ' + (c.name || '') + '\n' +
    'الموبايل: ' + (c.phone || '') + '\n' +
    (c.address ? 'العنوان: ' + c.address + '\n' : '') +
    (c.notes ? 'ملاحظات: ' + c.notes + '\n' : '');
  MailApp.sendEmail({ to: to, subject: subject, body: body });
  return to;
}
