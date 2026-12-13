#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm ci
npm run build
# Optional, idempotent setup: when this machine serves the model with Ollama,
# make sure the model tag is present. A no-op when it is already pulled.
# Skipped, with exit status 0, when the provider is groq or Ollama is not installed.
if [ "${LLM_PROVIDER:-ollama}" = "ollama" ]; then
  OLLAMA_BIN="$(command -v ollama || echo "$HOME/.local/ollama/bin/ollama")"
  if [ -x "$OLLAMA_BIN" ]; then
    OLLAMA_HOST="${OLLAMA_HOST:-http://127.0.0.1:11434}" "$OLLAMA_BIN" pull "${OLLAMA_MODEL:-qwen3:4b-instruct-2507-q4_K_M}" \
      || echo "run.sh: ollama pull failed; the app starts anyway and the step log shows the model errors" >&2
  fi
fi
exec npx next start -p "${PORT:?PORT must be set}" -H 127.0.0.1
