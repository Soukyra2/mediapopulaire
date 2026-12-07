const SUPABASE = window.SUPABASE_CONFIG || {};
const isConfigured = typeof SUPABASE.url === 'string'
  && SUPABASE.url.startsWith('https://')
  && !SUPABASE.url.includes('VOTRE-PROJET')
  && typeof SUPABASE.anonKey === 'string'
  && SUPABASE.anonKey.length > 20
  && !SUPABASE.anonKey.includes('VOTRE_CLE');
async function supabaseRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${SUPABASE.url}/rest/v1/${path}`, {
    method,
    headers: {
      'apikey': SUPABASE.anonKey,
      ...(SUPABASE.anonKey.split('.').length === 3 ? { 'Authorization': `Bearer ${SUPABASE.anonKey}` } : {}),
      'Content-Type': 'application/json'
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `Erreur Supabase (${response.status})`);
  return result;
}

async function invokeFunction(name, payload) {
  const response = await fetch(`${SUPABASE.url}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE.anonKey,
      ...(SUPABASE.anonKey.split('.').length === 3 ? { 'Authorization': `Bearer ${SUPABASE.anonKey}` } : {}),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || result.message || `Erreur du service (${response.status})`);
  return result;
}

const sampleArticles = [
  {
    id: 'demo-1', category: 'Environnement', title: 'Les villes réinventent leurs espaces verts',
    excerpt: 'De nouveaux projets urbains cherchent à faire de la nature un élément central du quotidien.',
    body: 'Cet exemple d’article est fictif et sert uniquement à montrer la présentation de Mediapopulaire.\n\nLes espaces verts peuvent contribuer à rendre les villes plus agréables à vivre. Pour documenter un sujet de ce type, pensez à citer les décisions locales, les études disponibles et les personnes concernées.',
    author_name: 'La rédaction', source_name: 'Exemple de source', source_url: '',
    image_url: 'https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=1200&q=85',
    image_alt: 'Architecture urbaine et végétation', created_at: '2026-11-18T10:00:00Z'
  },
  {
    id: 'demo-2', category: 'Culture', title: 'Les bibliothèques, nouveaux lieux de rencontre',
    excerpt: 'Au-delà des livres, les bibliothèques multiplient les ateliers et les rendez-vous ouverts à tous.',
    body: 'Cet exemple est fictif. Il illustre le format des articles qui pourront être proposés par les visiteurs.\n\nUn article publié sur Mediapopulaire doit expliquer son sujet, distinguer les faits des opinions et fournir les sources utiles à sa vérification.',
    author_name: 'Camille', source_name: 'Exemple de source', source_url: '',
    image_url: 'https://images.unsplash.com/photo-1507842217343-583bb7270b66?auto=format&fit=crop&w=1200&q=85',
    image_alt: 'Rayonnages d’une bibliothèque', created_at: '2026-11-12T10:00:00Z'
  },
  {
    id: 'demo-3', category: 'Sciences', title: 'Mieux comprendre les données qui nous entourent',
    excerpt: 'Lire un chiffre, c’est aussi comprendre comment il a été produit et ce qu’il ne dit pas.',
    body: 'Cet exemple d’article est fictif. Une information chiffrée doit être accompagnée de sa source, de sa date et, si possible, de la méthode utilisée pour la produire.',
    author_name: 'Alex', source_name: 'Exemple de source', source_url: '',
    image_url: 'https://images.unsplash.com/photo-1532094349884-543bc11b234d?auto=format&fit=crop&w=1200&q=85',
    image_alt: 'Équipement de laboratoire', created_at: '2026-11-04T10:00:00Z'
  }
];

let articles = [];
let activeCategory = 'Toutes';
let searchTerm = '';

const $ = (selector, root = document) => root.querySelector(selector);
const articleGrid = $('#articleGrid');
const emptyState = $('#emptyState');
const demoNotice = $('#demoNotice');
const form = $('#articleForm');
const feedback = $('#formFeedback');

function safeHttpsUrl(value) {
  if (!value) return '';
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch { return ''; }
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderArticles() {
  articleGrid.replaceChildren();
  const filtered = articles.filter(article => {
    const categoryMatch = activeCategory === 'Toutes' || article.category === activeCategory;
    const haystack = `${article.title || ''} ${article.excerpt || ''} ${article.category || ''}`.toLocaleLowerCase('fr');
    return categoryMatch && haystack.includes(searchTerm.toLocaleLowerCase('fr'));
  });

  emptyState.hidden = filtered.length !== 0;
  if (!filtered.length) return;

  for (const article of filtered) {
    const card = makeElement('article', 'article-card');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Lire l'article : ${article.title}`);

    const imageWrap = makeElement('div', article.image_url ? 'card-image' : 'card-image no-image');
    const imageUrl = safeHttpsUrl(article.image_url);
    if (imageUrl) {
      const image = document.createElement('img');
      image.src = imageUrl;
      image.alt = article.image_alt || '';
      image.loading = 'lazy';
      image.onerror = () => { imageWrap.replaceChildren(makeElement('span', '', 'mp')); imageWrap.classList.add('no-image'); };
      imageWrap.append(image);
    } else {
      imageWrap.append(makeElement('span', '', 'mp'));
    }

    const content = makeElement('div', 'card-content');
    const meta = makeElement('div', 'card-meta');
    meta.append(makeElement('span', 'card-category', article.category || 'Article'));
    meta.append(makeElement('span', 'card-date', formatDate(article.created_at)));
    const title = makeElement('h3', '', article.title || 'Article sans titre');
    const excerpt = makeElement('p', '', article.excerpt || '');
    const footer = makeElement('div', 'card-footer');
    footer.append(makeElement('span', '', article.author_name ? `Par ${article.author_name}` : 'Contribution citoyenne'));
    const read = makeElement('span', 'card-read', 'Lire l’article');
    read.append(makeElement('span', '', '↗'));
    footer.append(read);
    content.append(meta, title, excerpt, footer);
    card.append(imageWrap, content);
    card.addEventListener('click', () => openArticle(article));
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openArticle(article); }
    });
    articleGrid.append(card);
  }
}

function openArticle(article) {
  const dialog = $('#articleDialog');
  const content = $('#dialogContent');
  content.replaceChildren();
  if (article.image_url && safeHttpsUrl(article.image_url)) {
    const hero = makeElement('div', 'dialog-hero');
    const image = document.createElement('img');
    image.src = safeHttpsUrl(article.image_url);
    image.alt = article.image_alt || '';
    hero.append(image);
    content.append(hero);
  }
  const body = makeElement('div', 'dialog-body');
  body.append(makeElement('div', 'dialog-meta', `${article.category || 'Article'}  ·  ${formatDate(article.created_at)}`));
  body.append(makeElement('h2', '', article.title || 'Article sans titre'));
  body.append(makeElement('p', 'dialog-excerpt', article.excerpt || ''));
  body.append(makeElement('div', 'dialog-text', article.body || ''));
  const author = article.author_name ? `Proposé par ${article.author_name}` : 'Contribution citoyenne';
  body.append(makeElement('p', 'dialog-source', author));
  if (article.source_name || article.source_url) {
    const source = makeElement('div', 'dialog-source', 'Source : ');
    if (article.source_url && safeHttpsUrl(article.source_url)) {
      const link = document.createElement('a');
      link.href = safeHttpsUrl(article.source_url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = article.source_name || 'Consulter la source';
      source.append(link);
    } else {
      source.append(document.createTextNode(article.source_name || 'Source indiquée'));
    }
    body.append(source);
  }
  content.append(body);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

async function loadArticles() {
  if (!isConfigured) {
    articles = sampleArticles;
    demoNotice.hidden = false;
    renderArticles();
    return;
  }
  try {
    const data = await supabaseRequest('articles?select=id,title,category,excerpt,body,author_name,source_name,source_url,image_url,image_alt,created_at&order=created_at.desc&limit=60');
    articles = data || [];
    demoNotice.hidden = true;
    renderArticles();
  } catch (error) {
    console.error('Impossible de charger les articles publiés :', error);
    articleGrid.replaceChildren(makeElement('div', 'loading-state', 'Les articles ne peuvent pas être chargés pour le moment.'));
  }
}

function showFeedback(message, kind) {
  feedback.className = `form-feedback is-${kind}`;
  feedback.textContent = message;
}

function getFormValue(data, key) {
  return String(data.get(key) || '').trim();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  feedback.className = 'form-feedback';
  feedback.textContent = '';
  if (!form.reportValidity()) return;
  if (!isConfigured) {
    showFeedback('Le formulaire est en mode aperçu. Configurez d’abord Supabase (URL et clé publique) et déployez la fonction submit-article pour recevoir de vraies propositions.', 'error');
    return;
  }

  const data = new FormData(form);
  if (getFormValue(data, 'website')) return; // champ piège anti-robot
  const payload = {
    title: getFormValue(data, 'title'),
    category: getFormValue(data, 'category'),
    excerpt: getFormValue(data, 'excerpt'),
    body: getFormValue(data, 'body'),
    author_name: getFormValue(data, 'author_name'),
    image_url: getFormValue(data, 'image_url'),
    image_alt: getFormValue(data, 'image_alt'),
    source_url: getFormValue(data, 'source_url'),
    source_name: getFormValue(data, 'source_name'),
    quoted_context: data.get('quoted_context') === 'on',
    consent: data.get('consent') === 'on'
  };
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  submitButton.querySelector('span').textContent = 'Envoi en cours…';
  try {
    const result = await invokeFunction('submit-article', payload);
    if (!result?.success) throw new Error(result?.error || 'La proposition n’a pas pu être envoyée.');
    form.reset();
    showFeedback('Merci ! Votre proposition a bien été transmise à la modération. Elle sera publiée uniquement après validation.', 'success');
  } catch (error) {
    showFeedback(error.message || 'Une erreur est survenue pendant l’envoi.', 'error');
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector('span').textContent = 'Envoyer pour vérification';
  }
});

$('#categoryFilters').addEventListener('click', event => {
  const button = event.target.closest('button[data-category]');
  if (!button) return;
  activeCategory = button.dataset.category;
  $('#categoryFilters').querySelectorAll('.chip').forEach(chip => chip.classList.toggle('is-active', chip === button));
  renderArticles();
});
$('#searchInput').addEventListener('input', event => { searchTerm = event.target.value.trim(); renderArticles(); });
$('#dialogClose').addEventListener('click', () => $('#articleDialog').close());
$('#articleDialog').addEventListener('click', event => { if (event.target === $('#articleDialog')) $('#articleDialog').close(); });
$('#year').textContent = new Date().getFullYear();
$('#menuToggle').addEventListener('click', () => {
  const nav = $('#mainNav');
  const open = nav.classList.toggle('is-open');
  $('#menuToggle').setAttribute('aria-expanded', String(open));
});
$('#mainNav').addEventListener('click', event => {
  if (event.target.closest('a')) {
    $('#mainNav').classList.remove('is-open');
    $('#menuToggle').setAttribute('aria-expanded', 'false');
  }
});

loadArticles();
