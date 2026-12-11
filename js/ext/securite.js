/* LSM Business Manager V39, Validation en deux étapes (code à 6 chiffres d'une application d'authentification :
   Google Authenticator, Microsoft Authenticator…). Le serveur refuse tout accès aux données tant que le code n'a pas été saisi. */
(() => {
  const X = window.MyraX, { A, esc } = X;
  const sb = () => A()?.sb;

  window.MyraMFA = {
    async needsCode() {
      const { data, error } = await sb().auth.mfa.getAuthenticatorAssuranceLevel();
      if (error || !data) return false;
      return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
    },
    ask(done) {
      const app = A(); document.querySelector('.splash')?.classList.add('hidden'); document.getElementById('splash')?.classList.add('hidden');
      document.getElementById('appView')?.classList.add('hidden'); document.getElementById('authView')?.classList.remove('hidden');
      const login = document.getElementById('loginForm'); login?.classList.add('hidden');
      let box = document.getElementById('mfaBox');
      if (!box) { box = document.createElement('form'); box.id = 'mfaBox'; box.className = 'stack mfa-box'; login?.insertAdjacentElement('afterend', box) || document.getElementById('authView').appendChild(box); }
      box.classList.remove('hidden');
      box.innerHTML = `<p class="mfa-ico"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i></p><h2>Validation en deux étapes</h2>
        <p class="muted">Ouvrez votre application d’authentification et saisissez le code à 6 chiffres affiché pour « LSM Business Manager ».</p>
        <label for="mfaCode">Code de sécurité<input id="mfaCode" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="123456"></label>
        <button class="btn primary full" type="submit"><i class="fa-solid fa-unlock" aria-hidden="true"></i> Valider</button>
        <button class="btn light full" type="button" id="mfaOut">Changer de compte</button><p class="auth-message" id="mfaMsg" role="status"></p>`;
      box.querySelector('#mfaCode').focus();
      box.querySelector('#mfaOut').onclick = async () => { await sb().auth.signOut().catch(() => {}); box.classList.add('hidden'); login?.classList.remove('hidden'); app.showAuth?.('Vous êtes déconnecté.'); };
      box.onsubmit = async e => {
        e.preventDefault(); const code = box.elements.code.value.trim(); const msg = box.querySelector('#mfaMsg'); const b = box.querySelector('[type=submit]'); b.disabled = true;
        try {
          const { data: f } = await sb().auth.mfa.listFactors(); const factor = (f?.totp || []).find(x => x.status === 'verified');
          if (!factor) throw new Error('Aucune application d’authentification enregistrée.');
          const { error } = await sb().auth.mfa.challengeAndVerify({ factorId: factor.id, code });
          if (error) throw error;
          box.classList.add('hidden'); login?.classList.remove('hidden'); done();
        } catch (err) { msg.textContent = /invalid|expired|code/i.test(err.message || '') ? 'Code incorrect ou expiré. Réessayez avec le nouveau code.' : (err.message || 'Validation impossible.'); msg.style.color = '#D11A05'; box.elements.code.select(); }
        finally { b.disabled = false; }
      };
    }
  };

  /* Activation : QR code à scanner puis premier code à 6 chiffres */
  async function enroll(after) {
    const app = A();
    const { data: old } = await sb().auth.mfa.listFactors();
    for (const f of (old?.all || []).filter(x => x.status !== 'verified')) await sb().auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
    const { data, error } = await sb().auth.mfa.enroll({ factorType: 'totp', friendlyName: 'LSM Business Manager', issuer: 'LSM Business Manager' });
    if (error) return app.toast(error.message, true);
    const m = X.modal('Activer la validation en deux étapes', `<ol class="mfa-steps"><li>Installez <b>Google Authenticator</b> ou <b>Microsoft Authenticator</b> sur votre téléphone.</li><li>Dans l’application, touchez « + » puis <b>scannez ce QR code</b> :</li></ol>
      <div class="mfa-qr"><img src="${esc(data.totp.qr_code)}" alt="QR code à scanner"></div><p class="muted small">Impossible de scanner ? Saisissez cette clé : <code class="mfa-secret">${esc(data.totp.secret)}</code></p>
      <label class="field">3. Code à 6 chiffres affiché<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Activer</button>', { form: true });
    m.el.onsubmit = async e => {
      e.preventDefault(); const { error: er } = await sb().auth.mfa.challengeAndVerify({ factorId: data.id, code: m.el.elements.code.value.trim() });
      if (er) return app.toast('Code incorrect : vérifiez l’heure de votre téléphone et réessayez.', true);
      m.close(); app.toast('Validation en deux étapes activée'); after?.();
    };
  }

  /* Carte « Validation en deux étapes » dans Mon profil */
  X.on('profile', async host => {
    const app = A(); if (!host || !navigator.onLine) return;
    const card = document.createElement('section'); card.className = 'card mfa-card'; card.id = 'pfMfa';
    host.appendChild(card);
    const draw = async () => {
      const { data } = await sb().auth.mfa.listFactors(); const on = (data?.totp || []).find(x => x.status === 'verified');
      const boss = ['owner', 'admin'].includes(app.state.profile?.role);
      card.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-shield-halved"></i> Validation en deux étapes</h3><span class="tm-state ${on ? 'on' : 'off'}">${on ? 'Activée' : 'Désactivée'}</span></div>
        <p class="muted">${on ? 'À chaque nouvelle connexion, un code à 6 chiffres de votre application d’authentification vous est demandé. Même avec votre mot de passe, personne ne peut entrer sans votre téléphone.' : 'Protégez votre compte : en plus du mot de passe, un code à 6 chiffres (Google Authenticator, Microsoft Authenticator…) sera demandé à chaque nouvelle connexion.' + (boss ? ' <b>Fortement recommandé pour le compte propriétaire.</b>' : '')}</p>
        <div class="actions">${on && app.state.profile?.role === 'owner' ? '<p class="muted small">Obligatoire pour le compte propriétaire.</p>' : on ? '<button type="button" class="btn light" id="mfaOff"><i class="fa-solid fa-lock-open"></i> Désactiver</button>' : '<button type="button" class="btn primary" id="mfaOn"><i class="fa-solid fa-shield-halved"></i> Activer</button>'}</div>`;
      card.querySelector('#mfaOn')?.addEventListener('click', () => enroll(draw));
      card.querySelector('#mfaOff')?.addEventListener('click', async () => {
        if (!confirm('Désactiver la validation en deux étapes ? Votre compte sera protégé par le mot de passe seul.')) return;
        const { error } = await sb().auth.mfa.unenroll({ factorId: on.id }); if (error) return app.toast(error.message, true);
        await sb().auth.refreshSession().catch(() => {}); app.toast('Validation en deux étapes désactivée.'); draw();
      });
    };
    draw();
  });
  /* V62 : validation en deux étapes obligatoire pour le compte propriétaire.
     À la connexion, s'il n'a pas encore d'application d'authentification, l'activation lui est demandée.
     Il peut la repousser trois fois au plus (le temps d'installer l'application), puis elle devient obligatoire. */
  const DEFER_KEY = 'myra_mfa_defer';
  let mfaChecked = false;
  async function requireOwnerMfa() {
    const app = A(); if (mfaChecked || !navigator.onLine || app?.state?.profile?.role !== 'owner') return;
    if (document.querySelector('#modalRoot .modal')) return; /* jamais par-dessus une saisie en cours */
    mfaChecked = true;
    let on = false; try { const { data } = await sb().auth.mfa.listFactors(); on = (data?.totp || []).some(x => x.status === 'verified'); } catch (_) { return; }
    if (on) return;
    let left = 3; try { left = Math.max(0, 3 - Number(localStorage.getItem(DEFER_KEY) || 0)); } catch (_) {}
    const m = X.modal('Protégez votre compte propriétaire', `<p>Votre compte donne accès à toute l’entreprise : ventes, caisse, équipe et comptabilité. La validation en deux étapes est désormais obligatoire pour ce compte.</p>
      <p>À chaque nouvelle connexion, en plus du mot de passe, l’application vous demandera un code à 6 chiffres affiché par <b>Google Authenticator</b> ou <b>Microsoft Authenticator</b> sur votre téléphone. Cela prend deux minutes.</p>
      ${left ? `<p class="muted small">Vous pouvez repousser encore ${left} fois, le temps d’installer l’application.</p>` : '<p class="muted small">L’activation ne peut plus être repoussée.</p>'}`,
      `${left ? '<button type="button" class="btn light" id="mfaLater">Plus tard</button>' : ''}<button type="button" class="btn primary" id="mfaNow"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Activer maintenant</button>`);
    m.el.querySelector('#mfaLater')?.addEventListener('click', () => { try { localStorage.setItem(DEFER_KEY, String(Number(localStorage.getItem(DEFER_KEY) || 0) + 1)); } catch (_) {} m.close(); });
    m.el.querySelector('#mfaNow')?.addEventListener('click', () => { m.close(); enroll(() => { try { localStorage.removeItem(DEFER_KEY); } catch (_) {} }); });
    if (!left) { mfaChecked = false; m.el.querySelector('[data-close]')?.remove(); const bd = m.el.closest('.modal-backdrop'); if (bd) bd.dataset.locked = '1'; }
  }
  /* Fenêtre obligatoire : un clic à côté ne la ferme pas */
  document.addEventListener('mousedown', e => { if (e.target?.dataset?.locked === '1') e.stopPropagation(); }, true);
  window.addEventListener('myra:navigate', () => setTimeout(requireOwnerMfa, 600));
})();
