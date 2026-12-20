/* LSM Business Manager V92, écran de connexion en deux panneaux et réinitialisation du mot de passe.
   La connexion elle même reste gérée par app.js (signInWithPassword, boot, validation en deux étapes).
   Ce fichier ajoute : changement de vue, demande du lien (resetPasswordForEmail) et choix du nouveau mot de passe (updateUser). */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const app = () => window.MyraApp;
  const KEY = 'myra_recovery', KEY_ERR = 'myra_recovery_error';
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (_) { return null; } }, del: k => { try { sessionStorage.removeItem(k); } catch (_) { } } };

  const msg = (text, kind = '') => { const m = $('#authMessage'); if (!m) return; m._mine = true; m.textContent = text || ''; m.style.color = ''; m.dataset.kind = kind; };
  /* Les messages écrits par app.js (connexion) reprennent le style neutre ; app.js colore lui même les erreurs */
  const box = $('#authMessage');
  if (box && 'MutationObserver' in window) new MutationObserver(() => { if (box._mine) box._mine = false; else delete box.dataset.kind; }).observe(box, { childList: true, characterData: true, subtree: true });

  function setView(v) {
    document.querySelectorAll('#authView [data-view]').forEach(el => el.classList.toggle('hidden', el.dataset.view !== v));
    $('#mfaBox')?.classList.add('hidden');
    $('#authView')?.setAttribute('data-current', v);
    msg('');
    const first = { login: $('#email')?.value ? '#password' : '#email', forgot: '#forgotEmail', newpw: '#newPw' }[v];
    setTimeout(() => { const el = first && $(first); if (el && matchMedia('(min-width: 900px)').matches) el.focus(); }, 30);
  }

  const cleanUrl = () => { try { history.replaceState(null, '', location.pathname); } catch (_) { } };
  const year = $('#authYear'); if (year) year.textContent = new Date().getFullYear();

  /* ---------- Boutons de changement de vue ---------- */
  document.querySelectorAll('#authView [data-goto-view]').forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.gotoView;
    if (v === 'forgot') { const f = $('#forgotEmail'), e = $('#email'); if (f && e && !f.value) f.value = e.value.trim(); }
    setView(v);
  }));

  /* ---------- Afficher ou masquer les mots de passe du formulaire de réinitialisation ---------- */
  document.querySelectorAll('#authView [data-toggle-for]').forEach(btn => btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.toggleFor); if (!input) return;
    const show = input.type === 'password'; input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    btn.innerHTML = `<i class="fa-regular ${show ? 'fa-eye-slash' : 'fa-eye'}" aria-hidden="true"></i>`;
    input.focus();
  }));

  /* ---------- Demande du lien ---------- */
  const isMail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  $('#forgotForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const sb = app()?.sb, email = ($('#forgotEmail').value || '').trim(), btn = $('#forgotBtn'), label = btn?.querySelector('span');
    if (!sb) return msg('Service indisponible pour le moment. Réessayez dans un instant.', 'error');
    if (!isMail(email)) { msg('Saisissez une adresse électronique valide.', 'error'); $('#forgotEmail').focus(); return; }
    if (!navigator.onLine) return msg('Une connexion Internet est nécessaire pour recevoir le lien.', 'error');
    btn.disabled = true; btn.classList.add('loading'); if (label) label.textContent = 'Envoi en cours…';
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      if (error) {
        const m = String(error.message || '');
        if (/rate limit|too many|security purposes|seconds/i.test(m)) msg('Un lien vient déjà d’être demandé. Patientez une minute avant de recommencer.', 'error');
        else msg('Le lien n’a pas pu être envoyé. Vérifiez l’adresse puis réessayez.', 'error');
        return;
      }
      msg('Si un compte existe pour cette adresse, un lien vient de vous être envoyé. Pensez à regarder dans les courriers indésirables. Le lien est valable une heure.', 'ok');
      try { localStorage.setItem('myra_last_email', email); } catch (_) { }
    } catch (err) {
      msg('Envoi impossible : vérifiez votre accès Internet.', 'error');
    } finally { btn.disabled = false; btn.classList.remove('loading'); if (label) label.textContent = 'Recevoir le lien'; }
  });

  /* ---------- Choix du nouveau mot de passe ---------- */
  const rules = pw => ({ len: pw.length >= 8, mix: /\d/.test(pw) && /[a-z]/i.test(pw) });
  const refreshRules = () => {
    const pw = $('#newPw')?.value || '', pw2 = $('#newPw2')?.value || '', r = rules(pw);
    Object.entries(r).forEach(([k, ok]) => {
      const li = document.querySelector(`#authView [data-rule="${k}"]`); if (!li) return;
      li.classList.toggle('ok', ok);
      li.querySelector('i').className = ok ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle';
    });
    const b = $('#newPwBtn'); if (b) b.disabled = !(r.len && r.mix && pw2.length > 0);
  };
  $('#newPw')?.addEventListener('input', refreshRules);
  $('#newPw2')?.addEventListener('input', refreshRules);

  async function savePassword(e) {
    e?.preventDefault();
    const sb = app()?.sb, pw = $('#newPw').value, pw2 = $('#newPw2').value, btn = $('#newPwBtn'), label = btn?.querySelector('span');
    const r = rules(pw);
    if (!r.len || !r.mix) return msg('Choisissez au moins 8 caractères avec des lettres et des chiffres.', 'error');
    if (pw !== pw2) { msg('Les deux mots de passe ne sont pas identiques.', 'error'); $('#newPw2').focus(); return; }
    btn.disabled = true; btn.classList.add('loading'); if (label) label.textContent = 'Enregistrement…';
    try {
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) {
        const m = String(error.message || '');
        if (/aal2|mfa/i.test(m) && window.MyraMFA) return window.MyraMFA.ask(() => { setView('newpw'); $('#newPw').value = pw; $('#newPw2').value = pw2; refreshRules(); savePassword(); });
        if (/different from the old|same password|should be different/i.test(m)) return msg('Ce mot de passe est identique à l’ancien. Merci d’en choisir un autre.', 'error');
        if (/session|expired|jwt|not authenticated/i.test(m)) { ss.del(KEY); setView('forgot'); return msg('Le lien a expiré. Vous pouvez demander un nouveau lien ici.', 'error'); }
        if (/weak|password should/i.test(m)) return msg('Ce mot de passe est trop simple. Utilisez davantage de caractères, avec des lettres et des chiffres.', 'error');
        return msg('Le mot de passe n’a pas pu être modifié. Réessayez.', 'error');
      }
      ss.del(KEY); cleanUrl();
      $('#newPwForm').reset(); refreshRules();
      setView('login');
      msg('Votre mot de passe a été modifié. Ouverture de votre espace…', 'ok');
      await app()?.boot();
    } catch (err) {
      msg('Enregistrement impossible : vérifiez votre accès Internet.', 'error');
    } finally { btn.classList.remove('loading'); if (label) label.textContent = 'Enregistrer le mot de passe'; refreshRules(); }
  }
  $('#newPwForm')?.addEventListener('submit', savePassword);

  $('#newPwCancel')?.addEventListener('click', async () => {
    ss.del(KEY); cleanUrl();
    try { await app()?.sb?.auth.signOut(); } catch (_) { }
    setView('login');
  });

  /* ---------- Appelé par boot() avant toute ouverture de l’espace ---------- */
  window.MyraReset = {
    pending: () => !!(ss.get(KEY) || ss.get(KEY_ERR)),
    async start() {
      const A = app(); A?.showAuth?.();
      if (ss.get(KEY_ERR) && !ss.get(KEY)) {
        ss.del(KEY_ERR); cleanUrl(); setView('forgot');
        return msg('Ce lien de réinitialisation n’est plus valable. Vous pouvez en demander un nouveau ici.', 'error');
      }
      let session = null;
      try { const r = await A.sb.auth.getSession(); session = r?.data?.session || null; } catch (_) { }
      if (!session) {
        ss.del(KEY); cleanUrl(); setView('forgot');
        return msg('Ce lien de réinitialisation n’est plus valable. Vous pouvez en demander un nouveau ici.', 'error');
      }
      cleanUrl(); setView('newpw'); refreshRules();
      if (session.user?.email) msg('Compte : ' + session.user.email, 'info');
    }
  };
})();
/* APERÇU SEULEMENT (branche claude/connexion-v92-apercu, jamais en production) : ?apercu=newpw montre le formulaire du nouveau mot de passe */
if (/apercu=newpw/.test(location.search)) setTimeout(() => { document.querySelectorAll('#authView [data-view]').forEach(el => el.classList.toggle('hidden', el.dataset.view !== 'newpw')); const m = document.querySelector('#authMessage'); m.textContent = 'Compte : vous@exemple.com'; m.dataset.kind = 'info'; }, 1500);
