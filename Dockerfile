# Build do Gestão Online fora do Lovable (Fly.io, região gru/São Paulo).
# No Lovable nada muda: lá o build segue para Cloudflare e ignora NITRO_PRESET.
FROM oven/bun:1.3 AS build
WORKDIR /app
COPY package.json bun.lockb bunfig.toml ./
RUN bun install --frozen-lockfile || bun install
COPY . .
# Endereço e chave pública do Supabase próprio (não são segredos: vão para o navegador).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_SUPABASE_PROJECT_ID
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY \
    VITE_SUPABASE_PROJECT_ID=$VITE_SUPABASE_PROJECT_ID \
    NITRO_PRESET=node-server \
    NODE_OPTIONS=--max-old-space-size=4096
RUN bun run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 TZ=America/Sao_Paulo
COPY --from=build /app/.output ./.output
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
