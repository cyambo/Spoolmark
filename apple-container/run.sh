#!/usr/bin/env bash
# Build and run Spoolmark with Apple's `container` CLI on macOS (Apple silicon).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="${IMAGE:-spoolmark:latest}"
NAME="${NAME:-spoolmark}"
HOST_PORT="${HOST_PORT:-5173}"
CONTAINER_PORT="${CONTAINER_PORT:-5173}"
REPO_URL="${REPO_URL:-https://github.com/cyambo/Spoolmark.git}"
REPO_BRANCH="${REPO_BRANCH:-main}"
APP_MODE="${APP_MODE:-preview}"
POLL_INTERVAL_SEC="${POLL_INTERVAL_SEC:-60}"

die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

command -v container >/dev/null 2>&1 || die \
  "Apple's \`container\` CLI is not installed. Install from https://github.com/apple/container/releases and run: container system start"

# Builder VM only mounts the home directory — refuse paths outside ~.
case "$ROOT" in
  "$HOME"/*) ;;
  *)
    die "Project must live under your home directory for \`container build\` (got: $ROOT)"
    ;;
esac

if ! container system status >/dev/null 2>&1; then
  echo "Starting Apple container system…"
  container system start
fi

echo "Building $IMAGE…"
container build -t "$IMAGE" -f "$ROOT/Dockerfile" "$ROOT"

if container list --all 2>/dev/null | awk '{print $1}' | grep -qx "$NAME"; then
  echo "Removing existing container '$NAME'…"
  container stop "$NAME" >/dev/null 2>&1 || true
  container delete "$NAME" >/dev/null 2>&1 || true
fi

RUN_ARGS=(
  --detach
  --name "$NAME"
  --publish "${HOST_PORT}:${CONTAINER_PORT}"
  --env "REPO_URL=${REPO_URL}"
  --env "REPO_BRANCH=${REPO_BRANCH}"
  --env "APP_MODE=${APP_MODE}"
  --env "PORT=${CONTAINER_PORT}"
  --env "POLL_INTERVAL_SEC=${POLL_INTERVAL_SEC}"
)

if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  RUN_ARGS+=(--env "GITHUB_TOKEN=${GITHUB_TOKEN}")
fi

echo "Starting $NAME…"
container run "${RUN_ARGS[@]}" "$IMAGE"

cat <<EOF

Spoolmark is running in Apple Container '$NAME'.
  Local URL:  http://localhost:${HOST_PORT}
  Mode:       ${APP_MODE}
  Branch:     ${REPO_BRANCH}
  Poll:       every ${POLL_INTERVAL_SEC}s for new GitHub commits

Useful commands:
  container list
  container logs ${NAME}
  container stop ${NAME}
  container delete ${NAME}
EOF
