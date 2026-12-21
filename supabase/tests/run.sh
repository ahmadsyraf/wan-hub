#!/usr/bin/env bash
# Runs the migrations and tests on a throwaway local PostgreSQL 15+ cluster.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
tmp="$(mktemp -d)"
trap '"$bin/pg_ctl" -D "$tmp/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
"$bin/initdb" -D "$tmp/data" -U postgres >/dev/null
"$bin/pg_ctl" -D "$tmp/data" -o "-k $tmp -p 54329 -c listen_addresses=''" -l "$tmp/log" start >/dev/null
psql=(psql -h "$tmp" -p 54329 -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -o /dev/null)
"${psql[@]}" -f "$here/stub_supabase.sql"
for f in "$here"/../migrations/*.sql; do "${psql[@]}" -f "$f"; done
for t in "$here"/*_test.sql; do "${psql[@]}" -f "$t"; done
