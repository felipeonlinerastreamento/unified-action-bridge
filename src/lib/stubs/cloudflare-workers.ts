// Substitui o módulo `cloudflare:workers` no build Node (Fly.io). A lib MCP só o usa
// dentro de um try/catch para ler variáveis no Cloudflare; no Node elas vêm de process.env.
export const env: Record<string, string | undefined> = {};
export default { env };
