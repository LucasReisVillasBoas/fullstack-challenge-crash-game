FROM oven/bun:1-alpine
RUN apk add --no-cache curl
WORKDIR /app
COPY package.json bun.lockb* ./
RUN bun install
# Install tinyglobby so MikroORM uses it instead of Node's broken fs.glob
RUN bun add tinyglobby
COPY . .
EXPOSE 4001
CMD ["sh", "-c", "bun run migration:up && bun run src/main.ts"]
