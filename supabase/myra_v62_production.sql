-- V62 : production — deux modes par ingrédient (suivi du stock, ou coût seulement pour les ingrédients frais)
-- Ne modifie aucune donnée existante (0 matière première, 0 recette). Essai à blanc validé puis annulé avant application (11/12/2026).

-- 1) Matière première : deux modes. Par défaut, suivi du stock (achat enregistré avant de produire).
--    cost_only = true : ingrédient frais acheté au fil de l'eau, compté au coût sans exiger ni retirer de stock.
alter table public.raw_materials add column if not exists cost_only boolean not null default false;
comment on column public.raw_materials.cost_only is
  'V62 : true = ingrédient frais compté au coût seulement (pas de contrôle ni de retrait de stock à la production).';

-- 2) Terminer un lot : mêmes règles qu'avant, sauf pour les ingrédients sans suivi de stock
--    (pas de contrôle « stock insuffisant », pas de retrait, coût quand même compté dans le coût du pot).
--    Droits vérifiés comme les autres fonctions (profil actif + double authentification si activée).
create or replace function public.complete_production(p_batch_id uuid, p_produced_quantity numeric default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_user_id uuid := auth.uid(); v_batch public.production_batches%rowtype; v_recipe public.recipes%rowtype;
  v_item record; v_output numeric; v_required numeric; v_unit_cost numeric; v_total_cost numeric := 0; v_line_count integer := 0;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','stock_manager') then
    raise exception 'Permission insuffisante pour terminer une production';
  end if;
  select * into v_batch from public.production_batches where id = p_batch_id for update;
  if not found then raise exception 'Lot de production introuvable'; end if;
  if v_batch.status <> 'in_progress' then raise exception 'Le lot doit être au statut in_progress pour être terminé'; end if;
  v_output := coalesce(p_produced_quantity, v_batch.planned_quantity);
  if v_output <= 0 then raise exception 'La quantité produite doit être positive'; end if;
  if v_output > v_batch.planned_quantity then raise exception 'La quantité produite ne peut pas dépasser la quantité planifiée'; end if;
  select * into v_recipe from public.recipes where id = v_batch.recipe_id and is_active = true;
  if not found then raise exception 'Recette active introuvable'; end if;

  for v_item in
    select ri.raw_material_id, ri.quantity, rm.name, rm.stock_quantity, rm.average_cost, rm.cost_only
      from public.recipe_items ri join public.raw_materials rm on rm.id = ri.raw_material_id
     where ri.recipe_id = v_recipe.id order by ri.raw_material_id for update of rm
  loop
    v_line_count := v_line_count + 1;
    v_required := (v_item.quantity / v_recipe.yield_quantity) * v_output;
    if not v_item.cost_only then
      if v_item.stock_quantity < v_required then
        raise exception 'Stock insuffisant pour %. Disponible : %, nécessaire : %', v_item.name, v_item.stock_quantity, v_required;
      end if;
      update public.raw_materials set stock_quantity = stock_quantity - v_required, updated_at = now() where id = v_item.raw_material_id;
      insert into public.raw_material_movements (raw_material_id, movement_type, quantity, unit_cost, reference_type, reference_id, notes, created_by)
      values (v_item.raw_material_id, 'production_use', v_required, v_item.average_cost, 'production_batch', p_batch_id,
              'Consommation pour le lot ' || v_batch.batch_number, v_user_id);
    end if;
    v_total_cost := v_total_cost + (v_required * coalesce(v_item.average_cost, 0));
  end loop;
  if v_line_count = 0 then raise exception 'Aucun ingrédient exploitable dans la recette'; end if;

  perform set_config('myra.production_close', '1', true);
  v_unit_cost := case when v_output > 0 then v_total_cost / v_output else 0 end;
  update public.products set stock_quantity = stock_quantity + v_output, cost_price = v_unit_cost, updated_at = now()
   where id = v_batch.product_id and is_active = true;
  if not found then raise exception 'Produit fini inactif ou introuvable'; end if;
  insert into public.product_movements (product_id, batch_id, movement_type, quantity, unit_cost, reference_type, reference_id, notes, created_by)
  values (v_batch.product_id, p_batch_id, 'production', v_output, v_unit_cost, 'production_batch', p_batch_id,
          'Entrée de production du lot ' || v_batch.batch_number, v_user_id);
  update public.production_batches set status = 'completed', produced_quantity = v_output, updated_at = now() where id = p_batch_id;
  return jsonb_build_object('success', true, 'batch_id', p_batch_id, 'produced_quantity', v_output,
    'raw_material_cost', v_total_cost, 'unit_cost', v_unit_cost, 'ingredients_consumed', v_line_count);
end $$;

-- 3) La quantité produite ne se tape plus à la main : seule la clôture du lot (complete_production) la renseigne.
--    Les lots existants gardent leur valeur ; modifier un autre champ d'un lot reste possible.
create or replace function private.myra_guard_produced_quantity() returns trigger
language plpgsql set search_path to '' as $$
begin
  -- Champ laissé vide dans le formulaire : 0 pour un nouveau lot, valeur inchangée pour un lot existant.
  if new.produced_quantity is null then new.produced_quantity := case when tg_op = 'INSERT' then 0 else old.produced_quantity end; end if;
  if tg_op = 'INSERT' then
    if coalesce(new.produced_quantity, 0) <> 0 and coalesce(current_setting('myra.production_close', true), '') <> '1' then
      raise exception 'La quantité produite se renseigne en terminant le lot (bouton « Terminer »).';
    end if;
  elsif new.produced_quantity is distinct from old.produced_quantity and coalesce(current_setting('myra.production_close', true), '') <> '1' then
    raise exception 'La quantité produite se renseigne en terminant le lot (bouton « Terminer »).';
  end if;
  return new;
end $$;
drop trigger if exists trg_myra_guard_produced_quantity on public.production_batches;
create trigger trg_myra_guard_produced_quantity before insert or update on public.production_batches
  for each row execute function private.myra_guard_produced_quantity();
