/* Page Confidentialité : choix du visiteur pour la mesure d'audience Google.
   V64 (audit) : Google n'est chargé qu'après un accord explicite. Trois états gardés sur l'appareil
   (myra_mesure_audience) : « accord », « refus », ou aucun choix (Google non chargé, bandeau affiché sur la boutique). */
(() => {
  const KEY = 'myra_mesure_audience';
  const state = document.getElementById('maState'), yes = document.getElementById('maAccept'), no = document.getElementById('maRefuse');
  if (!state || !yes || !no) return;
  const read = () => { try { return localStorage.getItem(KEY); } catch (_) { return null; } };
  const LABEL = { accord: 'acceptée sur cet appareil', refus: 'refusée sur cet appareil' };
  const paint = () => {
    const c = read();
    state.innerHTML = `Mesure d’audience Google : <b>${LABEL[c] || 'pas encore choisie (Google n’est pas chargé)'}</b>.`;
    yes.setAttribute('aria-pressed', String(c === 'accord')); no.setAttribute('aria-pressed', String(c === 'refus'));
  };
  const set = v => {
    try { localStorage.setItem(KEY, v); }
    catch (_) { state.textContent = 'Votre navigateur ne permet pas d’enregistrer ce choix (navigation privée ?).'; return; }
    paint();
  };
  yes.onclick = () => set('accord'); no.onclick = () => set('refus');
  paint();
})();
