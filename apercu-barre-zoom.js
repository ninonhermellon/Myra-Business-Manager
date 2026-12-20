/* Aperçu uniquement : ?avant=1 montre la version actuelle (sans correction) pour comparer. */
(() => {
  const avant = new URLSearchParams(location.search).has('avant');
  const note = document.getElementById('apzNote'), sw = document.getElementById('apzSwitch');
  if (avant) {
    note.classList.add('avant');
    note.querySelector('span').textContent = 'Version actuelle : quand vous agrandissez la page, la barre du bas grandit avec elle.';
    sw.textContent = 'Voir la nouvelle version'; sw.href = location.pathname;
    return;
  }
  const s = document.createElement('script'); s.src = 'js/barre-zoom.js'; document.body.appendChild(s);
})();
