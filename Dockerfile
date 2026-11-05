# Spoolmark on Apple Container (OCI-compatible).
# Builds a Linux image that clones/pulls from GitHub and serves the Vite npm app.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY apple-container/entrypoint.sh /usr/local/bin/spoolmark-entrypoint
RUN chmod +x /usr/local/bin/spoolmark-entrypoint

ENV REPO_URL=https://github.com/cyambo/Spoolmark.git \
    REPO_BRANCH=main \
    APP_DIR=/data/spoolmark \
    APP_MODE=preview \
    PORT=5173 \
    POLL_INTERVAL_SEC=60 \
    HOST=0.0.0.0

WORKDIR /data
EXPOSE 5173

ENTRYPOINT ["spoolmark-entrypoint"]
