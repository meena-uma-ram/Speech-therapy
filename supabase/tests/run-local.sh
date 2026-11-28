#!/bin/sh
# Test the schema and its row-level security on a plain local PostgreSQL 15+ (no Supabase needed).
# Usage: PGHOST=... PGPORT=... PGUSER=postgres sh supabase/tests/run-local.sh
# Creates (and first drops) a scratch database called tjs_test; nothing else is touched.
set -e
cd "$(dirname "$0")/../.."
command -v psql >/dev/null 2>&1 || { echo "psql not found: install the PostgreSQL client (15 or newer)" >&2; exit 1; }
psql -q -v ON_ERROR_STOP=1 -c "drop database if exists tjs_test" -c "create database tjs_test"
psql -q -v ON_ERROR_STOP=1 -d tjs_test -f supabase/tests/local-stubs.sql -f supabase/migrations/0001_tjs_schema.sql
out=$(psql -q -At -v ON_ERROR_STOP=1 -d tjs_test -f supabase/tests/rls.test.sql 2>&1) || { echo "$out" | grep -E "ERROR|FAILED"; exit 1; }
echo "$out" | sed -n "s/.*NOTICE:  //p; /PASSED/p"
