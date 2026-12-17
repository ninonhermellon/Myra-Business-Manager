# V89 : flash du téléphone dans le scanner (17/12/2026)
Sa demande : pouvoir allumer le flash pendant les inventaires de nuit (« Scanner pour l’inventaire »).
- js/ext/core.js : fonction torch() partagée (MyraX.torch). Bouton « Allumer le flash » posé sur l’image de la caméra, seulement si le téléphone et le navigateur le permettent (getCapabilities().torch) ; sinon une phrase l’explique. Le flash s’éteint à la fermeture.
- Utilisé par tous les scanners qui passent par MyraX.scan (inventaire, recherche de produit) et par la lecture continue de la caisse rapide.
- css/design.css : style du bouton (vert sombre translucide, or quand le flash est allumé). sw.js v83.
- Aucune donnée touchée.
