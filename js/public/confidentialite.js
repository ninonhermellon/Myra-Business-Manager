/* Page Confidentialité : choix du visiteur pour la mesure d'audience (Google).
   Le choix est gardé sur l'appareil ; js/public/gtag.js le lit avant le chargement de Google Tag Manager. */
(() => {
  const KEY = 'myra_mesure_audience';
  const state = document.getElementById('maState'), btn = document.getElementById('maToggle');
  if (!state || !btn) return;
  const read = () => { try { return localStorage.getItem(KEY) === 'refus'; } catch (_) { return false; } };
  const paint = () => {
    const refus = read();
    state.innerHTML = `Mesure d'audience : <b>${refus ? 'refusée sur cet appareil' : 'acceptée'}</b>.`;
    btn.innerHTML = `<i class="fa-solid fa-chart-simple" aria-hidden="true"></i> ${refus ? 'Accepter la mesure d’audience' : 'Refuser la mesure d’audience'}`;
    btn.setAttribute('aria-pressed', String(refus));
  };
  btn.onclick = () => {
    try { if (read()) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'refus'); }
    catch (_) { state.textContent = 'Votre navigateur ne permet pas d’enregistrer ce choix (navigation privée ?).'; return; }
    paint();
  };
  paint();
})();
