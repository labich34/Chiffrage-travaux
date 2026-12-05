// Test local : node stock/meilleurs-prix.test.js
// fetch est simulé. Aucun appel réseau. Hors de api/ pour ne pas devenir une fonction Vercel.
const assert = require('assert');
const handler = require('./api/meilleurs-prix');

const FORBIDDEN = ['brand', 'machine', 'model', 'group', 'sub', 'also', 'stock', 'threshold', 'supplier', 'photo', 'loc'];

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; }
  };
}

function longName(i) {
  const bases = [
    'Joint torique de bride supérieure pour machine à glace Taylor, côte usée',
    'Grattoir à plaque avec lame de rechange renforcée, modèle été chaud',
    'Filtre labyrinthe de hotte, graisse brûlée et cadre inox déformé',
    'Sonde d\'huile coudée pour friteuse, câble gainé trop court à l\'arrière',
    'Bac gastronorme transparent avec couvercle, coin fêlé à l\'usage',
    'Distributeur d\'oignons avec ligne de remplissage, capuchon manquant'
  ];
  return bases[i % bases.length] + ' — pièce n°' + (i + 1) + ' déjà en rupture sur le plan de commande';
}

function items80() {
  const out = [];
  for (let i = 0; i < 80; i++) {
    out.push({
      id: 'i-piece-' + i,
      name: longName(i),
      ref: '718.' + String(100000 + i),
      qty: (i % 5) + 1,
      price: i % 7 === 0 ? 0 : Math.round((1.25 + i * 0.37) * 100) / 100,
      stock: i % 3,
      threshold: 4,
      brand: 'Taylor',
      machine: 'Machine à glace Taylor C602 très longue désignation',
      model: 'C602 — Gland',
      group: 'Machines',
      sub: 'Joints et filtres',
      also: ['Friteuse', 'Grill'],
      category: i % 11 === 0 ? '' : 'Tables de préparation et maintien au chaud du comptoir',
      photo: 'data:image/jpeg;base64,' + 'A'.repeat(500),
      loc: 'A3-E2'
    });
  }
  return out;
}

async function call(items, fetchImpl) {
  const prev = global.fetch;
  global.fetch = fetchImpl;
  process.env.ROUTINE_WEBHOOK_URL = 'http://127.0.0.1:9/pas-un-vrai-webhook';
  process.env.ROUTINE_WEBHOOK_SECRET = 'secret-de-test';
  const res = mockRes();
  await handler({ method: 'POST', body: { items: items } }, res);
  global.fetch = prev;
  return res;
}

(async function () {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const res = await call(items80(), async function (url, opts) {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise(function (r) { setTimeout(r, 2); });
    calls.push({ url: url, opts: opts, body: opts.body });
    active--;
    return { ok: true, status: 200, text: async function () { return ''; } };
  });

  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.ok, true);
  assert.strictEqual(res.body.count, 80);
  assert.strictEqual(maxActive, 1, 'envois parallèles');
  assert.strictEqual(calls.length, res.body.batches);
  assert.ok(calls.length >= 2, 'un seul lot pour 80 articles : ' + calls.length);

  let seen = 0;
  let requestId = null;
  const sizes = [];
  calls.forEach(function (c, i) {
    const bytes = Buffer.byteLength(c.body, 'utf8');
    sizes.push(bytes);
    assert.ok(bytes <= handler.MAX_BYTES, 'lot ' + (i + 1) + ' fait ' + bytes + ' octets');
    assert.strictEqual(c.body, JSON.stringify(JSON.parse(c.body)));
    const p = JSON.parse(c.body);
    assert.strictEqual(p.source, 'stock-franchise');
    assert.strictEqual(p.total, 80);
    assert.strictEqual(p.batch, i + 1);
    assert.strictEqual(p.batches, calls.length);
    assert.ok(p.requestId);
    if (!requestId) requestId = p.requestId;
    assert.strictEqual(p.requestId, requestId);
    assert.strictEqual(p.items.length > 0, true);
    p.items.forEach(function (it) {
      assert.ok(it.name.length <= 80, it.name);
      assert.ok(it.ref.length <= 40);
      assert.ok(it.qty >= 1);
      if (it.category) assert.ok(it.category.length <= 40, it.category);
      const keys = Object.keys(it);
      keys.forEach(function (k) {
        assert.strictEqual(FORBIDDEN.indexOf(k), -1, k);
      });
      assert.deepStrictEqual(keys.filter(function (k) { return k !== 'price' && k !== 'category'; }), ['id', 'name', 'ref', 'qty']);
      if (it.price != null) assert.ok(it.price > 0);
    });
    seen += p.items.length;
    assert.strictEqual(c.opts.method, 'POST');
    assert.strictEqual(c.opts.redirect, 'manual');
    assert.strictEqual(c.opts.headers.Authorization, 'Bearer secret-de-test');
    assert.strictEqual(c.url, 'http://127.0.0.1:9/pas-un-vrai-webhook');
  });
  assert.strictEqual(seen, 80);
  const first = JSON.parse(calls[0].body).items[0];
  assert.strictEqual(first.id, 'i-piece-0');
  assert.strictEqual(first.price, undefined);
  const priced = JSON.parse(calls[0].body).items.find(function (it) { return it.price > 0; });
  assert.ok(priced);
  const withCat = JSON.parse(calls[0].body).items.find(function (it) { return it.category; });
  assert.ok(withCat.category.length <= 40);
  assert.ok(!JSON.stringify(calls).includes('data:image'));
  assert.ok(!JSON.stringify(calls).includes('A3-E2'));

  let failedAt = 0;
  const resFail = await call(items80(), async function () {
    failedAt++;
    if (failedAt === 2) return { ok: false, status: 502, text: async function () { return 'nope'; } };
    return { ok: true, status: 200, text: async function () { return ''; } };
  });
  assert.strictEqual(resFail.statusCode, 500);
  assert.strictEqual(failedAt, 2, 'le lot suivant ne doit pas partir');
  assert.match(resFail.body.error, /lot 2\//);
  assert.strictEqual(JSON.stringify(resFail.body).includes('secret-de-test'), false);

  const one = await call([items80()[1]], async function () {
    return { ok: true, status: 200, text: async function () { return ''; } };
  });
  assert.strictEqual(one.statusCode, 200);
  assert.strictEqual(one.body.batches, 1);

  console.log('80 articles : ' + calls.length + ' lots, ' + sizes.join(' + ') + ' = ' + sizes.reduce(function (a, b) { return a + b; }, 0) + ' octets');
  console.log('OK');
})().catch(function (e) {
  console.error(e);
  process.exit(1);
});
