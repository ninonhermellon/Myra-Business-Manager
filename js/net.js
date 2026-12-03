/* LSM Business Manager — V50 : connexion réelle (avec ou sans Internet)
   Le navigateur se croit « en ligne » dès qu'un Wi-Fi est connecté, même sans Internet (box sans réseau pendant une
   coupure de courant, forfait épuisé…). Ici, « en ligne » veut dire : le serveur répond vraiment.
   - navigator.onLine renvoie l'état réel, pour toute l'application ;
   - les événements « online » / « offline » sont émis quand l'état réel change ;
   - les appels au serveur ne restent jamais bloqués : délai maximal, puis bascule immédiate en mode hors connexion ;
   - un contrôle discret relance la connexion dès qu'Internet revient. */
(function () {
  'use strict';
  const cfg = window.MYRA_CONFIG || {};
  const desc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
  const deviceOnline = () => { try { return desc && desc.get ? desc.get.call(navigator) : true; } catch (_) { return true; } };
  const PROBE_MS = 6000, GET_MS = 15000, WRITE_MS = 30000, UPLOAD_MS = 90000, RETRY_MS = 15000;
  let reachable = true, last = deviceOnline(), probing = null, retryTimer = null, lastOk = 0;
  const inflight = new Set();
  const listeners = new Set();

  const effective = () => deviceOnline() && reachable;
  try { Object.defineProperty(navigator, 'onLine', { configurable: true, get: effective }); } catch (_) {}

  function emit() {
    const now = effective();
    document.documentElement.classList.toggle('is-offline', !now);
    if (now === last) return;
    last = now;
    window.dispatchEvent(new Event(now ? 'online' : 'offline'));
    listeners.forEach(fn => { try { fn(now); } catch (_) {} });
  }
  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (!reachable && deviceOnline()) retryTimer = setTimeout(() => probe(), RETRY_MS);
  }
  function markDown() {
    if (!reachable) return scheduleRetry();
    reachable = false;
    // Les appels en attente sont abandonnés tout de suite : l'application passe aux données de l'appareil,
    // et les ventes / encaissements partent dans la file d'envoi (renvoi sans doublon grâce à leur identifiant).
    inflight.forEach(x => { try { x.ctrl.abort(); } catch (_) {} });
    emit(); scheduleRetry();
  }
  function markUp() { lastOk = Date.now(); clearTimeout(retryTimer); if (!reachable) { reachable = true; emit(); } }

  function probe() {
    if (!deviceOnline()) { emit(); return Promise.resolve(false); }
    if (probing) return probing;
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), PROBE_MS);
    const url = (cfg.SUPABASE_URL || '') + '/auth/v1/health';
    probing = (cfg.SUPABASE_URL ? fetch(url, { method: 'GET', cache: 'no-store', headers: { apikey: cfg.SUPABASE_PUBLISHABLE_KEY || '' }, signal: ctrl.signal })
      .then(() => { markUp(); return true; }, () => { markDown(); return false; })
      : Promise.resolve(true)).finally(() => { clearTimeout(t); probing = null; });
    return probing;
  }

  const netError = msg => Object.assign(new TypeError(msg || 'Failed to fetch'), { offline: true });

  /* fetch utilisé par le client Supabase */
  async function netFetch(input, init) {
    init = init || {};
    const method = String(init.method || (input && input.method) || 'GET').toUpperCase();
    const read = method === 'GET' || method === 'HEAD';
    if (!deviceOnline()) throw netError('Hors connexion');
    if (!reachable) { probe(); throw netError('Serveur injoignable (pas d’Internet)'); }
    const body = init.body;
    const big = body && (body instanceof Blob || body instanceof FormData || body instanceof ArrayBuffer || ArrayBuffer.isView(body));
    const ms = read ? GET_MS : big ? UPLOAD_MS : WRITE_MS;
    const ctrl = new AbortController(); const entry = { ctrl, read }; inflight.add(entry);
    const outer = init.signal; const onOuter = () => ctrl.abort();
    if (outer) { if (outer.aborted) ctrl.abort(); else outer.addEventListener('abort', onOuter, { once: true }); }
    let timedOut = false; const t = setTimeout(() => { timedOut = true; ctrl.abort(); }, ms);
    try {
      const res = await fetch(input, { ...init, signal: ctrl.signal });
      markUp();
      return res;
    } catch (err) {
      if (outer && outer.aborted) throw err; // annulation voulue par l'application
      if (timedOut || !deviceOnline()) markDown(); else if (reachable) probe(); // une erreur isolée ne suffit pas : on vérifie
      throw netError(timedOut ? 'Délai réseau dépassé' : (err && err.message) || 'Failed to fetch');
    } finally {
      clearTimeout(t); inflight.delete(entry); if (outer) outer.removeEventListener('abort', onOuter);
    }
  }

  /* Les événements natifs du navigateur sont remplacés par l'état réel */
  window.addEventListener('offline', e => { if (!e.isTrusted) return; e.stopImmediatePropagation(); emit(); }, true);
  window.addEventListener('online', e => { if (!e.isTrusted) return; e.stopImmediatePropagation(); reachable = false; probe(); }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (!reachable || Date.now() - lastOk > 60000)) probe(); });

  window.MyraNet = {
    fetch: netFetch,
    probe,
    online: effective,
    deviceOnline,
    isNetworkError: err => !!(err && (err.offline || err.name === 'AbortError' || err.name === 'TimeoutError' || err.name === 'AuthRetryableFetchError' || err.status === 0 ||
      /failed to fetch|fetch failed|networkerror|network request failed|load failed|hors connexion|injoignable|délai réseau|timeout/i.test(String(err.message || err.details || '')))),
    onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    _debug: () => ({ device: deviceOnline(), reachable, inflight: inflight.size })
  };
  document.documentElement.classList.toggle('is-offline', !effective());
  if (deviceOnline()) probe();
})();
