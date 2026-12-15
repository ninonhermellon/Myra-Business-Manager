/* V70 : inscription à la lettre d'information depuis le pied de page du site public.
   L'adresse passe uniquement par la fonction subscribe_newsletter (vérification, anti abus, aucune lecture possible). */
(() => {
  const forms = document.querySelectorAll('form[data-newsletter]');
  if (!forms.length) return;
  const cfg = window.MYRA_CONFIG || {};
  let sb = null;
  const client = () => sb || (window.supabase && cfg.SUPABASE_URL
    ? (sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }))
    : null);
  const valid = v => v.length <= 254 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v);
  forms.forEach(f => {
    const inp = f.querySelector('input[type=email]'), btn = f.querySelector('button[type=submit]'), msg = f.querySelector('.news-msg'), hp = f.querySelector('.news-hp');
    const say = (t, ok) => { msg.textContent = t; msg.classList.toggle('ok', !!ok); msg.classList.toggle('bad', !ok); };
    inp.addEventListener('input', () => { if (inp.getAttribute('aria-invalid')) { inp.removeAttribute('aria-invalid'); say(''); } });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (btn.disabled) return;
      const v = inp.value.trim();
      if (!valid(v)) { inp.setAttribute('aria-invalid', 'true'); say('Saisissez une adresse mail valide, par exemple nom@exemple.com.'); inp.focus(); return; }
      if (hp && hp.value) { f.reset(); say('Merci, votre inscription est enregistrée.', true); return; }
      const c = client();
      if (!c) { say('Inscription impossible pour le moment. Réessayez dans un instant.'); return; }
      btn.disabled = true; btn.setAttribute('aria-busy', 'true');
      try {
        const { data, error } = await c.rpc('subscribe_newsletter', { p_email: v, p_source: f.dataset.newsletter || null });
        if (error) throw error;
        if (data && data.error) { inp.setAttribute('aria-invalid', 'true'); say(data.error); return; }
        f.reset(); say('Merci, votre inscription est enregistrée. À bientôt pour nos nouveautés.', true);
      } catch (err) {
        const m = String(err && err.message || '');
        say(navigator.onLine === false ? 'Pas de connexion Internet. Réessayez une fois connecté.'
          : /Plusieurs inscriptions/.test(m) ? m : 'Votre inscription n’a pas pu être enregistrée. Réessayez dans un instant.');
      } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    });
  });
})();
