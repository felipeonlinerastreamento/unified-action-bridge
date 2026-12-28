// Aplicações › Instalação (migração 0163): catálogos de instalação e registro das instalações feitas,
// com o ponto CAN de cada máquina e o que ele trouxe. Regras puras (sem React nem Supabase), testadas.

export type TipoCatalogo = "rastreador" | "camera" | "telemetria" | "sensor" | "acessorio" | "outro";

export const TIPOS_CATALOGO: { value: TipoCatalogo; label: string }[] = [
  { value: "rastreador", label: "Rastreador" },
  { value: "camera", label: "Câmera" },
  { value: "telemetria", label: "Telemetria / CAN" },
  { value: "sensor", label: "Sensor" },
  { value: "acessorio", label: "Acessório" },
  { value: "outro", label: "Outro" },
];

export function rotuloTipo(tipo: string | null | undefined): string {
  return TIPOS_CATALOGO.find((t) => t.value === tipo)?.label ?? (tipo || "—");
}

/** Informações que o ponto CAN pode trazer (lista para marcar). Valores estáveis, gravados no banco. */
export const INFORMACOES_CAN: { value: string; label: string }[] = [
  { value: "horimetro", label: "Horímetro" },
  { value: "hodometro", label: "Hodômetro" },
  { value: "rpm", label: "RPM" },
  { value: "velocidade", label: "Velocidade" },
  { value: "combustivel_nivel", label: "Nível de combustível" },
  { value: "combustivel_consumo", label: "Consumo de combustível" },
  { value: "temperatura_motor", label: "Temperatura do motor" },
  { value: "pressao_oleo", label: "Pressão do óleo" },
  { value: "carga_motor", label: "Carga do motor" },
  { value: "pedal_acelerador", label: "Pedal do acelerador" },
  { value: "freio", label: "Freio" },
  { value: "marcha_lenta", label: "Marcha lenta" },
  { value: "codigos_falha", label: "Códigos de falha" },
  { value: "bateria", label: "Tensão da bateria" },
  { value: "adblue", label: "Arla / AdBlue" },
];

export const TIPOS_MAQUINA = ["Máquina pesada", "Caminhão", "Ônibus", "Carro / utilitário", "Moto", "Empilhadeira", "Implemento", "Outro"];
export const PROTOCOLOS_CAN = ["J1939", "FMS", "OBD-II", "ISO 15765", "Proprietário", "Não identificado"];

export function rotuloInformacao(v: string): string {
  return INFORMACOES_CAN.find((i) => i.value === v)?.label ?? v;
}

/** Lista legível do que o CAN trouxe, na ordem do catálogo; valores fora do catálogo vão ao final. */
export function informacoesTexto(valores: string[] | null | undefined): string {
  const lista = Array.from(new Set((valores ?? []).map((v) => v.trim()).filter(Boolean)));
  const ordem = (v: string) => {
    const i = INFORMACOES_CAN.findIndex((x) => x.value === v);
    return i === -1 ? INFORMACOES_CAN.length : i;
  };
  return lista.sort((a, b) => ordem(a) - ordem(b)).map(rotuloInformacao).join(", ");
}

/** Marca/desmarca uma informação, sem repetir. */
export function alternarInformacao(valores: string[], v: string): string[] {
  return valores.includes(v) ? valores.filter((x) => x !== v) : [...valores, v];
}

export type RegistroInstalacao = {
  id?: string;
  data_instalacao: string;
  cliente?: string | null;
  placa?: string | null;
  maquina_tipo?: string | null;
  maquina_marca: string;
  maquina_modelo?: string | null;
  maquina_ano?: string | null;
  equipamento: string;
  equipamento_serie?: string | null;
  catalogo_id?: string | null;
  can_ponto?: string | null;
  can_fios?: string | null;
  can_protocolo?: string | null;
  can_informacoes: string[];
  can_informacoes_obs?: string | null;
  tecnico?: string | null;
  observacoes?: string | null;
};

export type CatalogoInstalacao = {
  id?: string;
  tipo: TipoCatalogo;
  fabricante?: string | null;
  modelo: string;
  titulo: string;
  descricao?: string | null;
  link?: string | null;
  ativo: boolean;
  /** Quando o catálogo é de uma máquina (ex.: Caterpillar 320), migração 0164. */
  maquina_marca?: string | null;
  maquina_modelo?: string | null;
};

const vazio = (s: string | null | undefined) => !s || !s.trim();

/** Erros de preenchimento da instalação (lista vazia = pode salvar). */
export function validarRegistro(r: RegistroInstalacao): string[] {
  const erros: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.data_instalacao ?? "")) erros.push("Informe a data da instalação.");
  if (vazio(r.maquina_marca)) erros.push("Informe a marca da máquina (ex.: Caterpillar).");
  if (vazio(r.equipamento)) erros.push("Informe o equipamento instalado (ex.: J-R12).");
  const temCan = !vazio(r.can_ponto) || !vazio(r.can_fios) || !vazio(r.can_protocolo) || (r.can_informacoes ?? []).length > 0;
  if (temCan && vazio(r.can_ponto)) erros.push("Diga onde foi feito o ponto CAN.");
  return erros;
}

export function validarCatalogo(c: CatalogoInstalacao): string[] {
  const erros: string[] = [];
  if (vazio(c.modelo)) erros.push("Informe o modelo do equipamento.");
  if (vazio(c.titulo)) erros.push("Dê um título ao catálogo.");
  if (!vazio(c.link) && !/^https?:\/\/\S+$/i.test(c.link!.trim())) erros.push("O link precisa começar com http:// ou https://.");
  return erros;
}

/** Limpa textos (espaços nas pontas; vazio vira null) antes de gravar. */
export function limparTextos<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string") { const t = v.trim(); out[k] = t === "" ? null : t; }
    else out[k] = v;
  }
  return out as T;
}

/** "Caterpillar 320 (2019)" */
export function descricaoMaquina(r: Pick<RegistroInstalacao, "maquina_marca" | "maquina_modelo" | "maquina_ano">): string {
  const base = [r.maquina_marca, r.maquina_modelo].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
  const ano = (r.maquina_ano ?? "").trim();
  return ano ? `${base} (${ano})` : base;
}

/** Resumo do ponto CAN numa linha, para a lista e a exportação. */
export function resumoCan(r: Pick<RegistroInstalacao, "can_ponto" | "can_protocolo" | "can_informacoes">): string {
  const partes: string[] = [];
  if (!vazio(r.can_ponto)) partes.push(r.can_ponto!.trim());
  if (!vazio(r.can_protocolo)) partes.push(r.can_protocolo!.trim());
  const info = informacoesTexto(r.can_informacoes);
  if (info) partes.push(`trouxe: ${info}`);
  return partes.join(" · ");
}

/** Catálogos ativos que servem para o equipamento digitado (mesmo modelo, sem diferenciar acento, hífen ou espaço). */
export function catalogosDoEquipamento<C extends Pick<CatalogoInstalacao, "modelo" | "ativo">>(catalogos: C[], equipamento: string): C[] {
  const chave = compactar(equipamento);
  if (!chave) return [];
  return catalogos.filter((c) => c.ativo && compactar(c.modelo) === chave);
}

function compactar(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Caminho do arquivo no bucket "instalacao": catalogos/<id>/ ou registros/<id>/, com nome seguro. */
export function caminhoAnexo(dono: "catalogos" | "registros", id: string, nomeArquivo: string, agora = Date.now()): string {
  const limpo = nomeArquivo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/_+/g, "_").replace(/^[._]+/, "").slice(-80) || "arquivo";
  return `${dono}/${id}/${agora}-${limpo}`;
}

export const TAMANHO_MAXIMO_ANEXO = 25 * 1024 * 1024;

export function tamanhoTexto(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Data de hoje em Brasília (aaaa-mm-dd). */
export function hojeSaoPaulo(agora = new Date()): string {
  return agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

// ---------------------------------------------------------------------------------------------
// Busca com sugestões: quando não há o modelo exato (ex.: "Caterpillar 320"), mostra os mais próximos
// (mesma marca e número de modelo mais perto: 313, 330, 200…).

export type CamposBusca = { marca?: string | null; modelo?: string | null; outros?: (string | null | undefined)[] };
export type Sugestao<T> = { item: T; motivo: string; pontos: number };

function normalizar(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Palavras e números da busca ("Caterpillar 320D" → ["caterpillar", "320d"]). */
export function termosBusca(s: string): string[] {
  return normalizar(s).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Números de um modelo ("320D", "CAT 313 F" → [320], [313]). */
function numeros(s: string | null | undefined): number[] {
  return (normalizar(s).match(/\d+/g) ?? []).map(Number).filter((n) => Number.isFinite(n));
}

function textoCompleto(c: CamposBusca): string {
  return [c.marca, c.modelo, ...(c.outros ?? [])].map(normalizar).join(" ");
}

/** Todas as palavras da busca aparecem no item (sem diferenciar acento, hífen ou espaço). */
export function casaExato(c: CamposBusca, consulta: string): boolean {
  const termos = termosBusca(consulta);
  if (!termos.length) return true;
  const texto = textoCompleto(c);
  const compacto = texto.replace(/[^a-z0-9]/g, "");
  return termos.every((t) => texto.includes(t) || compacto.includes(t));
}

/**
 * Itens que batem com a busca; se nenhum bater, até `max` sugestões dos mais próximos:
 * mesma marca primeiro, e entre eles o número de modelo mais perto do buscado.
 */
export function buscarComSugestoes<T>(itens: T[], consulta: string, campos: (t: T) => CamposBusca, max = 5): { exatos: T[]; sugestoes: Sugestao<T>[] } {
  const termos = termosBusca(consulta);
  if (!termos.length) return { exatos: itens, sugestoes: [] };
  const exatos = itens.filter((t) => casaExato(campos(t), consulta));
  if (exatos.length) return { exatos, sugestoes: [] };

  const palavras = termos.filter((t) => !/^\d/.test(t) && t.length >= 2);
  const nums = numeros(consulta);
  const pontuadas: Sugestao<T>[] = [];
  for (const item of itens) {
    const c = campos(item);
    const marca = normalizar(c.marca);
    const texto = textoCompleto(c);
    const palavrasItem = texto.split(/[^a-z0-9]+/).filter(Boolean);
    const mesmaMarca = !!marca && palavras.some((p) => marca.includes(p) || (p.length >= 3 && marca.startsWith(p.slice(0, 3)) && p.startsWith(marca.slice(0, 3))));
    let pontos = mesmaMarca ? 100 : 0;
    // Palavras parecidas fora da marca (ex.: "escavadeira", prefixo de 4 letras).
    for (const p of palavras) {
      if (mesmaMarca && marca.includes(p)) continue;
      if (palavrasItem.some((w) => w.length >= 4 && p.length >= 4 && (w.startsWith(p.slice(0, 4)) || p.startsWith(w.slice(0, 4))))) pontos += 15;
    }
    let dif: number | null = null;
    const numsItem = [...numeros(c.modelo), ...(c.outros ?? []).flatMap(numeros)];
    if (nums.length && numsItem.length) {
      dif = Math.min(...nums.flatMap((a) => numsItem.map((b) => Math.abs(a - b))));
      pontos += 50 / (1 + dif / 10);
    }
    if (pontos < 15) continue;
    const motivo = mesmaMarca
      ? dif !== null && dif <= 50 ? "Mesma marca, modelo próximo" : "Mesma marca"
      : dif !== null && dif <= 50 ? "Modelo com número próximo" : "Nome parecido";
    pontuadas.push({ item, motivo, pontos });
  }
  pontuadas.sort((a, b) => b.pontos - a.pontos);
  return { exatos: [], sugestoes: pontuadas.slice(0, max) };
}

// ---------------------------------------------------------------------------------------------
// Foto do catálogo (migração 0178).

export const TAMANHO_MAXIMO_FOTO = 15 * 1024 * 1024;

/** Erro da foto escolhida, ou null se pode enviar. */
export function erroFotoCatalogo(arquivo: { type: string; size: number; name: string }): string | null {
  const imagem = (arquivo.type || "").startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(arquivo.name);
  if (!imagem) return "Escolha uma imagem (JPG, PNG ou WEBP).";
  if (arquivo.size > TAMANHO_MAXIMO_FOTO) return "A foto passa de 15 MB.";
  return null;
}

/** Caminho da foto do catálogo no bucket "instalacao" (catalogos/<id>/foto-...). */
export function caminhoFotoCatalogo(id: string, nomeArquivo: string, agora = Date.now()): string {
  return caminhoAnexo("catalogos", id, `foto-${nomeArquivo}`, agora);
}
