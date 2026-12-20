-- Myra V91 : texte de livraison de la boutique (réglages de la boutique). Les prix par zone sont fixes et affichés :
-- la phrase « Frais de livraison confirmés par WhatsApp. » est remplacée. Rien d'autre ne change.
update public.shop_settings
   set delivery_info = replace(delivery_info, 'Frais de livraison confirmés par WhatsApp.', 'Les frais de livraison dépendent de votre quartier et se règlent au livreur.'),
       updated_at = now()
 where delivery_info like '%Frais de livraison confirmés par WhatsApp.%';
-- Retour arrière :
-- update public.shop_settings set delivery_info = replace(delivery_info, 'Les frais de livraison dépendent de votre quartier et se règlent au livreur.', 'Frais de livraison confirmés par WhatsApp.') where delivery_info like '%se règlent au livreur.%';
