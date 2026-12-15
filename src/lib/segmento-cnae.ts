/**
 * Segmento da empresa a partir do CNPJ (atividade principal / CNAE da Receita) e o histórico de
 * quem atualizou o segmento (CRM › Pós-venda › Histórico).
 * - O cadastro (Empresas › Dados) e o botão da Carteira do Pós-venda buscam o CNAE numa base
 *   pública (BrasilAPI, com a Minha Receita de reserva) e preenchem SÓ o campo Segmento.
 * - Cada troca de `companies.segmento` vira uma linha em `empresas_segmento_historico`
 *   (gatilho da migração 0152, com quem alterou), que alimenta o gráfico de evolução.
 * Puro (sem banco nem rede) para ficar testável.
 */

/**
 * Segmento gravado quando não dá para descobrir pelo CNPJ (sem CNPJ, CPF, CNPJ não encontrado
 * ou atividade sem correspondência). Conta como atualização de quem fez; depois alguém troca
 * pelo segmento certo (e isso conta de novo).
 */
export const SEGMENTO_A_DEFINIR = "A definir";

/** Segmento vazio (para gravar "A definir" no lugar). */
export const semSegmento = (s: string | null | undefined) => !String(s ?? "").trim();

export const soDigitosCnpj = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

/** CNPJ com 14 dígitos (CPF ou incompleto não consulta). */
export const cnpjConsultavel = (s: string | null | undefined) => soDigitosCnpj(s).length === 14;

/** CNAE em 7 dígitos ("4930-2/02", 4930202 → "4930202"); null se não for CNAE. */
export function normalizarCnae(v: string | number | null | undefined): string | null {
  const d = String(v ?? "").replace(/\D/g, "");
  if (!d || d.length > 7) return null;
  return d.padStart(7, "0");
}

/**
 * Segmento sugerido pelo CNAE principal, com os mesmos nomes da lista de sugestões do cadastro
 * (SEGMENTOS_SUGERIDOS). Classes específicas primeiro (transporte e locação), depois a divisão.
 */
export function segmentoPorCnae(cnae: string | number | null | undefined): string | null {
  const c = normalizarCnae(cnae);
  if (!c) return null;
  const classe = c.slice(0, 4);
  const div = Number(c.slice(0, 2));

  // Transporte terrestre (divisão 49): cargas × passageiros.
  if (classe === "4930") return "Transporte de cargas";
  if (["4911", "4912"].includes(classe)) return c.startsWith("49112") ? "Transporte de passageiros" : "Transporte de cargas";
  if (["4921", "4922", "4923", "4924", "4929", "4950"].includes(classe)) return "Transporte de passageiros";
  if (classe === "4940") return "Logística";
  // Aquaviário: passageiros nas classes 5012/5022/5091/5099; o resto é carga.
  if (["5012", "5022", "5091", "5099"].includes(classe)) return "Transporte de passageiros";
  if (["5011", "5021", "5030"].includes(classe)) return "Transporte de cargas";
  if (classe === "5111" || classe === "5112") return "Transporte de passageiros";
  if (classe === "5120") return "Transporte de cargas";
  // Locação de veículos (7711 automóveis sem condutor, 7719 outros meios de transporte).
  if (classe === "7711" || classe === "7719") return "Locadora de veículos";

  if (div >= 1 && div <= 3) return "Agronegócio";
  if (div >= 5 && div <= 9) return "Mineração";
  if (div >= 10 && div <= 33) return "Indústria";
  if (div >= 35 && div <= 39) return "Saneamento e energia";
  if (div >= 41 && div <= 43) return "Construção civil";
  if (div === 46) return "Distribuição";
  if (div === 45 || div === 47) return "Varejo";
  if (div >= 49 && div <= 53) return "Logística";
  if (div === 84) return "Órgão público";
  if (div >= 55 && div <= 99) return "Serviços";
  return null;
}

export type DadosCnpj = {
  cnae: string | null;
  cnaeDescricao: string | null;
  razaoSocial: string | null;
  situacao: string | null;
};

/** Lê a resposta da BrasilAPI / Minha Receita (mesmo formato). */
export function lerRespostaCnpj(json: any): DadosCnpj {
  const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    cnae: normalizarCnae(json?.cnae_fiscal ?? null),
    cnaeDescricao: txt(json?.cnae_fiscal_descricao),
    razaoSocial: txt(json?.razao_social),
    situacao: txt(json?.descricao_situacao_cadastral),
  };
}

// ------------------------------------------------------------------ Histórico / gráfico

export type EventoSegmento = {
  id: string;
  created_at: string;
  alterado_por: string | null;
  company_id: string | null;
  company_name: string | null;
  segmento_anterior: string | null;
  segmento_novo: string | null;
};

export type Agrupamento = "dia" | "semana" | "mes";

/** Dia aaaa-mm-dd no horário de São Paulo. */
export function diaSP(iso: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

/** Chave do período: o próprio dia, a segunda-feira da semana ou aaaa-mm. */
export function chavePeriodo(dia: string, agrupar: Agrupamento): string {
  if (agrupar === "mes") return dia.slice(0, 7);
  if (agrupar === "semana") {
    const t = Date.parse(`${dia}T00:00:00Z`);
    const dow = new Date(t).getUTCDay(); // 0 = domingo
    const volta = dow === 0 ? 6 : dow - 1;
    return new Date(t - volta * 86_400_000).toISOString().slice(0, 10);
  }
  return dia;
}

/** Todas as chaves de período entre dois dias (inclusive), para o gráfico não pular períodos vazios. */
export function periodosEntre(de: string, ate: string, agrupar: Agrupamento): string[] {
  const out: string[] = [];
  let t = Date.parse(`${de}T00:00:00Z`);
  const fim = Date.parse(`${ate}T00:00:00Z`);
  while (t <= fim) {
    const k = chavePeriodo(new Date(t).toISOString().slice(0, 10), agrupar);
    if (out[out.length - 1] !== k) out.push(k);
    t += 86_400_000;
  }
  return out;
}

export const SEM_AUTOR = "Sistema / sem usuário";

export type SerieSegmento = {
  /** Uma linha por período: { periodo, [nome da pessoa]: quantidade, total }. */
  linhas: Record<string, string | number>[];
  pessoas: string[];
  ranking: { pessoa: string; total: number; empresas: number }[];
  total: number;
};

/**
 * Quantas atualizações de segmento cada pessoa fez por período (só eventos que mudaram o valor;
 * apagar o segmento também conta). `nomes` = user_id → nome.
 */
export function serieSegmentoPorPessoa(
  eventos: EventoSegmento[],
  nomes: Map<string, string>,
  de: string,
  ate: string,
  agrupar: Agrupamento,
): SerieSegmento {
  const nomeDe = (id: string | null) => (id ? nomes.get(id) ?? "Usuário removido" : SEM_AUTOR);
  const dentro = eventos.filter((e) => {
    const d = diaSP(e.created_at);
    return d >= de && d <= ate && (e.segmento_anterior ?? "").trim() !== (e.segmento_novo ?? "").trim();
  });
  const periodos = periodosEntre(de, ate, agrupar);
  const porPeriodo = new Map<string, Map<string, number>>(periodos.map((p) => [p, new Map()]));
  const porPessoa = new Map<string, { total: number; empresas: Set<string> }>();
  for (const e of dentro) {
    const p = chavePeriodo(diaSP(e.created_at), agrupar);
    const quem = nomeDe(e.alterado_por);
    const m = porPeriodo.get(p) ?? new Map<string, number>();
    m.set(quem, (m.get(quem) ?? 0) + 1);
    porPeriodo.set(p, m);
    const acc = porPessoa.get(quem) ?? { total: 0, empresas: new Set<string>() };
    acc.total += 1;
    acc.empresas.add(e.company_id ?? e.company_name ?? e.id);
    porPessoa.set(quem, acc);
  }
  const ranking = [...porPessoa.entries()]
    .map(([pessoa, v]) => ({ pessoa, total: v.total, empresas: v.empresas.size }))
    .sort((a, b) => b.total - a.total || a.pessoa.localeCompare(b.pessoa, "pt-BR"));
  const pessoas = ranking.map((r) => r.pessoa);
  const linhas = [...porPeriodo.keys()].sort().map((periodo) => {
    const m = porPeriodo.get(periodo)!;
    const linha: Record<string, string | number> = { periodo, total: 0 };
    for (const p of pessoas) {
      const n = m.get(p) ?? 0;
      linha[p] = n;
      linha.total = (linha.total as number) + n;
    }
    return linha;
  });
  return { linhas, pessoas, ranking, total: dentro.length };
}
