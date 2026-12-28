// Aplicações › Instalação (migração 0163): catálogos de instalação e registro das instalações feitas,
// com o ponto CAN de cada máquina e o que ele trouxe. Regras puras (sem React nem Supabase), testadas.

export type TipoCatalogo = "veiculo" | "rastreador" | "camera" | "telemetria" | "sensor" | "acessorio" | "outro";

export const TIPOS_CATALOGO: { value: TipoCatalogo; label: string }[] = [
  { value: "veiculo", label: "Máquina / veículo" },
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
  modelo: string | null;
  titulo: string;
  descricao?: string | null;
  link?: string | null;
  ativo: boolean;
  maquina_tipo?: string | null;
  /** Quando o catálogo é de uma máquina (ex.: Caterpillar 320), migração 0164. */
  maquina_marca?: string | null;
  maquina_modelo?: string | null;
  /** Padrão de instalação conferido (migração 0182). */
  padrao?: boolean;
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
  if (vazio(c.modelo) && vazio(c.maquina_marca)) erros.push("Informe o equipamento ou a marca da máquina.");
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

/** Nomes da mesma marca (CAT = Caterpillar, GM = Chevrolet, VW = Volkswagen…). */
const APELIDOS_MARCA: string[][] = [
  ["cat", "caterpillar"], ["gm", "chevrolet", "chevy"], ["vw", "volkswagen"], ["mercedes", "mercedes benz", "mb"],
  ["john deere", "jd"], ["range rover", "land rover"], ["bobcat", "bob cat"], ["volvo ce", "volvo"],
];
function apelidos(marca: string): string[] {
  const m = normalizar(marca).trim();
  const grupo = APELIDOS_MARCA.find((g) => g.includes(m));
  return grupo ? grupo.filter((x) => x !== m) : [];
}

function textoCompleto(c: CamposBusca): string {
  return [c.marca, ...apelidos(c.marca ?? ""), c.modelo, ...(c.outros ?? [])].map(normalizar).join(" ");
}

/** Todas as palavras da busca aparecem no item (sem diferenciar acento, hífen ou espaço). */
export function casaExato(c: CamposBusca, consulta: string): boolean {
  const termos = termosBusca(consulta);
  if (!termos.length) return true;
  const texto = textoCompleto(c);
  const compacto = texto.replace(/[^a-z0-9]/g, "");
  return termos.every((t) => texto.includes(t) || compacto.includes(t));
}

const ANO_MIN = 1950, ANO_MAX = 2040;
const ehAno = (n: number) => n >= ANO_MIN && n <= ANO_MAX;

/** Chave da marca juntando apelidos (CAT e Caterpillar dão a mesma). */
export function chaveMarca(marca: string | null | undefined): string {
  const m = normalizar(marca).trim();
  if (!m) return "";
  const grupo = APELIDOS_MARCA.find((g) => g.includes(m));
  return grupo ? grupo[0] : m;
}

function palavrasDe(s: string | null | undefined): string[] {
  return normalizar(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !/^\d/.test(w));
}

const parecida = (p: string, w: string) => p === w || (p.length >= 4 && w.length >= 4 && (w.startsWith(p.slice(0, 4)) || p.startsWith(w.slice(0, 4))));

export type ResultadoBusca<T> = { exatos: T[]; sugestoes: Sugestao<T>[]; relacionados: Sugestao<T>[] };

/**
 * Itens que batem com a busca (todas as palavras). Se nenhum bater, até `max` sugestões:
 * 1. o mesmo modelo de outro ano ("Corolla 2020" → Corolla 2019, Corolla sem ano);
 * 2. outros modelos da mesma marca, digitada ou descoberta pelo modelo ("Corolla" → Toyota), número de modelo mais perto primeiro;
 * 3. nome parecido; número de modelo próximo só quando a busca é só número.
 * Com resultado exato, `relacionados` traz outros modelos da mesma marca dos achados.
 * Ano = número de 4 dígitos entre 1950 e 2040; não entra na comparação do número do modelo.
 */
export function buscarComSugestoes<T>(itens: T[], consulta: string, campos: (t: T) => CamposBusca, max = 6): ResultadoBusca<T> {
  const termos = termosBusca(consulta);
  if (!termos.length) return { exatos: itens, sugestoes: [], relacionados: [] };
  const palavras = termos.filter((t) => !/^\d/.test(t) && t.length >= 2);
  const numerosBusca = numeros(consulta);
  const anos = numerosBusca.filter(ehAno);
  const nums = numerosBusca.filter((n) => !ehAno(n));
  const exatos = itens.filter((t) => casaExato(campos(t), consulta));

  const info = itens.map((item) => {
    const c = campos(item);
    const marca = [normalizar(c.marca), ...apelidos(c.marca ?? "")].filter(Boolean).join(" ");
    const marcaBate = (p: string) => !!marca && (marca.includes(p) || (p.length >= 3 && marca.startsWith(p.slice(0, 3)) && p.startsWith(marca.slice(0, 3))));
    const palavrasMarca = palavras.filter(marcaBate);
    const resto = palavras.filter((p) => !marcaBate(p));
    const doModelo = palavrasDe(c.modelo);
    const numsItem = [...numeros(c.modelo), ...(c.outros ?? []).flatMap(numeros)];
    return {
      item, c, chave: chaveMarca(c.marca),
      marcaDigitada: palavrasMarca.length > 0,
      mesmoModelo: resto.length > 0 && doModelo.length > 0 && resto.some((p) => doModelo.some((w) => parecida(p, w))),
      resto,
      palavrasItem: textoCompleto(c).split(/[^a-z0-9]+/).filter(Boolean),
      anosItem: numsItem.filter(ehAno),
      numsItem: numsItem.filter((n) => !ehAno(n)),
    };
  });
  const nomeMarca = (x: (typeof info)[number]) => (x.c.marca ?? "").trim();

  if (exatos.length) {
    const achados = new Set(exatos);
    const chaves = new Set(info.filter((x) => achados.has(x.item) && x.chave).map((x) => x.chave));
    const relacionados = palavras.length && exatos.length <= 20
      ? info.filter((x) => !achados.has(x.item) && x.chave && chaves.has(x.chave))
          .map((x) => ({ item: x.item, motivo: `Outro modelo da ${nomeMarca(x)}`, pontos: 0 }))
          .slice(0, max)
      : [];
    return { exatos, sugestoes: [], relacionados };
  }

  const marcasDoModelo = new Set(info.filter((x) => x.mesmoModelo && x.chave).map((x) => x.chave));
  const pontuadas: Sugestao<T>[] = [];
  for (const x of info) {
    const difAno = anos.length && x.anosItem.length ? Math.min(...anos.flatMap((a) => x.anosItem.map((b) => Math.abs(a - b)))) : null;
    const difNum = nums.length && x.numsItem.length ? Math.min(...nums.flatMap((a) => x.numsItem.map((b) => Math.abs(a - b)))) : null;
    const pertoNum = difNum !== null && difNum <= 50;
    let pontos = 0;
    let motivo = "";
    if (x.mesmoModelo) {
      pontos = 300 + (difAno !== null ? 40 / (1 + difAno) : 0) + (difNum !== null ? 30 / (1 + difNum / 10) : 0);
      motivo = x.anosItem.length ? `Mesmo modelo, ano ${x.anosItem[0]}` : anos.length ? "Mesmo modelo (sem ano no catálogo)" : "Mesmo modelo";
    } else if (x.marcaDigitada || (x.chave && marcasDoModelo.has(x.chave))) {
      pontos = 100 + (difNum !== null ? 50 / (1 + difNum / 10) : 0) + (difAno !== null ? 10 / (1 + difAno) : 0);
      motivo = x.marcaDigitada ? (pertoNum ? "Mesma marca, modelo próximo" : "Mesma marca") : `Outro modelo da ${nomeMarca(x)}`;
    } else {
      for (const p of x.resto) if (x.palavrasItem.some((w) => w.length >= 4 && p.length >= 4 && parecida(p, w))) pontos += 15;
      if (!palavras.length && difNum !== null) pontos += 50 / (1 + difNum / 10);
      motivo = !palavras.length && pertoNum ? "Modelo com número próximo" : "Nome parecido";
    }
    if (pontos < 15) continue;
    pontuadas.push({ item: x.item, motivo, pontos });
  }
  pontuadas.sort((a, b) => b.pontos - a.pontos);
  return { exatos: [], sugestoes: pontuadas.slice(0, max), relacionados: [] };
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

// ---------------------------------------------------------------------------------------------
// Catálogos do Google Drive (migração 0180): pasta 01 Online Rastreamento › 03 - Instalação › Catalogo,
// organizada como Tipo / Marca / Modelo (Caminhão / Volvo / FH460). Cada pasta de modelo vira um
// catálogo com o link da pasta; marcas sem modelos e as pastas soltas (Dicas, Empresa / X…) também.

/** Arquivo do Drive que serve como foto do catálogo (imagem). */
export function ehImagemDrive(mimeType: string | null | undefined): boolean {
  return !!mimeType && mimeType.startsWith("image/");
}

/** O catálogo tem foto: enviada aqui (foto_path) ou escolhida no Drive (foto_drive_id). */
export function temFotoCatalogo(c: { foto_path?: string | null; foto_drive_id?: string | null }): boolean {
  return !!(c.foto_path || c.foto_drive_id);
}

/** Campos da foto a gravar: enviada, do Drive ou nenhuma (nunca as duas). */
export function camposFotoCatalogo(f: { path?: string | null; driveId?: string | null }): { foto_path: string | null; foto_drive_id: string | null } {
  if (f.path) return { foto_path: f.path, foto_drive_id: null };
  if (f.driveId) return { foto_path: null, foto_drive_id: f.driveId };
  return { foto_path: null, foto_drive_id: null };
}

/** Caminho guardado no anexo que é um arquivo do Drive vinculado (não vai ao armazenamento). */
export function caminhoAnexoDrive(catalogoId: string, fileId: string): string {
  return `drive/${catalogoId}/${fileId}`;
}

/** O anexo é um arquivo do Drive vinculado (sem cópia no armazenamento)? */
export function anexoDoDrive(a: { drive_file_id?: string | null; path?: string | null }): boolean {
  return !!a.drive_file_id || (a.path ?? "").startsWith("drive/");
}

export const DRIVE_PASTA_CATALOGO = "12tb0p51WxR1GYtLqvce-FAMHw-iiMjrx";
export const linkPastaDrive = (id: string) => `https://drive.google.com/drive/folders/${id}`;

const TIPO_PASTA: Record<string, string> = {
  carro: "Carro / utilitário",
  caminhao: "Caminhão",
  maquina: "Máquina pesada",
  moto: "Moto",
  onibus: "Ônibus",
  van: "Van",
  plataforma: "Plataforma",
};
const PASTAS_IGNORADAS = new Set(["nova pasta", "teste", "ffsdd"]);

export type CatalogoDoDrive = {
  tipo: TipoCatalogo;
  maquina_tipo: string | null;
  maquina_marca: string | null;
  maquina_modelo: string | null;
  fabricante: string | null;
  modelo: string | null;
  titulo: string;
  descricao: string;
};

/**
 * Catálogo que uma pasta do Drive representa, pelo caminho a partir da pasta Catalogo
 * (["Maquina", "CAT", "Cat 320"]). null = pasta que não vira catálogo (subpasta de um modelo, "Nova pasta"…).
 */
export function catalogoDaPastaDrive(partes: string[], temSubpastas: boolean): CatalogoDoDrive | null {
  const p = partes.map((s) => s.trim()).filter(Boolean);
  if (!p.length || p.some((s) => PASTAS_IGNORADAS.has(normalizar(s)))) return null;
  const caminho = `Pasta do Google Drive: Catalogo / ${p.join(" / ")}`;
  const tipoMaquina = TIPO_PASTA[normalizar(p[0]).replace(/[^a-z]/g, "")];
  if (tipoMaquina) {
    if (p.length === 1 || p.length > 3) return null;
    if (p.length === 2 && temSubpastas) return null; // a marca entra pelos modelos
    const marca = p[1];
    let modelo: string | null = p[2] ?? null;
    // "CAT 313" dentro de CAT → "313"
    if (modelo && normalizar(modelo).startsWith(`${normalizar(marca)} `)) modelo = modelo.slice(marca.length).trim() || modelo;
    return {
      tipo: "veiculo", maquina_tipo: tipoMaquina, maquina_marca: marca, maquina_modelo: modelo,
      fabricante: null, modelo: null, titulo: [marca, modelo].filter(Boolean).join(" "), descricao: caminho,
    };
  }
  if (normalizar(p[0]) === "empresa") {
    if (p.length !== 2) return null;
    return { tipo: "outro", maquina_tipo: null, maquina_marca: null, maquina_modelo: null, fabricante: p[1], modelo: null, titulo: `Empresa ${p[1]}`, descricao: caminho };
  }
  if (p.length !== 1) return null;
  return { tipo: normalizar(p[0]) === "telemetria" ? "telemetria" : "outro", maquina_tipo: null, maquina_marca: null, maquina_modelo: null, fabricante: null, modelo: null, titulo: p[0], descricao: caminho };
}

export type PastaDrive = { id: string; parentId: string | null; nome: string };

/** Caminho de cada pasta a partir da raiz (sem a raiz) e se ela tem subpastas. */
export function arvorePastas(pastas: PastaDrive[], raizId: string): { id: string; partes: string[]; temSubpastas: boolean }[] {
  const porId = new Map(pastas.map((p) => [p.id, p]));
  const comFilhos = new Set(pastas.map((p) => p.parentId).filter(Boolean) as string[]);
  const out: { id: string; partes: string[]; temSubpastas: boolean }[] = [];
  for (const pasta of pastas) {
    const partes: string[] = [];
    let atual: PastaDrive | undefined = pasta;
    let ok = false;
    for (let i = 0; atual && i < 12; i++) {
      partes.unshift(atual.nome);
      if (atual.parentId === raizId) { ok = true; break; }
      atual = atual.parentId ? porId.get(atual.parentId) : undefined;
    }
    if (ok) out.push({ id: pasta.id, partes, temSubpastas: comFilhos.has(pasta.id) });
  }
  return out;
}

// ---------------------------------------------------------------- Arquivos e envio pelo app do técnico (0182)

/** Tamanho máximo de foto/vídeo enviado pelo app do técnico. */
export const TAMANHO_MAXIMO_APP = 100 * 1024 * 1024;

/** Foto, vídeo ou PDF de até 100 MB; devolve o erro em texto ou null. */
export function erroArquivoApp(tipo: string | null | undefined, tamanho: number | null | undefined): string | null {
  const t = String(tipo ?? "").toLowerCase();
  if (!/^(image|video)\//.test(t) && t !== "application/pdf") return "Envie foto, vídeo ou PDF.";
  if (!tamanho || tamanho <= 0) return "Arquivo vazio.";
  if (tamanho > TAMANHO_MAXIMO_APP) return "O arquivo passa de 100 MB.";
  return null;
}

/** Tamanho máximo da observação de um arquivo (0183). */
export const TAMANHO_MAXIMO_OBSERVACAO = 2000;

/** Observação de um arquivo do catálogo: texto limpo e o erro, se houver. */
export function textoObservacao(v: unknown): { erro: string | null; texto: string } {
  const texto = typeof v === "string" ? v.trim() : "";
  if (!texto) return { erro: "Escreva a observação.", texto: "" };
  if (texto.length > TAMANHO_MAXIMO_OBSERVACAO) return { erro: `A observação passa de ${TAMANHO_MAXIMO_OBSERVACAO} letras.`, texto };
  return { erro: null, texto };
}

/** Catálogo enviado pelo app do técnico: campos limpos e o erro, se houver. */
/** Chave do catálogo: marca (com apelidos) + modelo sem espaço/pontuação; vazia sem os dois. */
export function chaveCatalogo(c: Pick<CatalogoInstalacao, "tipo" | "maquina_marca" | "maquina_modelo" | "fabricante" | "modelo">): string {
  const marca = chaveMarca(c.maquina_marca || c.fabricante);
  const modelo = normalizar(c.maquina_modelo || c.modelo).replace(/[^a-z0-9]/g, "");
  return marca && modelo ? `${c.tipo}|${marca}|${modelo}` : "";
}

/** Catálogo ativo do mesmo tipo, marca e modelo (onde o envio do técnico deve entrar), padrão primeiro. */
export function catalogoExistente<C extends Pick<CatalogoInstalacao, "tipo" | "maquina_marca" | "maquina_modelo" | "fabricante" | "modelo" | "ativo" | "padrao">>(lista: C[], novo: Pick<CatalogoInstalacao, "tipo" | "maquina_marca" | "maquina_modelo" | "fabricante" | "modelo">): C | null {
  const chave = chaveCatalogo(novo);
  if (!chave) return null;
  const iguais = lista.filter((c) => c.ativo && chaveCatalogo(c) === chave);
  return iguais.find((c) => c.padrao) ?? iguais[0] ?? null;
}

export function catalogoDoApp(b: Record<string, unknown>): { erro: string | null; catalogo: CatalogoInstalacao | null } {
  const txt = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "") || null;
  const tipo = TIPOS_CATALOGO.some((t) => t.value === b.tipo) ? (b.tipo as TipoCatalogo) : "veiculo";
  const c: CatalogoInstalacao = {
    tipo,
    maquina_tipo: txt(b.maquina_tipo, 80), maquina_marca: txt(b.maquina_marca, 80), maquina_modelo: txt(b.maquina_modelo, 80),
    fabricante: txt(b.fabricante, 80), modelo: txt(b.modelo, 80),
    titulo: txt(b.titulo) ?? "",
    descricao: txt(b.descricao, 8000), link: null, ativo: true,
  };
  if (!c.titulo) c.titulo = [c.maquina_marca, c.maquina_modelo].filter(Boolean).join(" ") || [c.fabricante, c.modelo].filter(Boolean).join(" ");
  if (!c.titulo) return { erro: "Informe a máquina (marca e modelo) ou o equipamento.", catalogo: null };
  return { erro: null, catalogo: c };
}
