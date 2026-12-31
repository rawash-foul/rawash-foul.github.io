/**
 * rawash-pay — payment middle layer for the Rawash ordering site.
 *
 * The site is static (GitHub Pages), so the EasyKash API key can never live in
 * the page. This Worker holds the key, recomputes every price from its own copy
 * of the menu, creates the EasyKash Direct Pay link, verifies EasyKash's signed
 * callback, and answers the site's "is this paid?" question through EasyKash's
 * Payment Inquiry API (the browser's own return-URL status is never trusted).
 *
 * Endpoints
 *   GET  /health                     readiness + which secrets are set
 *   POST /api/create-payment         cart -> amount -> EasyKash redirectUrl
 *   POST /api/callback               EasyKash server-to-server, HMAC-SHA512 verified
 *   GET  /api/status?ref=...         site asks: paid yet?
 *
 * Env (see wrangler.toml / README):
 *   DB                       D1 database (orders ledger)
 *   EASYKASH_API_KEY         secret, Integration Settings -> API key
 *   EASYKASH_HMAC_SECRET     secret, Integration Settings -> HMAC secret
 *   SITE_URL                 https://rawash-foul.github.io
 *   ALLOWED_ORIGINS          comma separated
 *   PAY_DELIVERY_ONLINE      "1" charge the delivery fee online, "0" leave it cash
 *   PAYMENT_OPTIONS          optional, e.g. "2,4,6"; empty = whatever EasyKash enabled
 *   ORDER_WEBHOOK            optional POST target (Google Apps Script / any URL)
 *   TELEGRAM_BOT_TOKEN       optional, instant push to the restaurant
 *   TELEGRAM_CHAT_ID         optional
 *   MIN_AMOUNT / MAX_AMOUNT  optional guards, EGP
 */

import MENU from "./menu-table.js";
import AREAS from "./areas-table.js";

const VERSION = "1.0.0";
const PAY_URL = "https://back.easykash.net/api/directpayv1/pay";
const INQUIRE_URL = "https://back.easykash.net/api/cash-api/inquire";
const DEFAULT_SITE = "https://rawash-foul.github.io";
const DEFAULT_ORIGINS = "https://rawash-foul.github.io,https://www.rawash-foul.github.io";
const MAX_BODY = 20000;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (path === "/" || path === "/health") {
        const r = ready(env);
        const orders = { ok: !!env.DB, missing: env.DB ? [] : ["DB (D1 binding)"], staffTable: !!env.DB };
        return json({ ok: true, version: VERSION, menuBuiltAt: MENU.builtAt, ready: r.ok, missing: r.missing, orders }, r.ok ? 200 : 503, cors);
      }
      if (path === "/api/create-payment") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await createPayment(request, env, cors, ctx);
      }
      if (path === "/api/callback") {
        // EasyKash calls the callback URL with GET and the fields in the query
        // string; some of their docs show a JSON POST. Take both.
        if (request.method !== "POST" && request.method !== "GET") return json({ error: "method_not_allowed" }, 405, cors);
        return await callback(request, env, url);
      }
      if (path === "/api/status") {
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, cors);
        return await status(url, env, cors);
      }
      if (path === "/api/order") {
        if (request.method === "POST") return await createOrder(request, env, cors, ctx);
        if (request.method === "GET") return await orderStatus(url, env, cors);
        return json({ error: "method_not_allowed" }, 405, cors);
      }
      if (path === "/api/staff/state") {
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffState(request, env, cors);
      }
      if (path === "/api/staff/claim-owner") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffClaimOwner(request, env, cors);
      }
      if (path === "/api/staff/login") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffLogin(request, env, cors);
      }
      if (path === "/api/staff/logout") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffLogout(request, env, cors);
      }
      if (path === "/api/staff/list") {
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffList(request, env, cors);
      }
      if (path === "/api/staff/add") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffAdd(request, env, cors);
      }
      if (path === "/api/staff/update") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffUpdate(request, env, cors);
      }
      if (path === "/api/staff/pin") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffNewPin(request, env, cors);
      }
      if (path === "/api/staff/remove") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffRemove(request, env, cors);
      }
      if (path === "/api/staff/my-pin") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await staffMyPin(request, env, cors);
      }
      if (path === "/api/kitchen/orders") {
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, cors);
        return await kitchenList(request, env, cors);
      }
      if (path === "/api/coupon/check") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await couponCheck(request, env, cors);
      }
      if (path === "/api/menu/availability") {
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, cors);
        return await menuAvailability(request, env, cors);
      }
      if (path === "/api/kitchen/availability") {
        if (request.method === "GET") return await menuAvailability(request, env, cors);
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await kitchenAvailability(request, env, cors);
      }
      if (path === "/api/kitchen/stage") {
        if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
        return await kitchenStage(request, env, cors);
      }
      return json({ error: "not_found" }, 404, cors);
    } catch (err) {
      console.error("unhandled:", err && err.stack ? err.stack : err);
      return json({ error: "server_error" }, 500, cors);
    }
  },
};

/* ------------------------------------------------------------------ plumbing */

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, headers || {}),
  });
}

function corsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = request.headers.get("origin") || "";
  const h = {
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, accept, x-staff-token, x-kitchen-pin",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
  if (origin && allowed.includes(origin)) h["access-control-allow-origin"] = origin;
  return h;
}

function ready(env) {
  const missing = [];
  if (!env.DB) missing.push("DB (D1 binding)");
  if (!env.EASYKASH_API_KEY) missing.push("EASYKASH_API_KEY");
  if (!env.EASYKASH_HMAC_SECRET) missing.push("EASYKASH_HMAC_SECRET");
  return { ok: missing.length === 0, missing };
}

// Cheap per-isolate brake. Not a security control, just stops a loop from
// minting hundreds of EasyKash links; the real limit is on EasyKash's side.
const hits = new Map();
function allowRequest(ip) {
  const now = Date.now();
  const slot = Math.floor(now / 600000); // 10 minutes
  const key = ip + "|" + slot;
  const n = (hits.get(key) || 0) + 1;
  hits.set(key, n);
  if (hits.size > 5000) hits.clear();
  return n <= 30;
}

function newRef() {
  const d = new Date();
  const p = (n, w) => String(n).padStart(w, "0");
  const stamp = p(d.getUTCFullYear() % 100, 2) + p(d.getUTCMonth() + 1, 2) + p(d.getUTCDate(), 2) + p(d.getUTCHours(), 2) + p(d.getUTCMinutes(), 2);
  const rnd = String(Math.floor(Math.random() * 1000)).padStart(3, "0");
  return stamp + rnd; // 13 digits, numeric, unique enough for a restaurant
}

function pick(obj, name) {
  if (!obj || typeof obj !== "object") return "";
  const want = String(name).toLowerCase();
  for (const k of Object.keys(obj)) {
    if (k.toLowerCase() === want) {
      const v = obj[k];
      return v === null || v === undefined ? "" : String(v);
    }
  }
  return "";
}

function money(n) {
  return Math.round(Number(n) * 100) / 100;
}

/* ------------------------------------------------------------------- pricing */

/** Cart key is `<categoryId>|<item name>` or `<categoryId>|<item name>|<bread>`. */
function priceOf(key) {
  const parts = String(key).split("|");
  if (parts.length < 2 || parts.length > 3) return null;
  const cat = MENU.categories[parts[0]];
  if (!cat || cat.hidden) return null;
  const v = cat.items[parts[1]];
  if (v === undefined) return null;
  let price = null;
  if (Array.isArray(v)) {
    const i = MENU.breads.indexOf(parts[2]);
    if (i < 0) return null;
    price = v[i];
  } else if (v && typeof v === "object") {
    if (v.hidden) return null;
    if (parts[2]) return null;
    price = v.price;
  } else {
    if (parts[2]) return null;
    price = v;
  }
  if (typeof price !== "number" || !isFinite(price)) return null;
  return {
    price,
    prov: !!cat.prov,
    category: cat.title,
    label: parts[1] + (parts[2] ? " (" + parts[2] + ")" : ""),
  };
}

function buildOrder(body, env, opts) {
  const o = opts || {};
  // The customer is never asked for an email. A real one is used if sent.
  const needEmail = false;
  const online = o.online !== false;
  const fail = (error, message) => ({ error, message });
  if (!body || typeof body !== "object") return fail("bad_request", "الطلب مش مقروء");

  const mode = body.mode === "pickup" ? "pickup" : body.mode === "delivery" ? "delivery" : "";
  if (!mode) return fail("bad_mode", "طريقة الاستلام مش محددة");

  const branch = String(body.branch || "").trim();
  if (!AREAS[branch]) return fail("unknown_branch", "الفرع مش معروف");

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) return fail("empty_cart", "الطلب فاضي");
  if (rawItems.length > 60) return fail("too_many_items", "أصناف كتير");

  const items = [];
  let subtotal = 0;
  for (const it of rawItems) {
    const key = String((it && it.k) || "");
    const qty = Math.floor(Number(it && it.qty));
    if (!key || !isFinite(qty) || qty < 1 || qty > 50) return fail("bad_item", "صنف غير صالح");
    const p = priceOf(key);
    if (!p) return fail("unknown_item", "صنف مش موجود في المنيو: " + key);
    if (p.prov) return fail("provisional_item", "الصنف ده سعره لسه مبدئي: " + p.label + " — الطلب ده يتأكد على واتساب");
    items.push({ k: key, name: p.label, category: p.category, unit: p.price, qty, total: money(p.price * qty) });
    subtotal = money(subtotal + p.price * qty);
  }

  let fee = 0;
  let area = "";
  if (mode === "delivery") {
    area = String(body.area || "").trim();
    const table = AREAS[branch] || {};
    if (!area || !Object.prototype.hasOwnProperty.call(table, area)) {
      return fail("unknown_area", "المنطقة مش في قايمة رسوم التوصيل — الطلب ده يتأكد على واتساب");
    }
    fee = Number(table[area]);
    if (!isFinite(fee) || fee < 0) return fail("bad_fee", "رسوم التوصيل مش معروفة");
  }

  const deliveryOnline = String(env.PAY_DELIVERY_ONLINE === undefined ? "1" : env.PAY_DELIVERY_ONLINE) !== "0";
  const feeOnline = mode === "delivery" && deliveryOnline ? fee : 0;
  const feeCash = mode === "delivery" && !deliveryOnline ? fee : 0;

  /* Automatic discount: a fixed percent off the ITEMS subtotal, never off the
     delivery fee. Same arithmetic as the site: nearest whole pound, halves up. */
  const autoPct = Math.max(0, Math.min(100, Number(env.AUTO_DISCOUNT_PCT || 0) || 0));
  let autoDiscount = 0;
  if (autoPct > 0) {
    autoDiscount = Math.min(subtotal, money(Math.round(subtotal * autoPct / 100)));
    const stated = body.discount === undefined || body.discount === null || body.discount === "" ? null : Number(body.discount);
    if (stated !== null && (!isFinite(stated) || money(stated) !== autoDiscount)) {
      return fail("discount_mismatch", "الخصم مش مطابق للي في الصفحة — حدّث الصفحة وجرب تاني");
    }
  } else if (body.discount !== undefined && body.discount !== null && body.discount !== "" && Number(body.discount) > 0) {
    /* A page that promises a discount this worker will not give: refuse rather
       than charge the customer more than the page showed. */
    return fail("discount_mismatch", "الخصم مش متاح دلوقتي — حدّث الصفحة وجرب تاني");
  }
  const amount = money(subtotal + feeOnline - autoDiscount);

  if (online) {
    const min = Number(env.MIN_AMOUNT || 5);
    const max = Number(env.MAX_AMOUNT || 3000);
    if (amount < min) return fail("amount_too_small", "أقل مبلغ للدفع الأونلاين " + min + " جنيه");
    if (amount > max) return fail("amount_too_large", "المبلغ كبير على الدفع الأونلاين — كلم المطعم");
  }

  const c = body.customer || {};
  const name = String(c.name || "").trim().slice(0, 80);
  const phone = String(c.phone || "").replace(/[^0-9]/g, "");
  const email = String(c.email || "").trim().slice(0, 120);
  const address = String(c.address || "").trim().slice(0, 240);
  const notes = String(c.notes || "").trim().slice(0, 400);
  const geo = c.geo && isFinite(Number(c.geo.lat)) && isFinite(Number(c.geo.lon)) ? { lat: Number(c.geo.lat), lon: Number(c.geo.lon) } : null;

  if (name.length < 2) return fail("bad_name", "اكتب اسمك");
  if (!/^01[0-9]{9}$/.test(phone)) return fail("bad_phone", "رقم الموبايل لازم يكون ١١ رقم ويبدأ بـ ٠١");
  if (needEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("bad_email", "اكتب إيميل صح — EasyKash بيبعته عليه الإيصال");
  if (mode === "delivery" && !address && !geo) return fail("bad_address", "اكتب العنوان أو حدد موقعك");

  return {
    order: {
      branch,
      mode,
      area,
      fee,
      subtotal,
      amount,
      discount: autoDiscount,
      autoPct,
      feeOnline,
      feeCash,
      deliveryOnline,
      items,
      customer: { name, phone, email, address, notes, geo },
    },
  };
}

/* ------------------------------------------------------------ create payment */

async function createPayment(request, env, cors, ctx) {
  /* Kill switch: card payment stays off until CARD_PAYMENTS is explicitly "on".
     Cash and InstaPay orders go through /api/order and are unaffected. */
  if (String(env.CARD_PAYMENTS || "off") !== "on") {
    return json({ error: "card_off", message: "الدفع بالكارت مقفول دلوقتي — اختار كاش عند الاستلام أو إنستاباي" }, 403, cors);
  }
  const r = ready(env);
  if (!r.ok) return json({ error: "not_configured", missing: r.missing }, 503, cors);

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!allowRequest(ip)) return json({ error: "rate_limited", message: "حاول تاني بعد شوية" }, 429, cors);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "body_too_large" }, 413, cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: "bad_json" }, 400, cors);
  }

  const built = buildOrder(body, env);
  if (built.error) return json({ error: built.error, message: built.message }, 400, cors);
  const o = built.order;
  /* Fail open: if the availability table cannot be read, the order still goes through. */
  let offNow = [];
  try {
    offNow = await offKeys(env, o.branch);
  } catch (e) {
    console.error("availability check skipped:", e && e.message);
  }
  const blocked = offNow.filter((k) => (o.items || []).some((i) => String(i.k || "").split("|").slice(0, 2).join("|") === k));
  if (blocked.length) {
    return json({ error: "item_off", message: "صنف خلص في الفرع ده: " + blocked.map((k) => k.split("|")[1]).join("، ") }, 409, cors);
  }

  const cp = o.autoPct > 0 ? { discount: 0 } : await couponApply(env, body.coupon, o.branch, o.subtotal);
  if (cp.error) return json({ error: cp.error, message: cp.message }, 400, cors);
  if (cp.discount) {
    o.discount = cp.discount;
    o.coupon = cp.code;
    o.amount = money(o.amount - cp.discount);
    const minA = Number(env.MIN_AMOUNT || 5);
    if (o.amount < minA) {
      return json({ error: "amount_too_small", message: "بعد الخصم المبلغ بقى أقل من الحد الأدنى للدفع أونلاين — اختار كاش عند الاستلام" }, 400, cors);
    }
  }

  const ref = newRef();
  const createdAt = new Date().toISOString();
  const day = cairoDay();
  const token = newToken();
  const src = String(body.src || "").trim().slice(0, 24);
  const number = await nextNumber(env, day);
  await env.DB.prepare(
    "INSERT INTO orders (ref, number, token, day, created_at, updated_at, status, stage, stage_at, pay_method, amount, currency, branch, mode, area, delivery_fee, delivery_due_cash, payload) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
  )
    .bind(ref, number, token, day, createdAt, createdAt, "created", "received", createdAt, "online", o.amount, "EGP", o.branch, o.mode, o.area, o.fee, o.feeCash, JSON.stringify({ items: o.items, customer: o.customer, subtotal: o.subtotal, deliveryOnline: o.deliveryOnline, src, coupon: o.coupon || cp.code || "", discount: o.autoPct > 0 ? (o.discount || 0) : (cp.discount || 0), autoDiscount: o.autoPct || 0 }))
    .run();

  sheetNotify(env, ctx, sheetRow(o, number, o.amount, createdAt, "card"));

  const site = String(env.SITE_URL || DEFAULT_SITE).replace(/\/+$/, "");
  const redirectUrl = site + "/?pay=" + encodeURIComponent(ref);

  let pay;
  try {
    pay = await payLink(env, {
      amount: o.amount,
      ref,
      name: o.customer.name,
      email: o.customer.email || "noreply@rawash-foul.github.io",
      mobile: o.customer.phone,
      redirectUrl,
    });
  } catch (e) {
    await env.DB.prepare("UPDATE orders SET status='create_failed' WHERE ref=?").bind(ref).run();
    console.error("easykash pay failed:", e && e.message);
    return json({ error: "gateway_error", message: "بوابة الدفع مش راضية تعمل لينك دلوقتي", detail: String((e && e.message) || e).slice(0, 200) }, 502, cors);
  }

  return json(
    {
      ref,
      number,
      token,
      statusUrl: statusUrl(env, number, token),
      redirectUrl: pay.redirectUrl,
      amount: o.amount,
      currency: "EGP",
      breakdown: { subtotal: o.subtotal, deliveryFee: o.fee, deliveryOnline: o.feeOnline, deliveryDueCash: o.feeCash },
    },
    200,
    cors
  );
}

async function payLink(env, p) {
  const body = {
    amount: money(p.amount),
    currency: "EGP",
    cashExpiry: 3,
    name: p.name,
    email: p.email,
    mobile: p.mobile,
    redirectUrl: p.redirectUrl,
    customerReference: String(p.ref),
  };
  const opts = String(env.PAYMENT_OPTIONS || "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => isFinite(n) && n > 0);
  if (opts.length) body.paymentOptions = opts; // empty = every method enabled on the account

  const res = await fetch(env.EASYKASH_PAY_URL || PAY_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", authorization: env.EASYKASH_API_KEY },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (e) {}
  const redirect = data && (data.redirectUrl || data.redirectURL || data.redirect_url);
  if (!res.ok || !redirect) throw new Error("HTTP " + res.status + " " + text.slice(0, 200));
  return { redirectUrl: String(redirect) };
}

/* ------------------------------------------------------------------ callback */

async function callback(request, env, url) {
  if (!env.EASYKASH_HMAC_SECRET) {
    console.error("callback rejected: EASYKASH_HMAC_SECRET not set");
    return new Response("not configured", { status: 500 });
  }

  let payload = null;
  if (request.method === "GET") {
    const params = new URLSearchParams((url || new URL(request.url)).search);
    // A bare GET with nothing on it is a reachability check, not a payment.
    if (![...params.keys()].length) return new Response("ok", { status: 200 });
    payload = {};
    for (const [k, v] of params.entries()) payload[k] = v;
  } else {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return new Response("too large", { status: 413 });
    try {
      payload = JSON.parse(raw);
    } catch (e) {
      const form = new URLSearchParams(raw);
      if ([...form.keys()].length) {
        payload = {};
        for (const [k, v] of form.entries()) payload[k] = v;
      }
    }
  }
  if (!payload || typeof payload !== "object") return new Response("bad payload", { status: 400 });

  const sig = pick(payload, "signatureHash").toLowerCase();
  const fields = ["ProductCode", "Amount", "ProductType", "PaymentMethod", "status", "easykashRef", "customerReference"].map((f) => pick(payload, f));
  const expected = await hmacHex(env.EASYKASH_HMAC_SECRET, fields.join(""));
  if (!safeEqual(expected, sig)) {
    console.error("callback rejected: bad signature for ref", fields[6]);
    return new Response("bad signature", { status: 403 });
  }

  const statusValue = fields[4].toUpperCase();
  const ref = fields[6];
  const easykashRef = fields[5];
  if (!ref) return new Response("no reference", { status: 200 });

  /* Card payment is off, but links we issued earlier can still be paid. Never
     take the callback's word for it while the switch is off: ask EasyKash
     directly, and only then record a payment. A forged callback dies here. */
  if (String(env.CARD_PAYMENTS || "off") !== "on") {
    const prov = await inquiry(env, ref);
    if (!prov.ok || String(prov.status || "").toUpperCase() !== "PAID") {
      console.error("callback while card is off, provider does not confirm:", ref, prov && prov.status);
      return new Response(JSON.stringify({ ok: true, ignored: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
  }

  const order = await getOrder(env, ref);
  if (!order) {
    // Either a reference that is not ours, or a database write that has not
    // landed yet. Answer 200 so EasyKash stops retrying; the site's own status
    // poll confirms the payment independently.
    console.error("callback for unknown ref", ref, statusValue);
    return new Response("unknown reference", { status: 200 });
  }

  if (statusValue !== "PAID") {
    await setStatus(env, ref, statusValue.toLowerCase());
    return new Response("ok", { status: 200 });
  }

  const fresh = await markPaid(env, order, {
    paidAmount: money(fields[1]),
    method: fields[3],
    easykashRef,
    confirmedBy: "callback",
  });
  if (fresh) await notifyRestaurant(env, Object.assign({}, order, { status: "paid" }), { method: fields[3], paidAmount: fields[1], easykashRef });
  return new Response("ok", { status: 200 });
}

async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !a.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

/* -------------------------------------------------------------------- status */

async function status(url, env, cors) {
  const ref = String(url.searchParams.get("ref") || "").trim();
  if (!/^[0-9]{8,20}$/.test(ref)) return json({ error: "bad_ref" }, 400, cors);
  if (!env.DB) return json({ error: "not_configured", missing: ["DB (D1 binding)"] }, 503, cors);

  const order = await getOrder(env, ref);
  if (!order) return json({ error: "unknown_ref" }, 404, cors);
  if (order.status === "paid") return json({ status: "paid", order: publicOrder(order) }, 200, cors);

  // Throttle the gateway inquiry: at most one per 4 seconds per order.
  const last = order.last_check_at ? Date.parse(order.last_check_at) : 0;
  if (last && Date.now() - last < 4000) return json({ status: mapStatus(order.status), order: publicOrder(order) }, 200, cors);

  if (!env.EASYKASH_API_KEY) return json({ status: mapStatus(order.status), order: publicOrder(order) }, 200, cors);

  const inq = await inquiry(env, ref);
  const now = new Date().toISOString();
  if (!inq.ok) {
    await env.DB.prepare("UPDATE orders SET last_check_at=?, status=? WHERE ref=? AND status<>'paid'").bind(now, order.status, ref).run();
    return json({ status: mapStatus(order.status), order: publicOrder(order), gateway: "unreachable" }, 200, cors);
  }
  if (inq.status === "PAID") {
    const fresh = await markPaid(env, order, { paidAmount: inq.amount, method: inq.method, easykashRef: inq.easykashRef, confirmedBy: "inquiry" });
    const after = Object.assign({}, order, { status: "paid" });
    if (fresh) await notifyRestaurant(env, after, { method: inq.method, paidAmount: inq.amount, easykashRef: inq.easykashRef });
    return json({ status: "paid", order: publicOrder(after) }, 200, cors);
  }

  const mapped = mapStatus(inq.status);
  await env.DB.prepare("UPDATE orders SET last_check_at=?, status=? WHERE ref=? AND status<>'paid'").bind(now, mapped, ref).run();
  return json({ status: mapped, order: publicOrder(Object.assign({}, order, { status: mapped })) }, 200, cors);
}

function mapStatus(s) {
  switch (String(s || "").toUpperCase()) {
    case "PAID":
    case "DELIVERED":
      return "paid";
    case "FAILED":
    case "EXPIRED":
    case "CANCELED":
    case "CANCELLED":
      return "failed";
    case "REFUNDED":
      return "refunded";
    default:
      return "pending";
  }
}

async function inquiry(env, ref) {
  try {
    const res = await fetch(env.EASYKASH_INQUIRE_URL || INQUIRE_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: env.EASYKASH_API_KEY },
      body: JSON.stringify({ customerReference: String(ref) }),
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {}
    if (!res.ok || !data) return { ok: false, http: res.status };
    return {
      ok: true,
      status: pick(data, "status").toUpperCase(),
      amount: pick(data, "Amount"),
      easykashRef: pick(data, "easykashRef"),
      method: pick(data, "PaymentMethod"),
    };
  } catch (e) {
    console.error("inquiry failed:", e && e.message);
    return { ok: false };
  }
}

/* ------------------------------------------------------------------- storage */

async function getOrder(env, ref) {
  const row = await env.DB.prepare("SELECT * FROM orders WHERE ref = ?").bind(ref).first();
  if (!row) return null;
  let payload = {};
  try {
    payload = JSON.parse(row.payload || "{}");
  } catch (e) {}
  return Object.assign({}, row, { payload });
}

async function setStatus(env, ref, status) {
  await env.DB.prepare("UPDATE orders SET status=? WHERE ref=? AND status<>'paid'").bind(status, ref).run();
}

/** Returns true only on the first transition to paid; that is what triggers the one notification. */
async function markPaid(env, order, info) {
  const res = await env.DB.prepare(
    "UPDATE orders SET status='paid', paid_at=?, paid_amount=?, payment_method=?, easykash_ref=?, confirmed_by=? WHERE ref=? AND status<>'paid'"
  )
    .bind(new Date().toISOString(), Number(info.paidAmount) || order.amount, info.method || "", info.easykashRef || "", info.confirmedBy || "", order.ref)
    .run();
  return !!(res && res.meta && res.meta.changes > 0);
}

function publicOrder(order) {
  const p = order.payload || {};
  return {
    ref: order.ref,
    status: order.status,
    createdAt: order.created_at,
    branch: order.branch,
    mode: order.mode,
    area: order.area,
    amount: order.amount,
    deliveryFee: order.delivery_fee,
    deliveryDueCash: order.delivery_due_cash,
    items: (p.items || []).map((i) => ({ name: i.name, qty: i.qty, total: i.total })),
    subtotal: p.subtotal,
  };
}

/* ------------------------------------------------------- orders Google Sheet */
/* One POST per new order to the restaurant's own Apps Script webhook, which
   appends a row to the "Rawash Orders" sheet. Additive: the order is already
   saved before this runs, it never blocks the customer, and it is never retried
   (the script always answers 200 and says ok:false inside on failure). */
function sheetRow(o, number, total, now, pay) {
  const c = o.customer || {};
  const items = (o.items || []).map((i) => i.qty + " × " + i.name).join("، ");
  const where = o.mode === "delivery" ? [o.area || "", c.address || ""].filter(Boolean).join(" — ") : "";
  return {
    id: String(number),
    branch: o.branch || "",
    name: c.name || "",
    phone: c.phone || "",
    address: where,
    items,
    total: String(total),
    pay: pay || "cash",
    notes: c.notes || "",
    ts: now,
  };
}

function sheetNotify(env, ctx, row) {
  const url = env.ORDER_SHEET_URL;
  if (!url || !row) return;
  const job = fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(row),
  })
    .then((r) => r.text())
    .then((t) => {
      let j = null;
      try { j = JSON.parse(t); } catch (e) {}
      if (j && j.ok === false) console.error("sheet row rejected:", j.error);
    })
    .catch((e) => console.error("sheet post failed:", e && e.message));
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
}

/* --------------------------------------------------------------- restaurant */

async function notifyRestaurant(env, order, info) {
  const p = order.payload || {};
  const c = p.customer || {};
  const lines = (p.items || []).map((i) => i.qty + " × " + i.name + " = " + i.total + " ج").join("\n");
  const isNew = info && info.kind === "new";
  const head = isNew
    ? "طلب جديد" + (order.pay_method === "instapay" ? " (إنستاباي أو محفظة — بيتأكد التحويل)" : " (كاش عند الاستلام)") + " — فول محمود رواش"
    : "طلب مدفوع أونلاين — فول محمود رواش";
  const text =
    head + "\n" +
    "رقم الطلب: " + order.number + (order.ref ? " (" + order.ref + ")" : "") + "\n" +
    "الفرع: " + order.branch + "\n" +
    (order.mode === "delivery" ? "توصيل — " + order.area + "\n" : "استلام من الفرع\n") +
    lines + "\n\n" +
    "إجمالي الأكل: " + p.subtotal + " ج\n" +
    (Number(p.discount) > 0 ? ((Number(p.autoDiscount) > 0 ? "خصم " + p.autoDiscount + "٪" : "خصم") + ": -" + p.discount + " ج\n") : "") +
    (order.mode === "delivery" ? "رسوم التوصيل: " + order.delivery_fee + " ج" + (Number(order.delivery_due_cash) > 0 ? " (كاش عند التسليم)" : " (مدفوعة)") + "\n" : "") +
    (isNew
      ? "الإجمالي المطلوب: " + order.amount + " ج" + (order.pay_method === "instapay" ? " (إنستاباي أو محفظة)" : " (كاش عند التسليم)") + "\n"
      : "مدفوع أونلاين: " + (info.paidAmount || order.amount) + " ج" + (info.method ? " (" + info.method + ")" : "") + "\n") +
    "الاسم: " + c.name + "\n" +
    "الموبايل: " + c.phone + "\n" +
    (c.address ? "العنوان: " + c.address + "\n" : "") +
    (c.geo ? "الموقع: https://maps.google.com/?q=" + c.geo.lat + "," + c.geo.lon + "\n" : "") +
    (c.notes ? "ملاحظات: " + c.notes + "\n" : "") +
    (info.easykashRef ? "مرجع EasyKash: " + info.easykashRef + "\n" : "") +
    (info.statusUrl ? "متابعة الحالة: " + info.statusUrl : "");

  let error = "";
  const jobs = [];

  if (env.ORDER_WEBHOOK) {
    jobs.push(
      fetch(env.ORDER_WEBHOOK, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: isNew ? "order_new" : "order_paid",
          number: order.number,
          stage: order.stage || "received",
          pay_method: order.pay_method || "",
          status_url: (info && info.statusUrl) || "",
          ref: order.ref,
          branch: order.branch,
          mode: order.mode,
          area: order.area,
          subtotal: p.subtotal,
          delivery_fee: order.delivery_fee,
          delivery_due_cash: order.delivery_due_cash,
          amount_paid: Number(info.paidAmount) || order.amount,
          payment_method: info.method || "",
          easykash_ref: info.easykashRef || "",
          items: p.items || [],
          customer: { name: c.name, phone: c.phone, email: c.email, address: c.address, notes: c.notes, geo: c.geo || null },
          text,
        }),
      }).then((r) => {
        if (!r.ok) error += "webhook HTTP " + r.status + "; ";
      })
    );
  }

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    jobs.push(
      fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
      }).then(async (r) => {
        if (!r.ok) error += "telegram HTTP " + r.status + " " + (await r.text()).slice(0, 120) + "; ";
      })
    );
  }

  if (!jobs.length) error = "no notification channel configured";

  await Promise.all(
    jobs.map((j) =>
      j.catch((e) => {
        error += String((e && e.message) || e).slice(0, 120) + "; ";
      })
    )
  );

  await env.DB.prepare("UPDATE orders SET notified_at=?, notify_error=? WHERE ref=?").bind(new Date().toISOString(), error || null, order.ref).run();
  if (error) console.error("notify problem for", order.ref, error);
}

/* ------------------------------------------------------- orders and stages */

const STAGES = ["received", "preparing", "ready", "done", "cancelled"];

/** The restaurant day, in Cairo time: numbers restart every day. */
function cairoDay(d) {
  const when = d || new Date();
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(when);
  } catch (e) {
    return when.toISOString().slice(0, 10);
  }
}

/** Secret for the customer status link. Not guessable, no confusing characters. */
function newToken() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/** Short number the customer hears on the phone: 1, 2, 3... reset each Cairo day. */
async function nextNumber(env, day) {
  const row = await env.DB.prepare(
    "INSERT INTO counters (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n"
  )
    .bind(day)
    .first();
  const n = row ? (row.n !== undefined ? row.n : row["n"]) : 1;
  return String(Number(n) || 1);
}

function statusUrl(env, number, token) {
  const site = String(env.SITE_URL || DEFAULT_SITE).replace(/\/+$/, "");
  return site + "/status.html?n=" + encodeURIComponent(number) + "&t=" + encodeURIComponent(token);
}

function payLabel(method) {
  if (method === "instapay") return "إنستاباي أو محفظة";
  if (method === "online") return "أونلاين";
  return "كاش عند الاستلام";
}

/** POST /api/order — a cash or InstaPay order. No gateway, no payment wait. */
async function createOrder(request, env, cors, ctx) {
  if (!env.DB) return json({ error: "not_configured", missing: ["DB (D1 binding)"] }, 503, cors);

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!allowRequest(ip)) return json({ error: "rate_limited", message: "حاول تاني بعد شوية" }, 429, cors);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "body_too_large" }, 413, cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: "bad_json" }, 400, cors);
  }

  const built = buildOrder(body, env, { email: false, online: false });
  if (built.error) return json({ error: built.error, message: built.message }, 400, cors);
  const o = built.order;
  /* Fail open: if the availability table cannot be read, the order still goes through. */
  let offNow = [];
  try {
    offNow = await offKeys(env, o.branch);
  } catch (e) {
    console.error("availability check skipped:", e && e.message);
  }
  const blocked = offNow.filter((k) => (o.items || []).some((i) => String(i.k || "").split("|").slice(0, 2).join("|") === k));
  if (blocked.length) {
    return json({ error: "item_off", message: "صنف خلص في الفرع ده: " + blocked.map((k) => k.split("|")[1]).join("، ") }, 409, cors);
  }

  const cp = o.autoPct > 0 ? { discount: 0 } : await couponApply(env, body.coupon, o.branch, o.subtotal);
  if (cp.error) return json({ error: cp.error, message: cp.message }, 400, cors);
  const payMethod = String(body.pay || "").toLowerCase() === "instapay" ? "instapay" : "cash";
  const src = String(body.src || "").trim().slice(0, 24);
  const day = cairoDay();
  const ref = newRef();
  const token = newToken();
  const now = new Date().toISOString();
  const cashDiscount = o.autoPct > 0 ? (o.discount || 0) : (cp.discount || 0);
  const total = money(o.subtotal + o.fee - cashDiscount);

  let number;
  try {
    number = await nextNumber(env, day);
    await env.DB.prepare(
      "INSERT INTO orders (ref, number, token, day, created_at, updated_at, status, stage, stage_at, pay_method, amount, currency, branch, mode, area, delivery_fee, delivery_due_cash, payload) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )
      .bind(ref, number, token, day, now, now, "unpaid", "received", now, payMethod, total, "EGP", o.branch, o.mode, o.area, o.fee, 0, JSON.stringify({ items: o.items, customer: o.customer, subtotal: o.subtotal, deliveryOnline: o.deliveryOnline, src, coupon: o.coupon || cp.code || "", discount: cashDiscount, autoDiscount: o.autoPct || 0 }))
      .run();
  } catch (e) {
    console.error("order insert failed:", e && e.message);
    return json({ error: "server_error", message: "مقدرناش نسجل الطلب دلوقتي — ابعت على واتساب" }, 500, cors);
  }

  sheetNotify(env, ctx, sheetRow(o, number, total, now, payMethod === "instapay" ? "instapay" : "cash"));

  const link = statusUrl(env, number, token);
  const order = {
    ref,
    number,
    token,
    day,
    created_at: now,
    status: "unpaid",
    stage: "received",
    pay_method: payMethod,
    branch: o.branch,
    mode: o.mode,
    area: o.area,
    amount: total,
    delivery_fee: o.fee,
    delivery_due_cash: 0,
    payload: { items: o.items, customer: o.customer, subtotal: o.subtotal, src },
  };
  try {
    await notifyRestaurant(env, order, { kind: "new", statusUrl: link });
  } catch (e) {
    console.error("notify failed:", e && e.message);
  }

  return json(
    {
      number,
      token,
      ref,
      statusUrl: link,
      total,
      payMethod,
      payLabel: payLabel(payMethod),
      stage: "received",
      branch: o.branch,
      mode: o.mode,
      area: o.area,
      subtotal: o.subtotal,
      discount: cashDiscount,
      autoDiscount: o.autoPct || 0,
      deliveryFee: o.fee,
      breakdown: { subtotal: o.subtotal, discount: cashDiscount, autoDiscount: o.autoPct || 0, deliveryFee: o.fee, total },
    },
    200,
    cors
  );
}

/** GET /api/order?t=<token> — what the customer sees on the status page. */
async function orderStatus(url, env, cors) {
  if (!env.DB) return json({ error: "not_configured", missing: ["DB (D1 binding)"] }, 503, cors);
  const token = String(url.searchParams.get("t") || "").trim();
  if (!/^[a-z0-9]{6,40}$/.test(token)) return json({ error: "bad_token" }, 400, cors);

  const row = await env.DB.prepare("SELECT * FROM orders WHERE token = ?").bind(token).first();
  if (!row) return json({ error: "unknown_order" }, 404, cors);

  let p = {};
  try {
    p = JSON.parse(row.payload || "{}");
  } catch (e) {}
  const c = p.customer || {};
  return json(
    {
      number: row.number,
      stage: row.stage || "received",
      stageAt: row.stage_at || row.created_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at || row.created_at,
      mode: row.mode,
      branch: row.branch,
      area: row.area,
      payMethod: row.pay_method || "cash",
      payLabel: payLabel(row.pay_method),
      paid: row.status === "paid",
      payment: row.status,
      items: (p.items || []).map((i) => ({ name: i.name, qty: i.qty, total: i.total })),
      subtotal: p.subtotal,
      discount: p.discount || 0,
      autoDiscount: p.autoDiscount || 0,
      deliveryFee: row.delivery_fee,
      total: row.amount,
      name: c.name || "",
      notes: c.notes || "",
    },
    200,
    cors
  );
}

/* ------------------------------------------------------------ staff access */

const BRANCHES = ["السويس (التحرير)", "الملاحة الجديدة", "السلام"];
const SESSION_DAYS = 30;
const PBKDF2_ITER = 60000;

function toHex(buf) {
  const b = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < b.length; i++) out += b[i].toString(16).padStart(2, "0");
  return out;
}

function randomHex(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return toHex(b);
}

async function sha256Hex(s) {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))));
}

async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(String(salt)), iterations: PBKDF2_ITER, hash: "SHA-256" },
    key,
    256
  );
  return toHex(bits);
}

function newPin() {
  for (let tries = 0; tries < 30; tries++) {
    const b = new Uint8Array(6);
    crypto.getRandomValues(b);
    let s = "";
    for (let i = 0; i < 6; i++) s += String(b[i] % 10);
    if (/^([0-9])\1{5}$/.test(s)) continue;
    if ("0123456789".indexOf(s) >= 0 || "9876543210".indexOf(s) >= 0) continue;
    return s;
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** A code nobody else on the team already has. */
async function pinInUse(env, pin) {
  const rows = await env.DB.prepare("SELECT salt, hash FROM staff").all();
  for (const r of (rows && rows.results) || []) {
    const h = await pinHash(pin, r.salt);
    if (safeEqual(h, r.hash)) return true;
  }
  if (env.KITCHEN_PIN && safeEqual(String(pin), String(env.KITCHEN_PIN))) return true;
  return false;
}

async function freshPin(env) {
  for (let i = 0; i < 40; i++) {
    const p = newPin();
    if (!(await pinInUse(env, p))) return p;
  }
  return newPin();
}

function staffPublic(row) {
  return {
    id: row.id,
    name: row.name,
    branch: row.branch || "",
    role: row.role || "cashier",
    active: Number(row.active) !== 0,
    createdAt: row.created_at || "",
    lastSeenAt: row.last_seen_at || "",
  };
}

/** Who is calling? Every kitchen and staff request goes through here. */
async function staffFromRequest(request, env) {
  if (!env.DB) return null;
  const url = new URL(request.url);
  const raw = String(request.headers.get("x-staff-token") || url.searchParams.get("t") || "").trim();
  if (!raw) return null;
  const th = await sha256Hex(raw);
  let row = null;
  try {
    row = await env.DB.prepare(
      "SELECT s.id, s.name, s.branch, s.role, s.active, x.expires_at, x.last_seen_at FROM staff_sessions x " +
        "JOIN staff s ON s.id = x.staff_id WHERE x.token_hash = ?"
    )
      .bind(th)
      .first();
  } catch (e) {
    return null;
  }
  if (!row) return null;
  if (Date.parse(row.expires_at) < Date.now()) return null;
  if (Number(row.active) === 0) return null;
  const last = Date.parse(row.last_seen_at || 0) || 0;
  if (Date.now() - last > 5 * 60 * 1000) {
    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE staff_sessions SET last_seen_at = ? WHERE token_hash = ?").bind(now, th).run().catch(function () {});
    await env.DB.prepare("UPDATE staff SET last_seen_at = ? WHERE id = ?").bind(now, row.id).run().catch(function () {});
  }
  return { id: row.id, name: row.name, branch: row.branch || "", role: row.role || "cashier", tokenHash: th };
}

function ownerOnly(me, cors) {
  if (!me) return json({ error: "unauthorized", message: "ادخل بكودك الأول" }, 401, cors);
  if (me.role !== "owner") return json({ error: "forbidden", message: "الصفحة دي لصاحب المطعم بس" }, 403, cors);
  return null;
}

/** GET /api/staff/state — is there an owner yet? (the first-run question) */
async function staffState(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  let ownerExists = false;
  try {
    const row = await env.DB.prepare("SELECT id FROM staff WHERE role = 'owner' LIMIT 1").first();
    ownerExists = !!row;
  } catch (e) {
    return json({ error: "not_configured", message: "جدول الموظفين لسه مش موجود" }, 503, cors);
  }
  return json({ ok: true, ownerExists: ownerExists, branches: BRANCHES }, 200, cors);
}

/** POST /api/staff/claim-owner {legacy, pin} — the owner turns the old board code
 *  into his own, once. Nothing is created until he does. */
async function staffClaimOwner(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const ip = clientIp(request);
  if (!allowRequest("staff|" + ip)) return json({ error: "rate_limited" }, 429, cors);
  const lockedFor = await guardLockedFor(env, ip);
  if (lockedFor) return lockedResponse(lockedFor, cors);

  const body = await readJson(request);
  if (!body) return json({ error: "bad_json" }, 400, cors);
  const legacy = String(body.legacy || "").replace(/[^0-9]/g, "");
  const pin = String(body.pin || "").replace(/[^0-9]/g, "");
  if (!/^[0-9]{6}$/.test(pin)) return json({ error: "bad_pin", message: "الكود الجديد لازم ٦ أرقام" }, 400, cors);

  const existing = await env.DB.prepare("SELECT id FROM staff WHERE role = 'owner' LIMIT 1").first();
  if (existing) return json({ error: "already_claimed", message: "في كود لصاحب المطعم بالفعل. ادخل بيه." }, 409, cors);
  if (!env.KITCHEN_PIN) return json({ error: "no_legacy", message: "مفيش كود قديم متسجل" }, 400, cors);
  if (!safeEqual(legacy, String(env.KITCHEN_PIN))) {
    const s = await guardFail(env, ip);
    if (s) return lockedResponse(s, cors);
    return json({ error: "bad_legacy", message: "الكود القديم غلط" }, 401, cors);
  }
  await guardClear(env, ip);
  if (await pinInUse(env, pin)) return json({ error: "pin_taken", message: "الكود ده مستعمل، اختار غيره" }, 400, cors);

  const salt = randomHex(16);
  const now = new Date().toISOString();
  const id = "st_" + randomHex(8);
  await env.DB.prepare(
    "INSERT INTO staff (id, name, branch, role, salt, hash, active, created_at, updated_at) VALUES (?, 'صاحب المطعم', '', 'owner', ?, ?, 1, ?, ?)"
  )
    .bind(id, salt, await pinHash(pin, salt), now, now)
    .run();

  // Nothing issued before his setup survives it: no session can be legitimate
  // before an owner exists, so every one of them goes. This must run BEFORE the
  // owner's own session is created, or it deletes the token we are about to
  // hand back and the first-run screen leaves him signed out.
  await env.DB.prepare("DELETE FROM staff_sessions").run().catch(function () {});
  const token = randomHex(24);
  await env.DB.prepare(
    "INSERT INTO staff_sessions (token_hash, staff_id, created_at, last_seen_at, expires_at, ip) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(await sha256Hex(token), id, now, now, new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(), ip)
    .run();
  return json({ ok: true, token: token, staff: { id: id, name: "صاحب المطعم", branch: "", role: "owner" }, branches: BRANCHES }, 200, cors);
}

/** POST /api/staff/login {pin} — the one place a PIN is accepted. */
async function staffLogin(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured", missing: ["DB (D1 binding)"] }, 503, cors);
  const ip = clientIp(request);
  if (!allowRequest("staff|" + ip)) return json({ error: "rate_limited", message: "محاولات كتير، استنى شوية" }, 429, cors);
  const lockedFor = await guardLockedFor(env, ip);
  if (lockedFor) return lockedResponse(lockedFor, cors);

  const raw = await request.text();
  if (raw.length > 2000) return json({ error: "body_too_large" }, 413, cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: "bad_json" }, 400, cors);
  }
  const pin = String(body.pin || "").replace(/[^0-9]/g, "");
  if (!/^[0-9]{6}$/.test(pin)) {
    const s = await guardFail(env, ip);
    if (s) return lockedResponse(s, cors);
    return json({ error: "bad_pin", message: "الكود لازم ٦ أرقام" }, 401, cors);
  }

  const rows = await env.DB.prepare("SELECT id, name, branch, role, salt, hash FROM staff WHERE active = 1").all();
  let found = null;
  for (const r of (rows && rows.results) || []) {
    const h = await pinHash(pin, r.salt);
    if (safeEqual(h, r.hash)) {
      found = r;
      break;
    }
  }
  // The old shared board code is not a login any more. It is spent once, on
  // the first-run screen (/api/staff/claim-owner), and nowhere else.
  if (!found) {
    const s = await guardFail(env, ip);
    if (s) return lockedResponse(s, cors);
    return json({ error: "bad_pin", message: "الكود غلط" }, 401, cors);
  }
  await guardClear(env, ip);

  const token = randomHex(24);
  const now = new Date().toISOString();
  const exp = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.DB.prepare(
    "INSERT INTO staff_sessions (token_hash, staff_id, created_at, last_seen_at, expires_at, ip) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(await sha256Hex(token), found.id, now, now, exp, ip)
    .run();
  await env.DB.prepare("UPDATE staff SET last_seen_at = ? WHERE id = ?").bind(now, found.id).run().catch(function () {});

  const role = found.role || "cashier";
  return json(
    {
      ok: true,
      token: token,
      staff: { id: found.id, name: found.name, branch: found.branch || "", role: role },
      branches: role === "owner" ? BRANCHES : [found.branch],
    },
    200,
    cors
  );
}

async function staffLogout(request, env, cors) {
  const me = await staffFromRequest(request, env);
  if (me) await env.DB.prepare("DELETE FROM staff_sessions WHERE token_hash = ?").bind(me.tokenHash).run().catch(function () {});
  return json({ ok: true }, 200, cors);
}

/** GET /api/staff/list — the owner's team list. */
async function staffList(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const me = await staffFromRequest(request, env);
  const bad = ownerOnly(me, cors);
  if (bad) return bad;
  const res = await env.DB.prepare(
    "SELECT id, name, branch, role, active, created_at, last_seen_at FROM staff ORDER BY role DESC, branch ASC, name ASC"
  ).all();
  const rows = (res && res.results) || [];
  return json({ staff: rows.map(staffPublic), branches: BRANCHES }, 200, cors);
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 4000) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/** POST /api/staff/add {name, branch} — new cashier, PIN returned once. */
async function staffAdd(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const me = await staffFromRequest(request, env);
  const bad = ownerOnly(me, cors);
  if (bad) return bad;
  const body = await readJson(request);
  if (!body) return json({ error: "bad_json" }, 400, cors);

  const name = String(body.name || "").trim().slice(0, 40);
  const branch = String(body.branch || "").trim();
  if (name.length < 2) return json({ error: "bad_name", message: "اكتب اسم الكاشير" }, 400, cors);
  if (BRANCHES.indexOf(branch) < 0) return json({ error: "bad_branch", message: "اختار الفرع" }, 400, cors);

  const pin = await freshPin(env);
  const salt = randomHex(16);
  const now = new Date().toISOString();
  const id = "st_" + randomHex(8);
  await env.DB.prepare(
    "INSERT INTO staff (id, name, branch, role, salt, hash, active, created_at, updated_at) VALUES (?, ?, ?, 'cashier', ?, ?, 1, ?, ?)"
  )
    .bind(id, name, branch, salt, await pinHash(pin, salt), now, now)
    .run();
  return json({ ok: true, staff: { id: id, name: name, branch: branch, role: "cashier", active: true, createdAt: now, lastSeenAt: "" }, pin: pin }, 200, cors);
}

/** POST /api/staff/update {id, name, branch, active} — rename, move branch, switch off. */
async function staffUpdate(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const me = await staffFromRequest(request, env);
  const bad = ownerOnly(me, cors);
  if (bad) return bad;
  const body = await readJson(request);
  if (!body) return json({ error: "bad_json" }, 400, cors);

  const id = String(body.id || "").trim();
  if (!/^st_[a-f0-9]{16}$/.test(id)) return json({ error: "bad_id" }, 400, cors);
  const row = await env.DB.prepare("SELECT id, name, branch, role, active FROM staff WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "unknown_staff" }, 404, cors);
  if ((row.role || "cashier") === "owner") return json({ error: "not_allowed", message: "كود صاحب المطعم مش بيتغير من هنا" }, 400, cors);

  const name = body.name === undefined ? row.name : String(body.name).trim().slice(0, 40);
  const branch = body.branch === undefined ? row.branch : String(body.branch).trim();
  const active = body.active === undefined ? Number(row.active) : body.active ? 1 : 0;
  if (String(name).length < 2) return json({ error: "bad_name", message: "اكتب اسم الكاشير" }, 400, cors);
  if (BRANCHES.indexOf(branch) < 0) return json({ error: "bad_branch", message: "اختار الفرع" }, 400, cors);

  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE staff SET name = ?, branch = ?, active = ?, updated_at = ? WHERE id = ?")
    .bind(name, branch, active, now, id)
    .run();
  if (!active) await env.DB.prepare("DELETE FROM staff_sessions WHERE staff_id = ?").bind(id).run().catch(function () {});
  return json({ ok: true, staff: { id: id, name: name, branch: branch, role: "cashier", active: !!active } }, 200, cors);
}

/** POST /api/staff/pin {id} — new code for one cashier, returned once, old sessions dropped. */
async function staffNewPin(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const me = await staffFromRequest(request, env);
  const bad = ownerOnly(me, cors);
  if (bad) return bad;
  const body = await readJson(request);
  if (!body) return json({ error: "bad_json" }, 400, cors);
  const id = String(body.id || "").trim();
  if (!/^st_[a-f0-9]{16}$/.test(id)) return json({ error: "bad_id" }, 400, cors);
  const row = await env.DB.prepare("SELECT id, name, branch, role FROM staff WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "unknown_staff" }, 404, cors);
  if ((row.role || "cashier") === "owner") return json({ error: "not_allowed" }, 400, cors);

  const pin = await freshPin(env);
  const salt = randomHex(16);
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE staff SET salt = ?, hash = ?, updated_at = ? WHERE id = ?").bind(salt, await pinHash(pin, salt), now, id).run();
  await env.DB.prepare("DELETE FROM staff_sessions WHERE staff_id = ?").bind(id).run().catch(function () {});
  return json({ ok: true, pin: pin, id: id }, 200, cors);
}

/** POST /api/staff/remove {id} — gone, and every device signed out. */
async function staffRemove(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const me = await staffFromRequest(request, env);
  const bad = ownerOnly(me, cors);
  if (bad) return bad;
  const body = await readJson(request);
  if (!body) return json({ error: "bad_json" }, 400, cors);
  const id = String(body.id || "").trim();
  if (!/^st_[a-f0-9]{16}$/.test(id)) return json({ error: "bad_id" }, 400, cors);
  const row = await env.DB.prepare("SELECT id, role FROM staff WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "unknown_staff" }, 404, cors);
  if ((row.role || "cashier") === "owner") return json({ error: "not_allowed" }, 400, cors);
  await env.DB.prepare("DELETE FROM staff_sessions WHERE staff_id = ?").bind(id).run().catch(function () {});
  await env.DB.prepare("DELETE FROM staff WHERE id = ?").bind(id).run();
  return json({ ok: true, id: id }, 200, cors);
}

/** POST /api/staff/my-pin {current, next} — anyone changes their own code. */
async function staffMyPin(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const me = await staffFromRequest(request, env);
  if (!me) return json({ error: "unauthorized", message: "ادخل بكودك الأول" }, 401, cors);
  if (me.id === "owner-legacy") return json({ error: "not_allowed", message: "الكود القديم مش بيتغير من هنا" }, 400, cors);
  const body = await readJson(request);
  if (!body) return json({ error: "bad_json" }, 400, cors);
  const current = String(body.current || "").replace(/[^0-9]/g, "");
  const next = String(body.next || "").replace(/[^0-9]/g, "");
  if (!/^[0-9]{6}$/.test(next)) return json({ error: "bad_pin", message: "الكود الجديد لازم ٦ أرقام" }, 400, cors);

  const row = await env.DB.prepare("SELECT id, salt, hash FROM staff WHERE id = ?").bind(me.id).first();
  if (!row) return json({ error: "unknown_staff" }, 404, cors);
  if (!safeEqual(await pinHash(current, row.salt), row.hash)) return json({ error: "bad_current", message: "الكود الحالي غلط" }, 401, cors);
  if (await pinInUse(env, next)) return json({ error: "pin_taken", message: "الكود ده مستعمل، جرّب واحد تاني" }, 400, cors);

  const salt = randomHex(16);
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE staff SET salt = ?, hash = ?, updated_at = ? WHERE id = ?").bind(salt, await pinHash(next, salt), now, me.id).run();
  await env.DB.prepare("DELETE FROM staff_sessions WHERE staff_id = ? AND token_hash <> ?").bind(me.id, me.tokenHash).run().catch(function () {});
  return json({ ok: true }, 200, cors);
}

/* -------------------------------------------------------------- kitchen view */

function clientIp(request) {
  return request.headers.get("cf-connecting-ip") || "unknown";
}

const GUARD_MAX_FAILS = 5;
const GUARD_WINDOW_MS = 15 * 60 * 1000;
const GUARD_LOCK_MS = 15 * 60 * 1000;

async function guardRow(env, ip) {
  try {
    return await env.DB.prepare("SELECT fails, first_at, locked_until FROM kitchen_guard WHERE key = ?")
      .bind("ip:" + ip)
      .first();
  } catch (e) {
    return null;
  }
}

/** Seconds left on this IP's lockout, 0 when it may try. */
async function guardLockedFor(env, ip) {
  const row = await guardRow(env, ip);
  if (!row || !row.locked_until) return 0;
  const left = Math.ceil((Date.parse(row.locked_until) - Date.now()) / 1000);
  return left > 0 ? left : 0;
}

/** Count one wrong PIN. Returns seconds of lockout if this attempt locked the IP. */
async function guardFail(env, ip) {
  const now = Date.now();
  const row = await guardRow(env, ip);
  let fails = 1;
  let first = new Date(now).toISOString();
  if (row && row.first_at && now - Date.parse(row.first_at) < GUARD_WINDOW_MS) {
    fails = (Number(row.fails) || 0) + 1;
    first = row.first_at;
  }
  const lockUntil = fails >= GUARD_MAX_FAILS ? new Date(now + GUARD_LOCK_MS).toISOString() : null;
  try {
    await env.DB.prepare(
      "INSERT INTO kitchen_guard (key, fails, first_at, locked_until) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET fails = excluded.fails, first_at = excluded.first_at, locked_until = excluded.locked_until"
    )
      .bind("ip:" + ip, lockUntil ? 0 : fails, first, lockUntil)
      .run();
  } catch (e) {
    console.error("guard write failed:", e && e.message);
  }
  return lockUntil ? Math.round(GUARD_LOCK_MS / 1000) : 0;
}

async function guardClear(env, ip) {
  try {
    await env.DB.prepare("DELETE FROM kitchen_guard WHERE key = ?").bind("ip:" + ip).run();
  } catch (e) {}
}

function lockedResponse(seconds, cors) {
  return json(
    { error: "locked", message: "الكود اتقفل مؤقتًا بعد محاولات غلط. استنى شوية أو كلم صاحب المطعم.", retryAfter: seconds },
    429,
    cors
  );
}

function kitchenOrder(row) {
  let p = {};
  try {
    p = JSON.parse(row.payload || "{}");
  } catch (e) {}
  const c = p.customer || {};
  return {
    id: row.ref,
    number: row.number,
    stage: row.stage || "received",
    stageAt: row.stage_at || row.created_at,
    createdAt: row.created_at,
    mode: row.mode,
    area: row.area,
    branch: row.branch,
    src: p.src || "",
    payMethod: row.pay_method || "cash",
    paid: row.status === "paid",
    total: row.amount,
    deliveryFee: row.delivery_fee,
    subtotal: p.subtotal,
    discount: p.discount || 0,
    autoDiscount: p.autoDiscount || 0,
    items: (p.items || []).map((i) => ({ name: i.name, qty: i.qty, total: i.total })),
    customer: { name: c.name || "", phone: c.phone || "", address: c.address || "", notes: c.notes || "", geo: c.geo || null },
  };
}

/** GET /api/kitchen/orders?branch=&day= — one branch, decided by the code, not the page. */
async function kitchenList(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured", missing: ["DB (D1 binding)"] }, 503, cors);
  const url = new URL(request.url);
  const ip = clientIp(request);
  if (!allowRequest("kitchen|" + ip)) return json({ error: "rate_limited" }, 429, cors);

  const me = await staffFromRequest(request, env);
  if (!me) return json({ error: "unauthorized", message: "ادخل بالكود بتاعك" }, 401, cors);

  const day = String(url.searchParams.get("day") || cairoDay()).slice(0, 10);
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) return json({ error: "bad_day" }, 400, cors);

  const asked = String(url.searchParams.get("branch") || "").trim();
  const branch = me.role === "owner" ? asked : me.branch;

  const res = branch
    ? await env.DB.prepare("SELECT * FROM orders WHERE day = ? AND branch = ? ORDER BY created_at DESC LIMIT 200").bind(day, branch).all()
    : await env.DB.prepare("SELECT * FROM orders WHERE day = ? ORDER BY created_at DESC LIMIT 200").bind(day).all();
  const rows = (res && res.results) || [];
  return json(
    {
      day: day,
      branch: branch,
      me: { name: me.name, branch: me.branch, role: me.role },
      branches: me.role === "owner" ? BRANCHES : [me.branch],
      orders: rows.map(kitchenOrder),
    },
    200,
    cors
  );
}

/** POST /api/kitchen/stage {id, stage} — only on an order from your own branch. */
async function kitchenStage(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured", missing: ["DB (D1 binding)"] }, 503, cors);

  const raw = await request.text();
  if (raw.length > 4000) return json({ error: "body_too_large" }, 413, cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: "bad_json" }, 400, cors);
  }
  const ip = clientIp(request);
  if (!allowRequest("kitchen|" + ip)) return json({ error: "rate_limited" }, 429, cors);

  const me = await staffFromRequest(request, env);
  if (!me) return json({ error: "unauthorized", message: "ادخل بالكود بتاعك" }, 401, cors);

  const stage = String(body.stage || "").trim();
  if (STAGES.indexOf(stage) < 0) return json({ error: "bad_stage" }, 400, cors);
  const id = String(body.id || "").trim();
  if (!/^[0-9]{8,20}$/.test(id)) return json({ error: "bad_id" }, 400, cors);

  const order = await env.DB.prepare("SELECT ref, branch FROM orders WHERE ref = ?").bind(id).first();
  if (!order) return json({ error: "unknown_order" }, 404, cors);
  if (me.role !== "owner" && String(order.branch || "") !== String(me.branch || "")) {
    return json({ error: "forbidden_branch", message: "الطلب ده مش على فرعك" }, 403, cors);
  }

  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE orders SET stage=?, stage_at=?, updated_at=? WHERE ref=?").bind(stage, now, now, id).run();
  return json({ ok: true, id: id, stage: stage, stageAt: now }, 200, cors);
}

/* ------------------------------------------------- per-branch availability */
/* One menu for every branch, but each branch can switch an item off when it
 * runs out. Stored in D1 so the site and the kitchen screen agree. */
let MENU_OFF_READY = null;
function menuOffReady(env) {
  if (!MENU_OFF_READY) {
    MENU_OFF_READY = env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS menu_off (branch TEXT NOT NULL, item TEXT NOT NULL, off INTEGER NOT NULL DEFAULT 1, updated_at TEXT, PRIMARY KEY (branch, item))"
    )
      .run()
      .catch((e) => {
        MENU_OFF_READY = null;
        throw e;
      });
  }
  return MENU_OFF_READY;
}

function itemExists(key) {
  const parts = String(key).split("|");
  if (parts.length !== 2) return false;
  const cat = MENU.categories[parts[0]];
  if (!cat || !Object.prototype.hasOwnProperty.call(cat.items, parts[1])) return false;
  const v = cat.items[parts[1]];
  return !(v && typeof v === "object" && !Array.isArray(v) && v.hidden);
}

async function offKeys(env, branch) {
  await menuOffReady(env);
  const res = await env.DB.prepare("SELECT item FROM menu_off WHERE branch = ? AND off = 1").bind(branch).all();
  return ((res && res.results) || []).map((r) => r.item);
}

/** GET /api/menu/availability?branch= — what this branch has switched off. */
async function menuAvailability(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const url = new URL(request.url);
  const branch = String(url.searchParams.get("branch") || "").trim();
  if (!branch) return json({ error: "branch_required" }, 400, cors);
  if (!AREAS[branch]) return json({ error: "unknown_branch" }, 400, cors);
  const off = await offKeys(env, branch);
  return json({ branch, off, count: off.length }, 200, cors);
}

/** POST /api/kitchen/availability {items:[{k, off}]} — staff only, own branch. */
async function kitchenAvailability(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const raw = await request.text();
  if (raw.length > 8000) return json({ error: "body_too_large" }, 413, cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: "bad_json" }, 400, cors);
  }
  const ip = clientIp(request);
  if (!allowRequest("kitchen|" + ip)) return json({ error: "rate_limited" }, 429, cors);
  const me = await staffFromRequest(request, env);
  if (!me) return json({ error: "unauthorized", message: "ادخل بالكود بتاعك" }, 401, cors);

  const asked = String(body.branch || "").trim();
  const branch = me.role === "owner" ? asked || me.branch : me.branch;
  if (!branch) return json({ error: "branch_required" }, 400, cors);
  if (!AREAS[branch]) return json({ error: "unknown_branch" }, 400, cors);

  const list = Array.isArray(body.items) ? body.items.slice(0, 60) : [];
  if (!list.length) return json({ error: "nothing_to_change" }, 400, cors);

  const now = new Date().toISOString();
  const stmts = [];
  for (const it of list) {
    const k = String((it && it.k) || "");
    if (!itemExists(k)) return json({ error: "unknown_item", message: "صنف مش موجود: " + k }, 400, cors);
    stmts.push(
      env.DB.prepare(
        "INSERT INTO menu_off (branch,item,off,updated_at) VALUES (?,?,?,?) ON CONFLICT(branch,item) DO UPDATE SET off=excluded.off, updated_at=excluded.updated_at"
      ).bind(branch, k, it.off ? 1 : 0, now)
    );
  }
  await menuOffReady(env);
  await env.DB.batch(stmts);
  const off = await offKeys(env, branch);
  return json({ ok: true, branch, off, count: off.length }, 200, cors);
}

/* ------------------------------------------------------------------ coupons */
/* Codes live in D1 so the server, not the browser, decides the discount. */
let COUPON_READY = null;
function couponReady(env) {
  if (!COUPON_READY) {
    COUPON_READY = env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS coupons (code TEXT PRIMARY KEY, kind TEXT NOT NULL, value REAL NOT NULL, min_total REAL NOT NULL DEFAULT 0, branch TEXT NOT NULL DEFAULT '', expires TEXT NOT NULL DEFAULT '', uses_left INTEGER NOT NULL DEFAULT -1, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT '')"
    )
      .run()
      .catch((e) => {
        COUPON_READY = null;
        throw e;
      });
  }
  return COUPON_READY;
}

async function couponApply(env, code, branch, subtotal) {
  const clean = String(code || "").trim().toUpperCase().slice(0, 24);
  if (!clean) return { discount: 0, code: "" };
  await couponReady(env);
  const c = await env.DB.prepare("SELECT * FROM coupons WHERE code = ?").bind(clean).first();
  if (!c || !c.active) return { error: "coupon_unknown", message: "الكود مش معروف" };
  if (c.expires && String(c.expires) < new Date().toISOString().slice(0, 10)) return { error: "coupon_expired", message: "الكود ده خلص" };
  if (Number(c.uses_left) === 0) return { error: "coupon_used", message: "الكود ده استخدم قبل كده" };
  if (c.branch && String(c.branch) !== String(branch)) return { error: "coupon_branch", message: "الكود مش على الفرع ده" };
  if (Number(c.min_total) > 0 && subtotal < Number(c.min_total)) return { error: "coupon_min", message: "الكود بيشتغل من " + Number(c.min_total) + " ج" };
  let d = c.kind === "percent" ? Math.round(subtotal * Number(c.value)) / 100 : Number(c.value);
  d = Math.round(Math.max(0, Math.min(d, subtotal)));
  return { discount: d, code: c.code, kind: c.kind, value: Number(c.value), min: Number(c.min_total || 0) };
}

/** POST /api/coupon/check {code, branch, subtotal} — the site asks before checkout. */
async function couponCheck(request, env, cors) {
  if (!env.DB) return json({ error: "not_configured" }, 503, cors);
  const raw = await request.text();
  if (raw.length > 2000) return json({ error: "body_too_large" }, 413, cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return json({ error: "bad_json" }, 400, cors);
  }
  const ip = clientIp(request);
  if (!allowRequest("coupon|" + ip)) return json({ error: "rate_limited", message: "استنى شوية وجرب تاني" }, 429, cors);
  const branch = String(body.branch || "").trim();
  if (!AREAS[branch]) return json({ ok: false, error: "unknown_branch", message: "اختار الفرع الأول" }, 400, cors);
  const subtotal = Math.max(0, Number(body.subtotal) || 0);
  const cp = await couponApply(env, body.code || body.coupon, branch, subtotal);
  if (cp.error) return json({ ok: false, error: cp.error, message: cp.message }, 200, cors);
  return json({ ok: true, code: cp.code, kind: cp.kind, value: cp.value, min: cp.min, discount: cp.discount }, 200, cors);
}
