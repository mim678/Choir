FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3 python3-openpyxl python3-defusedxml && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=18610 DATA_DIR=/data COOKIE_SECURE=true
COPY --from=build /app/dist-local ./dist-local
COPY standalone ./standalone
COPY lib/i18n.mjs lib/collective-type.mjs ./lib/
COPY lib/locales ./lib/locales
RUN mkdir /data /backups /monitor && chown node:node /data /backups /monitor
USER node
EXPOSE 18610
HEALTHCHECK --interval=30s --timeout=8s --start-period=60s --retries=3 CMD node -e "fetch('http://127.0.0.1:18610/healthz',{signal:AbortSignal.timeout(6000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "standalone/server.mjs"]
