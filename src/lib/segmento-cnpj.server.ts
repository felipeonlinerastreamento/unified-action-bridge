/**
 * Consulta pública do CNPJ (atividade principal) para sugerir o Segmento da empresa.
 * BrasilAPI primeiro; se falhar ou limitar, a Minha Receita (mesmo formato de resposta).
 * Só leitura (GET), então não passa pelo modo teste. Regras puras em segmento-cnae.ts.
 */
import { lerRespostaCnpj, segmentoPorCnae, soDigitosCnpj, type DadosCnpj } from "@/lib/segmento-cnae";

export type ConsultaSegmento = DadosCnpj & { segmento: string | null };

export class CnpjNaoEncontrado extends Error {}
export class CnpjLimiteConsultas extends Error {}

const FONTES = [
  (cnpj: string) => `https://brasilapi.com.br/api/cnpj/v1/${cnpj}`,
  (cnpj: string) => `https://minhareceita.org/${cnpj}`,
];

export async function consultarSegmentoCnpj(cnpjBruto: string): Promise<ConsultaSegmento> {
  const cnpj = soDigitosCnpj(cnpjBruto);
  if (cnpj.length !== 14) throw new Error("Informe um CNPJ com 14 dígitos.");
  let naoEncontrado = false;
  let limitado = false;
  let ultimoErro = "";
  for (const url of FONTES) {
    try {
      const r = await fetch(url(cnpj), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
      if (r.status === 404 || r.status === 400) { naoEncontrado = true; continue; }
      if (r.status === 429) { limitado = true; continue; }
      if (!r.ok) { ultimoErro = `HTTP ${r.status}`; continue; }
      const dados = lerRespostaCnpj(await r.json());
      return { ...dados, segmento: segmentoPorCnae(dados.cnae) };
    } catch (e: any) {
      ultimoErro = e?.message ?? String(e);
    }
  }
  if (naoEncontrado) throw new CnpjNaoEncontrado("CNPJ não encontrado na Receita.");
  if (limitado) throw new CnpjLimiteConsultas("Muitas consultas seguidas; tente de novo em um minuto.");
  throw new Error(`Não foi possível consultar o CNPJ agora (${ultimoErro || "sem resposta"}).`);
}
