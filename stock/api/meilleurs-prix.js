// Recherche meilleurs prix — relais vers l'automatisation (myFranke / REPA).
// Le secret reste ici : le navigateur n'appelle que /api/meilleurs-prix.
// Le corps est compact (sans espaces) et découpé en lots d'au plus MAX_BYTES octets UTF-8.
const crypto = require('crypto');

const MAX_ITEMS = 1000;
const MAX_BYTES = 3500;

function json(res, status, body) {
  res.status(status).json(body);
}

function clip(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function intOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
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

function orderQty(raw) {
  const given = intOrNull(raw.qty);
  if (given != null && given >= 1) return Math.min(given, 10000);
  const stock = intOrNull(raw.stock != null ? raw.stock : raw.qtyStock);
  const threshold = intOrNull(raw.threshold != null ? raw.threshold : raw.min);
  const need = (threshold == null ? 0 : threshold) - (stock == null ? 0 : stock);
  return Math.max(1, Math.min(need, 10000));
}

function compactItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = clip(raw.name, 80);
  if (!name) return null;
  const item = {
    id: clip(raw.id, 64),
    name: name,
    ref: clip(raw.ref, 40),
    qty: orderQty(raw)
  };
  const price = Number(raw.price);
  if (Number.isFinite(price) && price > 0) item.price = Math.round(price * 100) / 100;
  const category = clip(raw.category, 40);
  if (category) item.category = category;
  return item;
}

function byteLen(str) {
  return Buffer.byteLength(str, 'utf8');
}

function payloadObject(items, meta, batch, batches) {
  return {
    source: 'stock-franchise',
    requestedAt: meta.requestedAt,
    requestId: meta.requestId,
    total: meta.total,
    batch: batch,
    batches: batches,
    items: items
  };
}

// Taille mesurée avec des numéros de lot à 2 chiffres, donc le corps réel (plus court) tient aussi.
function fits(items, meta) {
  return byteLen(JSON.stringify(payloadObject(items, meta, 99, 99))) <= MAX_BYTES;
}

function pack(items, meta) {
  const chunks = [];
  let i = 0;
  while (i < items.length) {
    let n = 1;
    while (i + n < items.length && fits(items.slice(i, i + n + 1), meta)) n++;
    chunks.push(items.slice(i, i + n));
    i += n;
  }
  return chunks;
}

function buildBodies(items, meta) {
  const chunks = pack(items, meta);
  return chunks.map(function (chunk, i) {
    const body = JSON.stringify(payloadObject(chunk, meta, i + 1, chunks.length));
    return { body: body, bytes: byteLen(body) };
  });
}

function missingEnv() {
  const missing = [];
  if (!process.env.ROUTINE_WEBHOOK_URL) missing.push('ROUTINE_WEBHOOK_URL');
  if (!process.env.ROUTINE_WEBHOOK_SECRET) missing.push('ROUTINE_WEBHOOK_SECRET');
  return missing;
}

async function postOne(url, secret, body) {
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json'
    },
    body: body,
    signal: AbortSignal.timeout(8000)
  });
  try { await response.text(); } catch (e) {}
  return response;
}

async function handler(req, res) {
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
    const item = compactItem(body.items[i]);
    if (item) items.push(item);
  }
  if (!items.length) {
    return json(res, 400, { error: 'Aucun article à envoyer.' });
  }

  const meta = {
    requestedAt: new Date().toISOString(),
    requestId: crypto.randomUUID(),
    total: items.length
  };
  const bodies = buildBodies(items, meta);

  for (let i = 0; i < bodies.length; i++) {
    let response;
    try {
      response = await postOne(url, secret, bodies[i].body);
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
      return json(res, 500, { error: 'L\'automatisation n\'a pas accepté la demande (lot ' + (i + 1) + '/' + bodies.length + ').' });
    }
  }

  return json(res, 200, { ok: true, count: items.length, batches: bodies.length });
}

module.exports = handler;
module.exports.compactItem = compactItem;
module.exports.buildBodies = buildBodies;
module.exports.MAX_BYTES = MAX_BYTES;
