/**
 * Contratos: lista única com todas as origens (testado em contratos-duplicados.test.ts).
 * - Pendentes: o que a lista mostra por padrão (rascunho, aguardando assinatura, sem assinatura).
 * - Mesmo contrato em duas origens: um documento do GSystem pode ser a via de um contrato que já está no
 *   Autentique. Os do Autentique importados não têm CNPJ do cliente, então a ligação não é automática:
 *   a tela sugere pelo nome (palavras que distinguem o cliente) e quem confere confirma.
 */

export const SITUACOES_PENDENTES = ["rascunho", "enviado", "nao_assinado"] as const;
export const ehPendente = (situacao: string) => (SITUACOES_PENDENTES as readonly string[]).includes(situacao);

const COMUNS = new Set([
  "contrato", "contratos", "termo", "termos", "adesao", "aditivo", "aditivos", "contratual", "prestacao", "servico", "servicos",
  "online", "rastreamento", "telemetria", "assinado", "assinada", "notificacoes", "notificacao", "revisado", "autenticado",
  "conformidade", "comunicacao", "sucessao", "empresarial", "versao", "minuta", "ltda", "eireli", "comercio", "industria",
  "para", "com", "dos", "das", "uma", "plataforma", "dados", "solicitacao", "consentimento", "exclusao", "locacao",
  "veiculos", "veiculo", "gestao", "engenharia", "transportes", "transporte", "servicos", "felipe", "ponciano", "damasceno",
]);
const DOMINIOS_COMUNS = new Set(["gmail", "hotmail", "outlook", "yahoo", "live", "icloud", "uol", "bol", "terra", "onlinerastreamento"]);

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Palavras que distinguem o cliente num texto (nome do cliente, nome do arquivo ou do documento). */
export function palavrasDistintas(texto: unknown): string[] {
  return [...new Set(norm(texto).replace(/[^a-z0-9]+/g, " ").split(" ").filter((p) => p.length >= 3 && !/^\d+$/.test(p) && !COMUNS.has(p)))];
}

type ContratoComparavel = {
  id: string; numero: number; provedor: string | null; cliente_nome: string | null; modelo_termo_nome?: string | null;
  dados?: any; provedor_signatarios?: { email?: string | null }[] | null;
};

/** Palavras do contrato: cliente, termo, arquivo do GSystem e domínio do e-mail de quem assina (sem os genéricos). */
export function chavesDoContrato(c: ContratoComparavel): Set<string> {
  const out = new Set<string>();
  for (const t of [c.cliente_nome, c.modelo_termo_nome, c.dados?.arquivo]) for (const p of palavrasDistintas(t)) out.add(p);
  for (const s of c.provedor_signatarios ?? []) {
    const dom = norm(s?.email).split("@")[1]?.split(".")[0];
    if (dom && !DOMINIOS_COMUNS.has(dom) && dom.length >= 3) out.add(dom);
  }
  return out;
}

/** Contratos do Autentique que podem ser o mesmo documento do GSystem, do mais parecido para o menos. */
export function sugerirMesmo<T extends ContratoComparavel>(gsystem: ContratoComparavel, autentique: T[]): T[] {
  const a = chavesDoContrato(gsystem);
  if (!a.size) return [];
  return autentique
    .filter((x) => x.provedor === "autentique")
    .map((x) => {
      const b = chavesDoContrato(x);
      // Palavra igual ou uma começando com a outra ("comando" × "comandoambiental").
      const comuns = [...a].filter((p) => [...b].some((q) => q === p || (p.length >= 4 && q.length >= 4 && (q.startsWith(p) || p.startsWith(q)))));
      return { x, n: comuns.length };
    })
    .filter((r) => r.n > 0)
    .sort((r1, r2) => r2.n - r1.n || r2.x.numero - r1.x.numero)
    .map((r) => r.x);
}

/** O documento do GSystem já foi ligado a um contrato do Autentique: some da lista e fica no outro. */
export const ehCopiaLigada = (c: { provedor?: string | null; dados?: any }) => c.provedor === "gsystem" && !!c.dados?.mesmo_que;
