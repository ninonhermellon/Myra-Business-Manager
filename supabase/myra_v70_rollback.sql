-- Retour arrière de la V70 (lettre d'information). Efface aussi la liste des inscrits.
drop function if exists public.subscribe_newsletter(text, text);
drop table if exists public.newsletter_subscribers;
