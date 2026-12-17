/* APERÇU V87 SEULEMENT, jamais en production : faux client Supabase.
   Lectures : copie du catalogue public du 17/12/2026. Écritures : rien n'est envoyé. */
(function () {
  const CAT = {
    shop: { open: true, pickup: false, card: false, saspay: [], cash_on_delivery: true, min_order: 1500, free_delivery_from: 30000,
      delivery: 'Les commandes peuvent se faire à n’importe quel moment de la journée. Celles passées entre 18 h et 5 h sont livrées le lendemain à la première heure, après confirmation de la commande. Frais de livraison confirmés par WhatsApp.',
      whatsapp: '+242069007022', headline: 'Le secret de nos marmites', announcement: 'Livraison gratuite à partir de 30.000 FCFA',
      intro: 'Nous vous proposons une marinade universelle, une préparation 100% naturelle, conçue pour apporter une saveur authentique à vos plats.',
      hours: 'Du lundi au samedi, de 07 h 00 à 17 h 30',
      hero_image: 'https://fvpvfmlmszcoyhjlgago.supabase.co/storage/v1/object/public/myra-products/ae636736-befa-4faf-b191-cf6b7c952d83/boutique-accueil-1795865072293.png' },
    company: { name: 'Les saveurs de Myra', phone: '+242069007022', address: 'Centre-ville, Brazzaville', currency: 'FCFA' },
    zones: [
      { name: 'Zone A', fee: 1000, color: 'green', delay: 'en 2 heures', areas: ['Bacongo', 'Batignolle', 'Bifouti', 'Centre-ville', "Château d'eau Sud", 'La Poudrière', 'Makélékélé', 'Moungali', 'Ouenzé', 'Plateau', 'Poto-Poto', 'Rond-point Mouhoumi', 'Total'] },
      { name: 'Zone B', fee: 1500, color: 'orange', delay: 'en 4 heures', areas: ['Kingouari', 'Kinsoundi', 'La Base', 'La Tiémé', 'Massina', 'Matour', 'Mazala', 'Mfilou', 'Mikalou', 'Moukondo', 'Mpila', 'Petit Chose', 'PK', 'Talangaï'] },
      { name: 'Zone C', fee: 2000, color: 'red', delay: 'en 6 heures', areas: ["Château d'eau Nord", 'Kombo', 'Lycée', 'Madibou', 'Makabandilou', 'Manianga', 'Massengo', 'Ngamakosso', 'Rage', 'Sadelmi', 'Soprogie'] }],
    promos: [], popular: ['f399056f-7041-4409-911e-74918b9fa324'],
    categories: [{ id: 'c7aa0bb0-fc11-4a58-8a21-4a97b5729fda', name: 'Marinade Universelle', count: 1,
      image: 'https://fvpvfmlmszcoyhjlgago.supabase.co/storage/v1/object/public/myra-products/ae636736-befa-4faf-b191-cf6b7c952d83/5394bada-f118-4574-8c18-483fa92561f4.jpg' }],
    products: [{ id: 'f399056f-7041-4409-911e-74918b9fa324', name: 'Marinade Universelle 500g', unit: 'Pot', price: 1500, available: true, is_new: true,
      category_id: 'c7aa0bb0-fc11-4a58-8a21-4a97b5729fda',
      image: 'https://fvpvfmlmszcoyhjlgago.supabase.co/storage/v1/object/public/myra-products/ae636736-befa-4faf-b191-cf6b7c952d83/5394bada-f118-4574-8c18-483fa92561f4.jpg' }]
  };
  const blocked = { data: null, error: { message: 'Aperçu : rien n’est enregistré.' } };
  const ok = d => Promise.resolve({ data: d, error: null });
  const q = () => { const p = Promise.resolve({ data: [], error: null }); const c = new Proxy(function () {}, { get: (t, k) => k === 'then' ? p.then.bind(p) : () => c, apply: () => c }); return c; };
  const client = {
    rpc: name => name === 'get_public_catalog' ? ok(CAT) : /^get_/.test(name) ? ok([]) : Promise.resolve(blocked),
    from: () => q(),
    functions: { invoke: () => Promise.resolve(blocked) },
    auth: { getSession: () => ok({ session: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) }
  };
  window.supabase = { createClient: () => client };
})();
