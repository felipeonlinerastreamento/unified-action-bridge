// Várias placas ao finalizar um atendimento (pedido do Felipe, 05/12/2026).
// - "Abrir vários chamados" desmarcado: um chamado só; o campo Placa fica com a 1ª placa (o GSystem
//   aceita uma, sem hífen) e todas as placas vão escritas na observação do chamado e da pendência.
// - Marcado: um chamado (e uma pendência no GSystem) por placa, com os mesmos dados do principal;
//   a mensagem de encerramento sai uma vez só, com todos os protocolos.
// Regras puras testadas em placas-chamado.test.ts.

/** Placa sem espaço, hífen ou ponto, em maiúsculas (padrão do GSystem: AAA1111 / AAA1A11). */
export function normalizarPlaca(texto: string): string {
  return String(texto || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Placa antiga (AAA1111) ou Mercosul (AAA1A11). */
export function placaValida(placa: string): boolean {
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(normalizarPlaca(placa));
}

/** Separa um texto colado ("ABC1234, DEF-5678; ghi1j23") em placas normalizadas, sem repetir. */
export function separarPlacas(texto: string): string[] {
  const partes = String(texto || "")
    .toUpperCase()
    .split(/[\s,;/|\n]+/)
    .map((p) => normalizarPlaca(p))
    .filter(Boolean);
  // "ABC 1234" digitado com espaço: junta pedaços de 3 letras + 4 caracteres.
  const juntas: string[] = [];
  for (let i = 0; i < partes.length; i++) {
    const a = partes[i];
    const b = partes[i + 1];
    if (/^[A-Z]{3}$/.test(a) && b && /^\d[A-Z0-9]\d{2}$/.test(b)) {
      juntas.push(a + b);
      i++;
    } else {
      juntas.push(a);
    }
  }
  return [...new Set(juntas)];
}

/** Acrescenta placas (texto digitado ou colado) à lista, sem repetir e mantendo a ordem. */
export function adicionarPlacas(lista: string[], texto: string): string[] {
  const atuais = lista.map(normalizarPlaca).filter(Boolean);
  const novas = separarPlacas(texto).filter((p) => !atuais.includes(p));
  return [...atuais, ...novas];
}

export function removerPlaca(lista: string[], placa: string): string[] {
  const alvo = normalizarPlaca(placa);
  return lista.filter((p) => normalizarPlaca(p) !== alvo);
}

/** Um chamado só com várias placas: acrescenta a lista na observação (sem repetir se já estiver lá). */
export function notasComPlacas(notas: string | null | undefined, placas: string[]): string {
  const base = String(notas || "").trim();
  const lista = placas.map(normalizarPlaca).filter(Boolean);
  if (lista.length < 2) return base;
  const linha = `Placas: ${lista.join(", ")}`;
  if (base.includes(linha)) return base;
  return base ? `${base}\n\n${linha}` : linha;
}

/** Texto do protocolo na mensagem de encerramento: "01234" ou "01234, 01235 e 01236". */
export function protocolosTexto(protocolos: string[]): string {
  const l = protocolos.filter(Boolean);
  if (l.length <= 1) return l[0] ?? "";
  return `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`;
}
