// Relatório de atendimentos em aberto por operador (usado pelo Resumo IA).
// A tabela é montada aqui, com os dados reais; a IA só escreve o resumo por cima.

export type TicketAberto = {
  protocolo: string;
  operador: string;
  setor: string | null;
  contato: string | null;
  status: string;
  abertoEm: string; // ISO
};

/** A pergunta pede a lista de atendimentos em aberto / pendentes? */
export function ehPerguntaAbertos(texto: string): boolean {
  const t = texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return /(em aberto|abertos|pendentes|nao finalizad|sem finalizar|parados|em andamento)/.test(t)
    && /(atendiment|chamad|ticket|protocol)/.test(t);
}

/** Dias inteiros entre a abertura e agora (nunca negativo). */
export function diasEmAberto(abertoEm: string, agora: Date = new Date()): number {
  const ms = agora.getTime() - new Date(abertoEm).getTime();
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 86_400_000) : 0;
}

const dataBR = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export type GrupoOperador = { operador: string; itens: (TicketAberto & { dias: number })[]; maiorAtraso: number };

/** Agrupa por operador (mais atendimentos primeiro); dentro do grupo, o mais antigo primeiro. */
export function agruparAbertos(lista: TicketAberto[], agora: Date = new Date()): GrupoOperador[] {
  const mapa = new Map<string, (TicketAberto & { dias: number })[]>();
  for (const t of lista) {
    const k = t.operador || "Sem responsável";
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k)!.push({ ...t, dias: diasEmAberto(t.abertoEm, agora) });
  }
  return [...mapa.entries()]
    .map(([operador, itens]) => {
      itens.sort((a, b) => b.dias - a.dias || a.abertoEm.localeCompare(b.abertoEm));
      return { operador, itens, maiorAtraso: itens[0]?.dias ?? 0 };
    })
    .sort((a, b) => b.itens.length - a.itens.length || b.maiorAtraso - a.maiorAtraso || a.operador.localeCompare(b.operador));
}

const cel = (s: string | null | undefined) => String(s ?? "—").replace(/\|/g, "/").replace(/\s+/g, " ").trim() || "—";

/** Tabela em markdown, um bloco por operador. */
export function tabelaAbertosMarkdown(grupos: GrupoOperador[]): string {
  if (!grupos.length) return "_Nenhum atendimento em aberto._";
  const total = grupos.reduce((s, g) => s + g.itens.length, 0);
  const partes = [`**${total} atendimento(s) em aberto** — ${grupos.length} operador(es)`];
  for (const g of grupos) {
    partes.push(`\n### ${cel(g.operador)} — ${g.itens.length} em aberto (mais antigo: ${g.maiorAtraso} dia(s))`);
    partes.push("| Protocolo | Contato | Setor | Status | Aberto em | Dias em aberto |");
    partes.push("|---|---|---|---|---|---:|");
    for (const t of g.itens) {
      partes.push(`| ${cel(t.protocolo)} | ${cel(t.contato)} | ${cel(t.setor)} | ${cel(t.status)} | ${dataBR(t.abertoEm)} | ${t.dias} |`);
    }
  }
  return partes.join("\n");
}

/** Resumo curto por operador, para a IA comentar sem precisar ver cada linha. */
export function resumoAbertosParaIa(grupos: GrupoOperador[]): string {
  return grupos
    .map((g) => {
      const media = g.itens.length ? Math.round(g.itens.reduce((s, t) => s + t.dias, 0) / g.itens.length) : 0;
      const mais7 = g.itens.filter((t) => t.dias > 7).length;
      return `${g.operador}: ${g.itens.length} em aberto, média ${media} dia(s), mais antigo ${g.maiorAtraso} dia(s), ${mais7} com mais de 7 dias`;
    })
    .join("\n");
}
