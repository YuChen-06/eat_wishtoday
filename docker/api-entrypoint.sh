#!/bin/sh
set -eu
: "${DATABASE_URL:?DATABASE_URL is required}"
node /app/packages/db/dist/migrate.js
exec "$@"
