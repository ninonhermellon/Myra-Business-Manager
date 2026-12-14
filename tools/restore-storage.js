#!/usr/bin/env node
/* Remet les fichiers d'une sauvegarde hors site (dossier « fichiers/ » d'une archive) dans Supabase Storage.
   Voir SAUVEGARDES.md, § 4.2, étape 5.

   SUPABASE_URL=https://PROJET.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node tools/restore-storage.js <dossier fichiers>

   - Crée les compartiments manquants avec les réglages de buckets.json (public ou privé, taille, types).
   - Dépose chaque fichier listé dans manifest.json après avoir vérifié son empreinte SHA-256.
   - Ne remplace JAMAIS un fichier déjà présent (il est compté « déjà présent ») et ne supprime rien. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const dir = process.argv[2];
const BASE = String(process.env.SUPABASE_URL || '').replace(/\/+$/, ''), KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!dir || !/^https?:\/\//.test(BASE) || !KEY) { console.error('Usage : SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node tools/restore-storage.js <dossier fichiers>'); process.exit(2); }
const root = path.resolve(dir);
const auth = { apikey: KEY, ...(/^eyJ/.test(KEY) ? { Authorization: 'Bearer ' + KEY } : {}) };
const enc = n => String(n).split('/').map(encodeURIComponent).join('/');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

(async () => {
  const buckets = fs.existsSync(path.join(root, 'buckets.json')) ? read('buckets.json') : [];
  const manifest = read('manifest.json');
  const st = { compartiments_crees: 0, deposes: 0, deja_presents: 0, empreinte_fausse: 0, echecs: 0 }, errs = {};
  for (const b of buckets) {
    const r = await fetch(`${BASE}/storage/v1/bucket`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: b.id, name: b.id, public: !!b.public, file_size_limit: b.file_size_limit ?? null, allowed_mime_types: b.allowed_mime_types ?? null }) });
    if (r.ok) st.compartiments_crees++;
    else if (r.status !== 409 && r.status !== 400) { console.error(`Compartiment ${b.id} : HTTP ${r.status}`); process.exit(1); }
  }
  for (const o of manifest) {
    const segs = [o.bucket, ...String(o.name).split('/')];
    if (segs.some(s => !s || s === '.' || s === '..')) { st.echecs++; continue; }
    const file = path.join(root, ...segs);
    let buf; try { buf = fs.readFileSync(file); } catch (_) { st.echecs++; errs['fichier absent'] = (errs['fichier absent'] || 0) + 1; continue; }
    if (crypto.createHash('sha256').update(buf).digest('hex') !== o.sha256) { st.empreinte_fausse++; continue; }
    const r = await fetch(`${BASE}/storage/v1/object/${encodeURIComponent(o.bucket)}/${enc(o.name)}`, { method: 'POST',
      headers: { ...auth, 'x-upsert': 'false', 'Content-Type': 'application/octet-stream' }, body: buf });
    if (r.ok) st.deposes++;
    else if (r.status === 409 || (r.status === 400 && /exist/i.test(await r.text().catch(() => '')))) st.deja_presents++;
    else { st.echecs++; errs['HTTP ' + r.status] = (errs['HTTP ' + r.status] || 0) + 1; }
  }
  console.log(JSON.stringify({ ...st, total: manifest.length, ...(Object.keys(errs).length ? { erreurs: errs } : {}) }));
  process.exit(st.echecs || st.empreinte_fausse ? 1 : 0);
})().catch(e => { console.error('Erreur : ' + (e && e.message)); process.exit(1); });
