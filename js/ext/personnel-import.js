/* LSM Business Manager V66 : lecture d'une liste de collaborateurs (CSV ou Excel .xlsx), sans bibliothèque externe.
   Colonnes reconnues par leur titre (majuscules, accents et espaces indifférents), validation et repérage des doublons.
   Utilisable dans le navigateur (window.MyraStaffImport) et dans les tests Node (module.exports). */
(function (root) {
  const strip = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const key = t => strip(t).replace(/[^a-z0-9]+/g, ' ').trim();
  const digits = t => String(t ?? '').replace(/\D/g, '');
  const phoneKey = t => digits(t).slice(-9);

  // Titres de colonnes acceptés → champ
  const COLS = {
    last_name: ['nom', 'nom de famille', 'last name', 'lastname', 'surname'],
    first_name: ['prenom', 'prenoms', 'first name', 'firstname'],
    full_name: ['nom complet', 'nom et prenom', 'nom prenom', 'full name', 'collaborateur', 'employe'],
    matricule: ['matricule', 'numero', 'n matricule', 'id employe'],
    phone: ['telephone', 'tel', 'portable', 'mobile', 'phone', 'numero de telephone', 'contact'],
    email: ['email', 'e mail', 'mail', 'adresse e mail', 'courriel'],
    job_title: ['poste', 'fonction', 'emploi', 'job title', 'intitule du poste'],
    department: ['departement', 'service', 'department', 'equipe'],
    site: ['site', 'lieu', 'site de travail', 'etablissement', 'boutique', 'agence'],
    role: ['role', 'role dans l application', 'acces', 'profil'],
    contract_type: ['type de contrat', 'contrat', 'type contrat'],
    hired_at: ['date d embauche', 'embauche', 'date embauche', 'date d entree', 'entree'],
    work_status: ['statut', 'statut professionnel', 'situation'],
    monthly_salary: ['salaire', 'salaire mensuel', 'salaire de base'],
    notes: ['observations', 'observation', 'notes', 'remarques', 'commentaire'],
  };
  const FIELD_OF = {}; Object.entries(COLS).forEach(([f, names]) => names.forEach(n => { FIELD_OF[n] = f; }));
  const TEMPLATE_HEAD = ['Nom', 'Prénom', 'Téléphone', 'E-mail', 'Poste', 'Département', 'Site', 'Rôle', 'Type de contrat', 'Date d’embauche', 'Matricule', 'Observations'];

  /* ---------- CSV ---------- */
  function parseCsv(text) {
    text = String(text || '').replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const sep = [';', ',', '\t'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
      if (c === '"' && cell === '') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => String(x).trim() !== ''));
  }

  /* ---------- Excel .xlsx (zip + XML) ---------- */
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength), files = {};
    let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Fichier Excel illisible.');
    let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
    for (let i = 0; i < n; i++) {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      files[name] = { method, data: b.subarray(start, start + size) };
      p += 46 + nl + xl + cl;
    }
    return { async text(name) { const f = files[name]; if (!f) return null; const d = f.method === 8 ? await inflate(f.data) : f.data; return new TextDecoder().decode(d); } };
  }
  const xmlText = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
  const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function parseXlsx(buf) {
    const z = await unzip(buf);
    const shared = []; const ss = await z.text('xl/sharedStrings.xml');
    if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText((m[1].match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).join('')));
    let sheet = 'xl/worksheets/sheet1.xml';
    const wb = await z.text('xl/workbook.xml'), rels = await z.text('xl/_rels/workbook.xml.rels');
    const rid = wb && (wb.match(/<sheet [^>]*r:id="([^"]+)"/) || [])[1];
    const tgt = rid && rels && (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1];
    if (tgt) sheet = 'xl/' + tgt.replace(/^\/?xl\//, '').replace(/^\//, '');
    const xml = await z.text(sheet); if (!xml) throw new Error('Feuille Excel introuvable.');
    const rows = [];
    for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] || ''; const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1]; const t = (attrs.match(/t="(\w+)"/) || [])[1];
        const sty = (attrs.match(/s="(\d+)"/) || [])[1];
        let val = '';
        if (t === 's') val = shared[+(body.match(/<v>(\d+)<\/v>/) || [])[1]] ?? '';
        else if (t === 'inlineStr') val = xmlText((body.match(/<is>([\s\S]*?)<\/is>/) || [])[1] || '');
        else { const m = body.match(/<v>([\s\S]*?)<\/v>/); val = m ? xmlText(m[1]) : ''; if (sty && /^\d{5}(\.\d+)?$/.test(val)) val = { serial: +val, raw: val }; }
        row[ref ? colIndex(ref) : row.length] = val;
      }
      rows.push(Array.from(row, x => x ?? ''));
    }
    return rows.filter(r => r.some(x => String(x?.raw ?? x).trim() !== ''));
  }
  const serialDate = n => { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000); return d.toISOString().slice(0, 10); };

  /* ---------- Lignes → collaborateurs ---------- */
  function toRecords(table) {
    if (!table.length) return { records: [], unknown: [], fields: [] };
    const head = table[0].map(h => key(h?.raw ?? h));
    const fields = head.map(h => FIELD_OF[h] || null);
    const unknown = table[0].filter((_, i) => !fields[i]).map(h => String(h?.raw ?? h)).filter(Boolean);
    const records = table.slice(1).map((r, i) => {
      const o = { row_no: i + 2 };
      fields.forEach((f, j) => {
        if (!f) return; let v = r[j];
        if (v && typeof v === 'object') v = f === 'hired_at' ? serialDate(v.serial) : v.raw;
        v = String(v ?? '').trim(); if (v !== '') o[f] = v;
      });
      return o;
    }).filter(o => Object.keys(o).length > 1);
    return { records, unknown, fields: [...new Set(fields.filter(Boolean))] };
  }

  /* Vérifications locales : champs obligatoires, rôle, site, contrat, doublons dans le fichier et avec l'existant.
     existing = [{ matricule, email, phone, login_email }] ; roles = [{ code, label }] ; sites = [{ id, name }] */
  function validate(records, { existing = [], roles = [], sites = [] } = {}) {
    const seen = { m: new Map(), e: new Map(), p: new Map() };
    const ex = { m: new Set(), e: new Set(), p: new Set() };
    existing.forEach(x => { if (x.matricule) ex.m.add(strip(x.matricule)); [x.email, x.login_email].forEach(e => e && ex.e.add(strip(e))); if (x.phone && digits(x.phone).length >= 8) ex.p.add(phoneKey(x.phone)); });
    const roleOf = r => roles.find(x => x.code === r || strip(x.label) === strip(r)) || (strip(r) === 'sales' ? roles.find(x => x.code === 'cashier') : null);
    const CT = ['cdi', 'cdd', 'stage', 'stagiaire', 'interim', 'journalier', 'prestataire', 'autre'];
    return records.map(r => {
      const errors = [], dups = [];
      if (!r.full_name && !(r.last_name && r.first_name)) errors.push(r.last_name || r.first_name ? (r.last_name ? 'Prénom manquant' : 'Nom manquant') : 'Nom et prénom manquants');
      if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.email)) errors.push('E-mail invalide');
      if (r.phone && digits(r.phone).length < 8) errors.push('Téléphone invalide');
      if (r.role) { const ro = roleOf(r.role); if (!ro) errors.push(`Rôle inconnu « ${r.role} »`); else if (ro.code === 'owner') errors.push('Rôle Super administrateur interdit à l’import'); else r.role = ro.code; }
      if (r.site && sites.length && !sites.some(s => s.id === r.site || strip(s.name) === strip(r.site))) errors.push(`Site inconnu « ${r.site} »`);
      if (r.contract_type && !CT.includes(strip(r.contract_type))) errors.push(`Contrat inconnu « ${r.contract_type} »`);
      if (r.hired_at && !/^\d{4}-\d{2}-\d{2}$|^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(r.hired_at)) errors.push('Date d’embauche illisible');
      const chk = (k, v, label) => { if (!v) return; if (ex[k].has(v)) dups.push(`${label} déjà enregistré`); if (seen[k].has(v)) dups.push(`${label} en double (ligne ${seen[k].get(v)})`); else seen[k].set(v, r.row_no); };
      chk('m', r.matricule && strip(r.matricule), 'Matricule');
      chk('e', r.email && strip(r.email), 'E-mail');
      chk('p', r.phone && digits(r.phone).length >= 8 && phoneKey(r.phone), 'Téléphone');
      const name = r.full_name || [r.first_name, r.last_name].filter(Boolean).join(' ');
      return { ...r, _name: name, _errors: errors, _dups: dups, _ok: !errors.length && !dups.length };
    });
  }

  async function readFile(file) {
    const name = String(file.name || '').toLowerCase();
    if (name.endsWith('.xlsx')) return toRecords(await parseXlsx(await file.arrayBuffer()));
    if (name.endsWith('.xls')) throw new Error('Ancien format Excel (.xls) : enregistrez le fichier en .xlsx ou en CSV.');
    return toRecords(parseCsv(await file.text()));
  }
  const csvCell = v => { const t = String(v ?? ''); return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const toCsv = rows => '﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n');
  function template() { return toCsv([TEMPLATE_HEAD, ['MAKAYA', 'Grâce', '+242 06 123 45 67', '', 'Caissière', 'Vente', '', 'Caissier', 'CDI', '01/02/2026', '', '']]); }

  const api = { parseCsv, parseXlsx, toRecords, validate, readFile, toCsv, template, phoneKey, strip, COLS, TEMPLATE_HEAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MyraStaffImport = api;
})(typeof window !== 'undefined' ? window : null);
