const tidy = v => String(v == null ? '' : v)
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[ \t]*·[ \t]*/g, ', ').replace(/ ✔| ✖/g, '').replace(/^[ \t,]+|[ \t,]+$/gm, '').replace(/ {2,}/g, ' ').trim();
const cases=[['📊 Résumé du jour · 0 FCFA','Résumé du jour, 0 FCFA'],['🧽 Nettoyage du jour','Nettoyage du jour'],['⚠️ Écart de caisse','Écart de caisse'],
['0 vente(s) · encaissé 0 FCFA\n0 commande(s) à livrer demain','0 vente(s), encaissé 0 FCFA\n0 commande(s) à livrer demain'],['Billy · 7 500 FCFA · Zone C','Billy, 7 500 FCFA, Zone C'],['🛠️ Panne : four','Panne : four'],['Paiement vérifié ✔','Paiement vérifié'],['↩️ Retour client R1','Retour client R1'],['a\n\nb','a\n\nb']];
let ok=0;for(const [a,b] of cases){const r=tidy(a);if(r===b)ok++;else console.log('FAIL',JSON.stringify(a),'=>',JSON.stringify(r))}console.log(ok+'/'+cases.length)
