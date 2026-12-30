FROM node:26-trixie-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Der Satzdienst zeichnet Diagramme mit derselben Mermaid-Version und Schrift wie die App.
RUN mkdir -p /diagramme && cp node_modules/mermaid/dist/mermaid.min.js node_modules/@fontsource/atkinson-hyperlegible/files/*.woff2 /diagramme/
# Platzhalter nur für die Prüfung beim Build, sie landen nicht im Ergebnis.
RUN ADMIN_PASSWORD_HASH='$2b$12$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' \
    SESSION_SECRET=nur-fuer-den-build-nur-fuer-den-build \
    npm run build && npm prune --omit=dev

# Satzdienst: Pandoc, LaTeX und Chromium für Mermaid-Diagramme, sonst nichts. Läuft ohne Netz und ohne Zugangsdaten.
FROM node:26-trixie-slim AS satz
LABEL org.opencontainers.image.source=https://github.com/s4msy/lakritzel org.opencontainers.image.licenses=AGPL-3.0-or-later
RUN apt-get update && apt-get install -y --no-install-recommends \
      tini pandoc latexmk lmodern \
      texlive-luatex texlive-latex-recommended texlive-latex-extra \
      texlive-fonts-recommended texlive-lang-german \
      chromium-headless-shell fonts-dejavu-core fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /satz
COPY satz/ LICENSE ./
COPY --from=builder /diagramme/ ./material/
# Schriftverzeichnis von LuaTeX schon jetzt anlegen, sonst dauert jedes PDF sehr lange.
# Es gehört root und ist im Betrieb nur lesbar.
RUN export TEXMFVAR=/var/lib/texmf && luaotfload-tool --update --quiet \
    && cd /tmp && printf '%s' '\documentclass{scrartcl}\usepackage{fontspec}\begin{document}\section{A}a \textbf{b} \emph{c} \textbf{\emph{d}} \texttt{e \textbf{f}} \textsf{g} \textsc{h}\end{document}' > warm.tex \
    && lualatex -interaction=batchmode warm.tex && rm -f /tmp/warm.* \
    && chmod -R a+rX /var/lib/texmf \
    && mkdir -p /run/satz && chown node:node /run/satz
USER node
ENV NODE_ENV=production SATZ_SOCKET=/run/satz/satz.sock \
    MERMAID_JS=/satz/material/mermaid.min.js SCHRIFTEN=/satz/material
VOLUME /run/satz
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=15s \
  CMD ["node", "-e", "require('http').get({socketPath:process.env.SATZ_SOCKET},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"]
ENTRYPOINT ["tini", "--"]
CMD ["node", "server.ts"]

FROM node:26-trixie-slim AS app
LABEL org.opencontainers.image.source=https://github.com/s4msy/lakritzel org.opencontainers.image.licenses=AGPL-3.0-or-later
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/build ./build
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY LICENSE ./
COPY vorlagen/ ./vorlagen/
COPY schriften/ ./schriften/
RUN mkdir -p /data /run/satz && chown node:node /data /run/satz
USER node
ENV NODE_ENV=production DATA_DIR=/data SATZ_SOCKET=/run/satz/satz.sock BODY_SIZE_LIMIT=40M \
    ADDRESS_HEADER=X-Forwarded-For
VOLUME /data
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["node", "build"]
