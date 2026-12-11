#!/bin/sh
set -eu

if [ -n "${RENDER_POSTGRES_URL:-}" ]; then
    : "${APP_ADMIN_PASSWORD:?APP_ADMIN_PASSWORD is required on Render}"
    : "${DATABASE_USERNAME:?DATABASE_USERNAME is required for Render Postgres}"
    : "${DATABASE_PASSWORD:?DATABASE_PASSWORD is required for Render Postgres}"
    export DATABASE_URL="jdbc:postgresql://${RENDER_POSTGRES_URL##*@}"
fi

exec java -jar /app/aurumkala.jar "$@"
