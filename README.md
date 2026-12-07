# Mediapopulaire

Site participatif en français : les visiteurs proposent des articles avec des sources et une image, les propositions restent privées, puis une personne chargée de la modération reçoit un e-mail avec un lien sécurisé pour lire et approuver ou refuser. Seuls les articles approuvés sont visibles dans le fil public.

## Contenu du projet

```text
mediapopulaire/
├── .github/workflows/deploy.yml     # publication automatique GitHub Pages
├── public/
│   ├── index.html                   # site public + formulaire
│   ├── styles.css                   # design responsive
│   ├── app.js                       # fil, recherche, formulaire
│   ├── moderation.html              # page de lecture/modération privée
│   ├── moderation.css
│   ├── moderation.js
│   ├── supabase-config.js            # URL + clé publique Supabase à renseigner
│   └── supabase-config.example.js
└── supabase/
    ├── schema.sql                   # tables, RLS et limite anti-spam
    └── functions/
        ├── submit-article/           # filtre, stockage, e-mail de notification
        └── moderate-article/         # lecture privée + décision à usage unique
```

## 1. Créer/configurer Supabase

1. Créez un projet Supabase sur <https://supabase.com/>.
2. Dans **SQL Editor**, exécutez le fichier `supabase/schema.sql` en entier.
3. Dans **Project Settings → API**, récupérez l'URL du projet et la clé publique `anon` (clé JWT legacy) dans les clés API.
4. Ouvrez `public/supabase-config.js` et remplacez les deux valeurs d'exemple :

```js
window.SUPABASE_CONFIG = {
  url: "https://VOTRE-PROJET.supabase.co",
  anonKey: "VOTRE_CLE_ANON_PUBLIQUE"
};
```

Cette clé publique est prévue pour être intégrée au navigateur. **N'insérez jamais la clé `service_role` dans `public/`, dans GitHub ou dans un fichier JavaScript client.** Les règles RLS empêchent l'écriture publique et ne rendent lisibles que les articles `published`.

## 2. Configurer l'envoi des e-mails

Le projet utilise [Resend](https://resend.com/) depuis une Edge Function. Il faut créer une clé API Resend et vérifier un domaine d'expédition dans Resend. Utilisez ensuite l'adresse d'expédition fournie par votre domaine vérifié.

Installez la CLI Supabase, connectez-vous et liez le dossier au projet :

```bash
npm install -g supabase
supabase login
supabase link --project-ref VOTRE_PROJECT_REF
```

Configurez les secrets côté Supabase (jamais dans le code public) :

```bash
supabase secrets set \
  SITE_URL="https://VOTRE-PSEUDO.github.io/mediapopulaire" \
  SITE_ORIGIN="https://VOTRE-PSEUDO.github.io" \
  RESEND_API_KEY="re_xxxxxxxxxxxxxxxxx" \
  RESEND_FROM_EMAIL="Mediapopulaire <noreply@votre-domaine.fr>" \
  MODERATOR_EMAIL="votre-adresse-de-moderation"
```

- `SITE_URL` est l'adresse complète du site, avec `/mediapopulaire` si le dépôt Pages est un dépôt de projet.
- `SITE_ORIGIN` est seulement l'origine du domaine, sans le chemin. Pour un domaine personnalisé, mettez par exemple `https://www.mediapopulaire.fr` dans les deux secrets.
- Dans `MODERATOR_EMAIL`, renseignez l’adresse privée qui doit recevoir les demandes. Cette adresse est conservée uniquement dans les secrets Supabase, jamais dans le code du site ni dans le dépôt GitHub.

Le filtre dispose d'une petite liste initiale de formulations discriminatoires. Pour l'étendre avec vos propres mots/expressions, ajoutez le secret JSON suivant (liste de chaînes) :

```bash
supabase secrets set MODERATION_TERMS_JSON='["expression discriminatoire à repérer", "autre expression"]'
```

La liste configurée complète la liste intégrée. Évitez les mots trop génériques : le filtre automatique peut produire des faux positifs ou manquer des formulations détournées. Il ne remplace jamais l'examen humain.

Déployez les deux fonctions :

```bash
supabase functions deploy submit-article --no-verify-jwt
supabase functions deploy moderate-article --no-verify-jwt
```

Supabase fournit les variables `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` à l'environnement des Edge Functions. Elles ne doivent pas être ajoutées aux fichiers du site. Les deux fonctions sont déployées avec `--no-verify-jwt` pour accepter la clé publique côté navigateur ; la page de modération reste protégée par son jeton aléatoire secret, expirant et à usage unique.

## 3. Créer le dépôt GitHub et publier

Le dépôt à créer s'appelle `mediapopulaire`. Depuis votre compte GitHub `Soukyra2` :

1. Ouvrez <https://github.com/new>.
2. Choisissez `mediapopulaire` comme nom, cochez **Public** (ou Private si votre offre GitHub le permet pour Pages) et créez le dépôt vide, sans README ni licence.
3. Depuis le dossier du projet sur votre ordinateur, exécutez :

```bash
git init
git branch -M main
git add .
git commit -m "Créer Mediapopulaire"
git remote add origin https://github.com/Soukyra2/mediapopulaire.git
git push -u origin main
```

4. Dans GitHub, ouvrez **Settings → Pages**, puis choisissez **GitHub Actions** comme source de publication.
5. Le workflow `.github/workflows/deploy.yml` publiera automatiquement le contenu du dossier `public/` à chaque push sur `main`. L'adresse devrait être `https://soukyra2.github.io/mediapopulaire/`.

Pensez à mettre à jour le secret `SITE_URL` avec cette adresse exacte, puis à redéployer les fonctions si vous changez les secrets.

## 4. Comment fonctionne la modération

- Une proposition est insérée avec le statut `pending` et n'est pas lisible par les visiteurs.
- Une limite anti-spam de cinq propositions par heure et par empreinte IP (hachée côté serveur) est appliquée.
- Les formulations de la liste de modération sont normalisées (majuscules/accents/ponctuation) et repérées dans le titre, le résumé et le texte.
- Si un terme sensible est détecté, le formulaire doit déclarer qu'il s'agit d'une citation et fournir un lien ou le nom du média/source. Le contenu reste soumis à validation humaine ; la case n'est pas une autorisation automatique de publier une insulte.
- Une notification est envoyée au modérateur. Le lien contient un jeton aléatoire à usage unique ; seul son hash est enregistré dans la base.
- La page privée affiche l'article et ses liens. Le jeton expire après sept jours. Le modérateur confirme explicitement **Approuver et publier** ou **Refuser la publication**.
- Une décision efface le hash du jeton. Le même lien ne peut donc pas servir une seconde fois.
- La clé de service et l'adresse de modération ne sont pas incluses dans les fichiers publics.

## 5. Essai local

Sans configuration Supabase, `index.html` affiche trois articles fictifs pour prévisualiser le design. Le formulaire ne fait alors aucun envoi réel. Après avoir renseigné `supabase-config.js`, exécuté le SQL et déployé les fonctions, le fil affiche les vrais articles publiés et le formulaire transmet les propositions.

Pour lancer un petit serveur local :

```bash
python -m http.server 8000 --directory public
```

Puis ouvrez <http://localhost:8000/>. Pour tester la modération sur un site local, configurez aussi `SITE_URL` et `SITE_ORIGIN` avec l'origine locale, puis redéployez les Edge Functions.

## À savoir avant une ouverture au public

- Le filtre par liste de mots ne comprend pas parfaitement le contexte. Un modérateur doit lire les citations, vérifier la source, les images, les droits de réutilisation et les risques de diffamation avant approbation.
- La case de citation n'est pas un passe-droit : elle autorise uniquement l'envoi à l'examen, jamais une publication automatique.
- Les images sont ajoutées par URL HTTPS. Le site ne copie pas les images sur un stockage interne ; vérifiez les droits d'utilisation et préférez des images que l'auteur est autorisé à partager.
- Avant une audience importante, ajoutez un CAPTCHA (Turnstile/hCaptcha), un processus de signalement et une politique de confidentialité/mentions légales adaptées à votre activité.
- Le formulaire collecte du contenu soumis par les visiteurs. Ajoutez vos mentions légales, politique de confidentialité, durée de conservation et coordonnées de contact avant lancement public.
