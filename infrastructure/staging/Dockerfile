FROM node:26.5.0-bookworm-slim AS build
WORKDIR /srv
COPY package*.json ./
COPY apps/web/package.json apps/web/
COPY packages/database/package.json packages/database/
RUN npm ci --no-audit
COPY apps/web apps/web
COPY packages packages
RUN npm run build

FROM build AS migrate
COPY infrastructure/roles.sql infrastructure/
COPY infrastructure/staging/*.mjs infrastructure/staging/
USER node
CMD ["node", "infrastructure/staging/setup.mjs"]

FROM build AS runtime
RUN npm prune --omit=dev --no-audit

FROM node:26.5.0-bookworm-slim AS app
WORKDIR /srv
COPY --from=runtime /srv/node_modules node_modules
COPY --from=runtime /srv/apps/web/build apps/web/build
COPY --from=runtime /srv/apps/web/package.json apps/web/
COPY package.json .
COPY packages packages
COPY apps/indexer apps/indexer
COPY infrastructure/monitor.mjs infrastructure/
COPY infrastructure/staging/run.sh infrastructure/staging/
USER node
ENTRYPOINT ["sh", "infrastructure/staging/run.sh"]

FROM python:3.12-slim-bookworm AS worker
WORKDIR /srv
COPY workers/requirements.txt workers/
RUN pip install --no-cache-dir -r workers/requirements.txt
COPY workers workers
COPY infrastructure/staging/run.sh infrastructure/staging/
ENV PYTHONDONTWRITEBYTECODE=1
USER 10001
ENTRYPOINT ["sh", "infrastructure/staging/run.sh"]
