// Fornecedor do chip pela faixa do ICCID (prefixo mais longo que bate). Regras puras, testadas.

/** ICCID só com dígitos, tirado do texto do GSystem ("8955… - (11) 9…"). */
export function iccidDe(chip: unknown): string {
  const txt = String(chip ?? "");
  const m = txt.match(/\d{15,22}/);
  return m ? m[0] : "";
}

/** Separa o texto do chip do GSystem ("8955… - (11) 9…") em ICCID e número da linha. */
export function separarChip(chip: unknown): { iccid: string; numero: string } {
  const txt = String(chip ?? "").trim();
  if (!txt) return { iccid: "", numero: "" };
  const iccid = iccidDe(txt);
  let resto = iccid ? txt.replace(iccid, " ") : txt;
  resto = resto.replace(/^[\s\-–—|/:;,]+|[\s\-–—|/:;,]+$/g, "").trim();
  if (!iccid) return { iccid: "", numero: resto };
  return { iccid, numero: resto };
}

export function fornecedorDoChip(chip: unknown, mapa: Record<string, string>): string {
  const iccid = iccidDe(chip);
  if (!iccid) return "";
  let melhor = "";
  for (const prefixo of Object.keys(mapa)) {
    if (iccid.startsWith(prefixo) && prefixo.length > melhor.length) melhor = prefixo;
  }
  return melhor ? mapa[melhor] : "";
}

/** Faixas (6 primeiros dígitos do ICCID) encontradas nos chips, com quantidade, da maior para a menor. */
export function faixasEncontradas(chips: unknown[], digitos = 6): { prefixo: string; qtd: number }[] {
  const m = new Map<string, number>();
  for (const c of chips) {
    const iccid = iccidDe(c);
    if (iccid.length < digitos) continue;
    const p = iccid.slice(0, digitos);
    m.set(p, (m.get(p) ?? 0) + 1);
  }
  return [...m.entries()].map(([prefixo, qtd]) => ({ prefixo, qtd })).sort((a, b) => b.qtd - a.qtd);
}
