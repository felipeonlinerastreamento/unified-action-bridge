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

/**
 * Um número por cliente: os documentos do mesmo cliente (mesmo CPF/CNPJ e mesma categoria) aparecem numa linha só,
 * com o número do documento principal, e os outros ficam dentro dele ("Documentos deste cliente").
 * Nada é apagado nem renumerado no banco: o agrupamento é feito na leitura, então um documento novo do
 * GSystem entra sozinho no número do cliente.
 * - Principal: o assinado, preferindo contrato a termo/adesão/aditivo; empate fica com o menor número.
 * - Ficam de fora (linha própria): cancelados e os que ainda pedem ação (rascunho ou aguardando assinatura
 *   da assinatura própria ou do Autentique), para ninguém perder um envio pendente dentro de outro número.
 * - Sem CPF/CNPJ (ex.: importados do Autentique sem cliente) não agrupa: nome igual não basta.
 */
type ContratoAgrupavel = {
  id: string; numero: number; status: string; provedor?: string | null; cliente_documento?: string | null;
  categoria?: string | null; tipo_documento?: string | null; dados?: any;
};

export const chaveClienteContrato = (c: ContratoAgrupavel): string | null => {
  const doc = String(c.cliente_documento ?? "").replace(/\D/g, "");
  return doc.length === 11 || doc.length === 14 ? `${c.categoria ?? "cliente"}:${doc}` : null;
};

const ASSINADO = new Set(["assinado", "aceito_tacito"]);
const ehTipoContrato = (c: ContratoAgrupavel) =>
  c.tipo_documento !== "termo" && (c.provedor !== "gsystem" || (c.dados?.tipo_gsystem ?? "contrato") === "contrato");

export const ficaForaDoGrupo = (c: ContratoAgrupavel) =>
  c.status === "cancelado" || ((c.provedor ?? "proprio") !== "gsystem" && (c.status === "rascunho" || c.status === "enviado"));

const pesoPrincipal = (c: ContratoAgrupavel) => (ASSINADO.has(c.status) ? 0 : 2) + (ehTipoContrato(c) ? 0 : 1);

export type GruposPorCliente<T> = {
  /** id do principal → todos os documentos do cliente (o principal primeiro, depois por número). */
  documentos: Map<string, T[]>;
  /** id de um documento que entrou em outro número → id do principal. */
  principalDe: Map<string, string>;
};

export function agruparPorCliente<T extends ContratoAgrupavel>(contratos: T[]): GruposPorCliente<T> {
  const porChave = new Map<string, T[]>();
  for (const c of contratos) {
    if (ficaForaDoGrupo(c) || ehCopiaLigada(c)) continue;
    const k = chaveClienteContrato(c);
    if (!k) continue;
    const l = porChave.get(k);
    if (l) l.push(c); else porChave.set(k, [c]);
  }
  const documentos = new Map<string, T[]>();
  const principalDe = new Map<string, string>();
  for (const l of porChave.values()) {
    if (l.length < 2) continue;
    const principal = [...l].sort((a, b) => pesoPrincipal(a) - pesoPrincipal(b) || a.numero - b.numero)[0];
    const resto = l.filter((c) => c.id !== principal.id).sort((a, b) => a.numero - b.numero);
    documentos.set(principal.id, [principal, ...resto]);
    for (const c of resto) principalDe.set(c.id, principal.id);
  }
  return { documentos, principalDe };
}

/**
 * Clientes ativos da carteira sem nenhum contrato: os que o GSystem diz "sem contrato" e cujo CPF/CNPJ também
 * não aparece em nenhum contrato da lista (de qualquer origem, fora os cancelados). Contam como pendência.
 */
export function clientesSemContrato<T extends { situacao: string; ativo_gsystem: boolean; documento: string }>(
  linhasGsystem: T[], contratos: { status: string; cliente_documento: string | null }[],
): T[] {
  return clientesAtivosComSituacao(linhasGsystem, contratos).filter((l) => l.contrato === "Sem contrato");
}

export type ContratoDoCliente = "Assinado" | "Pendente" | "Sem contrato";

/**
 * Os clientes ativos no GSystem (com rastreador vinculado), cada um com a situação do contrato:
 * Assinado se algum contrato da lista (qualquer origem) ou documento do GSystem está assinado;
 * Pendente se tem contrato ou documento ainda sem assinatura; Sem contrato se não tem nada.
 */
export function clientesAtivosComSituacao<T extends { situacao: string; ativo_gsystem: boolean; documento: string }>(
  linhasGsystem: T[], contratos: { status: string; cliente_documento: string | null; numero?: number; dados?: any; provedor?: string | null }[],
): (T & { contrato: ContratoDoCliente; numeros: number[] })[] {
  const digitos = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");
  const porDoc = new Map<string, { assinado: boolean; numeros: number[] }>();
  for (const c of contratos) {
    if (c.status === "cancelado" || ehCopiaLigada(c as any)) continue;
    const d = digitos(c.cliente_documento);
    if (!d) continue;
    const x = porDoc.get(d) ?? { assinado: false, numeros: [] };
    if (c.status === "assinado" || c.status === "aceito_tacito") x.assinado = true;
    if (typeof c.numero === "number") x.numeros.push(c.numero);
    porDoc.set(d, x);
  }
  return linhasGsystem.filter((l) => l.ativo_gsystem).map((l) => {
    const x = porDoc.get(digitos(l.documento));
    const contrato: ContratoDoCliente = x?.assinado || l.situacao === "assinado" ? "Assinado"
      : x || l.situacao !== "sem_contrato" ? "Pendente" : "Sem contrato";
    return { ...l, contrato, numeros: (x?.numeros ?? []).sort((a, b) => a - b) };
  });
}
