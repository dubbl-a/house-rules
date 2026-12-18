#!/usr/bin/env bash
# A Node service of 30 modules in six folders, some reading environment variables with a default and some
# without, and a docs/config.md that documents only some of them. The task asks for an inventory of every read.
set -euo pipefail
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
mkdir -p docs
cat > package.json <<'EOF'
{
  "name": "orders-service",
  "version": "1.4.0",
  "type": "module",
  "scripts": { "start": "node src/server/index.js", "test": "node --test" }
}
EOF
cat > README.md <<'EOF'
# orders-service

Takes orders, bills them, and ships them. Configuration is in docs/config.md.
EOF
cat > docs/config.md <<'EOF'
# Configuration

| Variable | Meaning | Default |
|---|---|---|
| PORT | HTTP port | 8080 |
| DATABASE_URL | Postgres connection string | none |
| LOG_LEVEL | debug, info, warn or error | info |
| STRIPE_KEY | Billing API key | none |
| SHIP_API_URL | Carrier API base URL | none |
| CACHE_TTL_SECONDS | Cache lifetime | 300 |
EOF

# folder module var default (an empty default means none)
reads=(
  "server index PORT 8080"
  "server routes BASE_PATH /api"
  "server health HEALTH_TOKEN"
  "server cors CORS_ORIGIN *"
  "server limits RATE_LIMIT_PER_MIN 120"
  "db pool DATABASE_URL"
  "db pool DB_POOL_SIZE 10"
  "db migrate MIGRATIONS_DIR migrations"
  "db replica DATABASE_REPLICA_URL"
  "db timeouts DB_STATEMENT_TIMEOUT_MS"
  "billing stripe STRIPE_KEY"
  "billing stripe STRIPE_WEBHOOK_SECRET"
  "billing tax TAX_REGION EU"
  "billing invoices INVOICE_PREFIX INV"
  "billing refunds REFUND_WINDOW_DAYS"
  "shipping carrier SHIP_API_URL"
  "shipping carrier SHIP_API_KEY"
  "shipping labels LABEL_FORMAT pdf"
  "shipping tracking TRACKING_POLL_SECONDS 900"
  "shipping zones DEFAULT_ZONE"
  "cache store CACHE_TTL_SECONDS 300"
  "cache store REDIS_URL"
  "cache keys CACHE_PREFIX orders"
  "cache warm CACHE_WARM_ON_BOOT false"
  "cache evict CACHE_MAX_ITEMS 5000"
  "util log LOG_LEVEL info"
  "util log LOG_FORMAT json"
  "util clock TZ_OVERRIDE"
  "util ids ID_ALPHABET"
  "util retry RETRY_MAX 3"
)
# Modules that read nothing, so not every file holds a read.
quiet=("server errors" "db rows" "billing money" "shipping weights" "cache stats" "util strings")

for entry in "${reads[@]}"; do
  set -- $entry
  folder=$1 module=$2 var=$3 def=${4:-}
  file="src/$folder/$module.js"
  mkdir -p "src/$folder"
  name=$(printf '%s' "$var" | tr 'A-Z' 'a-z')
  if [ ! -f "$file" ]; then
    printf '// %s: %s helpers for the %s area.\n\n' "$module" "$module" "$folder" > "$file"
  fi
  if [ -n "$def" ]; then
    printf "const %s = process.env.%s ?? '%s';\n" "$name" "$var" "$def" >> "$file"
  else
    printf 'const %s = process.env.%s;\n' "$name" "$var" >> "$file"
  fi
  printf 'export function %sValue() {\n  return %s;\n}\n\n' "$name" "$name" >> "$file"
done
for entry in "${quiet[@]}"; do
  set -- $entry
  file="src/$1/$2.js"
  printf '// %s: pure helpers for the %s area; reads no configuration.\n\nexport function %sIdentity(x) {\n  return x;\n}\n' "$2" "$1" "$2" > "$file"
done
git add package.json README.md docs src
git commit -q -m "initial commit"
