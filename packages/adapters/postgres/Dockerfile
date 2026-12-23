# Updates the tables before a new version starts.
# Build from the root: docker build -f packages/adapters/postgres/Dockerfile .
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/adapters/package.json packages/adapters/
RUN npm ci --workspace @z8x/adapters --ignore-scripts && npm rebuild @prisma/engines && npm cache clean --force
WORKDIR /app/packages/adapters
COPY packages/adapters/prisma.config.ts ./
COPY packages/adapters/postgres/address.ts packages/adapters/postgres/schema.prisma packages/adapters/postgres/update-tables.sh postgres/
COPY --chown=node packages/adapters/postgres/migrations postgres/migrations
USER node
CMD ["postgres/update-tables.sh"]
