/**
 * Mensagens por ociosidade (Configurações › Mensagens por ociosidade): o alvo da regra é QUEM está parado.
 * - "customer": o cliente não respondeu à nossa última mensagem ("ainda está aí?").
 * - "operator": o cliente escreveu por último e a equipe ainda não respondeu ("já volto com devolutiva").
 */
export function regraDeOciosidadeVale(alvo: "customer" | "operator", ultimaFoiNossa: boolean): boolean {
  return alvo === "customer" ? ultimaFoiNossa : !ultimaFoiNossa;
}
