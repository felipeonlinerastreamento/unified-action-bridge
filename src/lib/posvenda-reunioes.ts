/**
 * Reuniões gravadas pelo tl;dv (plano free): o tl;dv salva cada reunião como documento numa pasta do
 * Google Drive; o Gestão Online lê essa pasta, liga a reunião ao cliente da carteira do Pós-venda e a IA
 * tira o resumo e as pendências combinadas. Regras puras (sem banco/rede) para poder testar.
 */
import { chaveEmpresa } from "@/lib/reconnect";

/** Domínios de e-mail genéricos: não identificam empresa. */
export const DOMINIOS_GENERICOS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.com.br", "outlook.com", "outlook.com.br", "live.com",
  "msn.com", "yahoo.com", "yahoo.com.br", "icloud.com", "me.com", "bol.com.br", "uol.com.br", "terra.com.br",
  "ig.com.br", "globo.com", "globomail.com", "zoho.com", "proton.me", "protonmail.com", "aol.com",
]);

/** Domínios da casa: participantes internos, nunca identificam o cliente. */
export const DOMINIOS_INTERNOS = new Set(["onlinerastreamento.com.br", "seuinstalador.com.br", "tldv.io"]);

export type Pendencia = { texto: string; responsavel: string | null; prazo: string | null; feita: boolean };

export type ClienteParaVinculo = {
  carteiraId: string;
  nome: string;
  emails: string[]; // e-mails da empresa e dos contatos (Empresas › Contatos)
};

export type Vinculo =
  | { carteiraId: string; como: "email" | "dominio" | "nome"; detalhe: string }
  | { carteiraId: null; como: null; detalhe: string };

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

export function normalizarEmail(e: string): string {
  return String(e || "").trim().toLowerCase().replace(/^mailto:/, "").replace(/[.,;:>)\]]+$/, "");
}

export function dominioDe(email: string): string {
  const e = normalizarEmail(email);
  const i = e.lastIndexOf("@");
  return i < 0 ? "" : e.slice(i + 1);
}

/** E-mails citados no texto (sem repetir, minúsculos). */
export function extrairEmails(texto: string): string[] {
  const achados = String(texto || "").match(EMAIL_RE) ?? [];
  return Array.from(new Set(achados.map(normalizarEmail).filter((e) => e.includes("@"))));
}

/** Só os e-mails de fora da empresa (descarta Online Rastreamento, Seu Instalador e o próprio tl;dv). */
export function emailsExternos(emails: string[]): string[] {
  return Array.from(new Set(emails.map(normalizarEmail))).filter((e) => {
    const d = dominioDe(e);
    return d && !DOMINIOS_INTERNOS.has(d) && !e.includes("noreply") && !e.includes("no-reply");
  });
}

/**
 * Acha o cliente da reunião:
 *  1) e-mail de participante igual a um e-mail cadastrado de um único cliente;
 *  2) domínio corporativo (não Gmail/Hotmail…) que aparece em um único cliente;
 *  3) o nome do cliente (sem LTDA/ME…, ≥ 5 letras) aparece no título da reunião, e só um cliente bate.
 * Mais de um candidato ou nenhum: fica "a vincular" (escolha manual).
 */
export function vincularReuniao(p: { titulo: string; emails: string[] }, clientes: ClienteParaVinculo[]): Vinculo {
  const externos = emailsExternos(p.emails);

  const porEmail = new Map<string, Set<string>>();
  const porDominio = new Map<string, Set<string>>();
  for (const c of clientes) {
    for (const raw of c.emails) {
      const e = normalizarEmail(raw);
      if (!e.includes("@")) continue;
      if (!porEmail.has(e)) porEmail.set(e, new Set());
      porEmail.get(e)!.add(c.carteiraId);
      const d = dominioDe(e);
      if (d && !DOMINIOS_GENERICOS.has(d) && !DOMINIOS_INTERNOS.has(d)) {
        if (!porDominio.has(d)) porDominio.set(d, new Set());
        porDominio.get(d)!.add(c.carteiraId);
      }
    }
  }

  const candidatos = (mapa: Map<string, Set<string>>, chaves: string[]) => {
    const ids = new Set<string>();
    const quem: string[] = [];
    for (const k of chaves) for (const id of mapa.get(k) ?? []) { ids.add(id); quem.push(k); }
    return { ids, quem: Array.from(new Set(quem)) };
  };

  const e1 = candidatos(porEmail, externos);
  if (e1.ids.size === 1) return { carteiraId: [...e1.ids][0], como: "email", detalhe: e1.quem.join(", ") };
  if (e1.ids.size > 1) return { carteiraId: null, como: null, detalhe: `E-mails de mais de um cliente: ${e1.quem.join(", ")}` };

  const dominios = Array.from(new Set(externos.map(dominioDe))).filter((d) => !DOMINIOS_GENERICOS.has(d));
  const e2 = candidatos(porDominio, dominios);
  if (e2.ids.size === 1) return { carteiraId: [...e2.ids][0], como: "dominio", detalhe: e2.quem.join(", ") };
  if (e2.ids.size > 1) return { carteiraId: null, como: null, detalhe: `Domínio de mais de um cliente: ${e2.quem.join(", ")}` };

  const tituloChave = ` ${chaveEmpresa(p.titulo)} `;
  const porNome = clientes.filter((c) => {
    const k = chaveEmpresa(c.nome);
    return k.replace(/\s/g, "").length >= 5 && tituloChave.includes(` ${k} `);
  });
  const idsNome = new Set(porNome.map((c) => c.carteiraId));
  if (idsNome.size === 1) return { carteiraId: porNome[0].carteiraId, como: "nome", detalhe: porNome[0].nome };
  if (idsNome.size > 1) return { carteiraId: null, como: null, detalhe: `Título bate com mais de um cliente: ${porNome.map((c) => c.nome).slice(0, 3).join(", ")}` };

  return {
    carteiraId: null,
    como: null,
    detalhe: externos.length ? `Nenhum cliente com os e-mails ${externos.slice(0, 3).join(", ")}` : "Nenhum e-mail de cliente na reunião",
  };
}

/** Tira o ID da pasta de um link do Drive (ou aceita o próprio ID). */
export function idPastaDrive(entrada: string): string | null {
  const s = String(entrada || "").trim();
  if (!s) return null;
  const m = s.match(/\/folders\/([a-zA-Z0-9_-]{10,})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{10,}$/.test(s) ? s : null;
}

/** Título legível a partir do nome do arquivo do tl;dv (tira extensão e prefixos comuns). */
export function tituloDoArquivo(nome: string): string {
  return String(nome || "")
    .replace(/\.(txt|docx?|pdf|md)$/i, "")
    .replace(/^\s*(tl;?dv|tldv)\s*[-:|]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim() || "Reunião";
}

/** Lê a resposta JSON da IA com tolerância (bloco ```json, texto antes/depois). */
export function lerAnaliseIa(texto: string): { resumo: string; pendencias: Pendencia[]; emails: string[] } {
  const vazio = { resumo: "", pendencias: [] as Pendencia[], emails: [] as string[] };
  const bruto = String(texto || "");
  const ini = bruto.indexOf("{");
  const fim = bruto.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return { ...vazio, resumo: bruto.trim().slice(0, 2000) };
  let j: any;
  try { j = JSON.parse(bruto.slice(ini, fim + 1)); } catch { return { ...vazio, resumo: bruto.trim().slice(0, 2000) }; }
  const pend: Pendencia[] = (Array.isArray(j?.pendencias) ? j.pendencias : [])
    .map((p: any) => (typeof p === "string" ? { texto: p } : p))
    .filter((p: any) => p && String(p.texto || "").trim())
    .slice(0, 30)
    .map((p: any) => ({
      texto: String(p.texto).trim().slice(0, 500),
      responsavel: p.responsavel ? String(p.responsavel).trim().slice(0, 120) : null,
      prazo: /^\d{4}-\d{2}-\d{2}$/.test(String(p.prazo || "")) ? String(p.prazo) : null,
      feita: false,
    }));
  return {
    resumo: String(j?.resumo || "").trim().slice(0, 4000),
    pendencias: pend,
    emails: extrairEmails(Array.isArray(j?.emails) ? j.emails.join(" ") : ""),
  };
}

export const INSTRUCOES_IA_REUNIAO = `Você analisa a transcrição/resumo de uma reunião entre a equipe da Online Rastreamento (rastreamento e gestão de frotas) e um cliente.
Responda SOMENTE com um JSON, sem texto fora dele, no formato:
{"resumo": "3 a 6 frases em português com o que foi tratado e decidido",
 "pendencias": [{"texto": "o que precisa ser feito", "responsavel": "quem ficou de fazer (nome ou 'Online' / 'Cliente') ou null", "prazo": "AAAA-MM-DD ou null"}],
 "emails": ["e-mails dos participantes que aparecem no texto"]}
Pendências são só os compromissos concretos combinados na reunião (de qualquer lado). Não invente prazos: use null quando não foi dito. Se não houver pendências, devolva lista vazia.`;

/** Texto do contato registrado no histórico do pós-venda quando a reunião é ligada ao cliente. */
export function resumoDoContato(titulo: string, resumo: string, pendencias: Pendencia[]): string {
  const base = `Reunião (tl;dv): ${titulo}.${resumo ? ` ${resumo}` : ""}`;
  const p = pendencias.length ? ` Pendências: ${pendencias.map((x) => x.texto).join("; ")}.` : "";
  return (base + p).slice(0, 4000);
}

export function pendenciasAbertas(pendencias: Pendencia[] | null | undefined): number {
  return (pendencias ?? []).filter((p) => !p.feita).length;
}
