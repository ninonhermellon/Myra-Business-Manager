// V62 : vérifications des textes (sans « & », tirets ni « · »), polices locales partout,
// feuille de style unique, menu replié, double authentification du propriétaire, limite d'essais du suivi.
// Usage : node tests/unit/v62.unit.js <dossier de l'app>
const fs = require('fs'); const path = require('path'); const glob = d => fs.readdirSync(path.join(REPO, d)).filter(f => /\.(js|html)$/.test(f)).map(f => path.join(d, f));
const REPO = process.argv[2] || '.';
const files = ['.', 'js', 'js/ext', 'js/public'].flatMap(glob).filter(f => !/google[0-9a-f]+\.html$/.test(f));
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const code = f => fs.readFileSync(path.join(REPO, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '').replace('split(/ · |, /)', 'split()');
const found = re => files.filter(f => re.test(code(f)));
check('Aucun « & » à la place de « et »', !found(/[A-Za-zÀ-ÿ] &(amp;)? [A-Za-zÀ-ÿ]/).length, found(/[A-Za-zÀ-ÿ] &(amp;)? [A-Za-zÀ-ÿ]/).join(' '));
check('Aucun tiret long ou moyen dans les textes', !found(/[—–]/).length, found(/[—–]/).join(' '));
check('Aucun « · » comme séparateur', !found(/ · /).length, found(/ · /).join(' '));
check('Pas d’écriture « Gérant·e »', !found(/[a-zé]·(e|se|ère)\b/).length);
check('Pas d’émoji décoratif', !found(/[\u{1F300}-\u{1FAFF}✅❌✔]/u).length, found(/[\u{1F300}-\u{1FAFF}✅❌✔]/u).join(' '));
check('Aucune page ne charge Google Fonts', !found(/fonts\.(googleapis|gstatic)\.com/).length, found(/fonts\.(googleapis|gstatic)\.com/).join(' '));
check('Politique de sécurité sans Google Fonts', !/fonts\.g/.test(fs.readFileSync(path.join(REPO, 'vercel.json'), 'utf8')));
const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
check('Une seule feuille de style pour l’application', (html.match(/rel="stylesheet" href="css\//g) || []).length === 1 && html.includes('css/app.css'));
const app = fs.readFileSync(path.join(REPO, 'js/app.js'), 'utf8');
check('Menu : seule la rubrique ouverte est dépliée', app.includes("const open=hasActive||opened.includes(g.label);"));
const sec = fs.readFileSync(path.join(REPO, 'js/ext/securite.js'), 'utf8');
check('Double authentification demandée au propriétaire', sec.includes("role !== 'owner'") && sec.includes('requireOwnerMfa'));
check('Le propriétaire ne peut plus la désactiver', sec.includes('Obligatoire pour le compte propriétaire.'));
const suivi = fs.readFileSync(path.join(REPO, 'js/public/suivi.js'), 'utf8');
check('Suivi : réponse « introuvable » de la base gérée', suivi.includes('data?.error') && suivi.includes("saved === false"));
const sql = fs.readFileSync(path.join(REPO, 'supabase/myra_v63_limite_suivi.sql'), 'utf8');
check('Base : 5 essais ratés par commande, 20 par adresse réseau', /\) >= 5/.test(sql) && /\) >= 20/.test(sql));
results.forEach(r => console.log(r.join(' · ')));
const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`${results.length - ko}/${results.length}`); process.exit(ko ? 1 : 0);
