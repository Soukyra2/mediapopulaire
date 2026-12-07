import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_CATEGORIES = new Set(['Société', 'Environnement', 'Culture', 'Sciences', 'International', 'Économie', 'Sport']);
const DEFAULT_FLAGGED_TERMS = [
  'race inferieure', 'sous homme', 'sale arabe', 'sale juif', 'sale noir',
  'sale gay', 'sale lesbienne', 'sale trans', 'sale musulman', 'sale femme',
  'sale handicape', 'retourne dans ton pays'
];

const siteUrl = (Deno.env.get('SITE_URL') || '').replace(/\/$/, '');
const siteOrigin = (Deno.env.get('SITE_ORIGIN') || '').replace(/\/$/, '') || siteUrl;
const corsHeaders = {
  'Access-Control-Allow-Origin': siteOrigin || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin'
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
function normalizeText(value: string) {
  return value.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
function cleanOptional(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}
function validHttpsOrNull(value: unknown): string | null {
  const raw = cleanOptional(value, 2000);
  if (!raw) return null;
  try { const url = new URL(raw); return url.protocol === 'https:' ? url.href : null; }
  catch { return null; }
}
function makeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function findFlaggedTerms(text: string, extraTerms: string[]) {
  const haystack = ` ${normalizeText(text)} `;
  return [...new Set([...DEFAULT_FLAGGED_TERMS, ...extraTerms]
    .filter(term => typeof term === 'string' && term.trim().length >= 3)
    .map(normalizeText)
    .filter(term => term && haystack.includes(` ${term} `)))];
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('RESEND_FROM_EMAIL');
  const moderatorEmail = Deno.env.get('MODERATOR_EMAIL');
  if (!supabaseUrl || !serviceKey || !resendKey || !fromEmail || !moderatorEmail || !siteUrl) {
    return jsonResponse({ error: 'Le service de réception n’est pas encore configuré. Contactez l’administrateur.' }, 503);
  }

  let payload: Record<string, unknown>;
  try { payload = await request.json(); }
  catch { return jsonResponse({ error: 'Le formulaire reçu est invalide.' }, 400); }

  // Champ invisible utilisé comme piège anti-robot. On ne confirme pas la soumission au robot.
  if (typeof payload.website === 'string' && payload.website.trim()) return jsonResponse({ success: true });

  const title = cleanOptional(payload.title, 120);
  const category = cleanOptional(payload.category, 40);
  const excerpt = cleanOptional(payload.excerpt, 320);
  const body = cleanOptional(payload.body, 20000);
  const authorName = cleanOptional(payload.author_name, 60);
  const sourceName = cleanOptional(payload.source_name, 140);
  const sourceUrl = validHttpsOrNull(payload.source_url);
  const imageUrl = validHttpsOrNull(payload.image_url);
  const imageAlt = cleanOptional(payload.image_alt, 180);
  const quotedContext = payload.quoted_context === true;
  const consent = payload.consent === true;

  if (!title || title.length < 8 || !category || !ALLOWED_CATEGORIES.has(category)
    || !excerpt || excerpt.length < 20 || !body || body.length < 80 || !consent) {
    return jsonResponse({ error: 'Vérifiez les champs obligatoires : titre, rubrique, résumé, article et confirmation.' }, 422);
  }
  if ((typeof payload.source_url === 'string' && payload.source_url.trim() && !sourceUrl)
    || (typeof payload.image_url === 'string' && payload.image_url.trim() && !imageUrl)) {
    return jsonResponse({ error: 'Les liens de source et d’image doivent être des adresses HTTPS valides.' }, 422);
  }
  if (quotedContext && !sourceName && !sourceUrl) {
    return jsonResponse({ error: 'Pour signaler une citation, indiquez le nom du média ou un lien source identifiable.' }, 422);
  }

  let extraTerms: string[] = [];
  try {
    const configuredTerms = JSON.parse(Deno.env.get('MODERATION_TERMS_JSON') || '[]');
    if (Array.isArray(configuredTerms)) extraTerms = configuredTerms.filter((term): term is string => typeof term === 'string');
  } catch {
    return jsonResponse({ error: 'La configuration du filtre de modération doit être corrigée.' }, 503);
  }
  const flaggedTerms = findFlaggedTerms(`${title}\n${excerpt}\n${body}`, extraTerms);
  if (flaggedTerms.length && (!quotedContext || (!sourceName && !sourceUrl))) {
    return jsonResponse({
      error: 'Un terme potentiellement discriminatoire a été repéré. S’il s’agit d’une citation nécessaire à l’information, indiquez la source exacte et cochez la case « citation ». Le contenu sera examiné manuellement. Les insultes visant une personne ou un groupe ne sont pas acceptées.'
    }, 422);
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const forwardedIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const ipHash = await sha256(`${forwardedIp}:${serviceKey}`);
  const { data: allowed, error: rateError } = await supabase.rpc('consume_article_submission', { p_ip_hash: ipHash, p_limit: 5 });
  if (rateError) {
    console.error('Rate-limit RPC error:', rateError.message);
    return jsonResponse({ error: 'Le contrôle anti-spam n’est pas disponible. Réessayez plus tard.' }, 503);
  }
  if (allowed !== true) return jsonResponse({ error: 'La limite de propositions est atteinte. Réessayez dans une heure.' }, 429);

  const articleId = crypto.randomUUID();
  const token = makeToken();
  const tokenHash = await sha256(token);
  const { error: insertError } = await supabase.from('articles').insert({
    id: articleId, title, category, excerpt, body, author_name: authorName,
    source_name: sourceName, source_url: sourceUrl, image_url: imageUrl,
    image_alt: imageAlt, quoted_context: quotedContext, flagged_terms: flaggedTerms,
    status: 'pending', review_token_hash: tokenHash,
    review_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  });
  if (insertError) {
    console.error('Article insert error:', insertError.message);
    return jsonResponse({ error: 'La proposition n’a pas pu être enregistrée. Réessayez plus tard.' }, 500);
  }

  const reviewUrl = `${siteUrl}/moderation.html?id=${encodeURIComponent(articleId)}&token=${encodeURIComponent(token)}`;
  const flaggedText = flaggedTerms.length
    ? `<p style="margin:14px 0;padding:12px;background:#fff2dc;border-left:3px solid #d59a3d;color:#714d18;font-size:13px"><b>Attention — citation à examiner :</b> un terme du filtre a été détecté. La proposition indique une source et demande une vérification du contexte.</p>`
    : '';
  const sourceHtml = sourceName || sourceUrl
    ? `<p style="font-size:13px;color:#65717c"><b>Source :</b> ${escapeHtml(sourceName || '')} ${sourceUrl ? `— <a href="${escapeHtml(sourceUrl)}">Consulter le lien</a>` : ''}</p>`
    : '<p style="font-size:13px;color:#9a5a35"><b>Aucune source déclarée.</b> Vérifiez les informations avant publication.</p>';
  const emailHtml = `<!doctype html><html lang="fr"><body style="margin:0;background:#f4f1eb;font-family:Arial,sans-serif;color:#142238;padding:24px">
    <div style="max-width:620px;margin:0 auto;background:#fffdfa;border:1px solid #e6e0d6;padding:30px">
      <div style="font-size:12px;letter-spacing:3px;font-weight:bold;color:#f36d45">MEDIAPOPULAIRE · MODÉRATION</div>
      <h1 style="font-size:26px;line-height:1.2;margin:24px 0 8px">Nouvelle proposition à vérifier</h1>
      <p style="font-size:14px;color:#66717d">Une personne vient de proposer un article. Il restera invisible tant qu’il ne sera pas approuvé.</p>
      <div style="border-top:1px solid #e6e0d6;border-bottom:1px solid #e6e0d6;padding:18px 0;margin:20px 0">
        <div style="font-size:11px;color:#e45f3b;font-weight:bold;letter-spacing:1px;text-transform:uppercase">${escapeHtml(category)}</div>
        <h2 style="font-size:21px;margin:9px 0">${escapeHtml(title)}</h2>
        <p style="font-size:14px;line-height:1.6;color:#596777">${escapeHtml(excerpt)}</p>
        <p style="font-size:12px;color:#89929b">Auteur : ${escapeHtml(authorName || 'Non renseigné')} · Reçu le ${new Date().toLocaleString('fr-FR')}</p>
      </div>
      ${flaggedText}${sourceHtml}
      <p style="text-align:center;margin:28px 0"><a href="${escapeHtml(reviewUrl)}" style="background:#f36d45;color:#fff;text-decoration:none;padding:15px 22px;font-size:14px;font-weight:bold;display:inline-block">Lire l’article et décider →</a></p>
      <p style="font-size:11px;line-height:1.6;color:#88919a">Sur la page privée, vous pourrez approuver et publier l’article ou refuser sa publication. Le lien est personnel, à usage unique et ne doit pas être transféré.</p>
      <p style="font-size:10px;color:#a0a5a5;border-top:1px solid #eee9e1;padding-top:16px">Cette notification est automatique. L’adresse de modération n’est pas affichée sur le site public.</p>
    </div></body></html>`;

  const mailResponse = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: fromEmail,
      to: [moderatorEmail],
      subject: `Mediapopulaire — À vérifier : ${title}`,
      html: emailHtml
    })
  });
  if (!mailResponse.ok) {
    const details = await mailResponse.text();
    console.error('Resend error:', details.slice(0, 500));
    await supabase.from('articles').delete().eq('id', articleId);
    return jsonResponse({ error: 'La notification e-mail n’a pas pu être envoyée. La proposition n’a pas été conservée ; réessayez plus tard.' }, 502);
  }

  return jsonResponse({ success: true, message: 'Proposition transmise à la modération.' });
});
