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

## 5. Recherche meilleurs prix (myFranke / REPA)
Mode gestion > **À commander** > **Recherche meilleurs prix**. Le bouton envoie la liste (quantité à commander = seuil − stock, minimum 1) à `/api/meilleurs-prix`. Cette fonction, côté serveur, transmet la demande à une automatisation qui compare les prix et remplit les paniers. Aucun achat n'est validé.

Variables à ajouter sur Vercel (projet `stock-franchise` > **Settings > Environment Variables**), puis redéployer :

- `ROUTINE_WEBHOOK_URL` : URL appelée en POST
- `ROUTINE_WEBHOOK_SECRET` : secret envoyé dans `Authorization: Bearer …`

Ces deux valeurs restent sur le serveur. Elles ne passent ni dans `config.js`, ni dans le navigateur. Sans elles, le bouton affiche l'erreur ; le reste de l'appli (y compris le mode démo) continue de fonctionner.

Le build (`node build-config.js`) copie le site dans `public/`. Vercel sert ce dossier, et `api/meilleurs-prix.js` est déployé comme fonction à côté.

## Notes
- Sans clé Supabase dans `config.js`, l'appli tourne en **mode démo** : données uniquement sur l'appareil.
- Les quantités se synchronisent toutes les 15 s entre les appareils.
- Chaque sortie enregistre nom, quantité et resto dans la table `movements` (consultable dans Supabase, pas affichée dans l'appli).

## Fonctionnement de la borne
- Accueil : **Retirer** ou **Ajouter** → nom (+ resto pour un retrait) → machine/catégorie → pièce → quantité → l'emplacement (Armoire / Étagère) s'affiche seulement à la fin.
- L'emplacement n'est visible nulle part ailleurs hors mode gestion, et la recherche ne fonctionne pas sur l'emplacement.
- Mode gestion > **Plan de rangement** > **Répartir au hasard** : attribue un emplacement « A3-E2 » tiré au sort à chaque pièce. Range ensuite physiquement les pièces selon ce plan.
- Mode gestion > **Mouvements** : les 300 derniers retraits/ajouts (qui, quel resto, quelle pièce, combien).
