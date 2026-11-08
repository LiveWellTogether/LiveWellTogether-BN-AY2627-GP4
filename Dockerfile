# syntax=docker/dockerfile:1

# Build stage: install every dependency, generate the Prisma client and compile Nest.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# Runtime stage: only what the API needs to start.
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# The Prisma CLI stays available so migrations can run in the same image.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY package.json ./
# Never run the API as root.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health/live > /dev/null || exit 1
CMD ["node", "dist/main.js"]
