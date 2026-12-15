#!/usr/bin/env bash
# Build unpublished OCI archives for both supported Linux architectures.
set -euo pipefail

VERSION=${1:-}
if [[ ! "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$ ]]; then
  echo "Usage: bash scripts/build-images.sh v2.0.0 [api web worker orchestrator tg-bot mcp]" >&2
  exit 2
fi
shift
if [[ $# -eq 0 ]]; then
  set -- api web worker orchestrator tg-bot mcp
fi

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
OUTPUT="$ROOT/.artifacts/${VERSION#v}"
mkdir -p "$OUTPUT"
for app in "$@"; do
  case "$app" in
    api|web|worker|orchestrator|tg-bot|mcp) ;;
    *) echo "Unknown Mnela service: $app" >&2; exit 2 ;;
  esac
  archive="$OUTPUT/mnela-$app.oci.tar"
  temp=$(mktemp "$OUTPUT/mnela-$app.XXXXXX")
  trap 'rm -f "$temp"' EXIT
  docker buildx build \
    --platform linux/amd64,linux/arm64 \
    --tag "ghcr.io/smartdogg/mnela-$app:$VERSION" \
    --output "type=oci,dest=$temp" \
    --file "$ROOT/infra/docker/Dockerfile.$app" "$ROOT"
  mv "$temp" "$archive"
  trap - EXIT
done
