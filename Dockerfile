# Spoolmark as a container: the built static site behind nginx.
# Build:  docker build -t spoolmark .
# Run:    docker run --rm -p 8080:8080 spoolmark   (then open http://localhost:8080)

FROM node:22-alpine AS build
WORKDIR /app
# The sharp stub is a local "file:" dependency, so it has to exist before npm ci.
COPY package.json package-lock.json ./
COPY licenses ./licenses
RUN npm ci
COPY . .
# A container build has no git history, so the version label comes from build
# arguments (see vite.config.ts). Without them the build shows "dev".
ARG GITHUB_SHA=""
ARG SPOOLMARK_RELEASE=""
ENV GITHUB_SHA=$GITHUB_SHA SPOOLMARK_RELEASE=$SPOOLMARK_RELEASE
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
LABEL org.opencontainers.image.title="Spoolmark" \
      org.opencontainers.image.description="Put image and text stickers on 3D-print models. Runs entirely in the browser; this image only serves the static site." \
      org.opencontainers.image.source="https://github.com/cyambo/Spoolmark" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
