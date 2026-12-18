// "Tentar recuperar" (placa sem comunicação): manda por SMS o comando de reinício padrão do modelo do rastreador,
// espera alguns minutos e diz se voltou. Sem retorno, a manutenção já nasce com a tentativa marcada.
// Regras puras, testadas em recuperacao.test.ts. Pedido do Felipe (17/12/2026).

import { comandoServeModelo, type Situacao } from "./configurador";

export type SituacaoTentativa = "enviando" | "aguardando" | "voltou" | "sem_retorno" | "falha";

export const ROTULO_TENTATIVA: Record<SituacaoTentativa, string> = {
  enviando: "Enviando o reinício",
  aguardando: "Aguardando o retorno",
  voltou: "Voltou a comunicar",
  sem_retorno: "Sem retorno",
  falha: "SMS não chegou",
};

export const ESPERA_PADRAO_MIN = 15;
/** Uma tentativa vale para a manutenção por este tempo. */
export const VALIDADE_TENTATIVA_DIAS = 7;
/** Envio automático: a mesma placa só recebe outra tentativa depois deste tempo. */
export const INTERVALO_AUTOMATICO_DIAS = 7;
export const MAX_AUTOMATICO_DIA_PADRAO = 200;

export interface ComandoRecuperacao { id: string; nome: string; modelo: string | null; conteudo: string; intervalo_segundos: number; ativo: boolean; recuperacao: boolean }

/** Comando de reinício do modelo: o marcado para o modelo ganha do marcado para todos os modelos. Nulo sem comando. */
export function escolherComandoRecuperacao<T extends ComandoRecuperacao>(comandos: T[], modelo: string | null | undefined): T | null {
  const marcados = comandos.filter((c) => c.ativo && c.recuperacao && c.conteudo.trim());
  const doModelo = marcados.find((c) => c.modelo && comandoServeModelo(c.modelo, modelo));
  if (doModelo) return doModelo;
  return marcados.find((c) => !c.modelo || !c.modelo.trim()) ?? null;
}

export function esperaValida(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(240, Math.max(5, n)) : ESPERA_PADRAO_MIN;
}

/**
 * Situação de uma tentativa. Voltou (confirmado na plataforma ou recuperado no Reconnect) ganha de tudo; SMS que
 * falhou é falha; enquanto o SMS não saiu é "enviando"; depois disso espera `esperaMin` e, sem confirmação, fica sem retorno.
 */
export function situacaoTentativa(t: { sms: Situacao; criadaEm: string; esperaMin: number; voltouEm?: string | null; agora?: Date }): SituacaoTentativa {
  if (t.voltouEm) return "voltou";
  if (t.sms === "falha") return "falha";
  if (t.sms === "pendente" || t.sms === "na_fila") return "enviando";
  const agora = (t.agora ?? new Date()).getTime();
  const fim = new Date(t.criadaEm).getTime() + esperaValida(t.esperaMin) * 60_000;
  return agora < fim ? "aguardando" : "sem_retorno";
}

/** Minutos que faltam para fechar a espera (0 quando já passou). */
export function minutosRestantes(criadaEm: string, esperaMin: number, agora: Date = new Date()): number {
  const fim = new Date(criadaEm).getTime() + esperaValida(esperaMin) * 60_000;
  return Math.max(0, Math.ceil((fim - agora.getTime()) / 60_000));
}

/** Tentativa ainda em andamento: não manda outra por cima. */
export function emAndamento(s: SituacaoTentativa): boolean {
  return s === "enviando" || s === "aguardando";
}

/** A tentativa vale para marcar a manutenção: feita há até 7 dias e sem volta confirmada. */
export function tentativaValeParaManutencao(t: { situacao: SituacaoTentativa; criadaEm: string }, agora: Date = new Date()): boolean {
  if (t.situacao === "voltou") return false;
  return agora.getTime() - new Date(t.criadaEm).getTime() <= VALIDADE_TENTATIVA_DIAS * 86_400_000;
}

const dataHoraBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Linha do checklist da manutenção. */
export function textoTentativa(t: { situacao: SituacaoTentativa; criadaEm: string; comandoNome?: string | null; respondeu?: boolean }): string {
  const cmd = t.comandoNome ? ` (${t.comandoNome})` : "";
  const fim = t.situacao === "falha" ? "o SMS não chegou ao rastreador"
    : t.situacao === "voltou" ? "voltou a comunicar"
    : t.situacao === "sem_retorno" ? `sem retorno${t.respondeu ? " (o rastreador respondeu ao SMS)" : ""}`
    : "aguardando retorno";
  return `Reinício por SMS${cmd} em ${dataHoraBR(t.criadaEm)}: ${fim}`;
}

/** Na manutenção, a tentativa marca "Reconfigurar equipamento" como feito (o reset do chip fica para a API dos chips). */
export const PROCEDIMENTO_DA_TENTATIVA = "Reconfigurar equipamento";

export function procedimentosComTentativa<P extends { item: string; situacao: string; motivo?: string }>(procs: P[]): P[] {
  return procs.map((p) => (p.item === PROCEDIMENTO_DA_TENTATIVA && !p.situacao ? ({ ...p, situacao: "feito", motivo: "" } as P) : p));
}

/** Placa só letras e números, maiúscula. */
export const chavePlacaRecuperacao = (p: unknown) => String(p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Envio automático (Reconnect): quais placas recebem o reinício agora. Fica de fora a placa tentada nos últimos dias,
 * a repetida e o que passar do limite do dia (contando o que já saiu hoje).
 */
export function selecionarAutomaticos(placas: string[], o: { tentadasRecentes: Iterable<string>; enviadasHoje: number; maxDia: number }) {
  const recentes = new Set([...o.tentadasRecentes].map(chavePlacaRecuperacao));
  const vistas = new Set<string>();
  const enviar: string[] = [];
  let jaTentadas = 0, foraDoLimite = 0;
  const vagas = Math.max(0, o.maxDia - o.enviadasHoje);
  for (const bruta of placas) {
    const p = chavePlacaRecuperacao(bruta);
    if (!p || vistas.has(p)) continue;
    vistas.add(p);
    if (recentes.has(p)) { jaTentadas++; continue; }
    if (enviar.length >= vagas) { foraDoLimite++; continue; }
    enviar.push(p);
  }
  return { enviar, jaTentadas, foraDoLimite };
}
