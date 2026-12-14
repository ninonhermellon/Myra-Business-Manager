// V55 : la commande de la boutique se fait en étapes dans une fenêtre modale
// (Réception → Quartier → Coordonnées → Paiement → Récapitulatif). Aides communes aux tests.
// step() va à une étape par la barre d'étapes : vers l'avant, la boutique vérifie d'abord les étapes intermédiaires
// et s'arrête sur la première incomplète, avec son message dans #formErr (comme un vrai client).
const step = async (p, id) => { const b = await p.$(`#ckSteps [data-goto="${id}"]`); if (!b) return false; await b.click(); await p.waitForTimeout(150); return true; };
// send() : aller au récapitulatif puis « Envoyer ma commande » (si une étape est incomplète, on reste sur son message)
// Audit V64 : un envoi moins de 3 secondes après l'ouverture est pris pour un robot ; la boutique demande alors
// d'appuyer de nouveau. Le test fait comme un client : il attend un peu et appuie une seconde fois.
const send = async p => {
  await step(p, 'recap'); if (!(await p.isVisible('#sendOrder'))) return;
  await p.click('#sendOrder'); await p.waitForTimeout(120);
  if (await p.isVisible('#formErr') && /appuyez de nouveau/.test(await p.textContent('#formErr'))) { await p.waitForTimeout(3100); await p.click('#sendOrder'); }
};
// zone() : choisir un quartier (pastille) à l'étape « Quartier »
const zone = async (p, name) => { await step(p, 'zone'); await p.check(`[name=zone][value="${name}"]`); await p.waitForTimeout(150); };
// zone1() : premier quartier proposé, seulement si l'étape « Quartier » existe (livraison avec zones)
const zone1 = async p => { if (!(await step(p, 'zone'))) return; const r = await p.$('[name=zone]:not([value="__other"])'); if (r) { await r.check(); await p.waitForTimeout(150); } };
// pay() : choisir un moyen de paiement à l'étape « Paiement »
const pay = async (p, value) => { await step(p, 'pay'); await p.check(`[name=pay][value="${value}"]`); await p.waitForTimeout(200); };
module.exports = { step, send, zone, zone1, pay };
