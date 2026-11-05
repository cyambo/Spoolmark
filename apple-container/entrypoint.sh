#!/usr/bin/env bash
# Clone/pull Spoolmark from GitHub and keep the Vite npm server running.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/cyambo/Spoolmark.git}"
REPO_BRANCH="${REPO_BRANCH:-main}"
APP_DIR="${APP_DIR:-/data/spoolmark}"
APP_MODE="${APP_MODE:-preview}"   # preview | dev
PORT="${PORT:-5173}"
HOST="${HOST:-0.0.0.0}"
POLL_INTERVAL_SEC="${POLL_INTERVAL_SEC:-60}"
SERVER_PID=""

log() {
  printf '[spoolmark] %s\n' "$*"
}

auth_repo_url() {
  local url="$1"
  if [[ -n "${GITHUB_TOKEN:-}" ]]; then
    if [[ "$url" =~ ^https://github.com/ ]]; then
      printf 'https://x-access-token:%s@github.com/%s' \
        "$GITHUB_TOKEN" "${url#https://github.com/}"
      return
    fi
  fi
  printf '%s' "$url"
}

clone_or_update() {
  local remote
  remote="$(auth_repo_url "$REPO_URL")"

  if [[ -d "$APP_DIR/.git" ]]; then
    log "Updating existing clone in $APP_DIR"
    git -C "$APP_DIR" remote set-url origin "$remote"
    git -C "$APP_DIR" fetch --prune origin "$REPO_BRANCH"
    git -C "$APP_DIR" checkout -B "$REPO_BRANCH" "origin/$REPO_BRANCH"
    git -C "$APP_DIR" reset --hard "origin/$REPO_BRANCH"
  else
    log "Cloning $REPO_URL ($REPO_BRANCH) into $APP_DIR"
    rm -rf "$APP_DIR"
    mkdir -p "$(dirname "$APP_DIR")"
    git clone --branch "$REPO_BRANCH" --depth 1 "$remote" "$APP_DIR"
  fi
}

install_deps() {
  log "Installing npm dependencies"
  (cd "$APP_DIR" && npm ci)
}

start_server() {
  stop_server

  case "$APP_MODE" in
    preview)
      log "Building production bundle"
      (cd "$APP_DIR" && npm run build)
      log "Starting vite preview on ${HOST}:${PORT}"
      (cd "$APP_DIR" && npm run preview -- --host "$HOST" --port "$PORT") &
      SERVER_PID=$!
      ;;
    dev)
      log "Starting vite dev server on ${HOST}:${PORT}"
      (cd "$APP_DIR" && npm run dev -- --host "$HOST" --port "$PORT") &
      SERVER_PID=$!
      ;;
    *)
      log "Unknown APP_MODE='$APP_MODE' (use preview or dev)"
      exit 1
      ;;
  esac
}

stop_server() {
  if [[ -n "${SERVER_PID}" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    log "Stopping npm server (pid $SERVER_PID)"
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  SERVER_PID=""
  # Clean up any orphaned vite/node children from prior restarts.
  pkill -f "vite.*(preview|dev)" 2>/dev/null || true
}

remote_sha() {
  git -C "$APP_DIR" rev-parse "origin/$REPO_BRANCH" 2>/dev/null || true
}

local_sha() {
  git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || true
}

poll_for_updates() {
  local remote
  remote="$(auth_repo_url "$REPO_URL")"

  while true; do
    sleep "$POLL_INTERVAL_SEC"
    log "Checking GitHub for updates ($REPO_BRANCH)…"
    if ! git -C "$APP_DIR" remote set-url origin "$remote"; then
      log "Could not set remote URL; retrying later"
      continue
    fi
    if ! git -C "$APP_DIR" fetch --prune origin "$REPO_BRANCH"; then
      log "Fetch failed; retrying later"
      continue
    fi

    local local_head remote_head
    local_head="$(local_sha)"
    remote_head="$(remote_sha)"

    if [[ -z "$remote_head" ]]; then
      log "Could not resolve origin/$REPO_BRANCH; retrying later"
      continue
    fi

    if [[ "$local_head" == "$remote_head" ]]; then
      log "Already up to date ($local_head)"
      # Restart if the server died.
      if [[ -n "$SERVER_PID" ]] && ! kill -0 "$SERVER_PID" 2>/dev/null; then
        log "Server process exited; restarting"
        start_server
      fi
      continue
    fi

    log "New commits detected: $local_head → $remote_head"
    git -C "$APP_DIR" reset --hard "origin/$REPO_BRANCH"
    install_deps
    start_server
  done
}

cleanup() {
  log "Shutting down"
  stop_server
  exit 0
}

trap cleanup SIGINT SIGTERM

clone_or_update
install_deps
start_server
poll_for_updates
