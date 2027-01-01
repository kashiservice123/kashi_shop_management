# KashiShop web app (Next.js). BACKEND_URL is baked in at build time (used by the /api proxy).
FROM node:22-bookworm-slim AS build
WORKDIR /app
ARG BACKEND_URL=http://backend:4600
ENV BACKEND_URL=$BACKEND_URL NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx next build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app ./
USER node
EXPOSE 3600
CMD ["npx", "next", "start", "-p", "3600"]
