// Génère config.js au déploiement Vercel à partir des variables d'environnement.
const fs = require('fs');
const url = process.env.SUPABASE_URL || '';
const key = process.env.SUPABASE_ANON_KEY || '';
const cfg = {
  supabaseUrl: url,
  supabaseKey: key,
  restaurants: ['Nyon Drive', 'Nyon Centre', 'Gland'],
  idleResetSeconds: 120,
  adminTimeoutSeconds: 300
};
fs.writeFileSync(__dirname + '/config.js', 'window.SF_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n');
console.log('config.js généré', url ? '(mode partagé)' : '(mode démo)');
