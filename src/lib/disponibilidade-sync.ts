// Envia a situação da Disponibilidade Física para o estoque do Seu Instalador (sem travar a ação no Gestão).
import { toast } from "sonner";
import { atualizarStatusNoSeuInstalador } from "@/lib/seu-instalador.functions";
import { rotuloSituacao, type Situacao } from "@/lib/disponibilidade";

/** Situações que existem no estoque da base do Seu Instalador. As demais (técnico, instalado) ele mesmo controla. */
export const SITUACOES_SINCRONIZADAS: Situacao[] = ["em_manutencao", "disponivel", "reservado", "descarte"];

export async function sincronizarComSeuInstalador(series: string[], situacao: Situacao, observacao?: string | null) {
  if (!series.length || !SITUACOES_SINCRONIZADAS.includes(situacao)) return;
  try {
    const { resultados } = await atualizarStatusNoSeuInstalador({ data: { series, status: rotuloSituacao(situacao), ...(observacao ? { observacao } : {}) } });
    const falhas = resultados.filter((r) => !r.ok);
    if (falhas.length === 0) toast.success(`Seu Instalador atualizado: ${rotuloSituacao(situacao)}.`);
    else {
      const motivo = (m?: string) => (m === "not_found" ? "não está no estoque do Seu Instalador" : m === "not_at_base" ? "não está na base (com técnico ou em transferência)" : m === "ambiguous" ? "mais de um equipamento no Seu Instalador termina com esse número; ajuste lá" : m || "erro");
      toast.warning(`Não atualizou no Seu Instalador: ${falhas.map((f) => `${f.serie} (${motivo(f.motivo)})`).join("; ")}`);
    }
  } catch (e: any) {
    toast.warning(`Gravado no Gestão, mas não no Seu Instalador: ${e?.message ?? "falha na integração"}`);
  }
}
