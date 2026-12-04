# Stock franchise : mise en ligne (≈ 10 min)

## Fichiers
- `index.html` : l'appli
- `config.js` : réglages (clé Supabase, restaurants, délais borne)
- `seed.js` : catalogue de démo (catégories + 34 articles GRILL avec photos)
- `supabase.sql` : base de données (à lancer une seule fois)

## 1. Supabase (la base partagée)
1. supabase.com > **New project** (nom : `stock-franchise`, région **Central EU (Zurich)** ou Frankfurt).
2. **SQL Editor** > New query > coller tout `supabase.sql` > **Run**.
3. **Project Settings > API** : copier **Project URL** et la clé **anon public**.
4. Les coller dans `config.js` (`supabaseUrl` et `supabaseKey`).

## 2. GitHub + Vercel
1. Créer le repo GitHub `stock-franchise` et y mettre les 4 fichiers (Working Copy).
2. vercel.com > **Add New > Project** > importer le repo > Framework : **Other** > Deploy.
3. Chaque push sur GitHub met l'appli à jour automatiquement.

## 3. Premier lancement
1. Ouvrir l'URL Vercel > 🔒 > PIN **1234**.
2. Bouton **Charger catalogue démo** (visible uniquement si la base est vide).
3. **Changer PIN** tout de suite (6 chiffres conseillés).

## 4. Borne dans la salle du stock
- Tablette ou écran tactile, navigateur en plein écran. Sur iPad : Partager > « Sur l'écran d'accueil », puis Accès guidé pour verrouiller.
- Retour automatique à l'accueil après 2 min sans activité. Le mode gestion se ferme seul après 5 min.

## Notes
- Sans clé Supabase dans `config.js`, l'appli tourne en **mode démo** : données uniquement sur l'appareil.
- Les quantités se synchronisent toutes les 15 s entre les appareils.
- Chaque sortie enregistre nom, quantité et resto dans la table `movements` (consultable dans Supabase, pas affichée dans l'appli).

## Fonctionnement de la borne
- Accueil : **Retirer** ou **Ajouter** → nom (+ resto pour un retrait) → machine/catégorie → pièce → quantité → l'emplacement (Armoire / Étagère) s'affiche seulement à la fin.
- L'emplacement n'est visible nulle part ailleurs hors mode gestion, et la recherche ne fonctionne pas sur l'emplacement.
- Mode gestion > **Plan de rangement** > **Répartir au hasard** : attribue un emplacement « A3-E2 » tiré au sort à chaque pièce. Range ensuite physiquement les pièces selon ce plan.
- Mode gestion > **Mouvements** : les 300 derniers retraits/ajouts (qui, quel resto, quelle pièce, combien).
