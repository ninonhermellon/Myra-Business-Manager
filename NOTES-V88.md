# V88 : délais de livraison par zone (17/12/2026)
Ses mots : Zone A en 2 heures, Zone B en 4 heures, Zone C en 6 heures ; commandes à toute heure, celles passées entre 18 h et 5 h livrées le lendemain à la première heure après confirmation.
- Données (sur son accord) : delivery_zones.delay « en 2 heures », « en 4 heures », « en 6 heures » ; shop_settings.delivery_info nouveau texte (étape 4 « Livraison » et FAQ « Quand vais-je recevoir ma commande ? »). Script myra_v88_delais.sql, retour arrière myra_v88_rollback.sql.
- Code : la pastille met la première lettre du délai en majuscule (« En 2 heures »). sw.js v82.
