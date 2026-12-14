#!/usr/bin/env node
/* Copie des fichiers Supabase Storage (photos des produits, avatars, photos de livraison) pour la sauvegarde hors site.
   Utilisé par .github/workflows/sauvegarde.yml, utilisable aussi à la main (voir SAUVEGARDES.md).

   node tools/backup-storage.js <liste.json> <dossier>

   <liste.json> : [{ "bucket": "myra-products", "name": "dossier/photo.jpg", "public": true, "size": 12345 }, ...]
                  produit par une requête sur storage.objects (voir le workflow).
   Variables :   SUPABASE_URL               adresse du projet (publique)
                 SUPABASE_SERVICE_ROLE_KEY  facultative ; sans elle, les compartiments privés sont ignorés (et signalés).

   Rien n'est jamais modifié ni supprimé côté Supabase : lecture seule.
   Les journaux ne contiennent que des nombres (le dépôt est public : pas de noms de fichiers, pas de clé). */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const [listFile, outDir] = process.argv.slice(2);
if (!listFile || !outDir) { console.error('Usage : node tools/backup-storage.js <liste.json> <dossier>'); process.exit(2); }
const BASE = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('SUPABASE_URL manquante.'); process.exit(2); }
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const list = JSON.parse(fs.readFileSync(listFile, 'utf8') || '[]') || [];
const root = path.resolve(outDir);

/* Refuse tout chemin qui sortirait du dossier de sauvegarde */
function target(bucket, name) {
  const segs = [bucket, ...String(name).split('/')];
  if (segs.some(s => !s || s === '.' || s === '..' || s.includes('\\') || s.includes('\0'))) return null;
  const p = path.resolve(root, ...segs);
  return p.startsWith(root + path.sep) ? p : null;
}
const enc = (name) => String(name).split('/').map(encodeURIComponent).join('/');

async function fetchOne(o) {
  const url = o.public
    ? `${BASE}/storage/v1/object/public/${encodeURIComponent(o.bucket)}/${enc(o.name)}`
    : `${BASE}/storage/v1/object/authenticated/${encodeURIComponent(o.bucket)}/${enc(o.name)}`;
  const headers = {};
  if (!o.public) { headers.apikey = KEY; if (/^eyJ/.test(KEY)) headers.Authorization = 'Bearer ' + KEY; }
  let last = '';
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      last = 'HTTP ' + r.status;
      if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 404) break;   // inutile de réessayer
    } catch (e) { last = e.name || 'erreur réseau'; }
    await new Promise(res => setTimeout(res, 800 * (i + 1)));
  }
  throw new Error(last);
}

(async () => {
  const stats = { total: list.length, ok: 0, octets: 0, ignores_prives: 0, refuses: 0, echecs: 0 }, errs = {};
  const manifest = [];
  let idx = 0;
  async function worker() {
    while (idx < list.length) {
      const o = list[idx++];
      const dest = target(o.bucket, o.name);
      if (!dest) { stats.refuses++; continue; }
      if (!o.public && !KEY) { stats.ignores_prives++; continue; }
      try {
        const buf = await fetchOne(o);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        manifest.push({ bucket: o.bucket, name: o.name, public: !!o.public, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
        stats.ok++; stats.octets += buf.length;
      } catch (e) { stats.echecs++; errs[e.message] = (errs[e.message] || 0) + 1; }
    }
  }
  fs.mkdirSync(root, { recursive: true });
  await Promise.all(Array.from({ length: 4 }, worker));
  manifest.sort((a, b) => (a.bucket + a.name).localeCompare(b.bucket + b.name));
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log(`Fichiers : ${stats.ok}/${stats.total} copiés (${(stats.octets / 1048576).toFixed(1)} Mo)`
    + (stats.ignores_prives ? `, ${stats.ignores_prives} privé(s) ignoré(s) faute de clé` : '')
    + (stats.refuses ? `, ${stats.refuses} nom(s) refusé(s)` : '')
    + (stats.echecs ? `, ${stats.echecs} échec(s) : ${JSON.stringify(errs)}` : ''));
  process.exit(stats.echecs || stats.refuses ? 1 : 0);
})().catch(e => { console.error('Erreur : ' + (e && e.message)); process.exit(1); });
