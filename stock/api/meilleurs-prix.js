// Recherche meilleurs prix — relais vers l'automatisation (myFranke / REPA).
// Le secret reste ici : le navigateur n'appelle que /api/meilleurs-prix.
const MAX_ITEMS = 1000;
const TEXT = 300;

function json(res, status, body) {
  res.status(status).json(body);
}

function text(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || TEXT);
}

function intOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

function money(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function readBody(req) {
  const b = req && req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch (e) { return null; }
  }
  if (Buffer.isBuffer(b)) {
    try { return JSON.parse(b.toString('utf8')); } catch (e) { return null; }
  }
  return null;
}

// Quantité à commander : celle envoyée par l'écran, sinon seuil − stock (minimum 1).
function orderQty(raw, stock, threshold) {
  const given = intOrNull(raw.qty);
  if (given != null && given >= 1) return Math.min(given, 10000);
  const need = (threshold == null ? 0 : threshold) - (stock == null ? 0 : stock);
  return Math.max(1, Math.min(need, 10000));
}

function toItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = text(raw.name, 200);
  if (!name) return null;
  const stock = intOrNull(raw.stock != null ? raw.stock : raw.qtyStock);
  const threshold = intOrNull(raw.threshold != null ? raw.threshold : raw.min);
  const item = {
    name: name,
    ref: text(raw.ref, 120),
    qty: orderQty(raw, stock, threshold),
    price: money(raw.price)
  };
  if (stock != null) item.stock = Math.max(0, stock);
  if (threshold != null) item.threshold = Math.max(0, threshold);
  const optional = [
    ['brand', raw.brand],
    ['supplier', raw.supplier],
    ['category', raw.category],
    ['machine', raw.machine],
    ['model', raw.model],
    ['group', raw.group || raw.grp],
    ['sub', raw.sub]
  ];
  for (let i = 0; i < optional.length; i++) {
    const v = text(optional[i][1], 200);
    if (v) item[optional[i][0]] = v;
  }
  if (Array.isArray(raw.also)) {
    const also = raw.also.map(function (x) {
      return text(typeof x === 'string' ? x : (x && x.name), 200);
    }).filter(Boolean).slice(0, 20);
    if (also.length) item.also = also;
  }
  return item;
}

function missingEnv() {
  const missing = [];
  if (!process.env.ROUTINE_WEBHOOK_URL) missing.push('ROUTINE_WEBHOOK_URL');
  if (!process.env.ROUTINE_WEBHOOK_SECRET) missing.push('ROUTINE_WEBHOOK_SECRET');
  return missing;
}

module.exports = async function handler(req, res) {
  if (!req || req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Méthode non autorisée.' });
  }

  const missing = missingEnv();
  if (missing.length) {
    return json(res, 500, { error: 'Configuration serveur incomplète : ' + missing.join(', ') + '.' });
  }

  const url = String(process.env.ROUTINE_WEBHOOK_URL).trim();
  const secret = process.env.ROUTINE_WEBHOOK_SECRET;
  if (!/^https?:\/\//i.test(url)) {
    return json(res, 500, { error: 'Configuration serveur invalide : ROUTINE_WEBHOOK_URL.' });
  }
  if (/[\r\n]/.test(secret)) {
    return json(res, 500, { error: 'Configuration serveur invalide : ROUTINE_WEBHOOK_SECRET.' });
  }

  const body = readBody(req);
  if (!body || !Array.isArray(body.items)) {
    return json(res, 400, { error: 'Liste d\'articles invalide.' });
  }
  if (!body.items.length) {
    return json(res, 400, { error: 'Aucun article à envoyer.' });
  }
  if (body.items.length > MAX_ITEMS) {
    return json(res, 400, { error: 'Trop d\'articles à envoyer.' });
  }

  const items = [];
  for (let i = 0; i < body.items.length; i++) {
    const item = toItem(body.items[i]);
    if (item) items.push(item);
  }
  if (!items.length) {
    return json(res, 400, { error: 'Aucun article à envoyer.' });
  }

  const payload = {
    source: 'stock-franchise',
    requestedAt: new Date().toISOString(),
    items: items
  };

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });
  } catch (err) {
    console.error('meilleurs-prix webhook', err && err.name ? err.name : 'error');
    return json(res, 500, { error: 'Impossible de joindre l\'automatisation.' });
  }

  if (response.status >= 300 && response.status < 400) {
    console.error('meilleurs-prix webhook redirect', response.status);
    return json(res, 500, { error: 'L\'automatisation n\'a pas accepté la demande.' });
  }
  if (!response.ok) {
    console.error('meilleurs-prix webhook status', response.status);
    return json(res, 500, { error: 'L\'automatisation n\'a pas accepté la demande (' + response.status + ').' });
  }

  return json(res, 200, { ok: true, count: items.length });
};
