# Sécurité — Mediapopulaire

- Les clés Supabase privilégiées, la clé Resend et l’adresse du modérateur restent dans les secrets Edge Functions.
- Le navigateur utilise uniquement la clé publique Supabase et les politiques RLS limitent la lecture aux articles publiés.
- Les propositions en attente ne sont pas sélectionnables publiquement.
- La modération utilise un jeton aléatoire à usage unique ; seule son empreinte SHA-256 est stockée.
- Les liens d'article et d'image sont limités à HTTPS ; le texte de contribution est rendu comme texte brut et non comme HTML.

Pour signaler une vulnérabilité, contactez l'administrateur du projet en privé. Ne publiez pas de jeton de modération, de clé API ou de contenu privé dans une issue publique.
