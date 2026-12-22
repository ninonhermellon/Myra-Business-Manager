#!/bin/bash
# Tests V66 « Gestion du personnel » sur une copie LOCALE de Supabase (Docker requis). Aucune donnée réelle.
#   1. npx supabase start (dans un dossier de travail quelconque)  2. bash tests/personnel/run.sh
set -e
cd "$(dirname "$0")/../.."
export DB_URL=${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres} SB_URL=${SB_URL:-http://127.0.0.1:54321}
export SB_ANON=${SB_ANON:?clé anon locale (npx supabase status)} SB_SERVICE=${SB_SERVICE:?clé service_role LOCALE}
P="psql $DB_URL -v ON_ERROR_STOP=1 -q"
$P -c "drop schema if exists private cascade; drop table if exists public.staff_import_rows, public.staff_import_batches, public.employees, public.role_permissions, public.audit_logs, public.profiles, public.staff_roles, public.stock_locations, public.sales, public.app_push_log cascade; drop sequence if exists public.employee_matricule_seq; delete from auth.users;"
$P -f tests/personnel/00_replica.sql
$P -f supabase/myra_v67_personnel.sql 2>&1 | grep -v NOTICE || true
$P -f supabase/myra_v67_personnel.sql 2>&1 | grep -v NOTICE || true   # rejouable
# Fonction myra-team en local (Deno), branchée sur la base locale
SUPABASE_URL=$SB_URL SUPABASE_SERVICE_ROLE_KEY=$SB_SERVICE SUPABASE_ANON_KEY=$SB_ANON STAFF_LOGIN_DOMAIN=lsm.invalid PORT=8000 \
  npx -y deno run --allow-net --allow-env --allow-read supabase/functions/myra-team/index.ts > /tmp/myra-team.log 2>&1 &
FN=$!; trap "kill $FN" EXIT; sleep 10
node tests/personnel/api.test.js
node tests/personnel/charge-500.test.js
node tests/personnel/ui.test.js
