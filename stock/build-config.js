// Génère config.js au déploiement Vercel à partir des variables d'environnement,
// puis copie le site statique dans public/.
// Le dossier api/ reste à la racine du projet (Root Directory = stock) pour que
// Vercel le déploie comme fonction, et non comme fichier statique.
const fs = require('fs');
const path = require('path');

const root = __dirname;
const url = process.env.SUPABASE_URL || '';
const key = process.env.SUPABASE_ANON_KEY || '';
const cfg = {
  supabaseUrl: url,
  supabaseKey: key,
  restaurants: ['Nyon Drive', 'Nyon Centre', 'Gland'],
  idleResetSeconds: 120,
  adminTimeoutSeconds: 300
};
const configJs = 'window.SF_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n';
fs.writeFileSync(path.join(root, 'config.js'), configJs);

const out = path.join(root, 'public');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'config.js'), configJs);
fs.copyFileSync(path.join(root, 'index.html'), path.join(out, 'index.html'));
fs.copyFileSync(path.join(root, 'seed.js'), path.join(out, 'seed.js'));
// fichiers de la recherche par photo (OCR)
fs.cpSync(path.join(root, 'vendor'), path.join(out, 'vendor'), { recursive: true });

console.log('config.js généré', url ? '(mode partagé)' : '(mode démo)');
console.log('sortie statique : public/ (api/ = fonction Vercel)');
