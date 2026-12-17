/**
 * Finalização da categoria Teste de Equipamento na Central: o protocolo de abertura
 * do serviço é obrigatório. Só admin pode finalizar sem ele, e então a observação
 * (motivo) é obrigatória. Com ou sem protocolo o teste segue para o setor configurado
 * (Administrativo) como "A resolver".
 */
export type ResultadoTesteProtocolo = "parcial" | "concluido" | "";

export type DadosProtocoloTeste = {
  temProtocolo: boolean;
  resultado: ResultadoTesteProtocolo;
  semProtocolo: boolean;
  motivoSemProtocolo: string;
  isAdmin: boolean;
};

/** Mensagem de erro, ou null quando pode seguir. */
export function validarProtocoloTeste(d: DadosProtocoloTeste): string | null {
  if (d.semProtocolo) {
    if (!d.isAdmin) return "Só administradores podem finalizar o teste sem o número de protocolo.";
    if (!d.motivoSemProtocolo.trim()) return "Informe na observação por que o teste está sendo finalizado sem protocolo.";
    return null;
  }
  if (!d.temProtocolo) return "Selecione o protocolo de abertura do serviço: digite o número e clique nele na lista.";
  if (!d.resultado) return "Escolha o resultado do teste: Teste parcial ou Serviço concluído.";
  return null;
}

/** Linha acrescentada à observação do chamado quando o admin finaliza sem protocolo. */
export function notaSemProtocolo(motivo: string, quem?: string | null): string {
  const autor = quem?.trim() ? ` (admin: ${quem.trim()})` : " (admin)";
  return `Finalizado sem protocolo de abertura${autor}. Motivo: ${motivo.trim()}`;
}
