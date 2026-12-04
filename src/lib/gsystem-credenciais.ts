// Credenciais da API do G-System (docs.gsystem.com.br):
//  - Chave de API: cabeçalho X-API-KEY (GSYSTEM_API_KEY) — preferida para integração.
//  - Token: POST /Auth com CNPJ, Login e PasswordHash = SHA-256 hexadecimal MINÚSCULO da senha.
import { createHash } from "node:crypto";

/** Tira espaços, quebras de linha e aspas que costumam vir ao colar o valor num segredo. */
export function limparSegredo(v: string | undefined | null): string {
  return String(v ?? "").replace(/[\r\n\t]/g, "").trim()
    .replace(/^["'<]+|["'>]+$/g, "").trim(); // aspas e "<...>" de modelo colado junto
}

/** Hash aceito pelo G-System: se já for hash (64 hex), só põe em minúsculas; se for a senha, calcula. */
export function hashDaSenha(valor: string): string {
  const v = limparSegredo(valor);
  if (!v) return "";
  if (/^[0-9a-f]{64}$/i.test(v)) return v.toLowerCase();
  return createHash("sha256").update(v, "utf8").digest("hex");
}

export type CredenciaisGsystem =
  | { tipo: "chave"; apiKey: string }
  | { tipo: "login"; cnpj: string; login: string; passwordHash: string }
  | { tipo: "faltando"; falta: string[] };

export function credenciaisGsystem(env: Record<string, string | undefined>): CredenciaisGsystem {
  const apiKey = limparSegredo(env.GSYSTEM_API_KEY);
  if (apiKey) return { tipo: "chave", apiKey };
  const cnpj = limparSegredo(env.GSYSTEM_CNPJ);
  const login = limparSegredo(env.GSYSTEM_LOGIN);
  const senha = env.GSYSTEM_PASSWORD_HASH || env.GSYSTEM_PASSWORD;
  const passwordHash = hashDaSenha(senha ?? "");
  const falta = [!cnpj && "GSYSTEM_CNPJ", !login && "GSYSTEM_LOGIN", !passwordHash && "GSYSTEM_PASSWORD_HASH"].filter(Boolean) as string[];
  if (falta.length) return { tipo: "faltando", falta };
  return { tipo: "login", cnpj, login, passwordHash };
}

/** Mostra o login sem expor tudo: "fe****@onlinerastreamento.com.br". */
export function mascararLogin(login: string): string {
  const [u, d] = login.split("@");
  const vis = u.slice(0, 2);
  return `${vis}${"*".repeat(Math.max(2, u.length - 2))}${d ? `@${d}` : ""}`;
}

/** Mensagem clara para os erros de autenticação do G-System. */
export function explicarErroAuth(status: number, texto: string, c: { cnpj: string; login: string }): string {
  const base = `Falha na autenticação GSystem [${status}]: ${String(texto || "").slice(0, 200)}`;
  const quem = `(login ${mascararLogin(c.login)}, CNPJ terminado em ${c.cnpj.replace(/\D/g, "").slice(-4)})`;
  if (status === 400 && /login/i.test(texto)) return `${base} — o G-System não achou esse login nesse CNPJ ${quem}. Confira o segredo GSYSTEM_LOGIN no Fly (igual ao usado para entrar no G-System) ou use uma chave de API (GSYSTEM_API_KEY).`;
  if (status === 400 && /senha/i.test(texto)) return `${base} — senha não confere ${quem}. GSYSTEM_PASSWORD_HASH pode ser a senha ou o SHA-256 dela.`;
  if (status === 401) return `${base} — o G-System informa empresa bloqueada/suspensa.`;
  if (status === 429) return `${base} — muitas tentativas; aguarde alguns minutos.`;
  return `${base} ${quem}`;
}
