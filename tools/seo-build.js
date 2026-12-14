#!/usr/bin/env node
/* Génère les en-têtes SEO / Open Graph de toutes les pages à partir de tools/seo.config.json,
   ainsi que robots.txt et sitemap.xml. Une seule source de vérité : changer le domaine ou un texte
   dans la configuration, puis lancer :  node tools/seo-build.js
   Les balises sont écrites dans le HTML (les robots de WhatsApp, Facebook… n'exécutent pas le JavaScript). */
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'seo.config.json'), 'utf8'));
const site = cfg.siteUrl.replace(/\/+$/, '');
const abs = p => site + (p.startsWith('/') ? p : '/' + p);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BEGIN = '<!-- SEO:BEGIN, généré par tools/seo-build.js, ne pas modifier à la main -->';
const END = '<!-- SEO:END -->';

// Balises déjà présentes que le bloc remplace (évite les doublons)
const STRIP = [
  /\s*<title>[\s\S]*?<\/title>/gi,
  /\s*<meta\s+name="(description|robots|theme-color|twitter:[^"]+|application-name|google-site-verification)"[^>]*>/gi,
  /\s*<meta\s+property="og:[^"]+"[^>]*>/gi,
  /\s*<link\s+rel="(icon|shortcut icon|apple-touch-icon|canonical|manifest|mask-icon)"[^>]*>/gi,
  /\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/gi,
];

/* Données structurées : uniquement des informations vraies et stables (nom, logo, téléphone, ville, réseaux).
   Les produits (prix, disponibilité, photos, avis) sont ajoutés en direct par js/public/boutique.js depuis la base. */
function jsonld(p) {
  const o = cfg.organization, orgId = abs('/#organisation');
  const types = Array.isArray(p.jsonld) ? p.jsonld : ['organization', 'website'];
  const data = [];
  if (types.includes('organization')) data.push({ '@context': 'https://schema.org', '@type': 'Organization', '@id': orgId, name: o.name, url: abs(o.homePath),
    logo: abs(o.logo), image: abs(o.image), slogan: o.slogan, description: o.description, telephone: o.telephone,
    address: { '@type': 'PostalAddress', addressLocality: 'Brazzaville', addressCountry: 'CG' }, areaServed: { '@type': 'City', name: 'Brazzaville' },
    contactPoint: { '@type': 'ContactPoint', telephone: o.telephone, contactType: 'customer service', areaServed: 'CG', availableLanguage: 'French' }, sameAs: o.sameAs });
  if (types.includes('website')) data.push({ '@context': 'https://schema.org', '@type': 'WebSite', '@id': abs('/#site'), name: cfg.siteName, url: abs(o.homePath), inLanguage: 'fr', publisher: { '@id': orgId } });
  if (types.includes('breadcrumb') && p.breadcrumb) data.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: p.breadcrumb.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })) });
  return `\n  <script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function block(file, p) {
  const img = abs(p.image), url = abs(p.path), title = p.title, ogTitle = p.ogTitle || title, ogDesc = p.ogDescription || p.description;
  const L = [
    BEGIN,
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(p.description)}">`,
    `<meta name="robots" content="${esc(p.robots)}">`,
    `<meta name="theme-color" content="${esc(p.themeColor || cfg.themeColor)}">`,
    cfg.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(cfg.googleSiteVerification)}">` : '',
    `<meta name="application-name" content="${esc(file === 'index.html' ? 'LSM Manager' : cfg.siteName)}">`,
    p.noCanonical ? '' : `<link rel="canonical" href="${esc(url)}">`,
    // Logo officiel : fond vert pour l'application (administration), fond blanc pour les pages publiques
    ...(['index.html', 'loyverse.html'].includes(file) ? [
      `<link rel="icon" href="/favicon.ico" sizes="any">`,
      `<link rel="icon" type="image/png" sizes="32x32" href="/assets/icons/favicon-32x32.png">`,
      `<link rel="icon" type="image/png" sizes="16x16" href="/assets/icons/favicon-16x16.png">`,
      `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`] : [
      `<link rel="icon" type="image/png" sizes="192x192" href="/assets/icons/public-192.png">`,
      `<link rel="icon" type="image/png" sizes="32x32" href="/assets/icons/public-32.png">`,
      `<link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/public-180.png">`]),
    p.manifest ? `<link rel="manifest" href="manifest.webmanifest">` : '',
    `<meta property="og:type" content="${esc(p.type || 'website')}">`,
    `<meta property="og:site_name" content="${esc(cfg.siteName)}">`,
    `<meta property="og:locale" content="${esc(cfg.locale)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:title" content="${esc(ogTitle)}">`,
    `<meta property="og:description" content="${esc(ogDesc)}">`,
    `<meta property="og:image" content="${esc(img)}">`,
    `<meta property="og:image:secure_url" content="${esc(img)}">`,
    `<meta property="og:image:type" content="image/jpeg">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(p.imageAlt || ogTitle)}">`,
    `<meta property="og:image" content="${esc(abs('/assets/og/og-square.jpg'))}">`,
    `<meta property="og:image:width" content="1080">`,
    `<meta property="og:image:height" content="1080">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(ogTitle)}">`,
    `<meta name="twitter:description" content="${esc(ogDesc)}">`,
    `<meta name="twitter:image" content="${esc(img)}">`,
    `<meta name="twitter:image:alt" content="${esc(p.imageAlt || ogTitle)}">`,
  ].filter(Boolean).map(l => '  ' + l).join('\n');
  return '\n' + L + (p.jsonld ? jsonld(p) : '') + '\n  ' + END;
}

/* Mesure d'audience, juste après <head>, uniquement sur les pages publiques sans code secret dans l'adresse
   (accueil de la marque, boutique, suivi de commande). Jamais sur l'espace de gestion ni sur les pages à lien privé
   (espace client, avis, paiement, reçu, document) : leur adresse contient un jeton d'accès qui partirait chez Google.
   V64 (audit) : Google Tag Manager n'est plus chargé d'office. js/public/gtag.js affiche un bandeau et ne charge
   Google qu'après « Accepter » ; il fait aussi la mesure interne sans cookie (compteurs du jour). */
const GT_BEGIN = '<!-- GOOGLE-TAG:BEGIN, généré par tools/seo-build.js -->', GT_END = '<!-- GOOGLE-TAG:END -->';
const gtag = () => `\n  ${GT_BEGIN}\n  <script src="/js/public/gtag.js" data-gtm="${esc(cfg.googleTagManager)}"></script>\n  ${GT_END}`;

let changed = 0;
for (const [file, p] of Object.entries(cfg.pages)) {
  const f = path.join(ROOT, file); if (!fs.existsSync(f)) { console.warn('absent :', file); continue; }
  let html = fs.readFileSync(f, 'utf8');
  html = html.replace(new RegExp('\\s*' + GT_BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + GT_END), '');
  if (p.googleTag && cfg.googleTagManager) html = html.replace(/<head>/i, m => m + gtag());
  html = html.replace(new RegExp('\\s*' + BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + END), '');
  for (const r of STRIP) html = html.replace(r, '');
  const vp = /<meta\s+name="viewport"[^>]*>/i.exec(html);
  if (!vp) throw new Error('Balise viewport introuvable dans ' + file);
  html = html.slice(0, vp.index + vp[0].length) + block(file, p) + html.slice(vp.index + vp[0].length);
  fs.writeFileSync(f, html); changed++;
}

const indexable = Object.values(cfg.pages).filter(p => /(^|,\s*)index/.test(p.robots) && !p.noCanonical);
const today = new Date().toISOString().slice(0, 10);
const imgs = p => [...new Set([...(p.sitemapImages || []), p.image])].map(i => `    <image:image><image:loc>${abs(i)}</image:loc></image:image>`).join('\n');
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${[...new Map(indexable.map(p => [p.path, p])).values()].map(p => `  <url>\n    <loc>${abs(p.path)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${p.priority || '0.8'}</priority>\n${imgs(p)}\n  </url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(ROOT, 'robots.txt'), `# Les saveurs de Myra\n# Seules la page de la marque (/marinade) et la boutique (/boutique) sont destinées aux moteurs de recherche ; les autres pages portent « noindex ».\n# (Pas de « Disallow » : les aperçus WhatsApp / Facebook doivent pouvoir lire toutes les pages.)\nUser-agent: *\nAllow: /\n\nSitemap: ${abs('/sitemap.xml')}\n`);
console.log(`${changed} page(s) mises à jour · sitemap.xml et robots.txt générés pour ${site}`);
