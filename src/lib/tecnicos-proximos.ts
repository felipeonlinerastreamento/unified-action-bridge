/**
 * Técnicos mais próximos de uma cidade (Contatos › Base de técnicos).
 *
 * O cadastro guarda a cidade como texto livre ("Belo Horizonte - MG", "Itauna MG",
 * "Campo Grande/MS"). Aqui o texto vira um município do IBGE com coordenadas
 * (tabela `municipios-br.json`, carregada sob demanda) e a distância é em linha reta.
 */
import { haversineKm } from "./robo-agendamento.ts";

/** Linha da tabela de municípios: [nome, UF, latitude, longitude]. */
export type LinhaMunicipio = [string, string, number, number];

export type Municipio = { nome: string; uf: string; lat: number; lng: number };

export type IndiceMunicipios = {
  porNome: Map<string, Municipio[]>;
  nomes: string[];
};

export const UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

/** Sem acento, minúsculo, só letras, números e espaços simples. */
export function normalizarTexto(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function criarIndiceMunicipios(linhas: LinhaMunicipio[]): IndiceMunicipios {
  const porNome = new Map<string, Municipio[]>();
  for (const [nome, uf, lat, lng] of linhas) {
    const chave = normalizarTexto(nome);
    const m = { nome, uf, lat, lng };
    const lista = porNome.get(chave);
    if (lista) lista.push(m);
    else porNome.set(chave, [m]);
  }
  return { porNome, nomes: [...porNome.keys()] };
}

/** Separa "Itauna -MG" em { nome: "itauna", uf: "MG" }. */
export function separarCidadeUf(texto: string): { nome: string; uf: string | null } {
  const norm = normalizarTexto(texto);
  const partes = norm.split(" ").filter(Boolean);
  if (partes.length >= 2) {
    const ultima = partes[partes.length - 1].toUpperCase();
    if (UFS.has(ultima)) return { nome: partes.slice(0, -1).join(" "), uf: ultima };
  }
  return { nome: norm, uf: null };
}

/** Distância de edição (Levenshtein), com corte: devolve max+1 se passar de max. */
export function distanciaEdicao(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const atual = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(ant[j] + 1, atual[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      atual.push(v);
      if (v < menor) menor = v;
    }
    if (menor > max) return max + 1;
    ant = atual;
  }
  return ant[b.length];
}

/** Quantos erros de digitação aceitar para um nome desse tamanho. */
function toleranciaPara(nome: string): number {
  if (nome.length >= 9) return 2;
  if (nome.length >= 5) return 1;
  return 0;
}

/**
 * Municípios que o texto pode ser. Vazio quando não reconhece.
 * Com UF no texto, só daquela UF. Sem acerto exato, aceita pequenos erros de
 * digitação ("Paraupebas" → Parauapebas, "São Joao Del Rey" → São João del Rei).
 */
export function resolverCidade(texto: string, indice: IndiceMunicipios): Municipio[] {
  const { nome, uf } = separarCidadeUf(texto);
  if (nome.length < 3) return [];
  const daUf = (lista: Municipio[]) => (uf ? lista.filter((m) => m.uf === uf) : lista);

  const exato = daUf(indice.porNome.get(nome) || []);
  if (exato.length) return exato;

  const max = toleranciaPara(nome);
  if (max === 0) return [];
  let melhor = max + 1;
  let achados: Municipio[] = [];
  for (const chave of indice.nomes) {
    const d = distanciaEdicao(nome, chave, max);
    if (d > max || d > melhor) continue;
    const lista = daUf(indice.porNome.get(chave) || []);
    if (!lista.length) continue;
    if (d < melhor) {
      melhor = d;
      achados = [...lista];
    } else {
      achados.push(...lista);
    }
  }
  return achados;
}

/** A cidade cadastrada do técnico, só quando não há dúvida (um único município). */
export function municipioDoCadastro(cidade: string | null | undefined, indice: IndiceMunicipios): Municipio | null {
  if (!cidade || !cidade.trim()) return null;
  const lista = resolverCidade(cidade, indice);
  return lista.length === 1 ? lista[0] : null;
}

export function mesmoMunicipio(a: Municipio | null, b: Municipio | null): boolean {
  return !!a && !!b && a.uf === b.uf && normalizarTexto(a.nome) === normalizarTexto(b.nome);
}

export function rotuloMunicipio(m: Municipio): string {
  return `${m.nome}/${m.uf}`;
}

export type TecnicoProximo<T> = { tecnico: T; municipio: Municipio; km: number };

/** Os `limite` técnicos mais perto da origem, do mais perto ao mais longe, com km arredondado. */
export function tecnicosMaisProximos<T>(
  origem: Municipio,
  tecnicos: { tecnico: T; municipio: Municipio | null }[],
  limite = 5,
): TecnicoProximo<T>[] {
  return tecnicos
    .filter((t): t is { tecnico: T; municipio: Municipio } => !!t.municipio)
    .map((t) => ({
      tecnico: t.tecnico,
      municipio: t.municipio,
      km: Math.round(haversineKm({ lat: origem.lat, lng: origem.lng }, { lat: t.municipio.lat, lng: t.municipio.lng })),
    }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limite);
}
