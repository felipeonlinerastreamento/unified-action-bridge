// Passe de entrada no Online 360 pelo menu Aplicações › Online 360 (sem digitar senha).
// O Online 360 (repositório online-360, seguranca/sso-gestao.ts) confere o mesmo formato:
// base64url(JSON) + "." + base64url(HMAC-SHA256(corpo, segredo)), aud "online360", validade curta e uso único.
// O segredo (ONLINE360_SSO_SEGREDO aqui, GESTAO_SSO_SEGREDO no Online 360) é o mesmo nos dois servidores.
import { createHmac, randomBytes } from "node:crypto";

export const ONLINE360_SSO_VALIDADE_SEG = 60;

export interface PasseOnline360 {
  sub: string;
  email: string;
  nome: string;
  aud: "online360";
  iat: number;
  exp: number;
  jti: string;
}

export function montarPasseOnline360(
  dados: { userId: string; email: string; nome?: string | null },
  agoraMs = Date.now(),
): PasseOnline360 {
  const iat = Math.floor(agoraMs / 1000);
  const email = dados.email.trim().toLowerCase();
  return {
    sub: dados.userId,
    email,
    nome: (dados.nome ?? "").trim() || email,
    aud: "online360",
    iat,
    exp: iat + ONLINE360_SSO_VALIDADE_SEG,
    jti: randomBytes(18).toString("base64url"),
  };
}

export function assinarPasseOnline360(passe: PasseOnline360, segredo: string): string {
  if (!segredo || segredo.length < 32) throw new Error("ONLINE360_SSO_SEGREDO ausente ou curto (mínimo 32 caracteres).");
  const corpo = Buffer.from(JSON.stringify(passe)).toString("base64url");
  const ass = createHmac("sha256", segredo).update(corpo).digest("base64url");
  return `${corpo}.${ass}`;
}

/** Endereço que abre o Online 360 já logado. `base` sem barra no fim (ex.: https://online360-rastreamento.fly.dev). */
export function urlEntradaOnline360(base: string, token: string, ir?: string): string {
  const destino = ir && /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(ir) ? `&ir=${ir}` : "";
  return `${base.replace(/\/+$/, "")}/sso/gestao?t=${encodeURIComponent(token)}${destino}`;
}

/** Endereço comum de uma tela do Online 360 (sem login único). */
export function urlTelaOnline360(base: string, ir: string): string {
  return `${base.replace(/\/+$/, "")}/#/${ir}`;
}
