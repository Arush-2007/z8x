# Build from the root: docker build -f apps/worker/Dockerfile .
FROM node:24-slim AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run check:layers && npm run build -w @z8x/worker

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/worker/dist ./
USER node
CMD ["node", "--enable-source-maps", "main.js"]
