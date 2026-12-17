# Build from the repo root: docker build -f apps/server/Dockerfile .
FROM node:24
WORKDIR /app
# npm needs every workspace's package.json to match the shared lockfile.
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
RUN npm ci --workspace apps/server --omit=dev
COPY apps/server apps/server
WORKDIR /app/apps/server
EXPOSE 4456
CMD ["node", "index.js"]
