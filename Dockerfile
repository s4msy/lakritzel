FROM node:26-trixie-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Platzhalter nur für die Prüfung beim Build, sie landen nicht im Ergebnis.
RUN ADMIN_PASSWORD_HASH='$2b$12$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' \
    SESSION_SECRET=nur-fuer-den-build-nur-fuer-den-build \
    npm run build && npm prune --omit=dev

FROM node:26-trixie-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git tini pandoc latexmk lmodern \
      texlive-luatex texlive-latex-recommended texlive-latex-extra \
      texlive-fonts-recommended texlive-lang-german \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/build ./build
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
RUN mkdir -p /data && chown node:node /data
USER node
# Schriftcache von LuaTeX schon jetzt anlegen, sonst dauert das erste PDF sehr lange.
RUN luaotfload-tool --update --quiet
ENV NODE_ENV=production DATA_DIR=/data BODY_SIZE_LIMIT=10M
VOLUME /data
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["node", "build"]
