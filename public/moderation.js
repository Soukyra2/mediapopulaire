const config = window.SUPABASE_CONFIG || {};
const configured = typeof config.url === 'string' && config.url.startsWith('https://') && !config.url.includes('VOTRE-PROJET')
  && typeof config.anonKey === 'string' && config.anonKey.length > 20 && !config.anonKey.includes('VOTRE_CLE');
async function invokeFunction(payload) {
  const response = await fetch(`${config.url}/functions/v1/moderate-article`, {
    method: 'POST',
    headers: {
      'apikey': config.anonKey,
      ...(config.anonKey.split('.').length === 3 ? { 'Authorization': `Bearer ${config.anonKey}` } : {}),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || result.message || `Erreur du service (${response.status})`);
  return result;
}
const params = new URLSearchParams(location.search);
const id = params.get('id');
const token = params.get('token');
// Retire le jeton de l'URL affichée et de l'entrée d'historique après l'avoir lu.
if (id && token) history.replaceState(null, '', location.pathname);
const status = document.querySelector('#moderationStatus');
const articleBox = document.querySelector('#moderationArticle');
const panel = document.querySelector('#decisionPanel');
const done = document.querySelector('#decisionDone');
let locked = false;

function text(selector, value) { document.querySelector(selector).textContent = value || ''; }
function safeUrl(value) {
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; }
  catch { return ''; }
}
function showError(message) {
  status.textContent = message;
  status.classList.add('is-error');
}

async function loadReview() {
  if (!configured) return showError('La connexion à Supabase n’est pas configurée. Cette page ne peut pas vérifier le lien.');
  if (!id || !token || token.length < 20) return showError('Lien incomplet ou invalide. Ouvrez le lien privé reçu par e-mail.');
  try {
    const result = await invokeFunction({ action: 'preview', id, token });
    if (!result?.success || !result.article) throw new Error(result?.error || 'Cette proposition n’est plus disponible pour modération.');
    const article = result.article;
    text('#moderationMeta', `${article.category || 'Article'} · Reçu le ${new Date(article.created_at).toLocaleString('fr-FR')}`);
    const alertBox = document.querySelector('#moderationAlert');
    if (Array.isArray(article.flagged_terms) && article.flagged_terms.length) {
      alertBox.hidden = false;
      const heading = document.createElement('strong');
      heading.textContent = 'Filtre de modération : citation sensible à examiner';
      const detail = document.createElement('span');
      detail.textContent = `Expression(s) repérée(s) : ${article.flagged_terms.join(' · ')}. Vérifiez le contexte et la source avant toute décision.`;
      alertBox.replaceChildren(heading, detail);
    } else {
      alertBox.hidden = true;
      alertBox.replaceChildren();
    }
    text('#moderationTitle', article.title);
    text('#moderationExcerpt', article.excerpt);
    text('#moderationText', article.body);
    text('#moderationAuthor', article.author_name ? `Proposé par ${article.author_name}` : 'Auteur non renseigné');
    const source = document.querySelector('#moderationSource');
    source.replaceChildren();
    if (article.source_name || article.source_url) {
      source.append(document.createTextNode('Source : '));
      if (safeUrl(article.source_url)) {
        const link = document.createElement('a');
        link.href = safeUrl(article.source_url);
        link.target = '_blank'; link.rel = 'noopener noreferrer';
        link.textContent = article.source_name || article.source_url;
        source.append(link);
      } else source.append(document.createTextNode(article.source_name || 'Source indiquée'));
    } else source.textContent = 'Aucune source renseignée.';
    if (safeUrl(article.image_url)) {
      const wrap = document.querySelector('#moderationImage');
      const image = document.createElement('img'); image.src = safeUrl(article.image_url); image.alt = article.image_alt || '';
      wrap.append(image); wrap.hidden = false;
    }
    status.textContent = 'Proposition chargée. Prenez connaissance de l’article et de ses sources avant de décider.';
    articleBox.hidden = false;
    panel.hidden = false;
  } catch (error) { showError(error.message || 'Impossible de vérifier ce lien.'); }
}

async function decide(decision) {
  if (locked) return;
  const phrase = decision === 'approve' ? 'approuver et publier' : 'refuser cette proposition';
  if (!window.confirm(`Confirmer : ${phrase} ? Cette décision est définitive.`)) return;
  locked = true;
  const buttons = [...panel.querySelectorAll('button')];
  buttons.forEach(button => button.disabled = true);
  try {
    const result = await invokeFunction({ action: 'decide', id, token, decision });
    if (!result?.success) throw new Error(result?.error || 'La décision n’a pas pu être enregistrée.');
    panel.hidden = true;
    articleBox.hidden = true;
    status.hidden = true;
    done.hidden = false;
    done.textContent = decision === 'approve'
      ? 'Article approuvé et publié. Le lien de validation est désormais désactivé.'
      : 'Article refusé. Il ne sera pas visible sur Mediapopulaire. Le lien de validation est désormais désactivé.';
    if (decision === 'approve') done.style.background = '#e7efe4', done.style.color = '#3d6545';
    else done.style.background = '#f7e6e1', done.style.color = '#8b3c2b';
  } catch (error) {
    locked = false;
    buttons.forEach(button => button.disabled = false);
    showError(error.message || 'Une erreur est survenue.');
  }
}

document.querySelector('#approveButton').addEventListener('click', () => decide('approve'));
document.querySelector('#rejectButton').addEventListener('click', () => decide('reject'));
loadReview();
