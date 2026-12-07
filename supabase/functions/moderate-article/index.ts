import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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
async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey || !siteUrl) return jsonResponse({ error: 'Le service de modération n’est pas configuré.' }, 503);

  let payload: Record<string, unknown>;
  try { payload = await request.json(); }
  catch { return jsonResponse({ error: 'Requête invalide.' }, 400); }
  const id = typeof payload.id === 'string' ? payload.id : '';
  const token = typeof payload.token === 'string' ? payload.token : '';
  const action = payload.action;
  if (!id || !token || token.length < 30 || token.length > 100) return jsonResponse({ error: 'Lien privé invalide.' }, 400);
  if (action !== 'preview' && action !== 'decide') return jsonResponse({ error: 'Action inconnue.' }, 400);

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const tokenHash = await sha256(token);

  if (action === 'preview') {
    const { data, error } = await supabase.from('articles')
      .select('id,title,category,excerpt,body,author_name,source_name,source_url,image_url,image_alt,quoted_context,flagged_terms,created_at,status')
      .eq('id', id).eq('review_token_hash', tokenHash).eq('status', 'pending')
      .gt('review_expires_at', new Date().toISOString()).maybeSingle();
    if (error) {
      console.error('Preview query error:', error.message);
      return jsonResponse({ error: 'La proposition ne peut pas être chargée.' }, 500);
    }
    if (!data) return jsonResponse({ error: 'Ce lien est invalide, expiré ou a déjà été utilisé.' }, 404);
    return jsonResponse({ success: true, article: data });
  }

  const decision = payload.decision;
  if (decision !== 'approve' && decision !== 'reject') return jsonResponse({ error: 'Décision inconnue.' }, 400);
  const newStatus = decision === 'approve' ? 'published' : 'rejected';
  const { data, error } = await supabase.from('articles').update({
    status: newStatus,
    review_token_hash: null,
    reviewed_at: new Date().toISOString()
  }).eq('id', id).eq('review_token_hash', tokenHash).eq('status', 'pending')
    .gt('review_expires_at', new Date().toISOString()).select('id,status').maybeSingle();
  if (error) {
    console.error('Decision update error:', error.message);
    return jsonResponse({ error: 'La décision n’a pas pu être enregistrée.' }, 500);
  }
  if (!data) return jsonResponse({ error: 'Ce lien a déjà été utilisé ou n’est plus valide.' }, 409);
  return jsonResponse({ success: true, status: data.status });
});
