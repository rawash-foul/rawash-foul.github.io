(function () {
  document.body.classList.add('js');
  var BREADS = ['شامي', 'بلدي', 'كيزر'];
  var AR = '٠١٢٣٤٥٦٧٨٩';
  function ar(n) { return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; }); }
  function norm(s) { return String(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim(); }
  var KEY = 'rawash.cart.v1', PKEY = 'rawash.profile.v1', LKEY = 'rawash.last.v1';
  function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var cart = load(KEY, {}), prof = load(PKEY, { mode: 'توصيل' }), last = load(LKEY, null);
  var OFF = {};  /* items this branch has switched off: '<cat>|<item>' */
  var COUPON = load('rawash.coupon.v1', null);  /* {code, kind, value, min} */
  var ENDPOINT = '', TOKEN = '';
  /* the automatic-discount badge, so the customer sees it before ordering */
  (function () {
    var p = autoPct();
    if (!p || document.getElementById('promo')) return;
    var host = document.querySelector('.herometa') || document.querySelector('.sticky') || document.querySelector('.hero');
    if (!host) return;
    var b = el('div', 'promo', 'خصم ' + ar(p) + '٪ على كل طلب من التطبيق');
    if (host.className.indexOf('herometa') > -1) host.parentNode.insertBefore(b, host.nextSibling);
    else host.parentNode.insertBefore(b, host);
  })();
  var pay = 'كاش عند الاستلام';
  var ONLINE = 'اونلاين (كارت أو محفظة)';
  var PAYCFG = window.RAWASH_PAY || {};
  /* Branch pages pin the branch; the main page leaves it null. */
  var LOCK = window.BRANCH_LOCK || null;
  var PREFT = 'rawash.payref.v1';
  var lastBranch = null, geo = null, data, hotline, steppers = [], mode = prof.mode || 'توصيل';
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var toastT;
  function toast(m) { var t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 1400); }
  function buzz() { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} }
  function bump(n) { if (!n) return; n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); }

  function add(k, name, price, prov) { var l = cart[k] || { name: name, price: price, qty: 0, prov: prov }; l.qty++; cart[k] = l; store(KEY, cart); buzz(); if (l.qty === 1) toast('اتضاف: ' + name); refresh(); }
  function rem(k) { var l = cart[k]; if (!l) return; l.qty--; if (l.qty <= 0) delete cart[k]; store(KEY, cart); buzz(); refresh(); }

  function stepper(k, name, price, prov) {
    var s = el('span', 'step');
    function draw() {
      s.textContent = ''; var q = cart[k] ? cart[k].qty : 0;
      if (q > 0) { var m = el('button', '', '−'); m.type = 'button'; m.setAttribute('aria-label', 'إنقاص ' + name); m.onclick = function () { rem(k); }; s.appendChild(m); s.appendChild(el('span', 'q', ar(q))); }
      var p = el('button', 'add', '+'); p.type = 'button'; p.setAttribute('aria-label', 'إضافة ' + name); p.onclick = function () { add(k, name, price, prov); bump(p); }; s.appendChild(p);
    }
    draw(); steppers.push(draw); return s;
  }

  // Standing rule: no item is ever shown without a photo. If an item has no photo of its own,
  // it falls back to the plain photo of its own dish family (foul -> plain foul), never another type.
  var FAMILY = { 'foul-sandwiches': 'm/p4.jpg', 'foul-boxes': 'm/u05.jpg', 'taameya-sandwiches': 'm/p2.jpg',
    'taameya-pieces': 'm/p96.jpg', 'potato-dishes': 'm/p89.jpg', 'potato-sandwiches': 'm/p35.jpg',
    'egg-dishes': 'm/p70.jpg', 'egg-sandwiches': 'm/p28.jpg', 'grill-sandwiches': 'm/t11.jpg',
    'rolls': 'm/u09.jpg', 'side-dishes': 'm/p103.jpg', 'extra-sandwiches': 'm/p65.jpg',
    'pans': 'm/t14.jpg', 'drinks': 'm/p59.jpg' };
  function imgOf(it, c) { return it.img || FAMILY[c.id] || ''; }
  /* ---- the study's order: delivery or pickup is the first decision in the cart ---- */
  (function () {
    var inner = document.querySelector('.sheet-inner');
    var seg = document.querySelector('.segmode');
    if (inner && seg) {
      var modeSec = seg.closest('section.card.sec');
      var lines = document.getElementById('lines');
      var itemsSec = lines && lines.closest('section.card.sec');
      if (modeSec && itemsSec && inner.contains(modeSec) && inner.contains(itemsSec)) {
        inner.insertBefore(modeSec, itemsSec);
        var note = el('p', 'muted mode-note'); note.id = 'mode-note';
        seg.parentNode.insertBefore(note, seg.nextSibling);
      }
    }
    var nameF = document.getElementById('name');
    var dSec = nameF && nameF.closest('section.card.sec');
    if (dSec && !dSec.querySelector('.guest-note')) {
      var g = el('p', 'muted guest-note', 'مش محتاج حساب ولا باسورد ولا كود — اسمك ورقمك وبس.');
      var sech = dSec.querySelector('.sech');
      dSec.insertBefore(g, sech ? sech.nextSibling : dSec.firstChild);
      var acc = el('div', 'acccard');
      acc.appendChild(el('b', '', 'بياناتك بتفضل معاك'));
      ['طلب أسرع: اسمك ورقمك وعنوانك بيتحفظوا على موبايلك، مش بتكتبهم كل مرة.',
       'اطلب تاني بضغطة: آخر أوردر ليك بيفتح في السلة، وتقدر تعدّل فيه قبل ما تبعت.',
       'الجديد والعروض بتظهر في أول المنيو، مش محتاج تسأل عنها.'].forEach(function (t) { acc.appendChild(el('span', 'accrow', t)); });
      g.parentNode.insertBefore(acc, g.nextSibling);
    }
  })();

  /* ---- automatic discount: a fixed % off the items subtotal, no code needed.
     While it is on (pay-config autoDiscount > 0) the coupon box is hidden and
     any saved coupon is dropped, so the two can never stack. ---- */
  function autoPct() { var v = Number((window.RAWASH_PAY || {}).autoDiscount); return isFinite(v) && v > 0 ? v : 0; }
  function autoDiscount(sub) {
    var p = autoPct();
    if (!p || !sub) return 0;
    return Math.max(0, Math.min(sub, Math.round(sub * p / 100)));
  }

  /* ---- coupons: a code is checked by the server, never by the browser ---- */
  function couponDiscount(sub) {
    if (!COUPON || !COUPON.code || !sub) return 0;
    if (COUPON.min && sub < COUPON.min) return 0;
    var d = COUPON.kind === 'percent' ? Math.round(sub * COUPON.value) / 100 : COUPON.value;
    d = Math.round(d);
    return Math.max(0, Math.min(d, sub));
  }
  function paintCoupon() {
    var row = $('couponrow'); if (!row) return;
    var link = row.querySelector('.cpn-open'), box = row.querySelector('.cpn-box');
    if (COUPON && COUPON.code) {
      link.textContent = 'كود ' + COUPON.code + ' متسجل · ' + (COUPON.kind === 'percent' ? ar(COUPON.value) + '٪' : ar(COUPON.value) + ' ج') + ' خصم';
      link.classList.add('on');
    } else { link.textContent = 'عندك كود خصم؟'; link.classList.remove('on'); }
    if (box) box.hidden = true;
  }
  function applyCoupon() {
    var api = (PAYCFG.api || '').replace(/\/+$/, ''), msg = $('cpn-msg');
    var code = ($('cpn-in').value || '').trim().toUpperCase();
    if (!api) return;
    if (!code) { msg.textContent = 'اكتب الكود الأول'; return; }
    msg.textContent = 'بنتأكد...';
    var s = totals();
    fetch(api + '/api/coupon/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code, branch: $('branch').value, subtotal: s.t }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (o) {
        if (!o.ok || !o.j || !o.j.ok) {
          COUPON = null; store('rawash.coupon.v1', null); paintCoupon(); refresh();
          msg.textContent = (o.j && o.j.message) || 'الكود مش شغال';
          return;
        }
        COUPON = { code: o.j.code, kind: o.j.kind, value: o.j.value, min: o.j.min || 0 };
        store('rawash.coupon.v1', COUPON); paintCoupon(); refresh();
        toast('الكود اتطبق');
      })
      .catch(function () { msg.textContent = 'مفيش نت — جرّب تاني'; });
  }
  (function () {
    var search = document.querySelector('.sticky .search');
    if (!search || document.getElementById('couponrow')) return;
    var row = el('div', 'cpn'); row.id = 'couponrow';
    if (autoPct()) { row.hidden = true; if (COUPON) { COUPON = null; store('rawash.coupon.v1', null); } }
    var link = el('button', 'cpn-open', 'عندك كود خصم؟'); link.type = 'button';
    var box = el('div', 'cpn-box'); box.hidden = true;
    var inp = el('input'); inp.id = 'cpn-in'; inp.type = 'text'; inp.placeholder = 'اكتب الكود'; inp.autocomplete = 'off';
    var btn = el('button', 'cpn-apply', 'طبّق'); btn.type = 'button';
    var msg = el('span', 'cpn-msg'); msg.id = 'cpn-msg';
    box.appendChild(inp); box.appendChild(btn); box.appendChild(msg);
    row.appendChild(link); row.appendChild(box);
    search.parentNode.insertBefore(row, search.nextSibling);
    link.onclick = function () { box.hidden = !box.hidden; if (!box.hidden) inp.focus(); };
    btn.onclick = applyCoupon;
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } });
    paintCoupon();
  })();

  /* ---- per-branch availability: one menu, each branch switches items off ---- */
  function baseKey(k) { return String(k).split('|').slice(0, 2).join('|'); }
  function offLines() { return Object.keys(cart).filter(function (k) { return !!OFF[baseKey(k)]; }).map(function (k) { return cart[k].name; }); }
  function applyOff() {
    Array.prototype.forEach.call(document.querySelectorAll('.item'), function (card) {
      var k = card.dataset.k; if (!k) return;
      var off = !!OFF[k];
      card.classList.toggle('off', off);
      var tag = card.querySelector('.offtag');
      if (off && !tag) { var shot = card.querySelector('.shot'); if (shot) shot.appendChild(el('span', 'offtag', 'خلص في الفرع ده')); }
      if (!off && tag) tag.parentNode.removeChild(tag);
    });
  }
  function loadOff() {
    var br = $('branch') && $('branch').value, api = (PAYCFG.api || '').replace(/\/+$/, '');
    if (!br || !api) return;
    fetch(api + '/api/menu/availability?branch=' + encodeURIComponent(br), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { OFF = {}; ((j && j.off) || []).forEach(function (k) { OFF[k] = 1; }); applyOff(); refresh(); })
      .catch(function () {});
  }
  (function () {
    var st = document.createElement('style');
    st.textContent = '.acccard{background:#fbf7f1;border:1px solid #e6dccf;border-radius:14px;padding:10px 12px;margin:8px 0 4px}.acccard b{display:block;color:#963922;margin-bottom:6px}.accrow{display:block;font-size:13px;color:#5c4a41;margin:4px 0;padding-inline-start:14px;position:relative}.accrow:before{content:"•";position:absolute;inset-inline-start:0;color:#963922}.cpn{margin:0 0 6px;padding:0 12px}.cpn-open{background:none;border:0;color:#963922;font:inherit;font-size:13px;font-weight:700;padding:2px 0;cursor:pointer}.cpn-open.on{color:#2e7d32}.cpn-box{display:flex;gap:6px;align-items:center;padding:6px 0}.cpn-box[hidden]{display:none}.cpn-box input{flex:1;min-width:0;padding:7px 10px;border-radius:10px;border:1px solid #ddd3c6;font:inherit}.cpn-apply{padding:7px 12px;border-radius:10px;border:0;background:#963922;color:#fff;font:inherit;font-weight:700}.cpn-msg{font-size:12px;color:#a3271b}.cat.top h2{color:#963922}.topstrip{display:flex;gap:10px;overflow-x:auto;padding:2px 2px 10px;scroll-snap-type:x mandatory}.topcard{flex:0 0 132px;scroll-snap-align:start;background:#fff;border:1px solid #e6dccf;border-radius:14px;overflow:hidden;text-decoration:none;color:#221b18;display:block}.topcard img{width:100%;height:92px;object-fit:cover;display:block}.topcard b{display:block;font-size:13px;padding:6px 8px 0;line-height:1.35}.topcard span{display:block;font-size:12px;color:#963922;font-weight:700;padding:2px 8px 8px}.item.off .shot img{filter:grayscale(1);opacity:.42}.item.off .step{display:none}.item.off .shot{position:relative}.item.off .offtag{position:absolute;inset-inline-start:8px;bottom:8px;background:#7a2b22;color:#fff;font-size:11px;font-weight:700;padding:4px 9px;border-radius:999px}.line.l-off{opacity:.75}.line.l-off .l-name{text-decoration:line-through}.okbrk{display:block;margin:6px 0 2px;font-size:13px;color:#5c4a41}.okbrk span{display:block;line-height:1.7}.promo{display:inline-flex;align-items:center;gap:7px;margin:10px 0 0;padding:7px 13px;border-radius:999px;background:#fff3e3;border:1px solid #e8c39a;color:#8a3b1e;font-size:13px;font-weight:800}.promo:before{content:"٪";display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#963922;color:#fff;font-size:11px}';
    document.head.appendChild(st);
  })();

  function buildItem(it, c, prov) {
    var card = el('article', 'item'); card.dataset.s = norm(it.name + ' ' + c.title); card.dataset.k = c.id + '|' + it.name;
    var shot = el('div', 'shot');
    var src = imgOf(it, c);
    if (src) { var im = el('img'); im.src = src; im.loading = 'lazy'; im.decoding = 'async'; im.alt = it.name;
      im.onload = function () { im.classList.add('ld'); }; if (im.complete && im.naturalWidth) im.classList.add('ld'); shot.appendChild(im); }
    else {
      card.className = 'item noimg';
      var ph = el('div', 'ph-empty');
      var ini = it.name.replace(/[^\u0621-\u064A]/g, '').slice(0, 1);
      if (ini) ph.appendChild(el('b', 'ph-ini', ini));
      shot.appendChild(ph);
    }
    shot.appendChild(el('span', 'pricepill', it.prices ? 'من ' + ar(Math.min.apply(null, it.prices)) + ' ج' : ar(it.price) + ' ج'));
    if (prov) shot.appendChild(el('span', 'provbadge', 'سعر مبدئي'));
    card.appendChild(shot);
    var body = el('div', 'body');
    if (it.prices) {
      body.appendChild(el('div', 'name', it.name));
      if (it.detail) body.appendChild(el('div', 'detail', it.detail));
      var opts = el('div', 'opts');
      it.prices.forEach(function (p, i) {
        var o = el('div', 'opt');
        var lb = el('span', 'lbl', BREADS[i]); lb.appendChild(el('b', '', ar(p) + ' ج')); o.appendChild(lb);
        o.appendChild(stepper(c.id + '|' + it.name + '|' + BREADS[i], it.name + ' (' + BREADS[i] + ')', p, prov));
        opts.appendChild(o);
      });
      body.appendChild(opts);
    } else {
      var row = el('div', 'row'), info = el('div', 'info');
      info.appendChild(el('div', 'name', it.name));
      if (it.detail) info.appendChild(el('div', 'detail', it.detail));
      row.appendChild(info);
      row.appendChild(stepper(c.id + '|' + it.name, it.name, it.price, prov));
      body.appendChild(row);
    }
    card.appendChild(body);
    return card;
  }

  var revealIO = null;
  function reveal() {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.item:not(.in)'));
    if (!('IntersectionObserver' in window)) { cards.forEach(function (x) { x.classList.add('in'); }); return; }
    if (revealIO) revealIO.disconnect();
    revealIO = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });
    cards.forEach(function (x) { revealIO.observe(x); });
  }
  function skeleton(n) {
    var m = $('menu'); if (!m) return;
    for (var i = 0; i < n; i++) { var s = el('div', 'skel'); s.appendChild(el('div', 'sk-shot')); s.appendChild(el('div', 'sk-b')); s.appendChild(el('div', 'sk-b s')); m.appendChild(s); }
  }

  function render() {
    var nav = $('cats'), menu = $('menu'); nav.textContent = ''; menu.textContent = ''; steppers = [];
    /* The study's Cook Door lesson: three items at the top, not a wall of 172.
       'new' is what the restaurant wants to push this week; if it is empty we
       show the items real orders actually chose most. */
    var IDX = {};
    data.categories.forEach(function (c) { if (c.hidden) return; c.items.forEach(function (it) { if (it.hidden) return; IDX[c.id + '|' + it.name] = { it: it, c: c }; }); });
    var TD = (data['new'] && data['new'].items && data['new'].items.length) ? data['new'] : data.top;
    if (TD && TD.items && TD.items.length) {
      var ts = el('section', 'cat top'); ts.id = 'c-top'; ts.dataset.id = 'top';
      ts.appendChild(el('h2', '', TD.title || 'الجديد عندنا'));
      var strip = el('div', 'topstrip');
      TD.items.forEach(function (k) {
        var o = IDX[k]; if (!o) return;
        var a = el('a', 'topcard'); a.href = '#c-' + o.c.id;
        var im = imgOf(o.it, o.c);
        if (im) { var ii = el('img'); ii.src = im; ii.loading = 'lazy'; ii.decoding = 'async'; ii.alt = o.it.name; a.appendChild(ii); }
        a.appendChild(el('b', '', o.it.name));
        a.appendChild(el('span', '', 'من ' + ar(o.it.prices ? Math.min.apply(null, o.it.prices) : o.it.price) + ' ج'));
        strip.appendChild(a);
      });
      ts.appendChild(strip);
      menu.appendChild(ts);
    }
    data.categories.forEach(function (c) {
      if (c.hidden) return;
      var vitems = c.items.filter(function (x) { return !x.hidden; });
      var prov = !!(c.note && c.note.indexOf('أبريل') > -1);
      var a = el('a'); a.href = '#c-' + c.id; a.dataset.id = c.id;
      var ring = el('span', 'ring'), thumb = null;
      for (var i = 0; i < vitems.length && !thumb; i++) thumb = imgOf(vitems[i], c);
      if (thumb) { var ti = el('img'); ti.src = String(thumb).replace(/^m\//, ''); ti.loading = 'lazy'; ti.decoding = 'async'; ti.alt = ''; ring.appendChild(ti); }
      else { ring.className = 'ring ph'; ring.appendChild(el('b', '', c.title.replace(/[^\u0621-\u064A]/g, '').slice(0, 2))); }
      a.appendChild(ring); a.appendChild(el('span', 'lbl', c.title)); nav.appendChild(a);
      var sec = el('section', 'cat'); sec.id = 'c-' + c.id; sec.dataset.id = c.id;
      var hd = el('h2', '', c.title); hd.appendChild(el('span', 'catcount', ar(vitems.length) + ' صنف')); sec.appendChild(hd);
      if (c.note) sec.appendChild(el('p', 'sub', c.note));
      vitems.forEach(function (it) { sec.appendChild(buildItem(it, c, prov)); });
      menu.appendChild(sec);
    });
    var b = $('branches'); b.textContent = ''; b.appendChild(el('h2', '', 'الفروع والتواصل'));
    data.branches.forEach(function (x) { var c = el('div', 'bcard' + (x.name.indexOf('مدينتي') > -1 ? ' warn' : '')); c.appendChild(el('b', '', x.name)); c.appendChild(el('span', 'open24', 'مفتوح ٢٤ ساعة')); c.appendChild(el('span', '', x.detail));
      var BP = branchPage(x.name);
      if (BP) { var pr = el('div', 'brow'); var pa = el('a', '', BP[1]); pa.href = BP[0]; pr.appendChild(pa); c.appendChild(pr); }
      b.appendChild(c); });
    var r = el('div', 'brow');
    var w = el('a', '', 'واتساب'); w.href = 'https://wa.me/2' + hotline; w.target = '_blank'; w.rel = 'noopener'; r.appendChild(w);
    var t = el('a', '', 'اتصل ' + hotline); t.href = 'tel:' + hotline; r.appendChild(t);
    var m = el('a', '', 'الفروع على الخريطة'); m.href = data.maps; m.target = '_blank'; m.rel = 'noopener'; r.appendChild(m);
    b.appendChild(r);
    $('note').textContent = 'الأسعار دي لفروع السويس والملاحة الجديدة والسلام بس. فرع مدينتي ليه منيو وأسعار مختلفة مش موجودة هنا. الإجمالي النهائي بيتأكد من المطعم على واتساب.';
    spy(); reveal();
  }

  /* The branch pages that exist, so the branch list on the main page links to them. */
  function branchPage(name) {
    if (name.indexOf('السويس') > -1) return ['tahrir.html', 'اطلب من فرع التحرير'];
    if (name.indexOf('الملاحة') > -1) return ['malaha.html', 'اطلب من فرع الملاحة'];
    if (name.indexOf('السلام') > -1) return ['salam.html', 'اطلب من فرع السلام'];
    return null;
  }

  function totals() {
    var n = 0, t = 0, prov = false, lines = Object.keys(cart).map(function (k) { var l = cart[k]; l.k = k; return l; });
    lines.forEach(function (l) { n += l.qty; t += l.qty * l.price; if (l.prov) prov = true; });
    return { n: n, t: t, prov: prov, lines: lines, disc: autoPct() ? autoDiscount(t) : couponDiscount(t) };
  }

  function fillAreas() {
    var sel = $('area'), prev = sel.value || prof.area || '', list = (window.AREAS || {})[$('branch').value] || [];
    sel.textContent = '';
    var o0 = el('option', '', 'اختار المنطقة'); o0.value = ''; sel.appendChild(o0);
    list.forEach(function (r) { var o = el('option', '', r[0] + ' (' + ar(r[1]) + ' ج)'); o.value = r[0]; sel.appendChild(o); });
    var ask = el('option', '', 'منطقة تانية (اسأل المطعم)'); ask.value = '__ask'; sel.appendChild(ask);
    sel.value = prev; if (sel.value !== prev) sel.value = '';
  }
  function areaFee() {
    if (mode !== 'توصيل') return null;
    var v = $('area').value, list = (window.AREAS || {})[$('branch').value] || [];
    for (var i = 0; i < list.length; i++) if (list[i][0] === v) return list[i][1];
    return null;
  }
  function areaName() { var v = $('area').value; return v === '__ask' ? 'منطقة تانية (محتاج أعرف الرسوم)' : v; }
  var lastN = -1;
  function refresh() {
    if (lastBranch !== $('branch').value) { lastBranch = $('branch').value; fillAreas(); loadOff(); }
    steppers.forEach(function (d) { d(); });
    var s = totals();
    $('cartbar').hidden = s.n === 0;
    $('cart-count').textContent = ar(s.n); $('cart-total').textContent = ar(s.t) + ' ج';
    var nb = $('bn-count'); if (nb) { nb.textContent = ar(s.n); nb.hidden = s.n === 0; }
    var L = $('lines'); L.textContent = '';
    s.lines.forEach(function (l) {
      var r = el('div', 'line');
      var img = IMG[l.k];
      if (img) { var th = el('img', 'l-thumb'); th.src = img; th.alt = ''; th.loading = 'lazy'; th.decoding = 'async'; r.appendChild(th); }
      else { r.appendChild(el('div', 'l-thumb ph', l.name.replace(/[^\u0621-\u064A]/g, '').slice(0, 1) || '•')); }
      var main = el('div', 'l-main');
      main.appendChild(el('b', 'l-name', l.name));
      main.appendChild(el('small', '', ar(l.price) + ' ج للواحد' + (l.prov ? ' · سعر مبدئي' : '')));
      if (OFF[baseKey(l.k)]) { r.className = 'line l-off'; main.appendChild(el('small', 'l-off-note', 'خلص في الفرع ده — شيله علشان تكمل')); }
      r.appendChild(main);
      var right = el('div', 'l-right');
      right.appendChild(el('span', 'l-total', ar(l.qty * l.price) + ' ج'));
      var st = el('span', 'step');
      var mi = el('button', '', '−'); mi.type = 'button'; mi.setAttribute('aria-label', 'إنقاص ' + l.name); mi.onclick = function () { rem(l.k); };
      var q = el('span', 'q', ar(l.qty));
      var p = el('button', 'add', '+'); p.type = 'button'; p.setAttribute('aria-label', 'إضافة ' + l.name); p.onclick = function () { add(l.k, l.name, l.price, l.prov); bump(p); };
      st.appendChild(mi); st.appendChild(q); st.appendChild(p); right.appendChild(st); r.appendChild(right); L.appendChild(r);
    });
    var fe = areaFee();
    var sub = $('subtotal'); if (sub) sub.textContent = ar(s.t) + ' ج';
    var ft = $('feetotal'); if (ft) ft.textContent = fe !== null ? ar(fe) + ' ج' : '—';
    var fr = $('feerow'); if (fr) fr.hidden = fe === null;
    var sum = document.querySelector('.sum');
    var drow = document.getElementById('discrow');
    if (sum && s.disc) {
      if (!drow) {
        drow = el('div', 'srow'); drow.id = 'discrow';
        var dl = el('span', ''); dl.id = 'disclabel'; drow.appendChild(dl);
        var db = el('b', ''); db.id = 'discval'; drow.appendChild(db);
        var big = sum.querySelector('.srow.big'); sum.insertBefore(drow, big || null);
      }
      drow.hidden = false;
      var dl2 = document.getElementById('disclabel'); if (dl2) dl2.textContent = autoPct() ? 'خصم ' + ar(autoPct()) + '٪' : 'خصم الكود';
      var dv = document.getElementById('discval'); if (dv) dv.textContent = '− ' + ar(s.disc) + ' ج';
    } else if (drow) drow.hidden = true;
    $('total').textContent = ar(Math.max(0, s.t + (fe || 0) - s.disc)) + ' ج';
    var ic = $('items-count'); if (ic) ic.textContent = s.n ? ar(s.n) + (s.n === 1 ? ' صنف' : ' أصناف') : '';
    var fn = $('fee-note'); fn.hidden = mode !== 'توصيل' || !s.n; fn.textContent = $('area').value === '__ask' ? 'المطعم هيقولك رسوم التوصيل لمنطقتك لما يأكد الطلب.' : fe !== null ? 'رسوم التوصيل لمنطقة ' + areaName() + ': ' + ar(fe) + ' ج. المطعم بيأكد الإجمالي النهائي معاك.' : 'اختار منطقتك علشان تعرف رسوم التوصيل.';
    $('prov').hidden = !s.prov;
    var mn = $('mode-note');
    if (mn) {
      if (mode === 'استلام من الفرع') mn.textContent = 'استلام من الفرع: من غير رسوم توصيل، وبيبقى جاهز أسرع.';
      else mn.textContent = fe !== null ? 'توصيل لمنطقة ' + areaName() + ': ' + ar(fe) + ' ج.' : 'توصيل — اختار منطقتك علشان نحسب الرسوم.';
    }
    var sh = document.querySelector('#sheet .sheet-head h2');
    if (sh) { sh.textContent = 'طلبك'; if (s.n) sh.appendChild(el('span', 'shcount', ar(s.n) + (s.n === 1 ? ' صنف' : ' أصناف'))); }
    var fs = $('footsum');
    if (fs) { var fb = fs.querySelector('b'); if (fb) fb.textContent = ar(Math.max(0, s.t + (fe || 0) - s.disc)) + ' ج'; }
    if (s.n !== lastN) { bump($('cart-count')); bump($('bn-count')); lastN = s.n; }
    if (s.n === 0) $('sheet').hidden = true;
    buildLink(); reorderBtn();
  }

  function ready() { var s = totals(); if (!s.n) return false; if (mode === 'توصيل' && (!$('area').value || (!geo && !$('address').value.trim()))) return false; return true; }
  function orderText(lines, t, disc) {
    var body = lines.map(function (l) { return l.qty + ' × ' + l.name + (l.prov ? ' (سعر مبدئي)' : '') + ' = ' + (l.qty * l.price) + ' ج'; }).join('\n');
    var fe = areaFee();
    var sum = ['إجمالي الأكل: ' + t + ' ج'];
    if (disc > 0) sum.push((autoPct() ? 'خصم ' + autoPct() + '٪' : 'خصم الكود' + (COUPON && COUPON.code ? ' ' + COUPON.code : '')) + ': −' + disc + ' ج');
    if (fe !== null) sum.push('رسوم التوصيل (' + areaName() + '): ' + fe + ' ج');
    sum.push('الإجمالي: ' + Math.max(0, t + (fe || 0) - (disc || 0)) + ' ج');
    var x = 'أهلاً، عايز أطلب من فول محمود رواش\nالفرع: ' + $('branch').value + '\nالطلب: ' + mode + '\nالدفع: ' + (pay === 'إنستاباي أو محفظة' ? 'إنستاباي أو محفظة (هستنى تأكيدكم بالإجمالي مع التوصيل وبعدها هحوّل وأبعت الإيصال)' : pay) + '\n\n' + body + '\n\n' + sum.join('\n') + (mode === 'توصيل' && $('area').value === '__ask' ? '\nالمنطقة: مش في القايمة، محتاج أعرف رسوم التوصيل' : '');
    if ($('name').value.trim()) x += '\nالاسم: ' + $('name').value.trim();
    if ($('phone').value.trim()) x += '\nالموبايل: ' + $('phone').value.trim();
    if (mode === 'توصيل' && $('address').value.trim()) x += '\nعمارة/دور/علامة: ' + $('address').value.trim();
    if (geo && mode === 'توصيل') x += '\nموقعي على الخريطة: https://www.google.com/maps?q=' + geo.lat.toFixed(5) + ',' + geo.lon.toFixed(5);
    if ($('notes').value.trim()) x += '\nملاحظات: ' + $('notes').value.trim();
    return x;
  }

  function buildLink() {
    var s = totals(); var a = $('send');
    var online = pay === ONLINE;
    if (offLines().length) {
      a.href = '#'; a.removeAttribute('target'); a.classList.add('dis');
      a.textContent = 'شيل اللي خلص: ' + offLines().join('، ');
      $('addr-f').hidden = mode !== 'توصيل'; $('area-f').hidden = mode !== 'توصيل';
      var ef0 = $('email-f'); if (ef0) ef0.hidden = true;
      return;
    }
    if (online) { a.href = '#'; a.removeAttribute('target'); }
    else { a.href = 'https://wa.me/2' + hotline + '?text=' + encodeURIComponent(orderText(s.lines, s.t, s.disc)); a.target = '_blank'; }
    var ok = ready(); a.classList.toggle('dis', !ok);
    if (online) {
      var chk = payReady();
      a.textContent = !s.n ? 'اختار حاجة من المنيو' : chk.ok ? 'ادفع ' + ar(payTotal()) + ' ج أونلاين' : (chk.why || 'الدفع الأونلاين مش متاح دلوقتي');
    } else {
      a.textContent = s.n && mode === 'توصيل' && !$('area').value ? 'اختار المنطقة الأول' : s.n && mode === 'توصيل' && !geo && !$('address').value.trim() ? 'حدد موقعك أو اكتب العنوان' : 'ابعت الطلب على واتساب';
    }
    $('addr-f').hidden = mode !== 'توصيل'; $('area-f').hidden = mode !== 'توصيل';
    var ef = $('email-f'); if (ef) ef.hidden = true;
  }

  /* ---- online payment: the site asks the Worker, the Worker talks to EasyKash ---- */
  function deliveryOnline() { return PAYCFG.deliveryOnline !== false; }
  function payTotal() { var s = totals(), fe = areaFee(); return Math.max(0, Math.round(s.t + (mode === 'توصيل' && deliveryOnline() && fe ? fe : 0) - s.disc)); }
  function payMsg(txt, linkHref, linkText) {
    var p = $('paymsg'); if (!p) return;
    p.textContent = '';
    if (!txt) { p.hidden = true; return; }
    p.appendChild(document.createTextNode(txt));
    if (linkHref) { p.appendChild(document.createTextNode(' ')); var a = el('a', '', linkText || 'افتح واتساب'); a.href = linkHref; a.target = '_blank'; a.rel = 'noopener'; p.appendChild(a); }
    p.hidden = false;
  }
  function payReady() {
    var s = totals();
    if (!s.n) return { ok: false, why: 'اختار حاجة من المنيو' };
    if (offLines().length) return { ok: false, why: 'شيل الأصناف اللي خلصت من السلة: ' + offLines().join('، ') };
    if (!PAYCFG.api) return { ok: false, why: 'الدفع الأونلاين لسه مش متظبط' };
    if (PAYCFG.card === false) return { ok: false, why: 'الدفع بالكارت مقفول دلوقتي — اختار كاش عند الاستلام أو إنستاباي' };
    if (s.prov) return { ok: false, why: 'في أصناف سعرها لسه مبدئي (منيو أبريل)، فالسعر مش نهائي. ابعت الطلب على واتساب والمطعم يأكد.' };
    if (mode === 'توصيل' && $('area').value === '__ask') return { ok: false, why: 'منطقتك مش في القايمة فمش عارفين رسوم التوصيل. ابعت الطلب على واتساب.' };
    if (!ready()) return { ok: false, why: 'كمّل اسمك ورقمك وعنوانك الأول' };
    return { ok: true };
  }
  function payOnline() {
    var chk = payReady();
    if (!chk.ok) { toast(chk.why); payMsg(chk.why); return; }
    var s = totals(), a = $('send');
    var body = {
      branch: $('branch').value,
      src: LOCK ? LOCK.slug : '',
      mode: mode === 'توصيل' ? 'delivery' : 'pickup',
      area: mode === 'توصيل' ? $('area').value : '',
      items: s.lines.map(function (l) { return { k: l.k, qty: l.qty }; }),
      coupon: COUPON && COUPON.code ? COUPON.code : '',
      discount: autoPct() ? s.disc : undefined,
      customer: {
        name: $('name').value.trim(), phone: $('phone').value.trim(), email: (($('email') || {}).value || '').trim(),
        address: $('address').value.trim(), notes: $('notes').value.trim(),
        geo: geo ? { lat: geo.lat, lon: geo.lon } : null
      }
    };
    a.classList.add('dis'); a.textContent = 'بيجهز الدفع...'; payMsg('بنفتح صفحة الدفع...');
    fetch(PAYCFG.api + '/api/create-payment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (o) {
        if (!o.ok || !o.j || !o.j.redirectUrl) throw new Error((o.j && (o.j.message || o.j.error)) || 'مقدرناش نجهز الدفع');
        try { localStorage.setItem(PREFT, o.j.ref); } catch (e) {}
        saveProf();
        location.href = o.j.redirectUrl;
      })
      .catch(function (e) {
        a.classList.remove('dis'); buildLink();
        payMsg('الدفع الأونلاين مش شغال دلوقتي (' + ((e && e.message) || '') + '). تقدر تبعت الطلب على واتساب عادي.');
      });
  }
  function payRefFromUrl() {
    var m = (location.search || '').match(/[?&](?:pay|customerReference)=([^&]+)/);
    if (!m) return '';
    return decodeURIComponent(m[1].split(/[?&#]/)[0]).replace(/[^0-9]/g, '');
  }
  function payDone(o, ref) {
    try { localStorage.removeItem(PREFT); } catch (e) {}
    cart = {}; store(KEY, cart); refresh();
    $('sheet').hidden = false;
    var wa = 'https://wa.me/2' + hotline + '?text=' + encodeURIComponent('أهلاً، دفعت أونلاين طلب رقم ' + ref + (o && o.amount ? ' بمبلغ ' + o.amount + ' ج' : '') + '.');
    payMsg('تم الدفع ✓ طلبك رقم ' + ar(ref) + ' وصل المطعم وهيتجهز. لو حصل أي حاجة كلمنا على واتساب بالرقم ده.', wa, 'واتساب');
    try { if (navigator.vibrate) navigator.vibrate([15, 40, 15]); } catch (e) {}
  }
  function checkReturn() {
    var ref = payRefFromUrl();
    if (!ref) { try { ref = localStorage.getItem(PREFT) || ''; } catch (e) {} }
    if (!ref || !PAYCFG.api) return;
    var tries = 0, stop = false;
    payMsg('بنتأكد من الدفع...');
    (function ask() {
      if (stop) return;
      tries++;
      fetch(PAYCFG.api + '/api/status?ref=' + encodeURIComponent(ref))
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j && j.status === 'paid') {
            stop = true; payDone(j.order || {}, ref);
            try { history.replaceState(null, '', location.pathname); } catch (e) {}
            return;
          }
          if (j && (j.status === 'failed' || j.status === 'refunded')) {
            stop = true;
            payMsg('الدفع متمّش (رقم الطلب ' + ar(ref) + '). جرّب تاني، أو ابعت الطلب على واتساب عادي.');
            return;
          }
          if (tries < 8) { setTimeout(ask, 4000); return; }
          payMsg('لسه بنتأكد من الدفع (رقم الطلب ' + ar(ref) + '). لو اتخصم منك المبلغ، ابعت الرقم ده على واتساب.');
        })
        .catch(function () { if (tries < 3) setTimeout(ask, 5000); });
    })();
  }
  function saveProf() { store(PKEY, { mode: mode, name: $('name').value, phone: $('phone').value, address: $('address').value, branch: $('branch').value, area: $('area').value, email: (($('email') || {}).value || '') }); }
  function sendToSheet(s) {
    if (!ENDPOINT || !$('consent').checked) return;
    var items = s.lines.map(function (l) { return l.qty + ' × ' + l.name + (l.prov ? ' (سعر مبدئي)' : ''); }).join('\n');
    try { fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ t: TOKEN, consent: true, name: $('name').value, phone: $('phone').value, branch: $('branch').value, mode: mode + ' / ' + pay, address: mode === 'توصيل' ? $('address').value + (geo ? ' | https://www.google.com/maps?q=' + geo.lat.toFixed(5) + ',' + geo.lon.toFixed(5) : '') : '', items: items, total: s.t, notes: $('notes').value }), keepalive: true }); } catch (e) {}
  }
  function onSent() { var s = totals(); if (!s.n) return; sendToSheet(s); last = { lines: s.lines.map(function (l) { return { k: l.k, name: l.name, price: l.price, qty: l.qty, prov: l.prov }; }) }; store(LKEY, last); saveProf(); }

  /* ---- order number: every order gets one, cash orders too ---- */
  function apiBase() { return String(PAYCFG.api || '').replace(/\/+$/, ''); }
  function copyText(t) {
    function ok() { toast('اتنسخ'); }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(ok, function () { toast(t); }); return; }
    var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select();
    try { document.execCommand('copy'); ok(); } catch (e) { toast(t); } a.remove();
  }
  function showOrderOk(j) {
    var box = $('orderok'); if (!box) return;
    box.textContent = '';
    box.appendChild(el('b', '', 'طلبك رقم ' + ar(j.number)));
    box.appendChild(el('span', '', j.mode === 'delivery' ? ' — توصيل ' + (j.area || '') : ' — استلام من الفرع'));
    /* the same breakdown the server computed, so the receipt matches the cart */
    var brk = el('div', 'okbrk');
    if (j.subtotal !== undefined && j.subtotal !== null) brk.appendChild(el('span', '', 'إجمالي الأكل: ' + ar(j.subtotal) + ' ج'));
    if (Number(j.discount) > 0) brk.appendChild(el('span', '', (Number(j.autoDiscount) ? 'خصم ' + ar(Number(j.autoDiscount)) + '٪' : 'خصم') + ': − ' + ar(Number(j.discount)) + ' ج'));
    if (Number(j.deliveryFee) > 0) brk.appendChild(el('span', '', 'رسوم التوصيل: ' + ar(Number(j.deliveryFee)) + ' ج'));
    box.appendChild(brk);
    box.appendChild(el('span', 'oksum', ' الإجمالي ' + ar(j.total) + ' ج'));
    var a = el('a', 'oklink', 'تابع حالة الطلب');
    a.href = j.statusUrl; a.rel = 'noopener';
    box.appendChild(a);
    var c = el('button', 'okcopy', 'انسخ رقم الطلب'); c.type = 'button';
    c.onclick = function () { copyText(String(j.number)); };
    box.appendChild(c);
    box.hidden = false;
    try { store('rawash.order.v1', j); } catch (e) {}
    lastOrderLink();
  }
  function lastOrderLink() {
    var p = $('lastorder'); if (!p) return;
    var j = null; try { j = load('rawash.order.v1', null); } catch (e) {}
    if (!j || !j.statusUrl) { p.hidden = true; return; }
    p.textContent = '';
    p.appendChild(document.createTextNode('آخر طلب ليك رقم ' + ar(j.number) + ' — '));
    var a = el('a', '', 'تابع حالته');
    a.href = j.statusUrl; a.rel = 'noopener';
    p.appendChild(a);
    p.hidden = false;
  }
  /* The WhatsApp message is the order the restaurant acts on today. The number is
     a record on top of it: if this call fails the customer still has WhatsApp. */
  function placeOrder(s) {
    var api = apiBase(); if (!api || !s.n) return;
    var body = {
      branch: $('branch').value,
      src: LOCK ? LOCK.slug : '',
      mode: mode === 'توصيل' ? 'delivery' : 'pickup',
      area: mode === 'توصيل' ? $('area').value : '',
      items: s.lines.map(function (l) { return { k: l.k, qty: l.qty }; }),
      coupon: COUPON && COUPON.code ? COUPON.code : '',
      discount: autoPct() ? s.disc : undefined,
      customer: {
        name: $('name').value.trim(), phone: $('phone').value.trim(),
        address: $('address').value.trim(), notes: $('notes').value.trim(),
        geo: geo ? { lat: geo.lat, lon: geo.lon } : null
      },
      pay: pay === 'إنستاباي أو محفظة' ? 'instapay' : 'cash'
    };
    try {
      fetch(api + '/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (o) { if (o.ok && o.j && o.j.number) showOrderOk(o.j); })
        .catch(function () {});
    } catch (e) {}
  }
  function reorderBtn() {
    var b = $('reorder'); var s = totals();
    if (last && last.lines && last.lines.length && !s.n) { var n = 0; last.lines.forEach(function (l) { n += l.qty; }); b.hidden = false; b.textContent = 'اطلب تاني زي آخر مرة (' + (n === 1 ? 'صنف واحد' : ar(n) + ' أصناف') + ')'; } else b.hidden = true;
  }

  function spy() {
    if (!('IntersectionObserver' in window)) return;
    var links = {}; Array.prototype.forEach.call($('cats').children, function (a) { links[a.dataset.id] = a; });
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { Object.keys(links).forEach(function (k) { links[k].classList.remove('on'); }); var a = links[e.target.dataset.id]; if (a) { a.classList.add('on'); var nav = $('cats'); nav.scrollTo({ left: a.offsetLeft - nav.clientWidth / 2 + a.clientWidth / 2, behavior: 'smooth' }); } } });
    }, { rootMargin: '-130px 0px -70% 0px' });
    Array.prototype.forEach.call(document.querySelectorAll('section.cat'), function (s) { io.observe(s); });
  }

  function search() {
    var q = norm($('q').value), any = false;
    Array.prototype.forEach.call(document.querySelectorAll('section.cat'), function (sec) {
      var vis = 0; Array.prototype.forEach.call(sec.querySelectorAll('.item'), function (it) { var m = !q || it.dataset.s.indexOf(q) > -1; it.hidden = !m; if (m) vis++; });
      sec.hidden = vis === 0; if (vis) any = true;
    });
    $('empty').hidden = any;
  }

  $('area').onchange = function () { saveProf(); refresh(); };
  $('branch').addEventListener('change', function () { refresh(); });
  $('open-cart').onclick = function () { $('sheet').hidden = false; };
  $('close-cart').onclick = function () { $('sheet').hidden = true; };
  $('sheet').onclick = function (e) { if (e.target === $('sheet')) $('sheet').hidden = true; };
  (function sheetFoot() {
    if ($('footsum') || !$('send')) return;
    var send = $('send'), wrap = el('div', 'sheetfoot'), sum = el('div', 'footsum');
    sum.id = 'footsum'; sum.appendChild(el('span', '', 'الإجمالي')); sum.appendChild(el('b', '', '٠ ج'));
    send.parentNode.insertBefore(wrap, send); wrap.appendChild(sum); wrap.appendChild(send);
  })();
  $('clear').onclick = function () { cart = {}; store(KEY, cart); refresh(); };
  (function phoneCheck() {
    var ph = $('phone'); if (!ph) return;
    var hint = el('span', 'hint'); hint.id = 'ph-hint'; ph.parentNode.appendChild(hint);
    function run() {
      var v = ph.value.replace(/[^\d]/g, ''), ok = /^01\d{9}$/.test(v);
      ph.classList.toggle('ok', !!v && ok); ph.classList.toggle('warn', !!v && !ok);
      hint.className = 'hint' + (!v ? '' : ok ? ' show ok' : ' show warn');
      hint.textContent = !v ? '' : ok ? 'رقم سليم' : 'الرقم لازم ١١ رقم ويبدأ بـ ٠١';
    }
    ph.addEventListener('input', run); if (ph.value) run();
  })();
  ['branch', 'name', 'phone', 'address', 'notes', 'email'].forEach(function (id) { $(id).addEventListener('input', function () { buildLink(); saveProf(); }); $(id).addEventListener('change', function () { buildLink(); saveProf(); }); });
  Array.prototype.forEach.call(document.querySelectorAll('.seg:not(#payseg) button'), function (b) { b.onclick = function () { mode = b.dataset.m; Array.prototype.forEach.call(document.querySelectorAll('.seg:not(#payseg) button'), function (x) { x.classList.toggle('on', x === b); }); saveProf(); refresh(); buildLink(); }; });
  Array.prototype.forEach.call(document.querySelectorAll('#payseg button'), function (b) { b.onclick = function () { pay = b.dataset.p; Array.prototype.forEach.call(document.querySelectorAll('#payseg button'), function (x) { x.classList.toggle('on', x === b); }); $('payinfo').hidden = pay !== 'إنستاباي أو محفظة'; payMsg(''); buildLink(); }; });
  $('paycopy').onclick = function () { var n = '01001844656'; function ok() { toast('اتنسخ الرقم'); } if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(n).then(ok, function () { toast(n); }); else { var t = document.createElement('textarea'); t.value = n; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); ok(); } catch (e) { toast(n); } t.remove(); } };
  $('send').addEventListener('click', function (e) {
    if (pay === ONLINE) { e.preventDefault(); payOnline(); return; }
    if (!ready()) { e.preventDefault(); toast('اكتب العنوان الأول'); $('address').focus(); return; } placeOrder(totals()); onSent();
  });
  if (ENDPOINT) $('consent-w').hidden = false;
  $('reorder').onclick = function () { if (!last) return; last.lines.forEach(function (l) { cart[l.k] = { name: l.name, price: l.price, qty: l.qty, prov: l.prov }; }); store(KEY, cart); refresh(); $('sheet').hidden = false; };
  $('q').addEventListener('input', search);
  $('top').onclick = function () { window.scrollTo({ top: 0, behavior: 'smooth' }); };
  window.addEventListener('scroll', function () { $('top').hidden = window.scrollY < 700; }, { passive: true });
  function net() { $('offline').hidden = navigator.onLine !== false; } window.addEventListener('online', net); window.addEventListener('offline', net); net();

  var deferred, standalone = ['standalone', 'minimal-ui', 'fullscreen'].some(function (m) { return window.matchMedia('(display-mode: ' + m + ')').matches; }) || navigator.standalone;
  function hideInstallUi() { $('install').hidden = true; $('getapp').hidden = true; var b = document.querySelector('.installbar'); if (b) b.remove(); }
  function askInstall() {
    if (!deferred) { showGuide(); return; }
    var d = deferred; deferred = null;
    d.prompt();
    if (d.userChoice && d.userChoice.then) d.userChoice.then(function (c) { if (c && c.outcome === 'accepted') { hideInstallUi(); toast('بيتثبت...'); } });
    $('install').hidden = true;
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e;
    if (standalone) return;
    $('install').hidden = false;
    var go = document.querySelector('.installbar .go');
    if (go) { go.textContent = 'ثبّت'; go.onclick = askInstall; }
  });
  $('install').onclick = askInstall;
  window.addEventListener('appinstalled', function () { hideInstallUi(); store('rawash.bar', true); toast('اتثبت على الشاشة ✓'); });
  if (navigator.share) { $('share').hidden = false; $('share').onclick = function () { navigator.share({ title: LOCK ? 'فول محمود رواش — ' + LOCK.title : 'فول محمود رواش', text: LOCK ? 'منيو فول محمود رواش واطلب من ' + LOCK.title : 'منيو فول محمود رواش واطلب على واتساب', url: location.href.split('#')[0] }).catch(function () {}); }; }

  lastOrderLink();
  ['name', 'phone', 'address', 'email'].forEach(function (id) { if (prof[id] && $(id)) $(id).value = prof[id]; });
  if (prof.branch) $('branch').value = prof.branch;
  if (LOCK) { $('branch').value = LOCK.name; lastBranch = LOCK.name; fillAreas(); }
  Array.prototype.forEach.call(document.querySelectorAll('.seg:not(#payseg) button'), function (x) { x.classList.toggle('on', x.dataset.m === mode); });



  /* smart suggestions (rule-based) */
  var TAGS = {
    veg: { label: 'صيامي / نباتي', note: 'مفيش فيها بيض ولا جبن ولا سمن ولا لحوم مصنعة حسب اسم الصنف. والفول والطعمية بيتعملوا بزيت نباتي بس حسب المطعم.' },
    light: { label: 'خفيف', note: 'من غير قلي ولا لحوم مصنعة ولا سمن حسب اسم الصنف. ده مش تصنيف صحي أو سعرات.' },
    full: { label: 'شبعان', note: 'أطباق وطاسات وميكس فيها أكتر من مكوّن.' },
    quick: { label: 'سريع', note: 'ساندوتشات ورولات تاكلها وانت ماشي.' },
    sweet: { label: 'حلو', note: 'سندوتشات الحلو.' },
    drink: { label: 'مشروبات', note: 'المشروبات الساخنة والباردة.' },
    cheap: { label: 'الأرخص', note: 'أقل الأصناف سعراً.' }
  };
  var MEAT = /بسطرم|سجق|سوسيس|لية|لحوم|فراخ/, DAIRY = /بيض|جبن|موتز|روم|شيدر|كيري|قريش|قشطة|سمن|سمنة|لبن|حليب|عجة|بيتزا|شكشوكة|مدحرج/, FRY = /مقلي|مقلية|صوابع|شيبسي|طعمية|جريل|جريلد|مقلية/;
  var UNKNOWN = /ميكس|ميجا|ماجنم|ماكس|دايناميت|حكاية|محشية|رواش/;
  function lowest(it) { return it.prices ? Math.min.apply(null, it.prices) : it.price; }
  function tagsOf(it, c) {
    var n = it.name, t = [];
    var food = ['foul-dishes', 'foul-sandwiches', 'taameya-sandwiches', 'potato-dishes', 'egg-dishes', 'side-dishes', 'potato-sandwiches', 'extra-sandwiches', 'foul-boxes', 'taameya-pieces'].indexOf(c.id) > -1;
    if (food && !MEAT.test(n) && !DAIRY.test(n) && !UNKNOWN.test(n) && c.id !== 'egg-dishes') t.push('veg');
    if (food && !MEAT.test(n) && !FRY.test(n) && !/سمن|سمنة|شيدر|موتز|قشطة|لية|ميكس|بيتزا|مقلي/.test(n) && c.id !== 'taameya-pieces') t.push('light');
    if (c.id === 'pans' || /ميكس|ميجا|ماجنم/.test(n) || (/بيض/.test(n) && MEAT.test(n))) t.push('full');
    if (/sandwiches|rolls/.test(c.id)) t.push('quick');
    if (c.id === 'sweet-sandwiches') t.push('sweet');
    if (c.id === 'drinks') t.push('drink');
    return t;
  }
  var ALL = [], IMG = {};
  function indexMenu() { ALL = []; IMG = {}; data.categories.forEach(function (c) { if (c.hidden) return; var prov = !!(c.note && c.note.indexOf('أبريل') > -1); c.items.forEach(function (it) { if (it.hidden) return; ALL.push({ it: it, c: c, prov: prov, tags: tagsOf(it, c), s: norm(it.name), low: lowest(it) }); var _im = imgOf(it, c); if (_im) { IMG[c.id + '|' + it.name] = _im; BREADS.forEach(function (b) { IMG[c.id + '|' + it.name + '|' + b] = _im; }); } }); }); }
  var KW = [
    [/صيام|نباتي|نباتى|vegan/, 'veg'], [/خفيف|صحي|صحى|دايت|لايت|رجيم/, 'light'], [/شبعان|جعان|جوعان|وجبه كامله|وجبه كبيره|غدا|عشا|كبير/, 'full'],
    [/سريع|ساندوتش|سندوتش|ماشي|رول/, 'quick'], [/حلو|حلويات|نوتيلا|قشطه|عسل|سكر/, 'sweet'], [/مشروب|شاي|قهوه|عصير|اعشاب/, 'drink'], [/ارخص|رخيص|اقتصادي|ميزانيه|وفر/, 'cheap']
  ];
  var WORDS = { 'لحمه': 'بسطرم|سجق|سوسيس', 'لحوم': 'بسطرم|سجق|سوسيس', 'جبنه': 'جبن', 'فلافل': 'طعمي', 'طعميه': 'طعمي', 'بطاطس': 'بطاطس|مهروس', 'بيض': 'بيض', 'فول': 'فول', 'سجق': 'سجق', 'بسطرمه': 'بسطرم', 'باذنجان': 'باذنجان', 'مسقعه': 'مسقع' };
  function suggest(q) {
    var n = norm(q), tags = [], words = [], budget = null;
    var m = n.replace(/[٠-٩]/g, function (d) { return AR.indexOf(d); }).match(/(\d{2,3})/); if (m) budget = +m[1];
    KW.forEach(function (k) { if (k[0].test(n)) tags.push(k[1]); });
    Object.keys(WORDS).forEach(function (w) { if (n.indexOf(w) > -1) words.push(new RegExp(WORDS[w])); });
    var res = ALL.filter(function (x) {
      if (budget && x.low > budget) return false;
      var ok = true;
      tags.forEach(function (t) { if (t !== 'cheap' && x.tags.indexOf(t) < 0) ok = false; });
      words.forEach(function (r) { if (!r.test(x.s)) ok = false; });
      return ok;
    });
    if (!tags.length && !words.length && budget) { res = ALL.filter(function (x) { return x.low <= budget && x.c.id !== 'drinks'; }); res.sort(function (a, b) { return b.low - a.low; }); }
    else if (!tags.length && !words.length) {
      var toks = n.split(' ').filter(function (t) { return t.length > 1 && !/^\d+$/.test(t); });
      res = ALL.filter(function (x) { return (!budget || x.low <= budget) && toks.length && toks.every(function (t) { return x.s.indexOf(t) > -1; }); });
    }
    if (!(budget && !tags.length && !words.length)) res.sort(function (a, b) { return a.low - b.low; });
    if (tags.indexOf('cheap') < 0 && tags.indexOf('sweet') < 0 && tags.indexOf('drink') < 0) { var seen = {}, pick = []; res.forEach(function (x) { if (!seen[x.c.id] || seen[x.c.id] < 2) { seen[x.c.id] = (seen[x.c.id] || 0) + 1; pick.push(x); } }); res = pick; }
    return { items: res.slice(0, 8), tags: tags, total: res.length, budget: budget };
  }
  function showSug(r, q) {
    steppers = steppers.filter(function (d) { return !d.sug; });
    var box = $('sug-res'); box.textContent = '';
    if (!r.items.length) { box.appendChild(el('p', 'empty', 'ملقيناش حاجة بالوصف ده. جرّب كلمة تانية (مثلاً: بيض، طعمية، حلو) أو كلمنا واتساب.')); return; }
    var notes = r.tags.filter(function (t) { return TAGS[t]; }).map(function (t) { return TAGS[t].label + ': ' + TAGS[t].note; });
    if (r.budget) notes.push('في حدود ' + ar(r.budget) + ' ج للصنف.');
    if (notes.length) box.appendChild(el('p', 'sugnote', notes.join(' ')));
    r.items.forEach(function (x) { var row = buildItem(x.it, x.c, x.prov); steppers[steppers.length - 1].sug = true; row.classList.add('sugitem', 'in'); var cat = el('div', 'detail', x.c.title); var cb = row.querySelector('.body'); if (cb) cb.insertBefore(cat, cb.firstChild); box.appendChild(row); });
    box.appendChild(el('p', 'muted', 'التصنيف حسب اسم الصنف بس. اسأل المطعم عن المكونات لو عندك حساسية أو صيام.'));
  }
  (function () {
    var chips = $('sug-chips'); ['veg', 'light', 'full', 'quick', 'sweet', 'drink', 'cheap'].forEach(function (t) { var b = el('button', '', TAGS[t].label); b.type = 'button'; b.onclick = function () { $('sug-q').value = TAGS[t].label; run(t); }; chips.appendChild(b); });
    function run(t) { if (!data) return; var q = $('sug-q').value; var r = t ? suggest(t === 'veg' ? 'صيامي' : t === 'light' ? 'خفيف' : t === 'full' ? 'شبعان' : t === 'quick' ? 'سريع' : t === 'sweet' ? 'حلو' : t === 'drink' ? 'مشروب' : 'ارخص') : suggest(q); showSug(r, q); $('sug-res').scrollIntoView({ block: 'nearest' }); }
    $('sug-go').onclick = function () { run(); };
    $('sug-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  })();


  /* location + nearest branch (kept in memory only) */
  var BR = [
    { v: 'السويس (التحرير)', lat: 29.9661587, lon: 32.5542186 },
    { v: 'الملاحة الجديدة', lat: 29.9655853, lon: 32.5402279 },
    { v: 'السلام', lat: 29.9986616, lon: 32.4905024 }
  ];
  function km(a, b, c, d) { var r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r, h = Math.sin(x / 2) * Math.sin(x / 2) + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) * Math.sin(y / 2); return 12742 * Math.asin(Math.sqrt(h)); }
  function pickArea(br) {
    var pts = (window.AREAGEO || {})[br] || [], list = (window.AREAS || {})[br] || [], c = [];
    pts.forEach(function (p) { if (list.some(function (r) { return r[0] === p[0]; })) c.push({ n: p[0], d: km(geo.lat, geo.lon, p[1], p[2]) }); });
    c.sort(function (x, y) { return x.d - y.d; });
    return c;
  }
  function locate(auto) {
    var res = $('geo-res'); res.hidden = false;
    if (!navigator.geolocation) { res.textContent = 'المتصفح ده مش بيدعم تحديد الموقع. اختار الفرع والمنطقة بإيدك.'; return; }
    res.textContent = 'بنحدد موقعك...';
    navigator.geolocation.getCurrentPosition(function (p) {
      geo = { lat: p.coords.latitude, lon: p.coords.longitude };
      var best = null; BR.forEach(function (b) { var d = km(geo.lat, geo.lon, b.lat, b.lon); if (!best || d < best.d) best = { b: b, d: d }; });
      var msg = 'تمام، رابط موقعك هيتضاف على رسالة الطلب (للتوصيل بس).';
      if (best.d <= 40) {
        var near = LOCK ? LOCK.name : best.b.v;
        if (!LOCK) { $('branch').value = near; lastBranch = near; }
        $('area').value = ''; prof.area = ''; fillAreas();
        if (!LOCK) msg += ' أقرب فرع ليك: ' + near + ' (حوالي ' + ar(best.d < 10 ? best.d.toFixed(1) : Math.round(best.d)) + ' كم)، فتحنا منيو الفرع ده.';
        var c = pickArea(near);
        if (c.length && c[0].d <= 0.8) { $('area').value = c[0].n; msg += ' المنطقة: ' + c[0].n + '. تأكد منها وغيرها لو غلط.'; }
        else if (c.length && c[0].d <= 3) { msg += ' اختار منطقتك من القايمة (الأقرب: ' + c.slice(0, 3).filter(function (x) { return x.d <= 3; }).map(function (x) { return x.n; }).join('، ') + ').'; }
        else msg += ' اختار منطقتك من القايمة.';
      } else msg += LOCK ? ' إنت بعيد عن فرعنا، اختار منطقتك من القايمة.' : ' إنت بعيد عن فروعنا في السويس، اختار الفرع والمنطقة بإيدك.';
      res.textContent = msg; $('geo-btn').textContent = 'إلغاء الموقع'; refresh(); saveProf();
    }, function (e) { geo = null; res.textContent = e && e.code === 1 ? 'ماوافقتش على الموقع، عادي. اختار الفرع والمنطقة بإيدك.' : 'مقدرناش نحدد موقعك. اختار الفرع والمنطقة بإيدك.'; if (auto) res.hidden = false; buildLink(); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }
  $('geo-btn').onclick = function () {
    if (geo) { geo = null; $('geo-res').hidden = true; $('geo-btn').textContent = '📍 حدد موقعي وهنختار المنطقة تلقائي'; buildLink(); return; }
    locate(false);
  };
  try {
    if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then(function (r) { if (r.state !== 'denied') locate(true); });
    else locate(true);
  } catch (e) {}

  /* optional AI suggestion: one per device per day, falls back to the rule-based answer */
  var AIURL = 'https://rawash-suggest.karimanpary.workers.dev/';
  $('ai-btn').onclick = function () {
    var q = $('sug-q').value.trim(), btn = $('ai-btn'), day = new Date().toISOString().slice(0, 10);
    if (q.length < 2) { $('sug-res').textContent = ''; $('sug-res').appendChild(el('p', 'sugnote', 'اكتب الأول إنت عايز إيه في الخانة اللي فوق.')); return; }
    var used = load('rawash.ai.v1', ''); if (used === day) { $('sug-res').textContent = ''; $('sug-res').appendChild(el('p', 'sugnote', 'استخدمت الاقتراح بالذكاء الاصطناعي النهاردة. جرّب بكرة، أو استخدم زر رشّحلي العادي.')); return; }
    btn.disabled = true; btn.textContent = 'بنفكر...';
    var ctl = new AbortController(); var tm = setTimeout(function () { ctl.abort(); }, 15000);
    fetch(AIURL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: q, n: ALL.length }), signal: ctl.signal }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }).then(function (o) {
      clearTimeout(tm); if (!o.ok || !o.j.ids || !o.j.ids.length) throw new Error('x');
      store('rawash.ai.v1', day);
      var items = o.j.ids.map(function (i) { return ALL[i]; }).filter(Boolean);
      showSug({ items: items, tags: [], total: items.length, budget: null }, q);
      var box = $('sug-res'); box.insertBefore(el('p', 'sugnote', 'اقتراح بالذكاء الاصطناعي من أسماء الأصناف بس، ممكن يغلط. اسأل المطعم عن المكونات.'), box.firstChild);
    }).catch(function () {
      showSug(suggest(q), q); var box = $('sug-res'); box.insertBefore(el('p', 'sugnote', 'الذكاء الاصطناعي مش متاح دلوقتي، ده الترشيح العادي.'), box.firstChild);
    }).then(function () { clearTimeout(tm); btn.disabled = false; btn.textContent = 'جرّب الاقتراح بالذكاء الاصطناعي (مرة في اليوم)'; });
  };

  /* install guide */
  var ua = navigator.userAgent, isIOS = /iphone|ipad|ipod/i.test(ua), isAnd = /android/i.test(ua), inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(ua);
  function showGuide() {
    $('os-ios').hidden = !isIOS && isAnd; $('os-android').hidden = isIOS;
    $('guide-web').hidden = !inApp; $('guide-install').hidden = !deferred;
    $('guide').hidden = false;
  }
  if (!standalone) {
    $('getapp').hidden = false; $('getapp').onclick = showGuide;
    if (!load('rawash.bar', false)) {
      var bar = el('div', 'installbar'); bar.appendChild(el('span', '', 'ثبّت رواش كتطبيق على موبايلك'));
      var go = el('button', 'go', 'إزاي؟'); go.type = 'button'; go.onclick = showGuide; bar.appendChild(go);
      var x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'إغلاق'); x.onclick = function () { bar.remove(); store('rawash.bar', true); if ($('getapp')) $('getapp').hidden = false; }; bar.appendChild(x);
      if ($('getapp')) $('getapp').hidden = true;
      document.body.insertBefore(bar, document.body.firstChild);
    }
  }
  $('guide-x').onclick = function () { $('guide').hidden = true; };
  $('guide').onclick = function (e) { if (e.target === $('guide')) $('guide').hidden = true; };
  $('guide-install').onclick = function () { $('guide').hidden = true; if (deferred) askInstall(); };

  /* feedback to WhatsApp */
  var rating = 0, sb = $('stars');
  for (var i = 1; i <= 5; i++) (function (n) { var b = el('button', '', '★'); b.type = 'button'; b.setAttribute('aria-label', n + ' من ٥'); b.onclick = function () { rating = n; Array.prototype.forEach.call(sb.children, function (x, j) { x.classList.toggle('on', j < n); }); fb(); }; sb.appendChild(b); })(i);
  function fb() {
    var t = $('fb-text').value.trim(), msg = 'رأي في فول محمود رواش\n' + (rating ? 'التقييم: ' + rating + ' من ٥\n' : '') + (t ? 'التعليق: ' + t + '\n' : '') + ($('fb-name').value.trim() ? 'الاسم: ' + $('fb-name').value.trim() : '');
    var a = $('fb-send'); a.href = 'https://wa.me/2' + (hotline || '01280855559') + '?text=' + encodeURIComponent(msg); a.classList.toggle('dis', !rating && !t);
  }
  ['fb-text', 'fb-name'].forEach(function (id) { $(id).addEventListener('input', fb); }); fb();

  var payOnlineBtn = $('pay-online');
  var CARD_OK = !!PAYCFG.api && PAYCFG.card !== false;
  if (payOnlineBtn) payOnlineBtn.hidden = !CARD_OK;
  if (!CARD_OK && pay === ONLINE) { pay = 'كاش عند الاستلام'; }
  skeleton(3);
  fetch('menu.json?v=6').then(function (r) { return r.json(); }).then(function (d) {
    data = d; hotline = d.hotline;
    /* a category the restaurant has switched off takes its items out of saved carts too */
    var HID = {}, HIDK = {}; d.categories.forEach(function (c) { if (c.hidden) { HID[c.id] = 1; return; } c.items.forEach(function (it) { if (it.hidden) HIDK[c.id + '|' + it.name] = 1; }); });
    var dropped = false;
    Object.keys(cart).forEach(function (k) { var p = String(k).split('|'); if (HID[p[0]] || HIDK[p[0] + '|' + p[1]]) { delete cart[k]; dropped = true; } });
    if (dropped) store(KEY, cart);
    $('hero-wa').href = 'https://wa.me/2' + hotline + '?text=' + encodeURIComponent('أهلاً، عايز أطلب من فول محمود رواش');
    loadOff();
    $('hero-call').href = 'tel:' + hotline;
    $('hero-call').textContent = 'اتصل بينا ' + hotline;
    var footNote = document.querySelector('.foot-note');
    if (footNote && !document.querySelector('.foot-call')) {
      var fc = el('p', 'muted foot-note foot-call');
      fc.appendChild(document.createTextNode('أي حاجة في الطلب؟ كلمنا على '));
      var la = el('a', '', hotline); la.href = 'tel:' + hotline; la.style.fontWeight = '700';
      fc.appendChild(la);
      footNote.parentNode.insertBefore(fc, footNote);
    }
    render(); indexMenu(); refresh();
    setTimeout(function () { Array.prototype.forEach.call(document.querySelectorAll('.item img'), function (x) { x.classList.add('ld'); }); }, 3500);
    checkReturn();
  });
  /* bottom nav */
  var bnCart = $('bn-cart'), bnMenu = $('bn-menu'), bnSug = $('bn-sug'), bnBr = $('bn-branches');
  function navOn(b) { Array.prototype.forEach.call(document.querySelectorAll('.bottomnav button'), function (x) { x.classList.toggle('on', x === b); }); }
  if (bnCart) bnCart.onclick = function () { navOn(bnCart); $('sheet').hidden = false; };
  if (bnMenu) bnMenu.onclick = function () { navOn(bnMenu); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  if (bnSug) bnSug.onclick = function () { navOn(bnSug); $('sug').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  if (bnBr) bnBr.onclick = function () { navOn(bnBr); $('branches').scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
