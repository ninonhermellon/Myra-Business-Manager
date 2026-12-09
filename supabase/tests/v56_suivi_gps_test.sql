-- Test de la V56 (suivi GPS) sur la vraie base SANS rien enregistrer :
-- exécuter myra_v56_suivi_gps.sql PUIS ce bloc dans le MÊME envoi (SQL Editor ou outil MCP).
-- Le bloc se termine par une erreur volontaire « RÉSULTATS … » : Postgres annule alors TOUT l'envoi
-- (migration comprise). Rien n'est modifié dans la base ; seuls les résultats s'affichent dans le message d'erreur.
-- La commande de test (dernière commande annulée de la base) n'est modifiée que dans cette transaction annulée.
do $t$
declare r text := ''; v jsonb; n int; ph text; num text;
        drv uuid := (select id from public.profiles where role = 'driver' and is_active order by created_at limit 1);
        own uuid := (select id from public.profiles where role = 'owner' and is_active order by created_at limit 1);
begin
  select o.order_number, c.phone into num, ph from public.customer_orders o join public.customers c on c.id = o.customer_id
   where o.fulfillment = 'delivery' and c.phone is not null order by o.created_at desc limit 1;
  update public.customer_orders set status = 'out_for_delivery', driver_id = drv, delivery_lat = -4.270000, delivery_lng = 15.280000, out_for_delivery_at = now()
   where order_number = num;
  update public.shop_settings set shop_lat = -4.263400, shop_lng = 15.242900;
  r := r || E'\n points avant=' || (select count(*) from public.driver_location_points);

  -- Livreur
  perform set_config('request.jwt.claims', json_build_object('sub', drv, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  v := public.push_driver_position(-4.250000, 15.250000, 12, 6.5, 90);   r := r || E'\n envoi 1=' || v::text;
  v := public.push_driver_position(-4.251000, 15.251000, 12, 6.5, 95);   r := r || E'\n envoi 2 (aussitôt)=' || v::text;
  v := public.push_driver_position(-4.250000, 15.250000, 5000);          r := r || E'\n envoi imprécis=' || v::text;
  begin perform public.push_driver_position(48.85, 2.35); r := r || E'\n hors Congo=ACCEPTÉ (!)'; exception when others then r := r || E'\n hors Congo=refusé (' || sqlerrm || ')'; end;
  select count(*) into n from public.driver_locations;        r := r || E'\n livreur lit driver_locations=' || n || ' (attendu 1)';
  select count(*) into n from public.driver_location_points where profile_id <> drv; r := r || E'\n livreur lit points des autres=' || n || ' (attendu 0)';
  begin insert into public.driver_location_points (profile_id, lat, lng) values (drv, -4.2, 15.2); r := r || E'\n livreur écrit points=ACCEPTÉ (!)'; exception when others then r := r || E'\n livreur écrit points=refusé'; end;
  begin update public.driver_locations set lat = -4.0 where profile_id = drv; get diagnostics n = row_count; r := r || E'\n livreur modifie sa ligne en direct=' || n || ' ligne(s) (attendu 0 : écriture réservée)'; exception when others then r := r || E'\n livreur modifie en direct=refusé'; end;
  begin v := public.get_live_map(); r := r || E'\n carte direction pour livreur=ACCEPTÉ (!)'; exception when others then r := r || E'\n carte direction pour livreur=refusé (' || sqlerrm || ')'; end;
  execute 'reset role';

  -- Propriétaire
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  v := public.get_live_map(60);
  r := r || E'\n carte direction : livreurs=' || jsonb_array_length(v->'drivers') || ' commandes=' || jsonb_array_length(v->'orders')
        || ' boutique=' || coalesce(v->'shop'->>'lat', 'aucune')
        || ' livreur en direct=' || coalesce((select d->>'live' from jsonb_array_elements(v->'drivers') d where d->>'id' = drv::text), '?')
        || ' trace=' || coalesce((select jsonb_array_length(d->'trail')::text from jsonb_array_elements(v->'drivers') d where d->>'id' = drv::text), '?')
        || ' en route=' || coalesce((select d->>'en_route' from jsonb_array_elements(v->'drivers') d where d->>'id' = drv::text), '?');
  select count(*) into n from public.driver_locations;        r := r || E'\n direction lit driver_locations=' || n;
  execute 'reset role';

  -- Client (anonyme)
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  v := public.get_public_tracking(num, ph);
  r := r || E'\n suivi client=' || ((v - 'now' - 'number') #- '{driver,name}' #- '{driver,updated_at}')::text;
  begin v := public.get_public_tracking(num, '060000000'); r := r || E'\n suivi mauvais téléphone=ACCEPTÉ (!)'; exception when others then r := r || E'\n suivi mauvais téléphone=refusé (' || sqlerrm || ')'; end;
  begin perform 1 from public.driver_locations limit 1; r := r || E'\n anonyme lit positions=ACCEPTÉ (!)'; exception when others then r := r || E'\n anonyme lit positions=refusé'; end;
  begin perform 1 from public.driver_location_points limit 1; r := r || E'\n anonyme lit traces=ACCEPTÉ (!)'; exception when others then r := r || E'\n anonyme lit traces=refusé'; end;
  begin perform public.push_driver_position(-4.25, 15.25); r := r || E'\n anonyme envoie position=ACCEPTÉ (!)'; exception when others then r := r || E'\n anonyme envoie position=refusé'; end;
  begin perform public.get_live_map(); r := r || E'\n anonyme carte direction=ACCEPTÉ (!)'; exception when others then r := r || E'\n anonyme carte direction=refusé'; end;
  execute 'reset role';

  -- Trace : point ajouté quand le livreur bouge après 10 min, pas à l'arrêt après 30 s
  update public.driver_location_points set recorded_at = now() - interval '10 minutes' where profile_id = drv;
  n := (select count(*) from public.driver_location_points where profile_id = drv);
  perform set_config('request.jwt.claims', json_build_object('sub', drv, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  perform public.update_driver_location(-4.255000, 15.255000, 10, true);   -- ancienne fonction (V48) : toujours compatible
  execute 'reset role';
  r := r || E'\n point ajouté après déplacement (ancienne fonction)=' || ((select count(*) from public.driver_location_points where profile_id = drv) - n);
  update public.driver_location_points set recorded_at = now() - interval '30 seconds' where profile_id = drv;
  update public.driver_locations set lat = 15e-6 + lat, updated_at = now() where profile_id = drv;   -- ~2 m : à l'arrêt
  r := r || E'\n point ajouté à l''arrêt (2 m, 30 s)=' || ((select count(*) from public.driver_location_points where profile_id = drv) - n - 1) || ' (attendu 0)';

  -- Arrêt du partage : plus de position chez le client
  perform set_config('request.jwt.claims', json_build_object('sub', drv, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  perform public.update_driver_location(0, 0, null, false);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  v := public.get_public_tracking(num, ph);   r := r || E'\n suivi après arrêt du partage : livreur=' || coalesce(v->>'driver', 'masqué');
  execute 'reset role';

  perform private.myra_gps_housekeeping();
  r := r || E'\n temps réel driver_locations=' || exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'driver_locations')
        || E'\n tâche de nuit=' || exists (select 1 from cron.job where jobname = 'myra-gps-menage')
        || E'\n règle de lecture v29 retirée=' || not exists (select 1 from pg_policies where tablename = 'driver_locations' and policyname = 'driver_locations_v29_read');
  raise exception 'RÉSULTATS (tout est annulé) :%', r;
end $t$;
