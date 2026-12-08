// Ações de equipamento na conversa (Central): instalação, retirada e manutenção.
// Regras puras, testadas em acoes-equipamento.test.ts. A gravação (GSystem + Estoque) fica em
// acoes-equipamento.functions.ts.

export type TipoAcao = "instalacao" | "retirada" | "troca_equipamento" | "troca_chip" | "reparo";

export const NOMES_ACAO: Record<TipoAcao, string> = {
  instalacao: "Instalação",
  retirada: "Retirada",
  troca_equipamento: "Manutenção · troca de equipamento",
  troca_chip: "Manutenção · troca de chip",
  reparo: "Manutenção · reparo sem troca",
};

/** Situação do equipamento na Disponibilidade Física depois da ação. */
export const SITUACAO_APOS: Record<"instalado" | "retirado", string> = {
  instalado: "instalado",
  // Sem OS do Seu Instalador o equipamento fica com o técnico até ele entregar na base.
  retirado: "com_tecnico",
};

export const PERIODICIDADES = [
  { valor: 1, nome: "Mensal" },
  { valor: 2, nome: "Bimestral" },
  { valor: 3, nome: "Trimestral" },
  { valor: 6, nome: "Semestral" },
  { valor: 12, nome: "Anual" },
  { valor: 24, nome: "Bienal" },
] as const;

export interface VeiculoNovoForm {
  clienteDoc: string;
  plano: string;
  periodicidade: string;
  diaVencimento: string;
  mensalidade: string;
  tipo: string;
  placa: string;
  marca: string;
  modelo: string;
  cor: string;
  anoFabricacao: string;
  anoModelo: string;
  renavam: string;
  chassi: string;
}

export const VEICULO_NOVO_VAZIO: VeiculoNovoForm = {
  clienteDoc: "", plano: "", periodicidade: "1", diaVencimento: "", mensalidade: "", tipo: "",
  placa: "", marca: "", modelo: "", cor: "", anoFabricacao: "", anoModelo: "", renavam: "", chassi: "",
};

export function placaNormal(v: string): string {
  return (v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23). */
export function placaValida(v: string): boolean {
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placaNormal(v));
}

const numero = (v: string) => {
  const t = (v || "").trim().replace(/\./g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Confere o cadastro do veículo novo e devolve o corpo do POST /veiculos do GSystem (sem o código do cliente,
 * que o servidor acha pelo CPF/CNPJ). Campos obrigatórios pelo GSystem: plano, periodicidade, tipo, placa,
 * marca, modelo, cor, anos, Renavam e chassi (os dois últimos podem ir vazios).
 */
export function validarVeiculoNovo(f: VeiculoNovoForm, anoAtual = new Date().getFullYear()):
  { ok: true; doc: string; corpo: Record<string, unknown> } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  const doc = (f.clienteDoc || "").replace(/\D/g, "");
  if (doc.length !== 11 && doc.length !== 14) erros.push("CPF ou CNPJ do cliente");
  const plano = Number(f.plano);
  if (!Number.isInteger(plano) || plano < 1) erros.push("Plano");
  const periodicidade = Number(f.periodicidade);
  if (!PERIODICIDADES.some((p) => p.valor === periodicidade)) erros.push("Periodicidade");
  const dia = numero(f.diaVencimento);
  if (dia !== null && (!Number.isInteger(dia) || dia < 1 || dia > 31)) erros.push("Dia de vencimento (1 a 31)");
  const mensalidade = numero(f.mensalidade);
  if (mensalidade !== null && (Number.isNaN(mensalidade) || mensalidade < 0)) erros.push("Mensalidade");
  if (!f.tipo.trim()) erros.push("Tipo do veículo");
  if (!placaValida(f.placa)) erros.push("Placa");
  if (!f.marca.trim()) erros.push("Marca");
  if (!f.modelo.trim()) erros.push("Modelo");
  if (!f.cor.trim()) erros.push("Cor");
  const fab = Number(f.anoFabricacao);
  const mod = Number(f.anoModelo);
  if (!Number.isInteger(fab) || fab < 1900 || fab > anoAtual + 1) erros.push("Ano de fabricação");
  if (!Number.isInteger(mod) || mod < 1900 || mod > anoAtual + 1 || (Number.isInteger(fab) && mod < fab)) erros.push("Ano do modelo (igual ou maior que o de fabricação)");
  const chassi = (f.chassi || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (chassi && chassi.length > 17) erros.push("Chassi (até 17 letras e números)");
  const renavam = (f.renavam || "").replace(/\D/g, "");
  if (erros.length) return { ok: false, erros };
  return {
    ok: true,
    doc,
    corpo: {
      Plano: plano,
      Periodicidade: periodicidade,
      DiaVencimento: dia,
      Mensalidade: mensalidade,
      Tipo: f.tipo.trim(),
      Placa: placaNormal(f.placa),
      Marca: f.marca.trim(),
      Modelo: f.modelo.trim(),
      Cor: f.cor.trim(),
      AnoFabricacao: fab,
      AnoModelo: mod,
      Renavam: renavam || null,
      Chassi: chassi || null,
    },
  };
}

export interface EquipamentoResumo {
  codigo: number;
  serie: string;
  modelo: string | null;
  chip: string | null;
  placa: string | null;
  situacao: string | null;
}

/** Avisos (não bloqueiam) sobre o equipamento escolhido para instalar. */
export function avisosEquipamento(e: EquipamentoResumo, placaAlvo: string): string[] {
  const r: string[] = [];
  if (e.placa && placaNormal(e.placa) !== placaNormal(placaAlvo)) r.push(`Equipamento está vinculado à placa ${e.placa} no GSystem: desvincule lá antes.`);
  if (e.situacao && !["disponivel", "reservado", "com_tecnico"].includes(e.situacao)) {
    r.push(`No estoque ele está como "${NOME_SITUACAO[e.situacao] ?? e.situacao}".`);
  }
  return r;
}

export const NOME_SITUACAO: Record<string, string> = {
  entregue_base: "Entregue na base",
  em_manutencao: "Em manutenção",
  disponivel: "Disponível",
  reservado: "Reservado",
  com_tecnico: "Com o técnico",
  instalado: "Instalado",
  descarte: "Descarte",
};

/** O que precisa estar preenchido para gravar cada ação; devolve o primeiro problema ou null. */
export function pendenciaAcao(a: {
  tipo: TipoAcao;
  placa: string;
  placaExiste: boolean | null;
  veiculoNovo: boolean;
  equipamento: EquipamentoResumo | null;
  chipEscolhido: string;
  equipamentoAntigo: EquipamentoResumo | null;
  descricao: string;
}): string | null {
  if (a.tipo !== "troca_chip" && a.tipo !== "reparo" && !placaValida(a.placa)) return "Informe a placa.";
  // Instalação é sempre placa nova: não consulta o GSystem, só pede marca e modelo.
  if (a.tipo === "instalacao" && !a.veiculoNovo) return "Informe a marca e o modelo do veículo.";
  if (a.tipo === "instalacao" || a.tipo === "troca_equipamento") {
    if (a.tipo === "troca_equipamento" && a.placaExiste === null) return "Consulte a placa no GSystem.";
    if (a.tipo === "troca_equipamento" && !a.placaExiste) return "Placa não existe no GSystem.";
    if (!a.equipamento) return "Escolha o equipamento.";
    if (!a.equipamento.chip && !a.chipEscolhido) return "Equipamento sem chip: escolha um chip para vincular.";
    if (a.equipamento.placa && placaNormal(a.equipamento.placa) !== placaNormal(a.placa)) return `O equipamento está na placa ${a.equipamento.placa}. Desvincule antes.`;
  }
  if (a.tipo === "retirada" || a.tipo === "troca_equipamento") {
    if (a.placaExiste === false) return "Placa não existe no GSystem.";
    if (!a.equipamentoAntigo) return "Escolha o equipamento que sai da placa.";
  }
  if (a.tipo === "troca_equipamento" && a.equipamento && a.equipamentoAntigo && a.equipamento.codigo === a.equipamentoAntigo.codigo) {
    return "O equipamento novo é o mesmo que sai.";
  }
  if (a.tipo === "troca_chip") {
    if (!a.equipamento) return "Escolha o equipamento.";
    if (!a.chipEscolhido) return "Escolha o chip novo.";
  }
  if (a.tipo === "reparo" && !a.descricao.trim()) return "Descreva o reparo.";
  return null;
}

/** Texto da nota interna (sussurro) gravada na conversa depois da ação. */
export function notaDaAcao(a: {
  tipo: TipoAcao;
  placa?: string | null;
  cliente?: string | null;
  serie?: string | null;
  serieAntiga?: string | null;
  chip?: string | null;
  chipAntigo?: string | null;
  descricao?: string | null;
  veiculoCriado?: boolean;
  autor: string;
}): string {
  const l = [`🔧 ${NOMES_ACAO[a.tipo]} — registrado por ${a.autor}`];
  if (a.placa) l.push(`Placa: ${a.placa}${a.cliente ? ` · ${a.cliente}` : ""}${a.veiculoCriado ? " (veículo cadastrado no GSystem)" : ""}`);
  if (a.serieAntiga) l.push(`Saiu: ${a.serieAntiga}`);
  if (a.serie) l.push(`${a.tipo === "retirada" ? "Retirado" : a.tipo === "troca_chip" ? "Equipamento" : "Instalado"}: ${a.serie}`);
  if (a.chipAntigo) l.push(`Chip antigo: ${a.chipAntigo}`);
  if (a.chip) l.push(`Chip: ${a.chip}`);
  if (a.descricao?.trim()) l.push(`Obs.: ${a.descricao.trim()}`);
  l.push("Atualizado no GSystem e no Estoque. Seu Instalador não atualizado (sem OS ligada).");
  return l.join("\n");
}

/**
 * Números da conversa que podem ser série/IMEI de equipamento: sequências de 6 a 20 dígitos (aceita
 * espaço, ponto ou hífen no meio), sem telefone (10–13 dígitos começando com 55 ou DDD seguido de 9) nem
 * ICCID de chip (começa com 8955). Mais recentes primeiro, sem repetir. O servidor confere quais existem.
 */
export function detectarSeries(textos: (string | null | undefined)[], max = 10): string[] {
  const vistos: string[] = [];
  for (let i = textos.length - 1; i >= 0 && vistos.length < max; i--) {
    const t = textos[i];
    if (!t) continue;
    const achados = t.match(/\d[\d .-]{4,24}\d/g) ?? [];
    for (const a of achados.reverse()) {
      const d = a.replace(/\D/g, "");
      if (d.length < 6 || d.length > 20) continue;
      if (d.startsWith("8955")) continue;
      if (d.length >= 12 && d.length <= 13 && d.startsWith("55")) continue;
      if ((d.length === 10 || d.length === 11) && /^[1-9]{2}9?\d{8}$/.test(d) && !/^\d{2}0/.test(d)) continue;
      if (!vistos.includes(d)) vistos.push(d);
      if (vistos.length >= max) break;
    }
  }
  return vistos;
}
