// Meu Desempenho: contribuições do operador que melhoram o atendimento
// (tabela contribuicoes_operador, migração 0138, alimentada por gatilhos).
import type { SugestaoEvolucao } from "./operator-scorecard.ts";

export type TipoContribuicao = "robo" | "cadastro_cliente" | "assistente_ia";
export type Contribuicao = { tipo: TipoContribuicao; acao: string; descricao: string | null; dia: string; criado_em: string };

export const TIPOS_CONTRIBUICAO: { id: TipoContribuicao; rotulo: string; legenda: string; sugestao: string }[] = [
  {
    id: "robo", rotulo: "Ajustes no robô de atendimento",
    legenda: "Conta quando você ensina o robô, avalia uma resposta automática (👍/👎), ajusta uma resposta do robô ou revisa uma sugestão de aprendizado.",
    sugestao: "Quando o robô responder errado ou chamar você, avalie a resposta ou use “Ensinar o robô” na conversa.",
  },
  {
    id: "cadastro_cliente", rotulo: "Cadastros de clientes atualizados",
    legenda: "Conta cada cliente cadastrado ou com cadastro atualizado por você (dados, contatos, telefones, observações). O mesmo cliente no mesmo dia conta uma vez.",
    sugestao: "Ao notar telefone, contato ou e-mail desatualizado no atendimento, corrija em Contatos › Empresas.",
  },
  {
    id: "assistente_ia", rotulo: "Instruções no assistente de IA",
    legenda: "Conta instruções novas, documentos e arquivos que você colocou no assistente de IA.",
    sugestao: "Quando o assistente de IA errar ou faltar informação, registre uma instrução ou documento (Configurações › Assistente IA) ou passe ao gestor.",
  },
];

export type ContagemContribuicoes = Record<TipoContribuicao, number>;

/** Quantas contribuições de cada tipo há entre `de` e `ate` (AAAA-MM-DD, inclusivo). */
export function contarContribuicoes(linhas: Pick<Contribuicao, "tipo" | "dia">[], de: string, ate: string): ContagemContribuicoes {
  const c: ContagemContribuicoes = { robo: 0, cadastro_cliente: 0, assistente_ia: 0 };
  for (const l of linhas) if (l.dia >= de && l.dia <= ate && l.tipo in c) c[l.tipo]++;
  return c;
}

/**
 * Sugestões a partir das contribuições: diminuiu em relação ao período anterior → foco;
 * nenhuma no período → atenção (com a dica de como contribuir); aumentou → manter.
 */
export function sugestoesContribuicoes(atual: ContagemContribuicoes, anterior: ContagemContribuicoes | null): SugestaoEvolucao[] {
  const out: SugestaoEvolucao[] = [];
  for (const t of TIPOS_CONTRIBUICAO) {
    const a = atual[t.id], b = anterior?.[t.id] ?? null;
    if (b != null && a < b) out.push({ id: t.id, tipo: "foco", titulo: t.rotulo, texto: `Foi de ${b} para ${a}. ${t.sugestao}` });
    else if (a === 0) out.push({ id: t.id, tipo: "atencao", titulo: t.rotulo, texto: `Nenhum no período. ${t.sugestao}` });
    else if (b != null && a > b) out.push({ id: t.id, tipo: "manter", titulo: t.rotulo, texto: `Subiu de ${b} para ${a}. Continue contribuindo.` });
  }
  return out;
}
