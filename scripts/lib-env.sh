#!/usr/bin/env bash
# Safe .env loader for the helper scripts. Sourcing .env directly breaks on values with spaces or
# parentheses (for example LYRICS_USER_AGENT=AUDIUS/1.0 (Discord music bot)), so parse it line by line.
load_env() {
  local file="${1:-.env}" line key value
  [ -f "$file" ] || { echo "Missing $file" >&2; return 1; }
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in ''|'#'*) continue ;; esac
    key="${line%%=*}"
    value="${line#*=}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    if [[ "$value" =~ ^\"(.*)\"$ ]] || [[ "$value" =~ ^\'(.*)\'$ ]]; then value="${BASH_REMATCH[1]}"; fi
    export "$key=$value"
  done < "$file"
}
