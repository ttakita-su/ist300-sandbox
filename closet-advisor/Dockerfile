# Rotation's server (backend/server.mjs) for Google Cloud Run. It serves the app and Rotation Lite
# (/lite/) with live lookups and photo search. Keys come from Secret Manager as environment
# variables; .env never goes into the image (.dockerignore, .gcloudignore). The build context is
# this folder, so the .env at the repo root (the one npm start also reads) is outside it too.
FROM node:24-slim

WORKDIR /app
ENV NODE_ENV=production
# Cloud Run sends traffic to $PORT on every interface; ROTATION_PUBLIC_URL is set on the service.
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY . .

USER node
CMD ["node", "backend/server.mjs"]
