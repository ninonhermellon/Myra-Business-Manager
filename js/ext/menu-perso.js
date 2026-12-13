/* LSM Business Manager V63, menu personnalisé (par utilisateur) :
   « Mes écrans » en haut du menu (5 écrans épinglés au plus), écrans masqués pour raccourcir le menu,
   rubriques à replier d'un geste. Rien n'est supprimé : un écran masqué reste ouvert à votre rôle,
   joignable par la recherche (Ctrl K) et réaffichable à tout moment avec « Personnaliser le menu ».
   Les choix sont gardés dans la base (table user_ui_prefs, chacun ne lit que les siens) et sur l'appareil,
   pour un menu identique hors connexion. */
(() => {
  const X = window.MyraX, { A, esc } = X;
  const MAX_PINS = 5;
  const KEY = uid => 'myra_menu_prefs:' + uid;
  const clean = p => {
    const ok = id => typeof id === 'string' && /^[a-z0-9_]{1,40}$/.test(id);
    const pins = [...new Set((Array.isArray(p?.pins) ? p.pins : []).filter(ok))].slice(0, MAX_PINS);
    const hidden = [...new Set((Array.isArray(p?.hidden) ? p.hidden : []).filter(ok))].filter(id => !pins.includes(id)).slice(0, 200);
    return { pins, hidden };
  };
  const uid = () => A()?.state.user?.id || '';
  function readLocal() { try { return clean(JSON.parse(localStorage.getItem(KEY(uid())) || '{}')); } catch (_) { return clean({}); } }
  function writeLocal(p) { try { localStorage.setItem(KEY(uid()), JSON.stringify(p)); } catch (_) {} }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /* Choix faits hors connexion : envoyés à la base au retour du réseau, jamais écrasés par l'ancienne version. */
  const DIRTY = () => 'myra_menu_dirty:' + uid();
  const dirty = v => { try { if (v === undefined) return localStorage.getItem(DIRTY()) === '1'; if (v) localStorage.setItem(DIRTY(), '1'); else localStorage.removeItem(DIRTY()); } catch (_) {} return false; };

  /* Écrans que cet utilisateur peut ouvrir, dans l'ordre du menu. */
  function pages(app) {
    const out = [];
    for (const g of app.groups) for (const [id, label, ico] of g.items) if (app.canSee(id) && !out.some(x => x.id === id)) out.push({ id, label, ico, group: g.label });
    return out;
  }

  /* Lecture de la base, une fois par utilisateur et par ouverture de l'application. */
  let fetchedFor = '';
  async function pull(app) {
    const id = uid(); if (!id || fetchedFor === id || !navigator.onLine) return; fetchedFor = id;
    try {
      const { data, error } = await app.sb.from('user_ui_prefs').select('menu').eq('user_id', id).maybeSingle();
      if (error) return;
      if (dirty()) { await push(app, readLocal()); dirty(false); return; }
      if (!data) { const local = readLocal(); if (local.pins.length || local.hidden.length) push(app, local).catch(() => {}); return; }
      const remote = clean(data.menu);
      if (!same(remote, readLocal())) { writeLocal(remote); app.renderNav?.(); }
    } catch (_) {}
  }
  async function push(app, prefs) {
    const { error } = await app.sb.from('user_ui_prefs').upsert({ user_id: uid(), menu: prefs, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw error;
  }

  /* Après chaque affichage du menu : section « Mes écrans », écrans masqués, bouton « Personnaliser ». */
  X.on('navRendered', nav => {
    const app = A(); if (!nav || !app?.state.user) return;
    pull(app);
    const prefs = readLocal(), all = pages(app), cur = app.state.page;
    const pinned = prefs.pins.map(id => all.find(p => p.id === id)).filter(Boolean);
    if (pinned.length) {
      nav.insertAdjacentHTML('afterbegin', `<div class="nav-section nav-pins" data-group="MES ÉCRANS"><div class="nav-pins-head">Mes écrans</div><div class="nav-items">${pinned.map(p => `<button type="button" class="nav-item ${cur === p.id ? 'active' : ''}" data-pin-page="${esc(p.id)}" ${cur === p.id ? 'aria-current="page"' : ''}><i class="fa-solid ${esc(p.ico)}" aria-hidden="true"></i><span>${esc(p.label)}</span></button>`).join('')}</div></div>`);
      nav.querySelectorAll('[data-pin-page]').forEach(b => b.addEventListener('click', () => { app.navigate(b.dataset.pinPage); document.getElementById('sidebar')?.classList.remove('open'); document.body.classList.remove('nav-open'); }));
    }
    let masked = 0;
    nav.querySelectorAll('.nav-section:not(.nav-pins) .nav-item[data-page]').forEach(b => {
      const hide = prefs.hidden.includes(b.dataset.page) && b.dataset.page !== cur;
      if (hide) { b.hidden = true; masked++; }
    });
    nav.querySelectorAll('.nav-section:not(.nav-pins)').forEach(sec => { if (![...sec.querySelectorAll('.nav-item')].some(b => !b.hidden)) sec.hidden = true; });
    nav.insertAdjacentHTML('beforeend', `<button type="button" class="nav-custom" id="navCustom"><i class="fa-solid fa-sliders" aria-hidden="true"></i><span>Personnaliser le menu${masked ? ` <small>(${masked} masqué${masked > 1 ? 's' : ''})</small>` : ''}</span></button>`);
    nav.querySelector('#navCustom').addEventListener('click', () => { document.getElementById('sidebar')?.classList.remove('open'); document.body.classList.remove('nav-open'); openEditor(app); });
  });

  /* Fenêtre « Personnaliser le menu ». */
  function openEditor(app) {
    let draft = readLocal();
    const all = pages(app);
    const m = X.modal('Personnaliser le menu', '<div id="mpBody"></div>',
      '<button type="button" class="btn light" id="mpReset">Menu d’origine</button><button type="button" class="btn light" data-close>Annuler</button><button type="button" class="btn primary" id="mpSave"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Enregistrer</button>',
      { sub: 'Vos choix ne changent que votre menu. Aucun écran n’est supprimé.' });
    const body = m.el.querySelector('#mpBody');
    const draw = () => {
      const pinned = draft.pins.map(id => all.find(p => p.id === id)).filter(Boolean);
      const groups = [...new Set(all.map(p => p.group))];
      body.innerHTML = `<section class="mp-pins"><h4>Mes écrans <small class="muted">(${pinned.length} sur ${MAX_PINS})</small></h4>
          ${pinned.length ? `<ol>${pinned.map((p, i) => `<li data-id="${esc(p.id)}"><i class="fa-solid ${esc(p.ico)}" aria-hidden="true"></i><span>${esc(p.label)}</span>
            <button type="button" class="icon-action" data-up ${i ? '' : 'disabled'} aria-label="Monter ${esc(p.label)}"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="icon-action" data-unpin aria-label="Retirer ${esc(p.label)} de Mes écrans"><i class="fa-solid fa-xmark"></i></button></li>`).join('')}</ol>`
            : '<p class="muted small">Épinglez jusqu’à 5 écrans que vous ouvrez tous les jours : ils s’affichent tout en haut du menu.</p>'}</section>
        <p class="muted small">Étoile : épingler en haut du menu. Œil : afficher ou masquer l’écran dans le menu (il reste joignable par la recherche).</p>
        ${groups.map(g => `<section class="mp-group"><h4>${esc(g)}</h4>${all.filter(p => p.group === g).map(p => {
          const pin = draft.pins.includes(p.id), hid = draft.hidden.includes(p.id);
          return `<div class="mp-row ${hid ? 'is-hidden' : ''}" data-id="${esc(p.id)}"><i class="fa-solid ${esc(p.ico)}" aria-hidden="true"></i><span>${esc(p.label)}</span>
            <button type="button" class="icon-action ${pin ? 'on' : ''}" data-pin aria-pressed="${pin}" aria-label="${pin ? 'Désépingler' : 'Épingler'} ${esc(p.label)}" ${!pin && draft.pins.length >= MAX_PINS ? 'disabled title="5 écrans épinglés au plus"' : ''}><i class="fa-${pin ? 'solid' : 'regular'} fa-star"></i></button>
            <button type="button" class="icon-action" data-hide aria-pressed="${hid}" aria-label="${hid ? 'Afficher' : 'Masquer'} ${esc(p.label)}" ${pin ? 'disabled title="Un écran épinglé reste visible"' : ''}><i class="fa-solid fa-eye${hid ? '-slash' : ''}"></i></button></div>`;
        }).join('')}</section>`).join('')}
        <section class="mp-fold"><button type="button" class="btn light sm" id="mpFold"><i class="fa-solid fa-angles-up" aria-hidden="true"></i> Replier toutes les rubriques</button>
          <small class="muted">Seule la rubrique de l’écran ouvert reste dépliée.</small></section>`;
    };
    draw();
    body.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      const id = b.closest('[data-id]')?.dataset.id;
      if (b.id === 'mpFold') { try { localStorage.removeItem('myra_nav_open'); } catch (_) {} app.renderNav?.(); return app.toast('Rubriques repliées.'); }
      if (!id) return;
      if (b.hasAttribute('data-pin')) {
        if (draft.pins.includes(id)) draft.pins = draft.pins.filter(x => x !== id);
        else if (draft.pins.length < MAX_PINS) { draft.pins.push(id); draft.hidden = draft.hidden.filter(x => x !== id); }
      } else if (b.hasAttribute('data-unpin')) draft.pins = draft.pins.filter(x => x !== id);
      else if (b.hasAttribute('data-up')) { const i = draft.pins.indexOf(id); if (i > 0) [draft.pins[i - 1], draft.pins[i]] = [draft.pins[i], draft.pins[i - 1]]; }
      else if (b.hasAttribute('data-hide')) draft.hidden = draft.hidden.includes(id) ? draft.hidden.filter(x => x !== id) : [...draft.hidden, id];
      draft = clean(draft); draw();
    });
    const save = async prefs => {
      prefs = clean(prefs); writeLocal(prefs); app.renderNav?.(); m.close();
      if (!navigator.onLine) { dirty(true); return app.toast('Menu enregistré sur cet appareil. Il sera gardé pour votre compte au retour de la connexion.'); }
      try { await push(app, prefs); dirty(false); app.toast('Menu enregistré.'); }
      catch (err) { fetchedFor = ''; if (!X.isMissing(err)) dirty(true); app.toast(X.isMissing(err) ? 'Menu enregistré sur cet appareil.' : 'Menu enregistré sur cet appareil. ' + X.explain(err), !X.isMissing(err)); }
    };
    m.el.querySelector('#mpSave').onclick = () => save(draft);
    m.el.querySelector('#mpReset').onclick = () => save({ pins: [], hidden: [] });
  }

  /* Hors connexion puis retour du réseau : on renvoie le menu de l'appareil s'il diffère. */
  window.addEventListener('online', () => { fetchedFor = ''; });
  window.MyraMenu = { openEditor: () => openEditor(A()), read: readLocal, MAX_PINS };
})();
