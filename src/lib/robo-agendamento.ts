/**
 * Robô de agendamento (modo conversa): regras puras, testadas em robo-agendamento.test.ts.
 * O robô coleta serviço, endereço, 3 opções de dia/horário, placa(s) e quem recebe o técnico,
 * calcula a taxa de deslocamento a partir do marco zero de BH (Praça Sete) e, com o aceite do cliente, entrega a
 * ficha ao setor Agendamento (bot_agendamentos), que cria a solicitação e confirma o dia.
 */

export const SERVICOS_AGENDAMENTO = ["instalacao", "manutencao", "retirada"] as const;
export type ServicoAgendamento = (typeof SERVICOS_AGENDAMENTO)[number];
export const NOME_SERVICO: Record<ServicoAgendamento, string> = {
  instalacao: "Instalação",
  manutencao: "Manutenção",
  retirada: "Retirada",
};

export type ConfigAgendamento = {
  raioKm: number;
  /** R$ por km; vazio = o robô não informa valor e chama o operador quando houver taxa. */
  valorKm: number | null;
  /** Cobra ida e volta (senão só a ida). */
  idaVolta: boolean;
  /**
   * Até quantos km (só ida) o robô informa o valor da taxa. Acima disso é fora da região de BH: o robô
   * não fala valor e deixa o deslocamento para o Agendamento (técnico parceiro local, contrato sem taxa). 21/12.
   */
  limiteValorKm?: number | null;
};

/** Padrão do limite de valor da taxa informado pelo robô (região de BH). */
export const LIMITE_VALOR_KM_PADRAO = 60;

export type Taxa = {
  distanciaIdaKm: number;
  cobra: boolean;
  kmCobrados: number;
  valor: number | null;
  /** Acima do limite da região de BH: o robô não informa valor (o Agendamento confere). */
  foraDaRegiao?: boolean;
};

const arred = (n: number, casas = 2) => Math.round(n * 10 ** casas) / 10 ** casas;

/**
 * Taxa de deslocamento: até o raio (só ida) não cobra; passou do raio, cobra TODOS os km
 * (da ida, ou ida e volta quando configurado) pelo valor por km.
 */
export function calcularTaxa(distanciaIdaKm: number, cfg: ConfigAgendamento): Taxa {
  const ida = arred(Math.max(0, Number(distanciaIdaKm) || 0), 1);
  if (ida <= cfg.raioKm) return { distanciaIdaKm: ida, cobra: false, kmCobrados: 0, valor: 0 };
  const km = arred(cfg.idaVolta ? ida * 2 : ida, 1);
  const limite = Number(cfg.limiteValorKm ?? LIMITE_VALOR_KM_PADRAO) || LIMITE_VALOR_KM_PADRAO;
  if (ida > limite) return { distanciaIdaKm: ida, cobra: true, kmCobrados: km, valor: null, foraDaRegiao: true };
  return {
    distanciaIdaKm: ida,
    cobra: true,
    kmCobrados: km,
    valor: cfg.valorKm && cfg.valorKm > 0 ? arred(km * cfg.valorKm) : null,
  };
}

/** Distância em linha reta (km) entre dois pontos. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Sem rota pela estrada, estima pela linha reta com o fator usual de estrada (×1,3). */
export function distanciaEstimadaKm(linhaRetaKm: number): number {
  return arred(linhaRetaKm * 1.3, 1);
}

export const formatarReais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export type OpcaoHorario = { data: string; horario: string };

export type FichaAgendamento = {
  servico: ServicoAgendamento;
  endereco: string;
  opcoes: OpcaoHorario[];
  placas: string[];
  contatoNome: string;
  contatoTelefone: string;
  observacoes?: string | null;
  aceiteTaxa: boolean;
};

/** Data AAAA-MM-DD válida, de hoje em diante (fuso de Brasília). */
function dataValida(iso: string, hojeIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return false;
  return iso >= hojeIso;
}

export function hojeBrasilia(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

/** Confere a ficha antes de entregar ao Agendamento. Devolve o que falta (vazio = completa). */
export function pendenciasDaFicha(entrada: any, taxa: Taxa | null, agora: Date = new Date()): string[] {
  const falta: string[] = [];
  const hoje = hojeBrasilia(agora);
  if (!SERVICOS_AGENDAMENTO.includes(entrada?.servico)) falta.push("tipo de serviço (instalação, manutenção ou retirada)");
  if (String(entrada?.endereco ?? "").trim().length < 10) falta.push("endereço completo (rua, número, bairro e cidade)");
  const opcoes: any[] = Array.isArray(entrada?.opcoes) ? entrada.opcoes : [];
  const validas = opcoes.filter((o) => dataValida(String(o?.data ?? ""), hoje) && String(o?.horario ?? "").trim());
  if (validas.length < 3) falta.push(`3 opções de dia e horário a partir de hoje (há ${validas.length})`);
  const placas = (Array.isArray(entrada?.placas) ? entrada.placas : []).map((p: any) => String(p ?? "").trim()).filter(Boolean);
  if (!placas.length) falta.push("placa do veículo (ou modelo, se ainda não tiver placa)");
  if (String(entrada?.contato_nome ?? "").trim().length < 2) falta.push("nome de quem vai receber o técnico");
  if (String(entrada?.contato_telefone ?? "").replace(/\D/g, "").length < 10) falta.push("telefone de quem vai receber o técnico");
  if (!taxa) falta.push("cálculo do deslocamento (use calcular_deslocamento com o endereço)");
  else if (taxa.cobra && entrada?.aceite_taxa !== true) falta.push("aceite do cliente para a taxa de deslocamento");
  return falta;
}

export function lerFicha(entrada: any): FichaAgendamento {
  return {
    servico: entrada.servico,
    endereco: String(entrada.endereco).trim(),
    opcoes: (entrada.opcoes as any[]).slice(0, 5).map((o) => ({ data: String(o.data), horario: String(o.horario).trim() })),
    placas: (entrada.placas as any[]).map((p) => String(p).trim().toUpperCase()).filter(Boolean).slice(0, 30),
    contatoNome: String(entrada.contato_nome).trim(),
    contatoTelefone: String(entrada.contato_telefone).replace(/\D/g, ""),
    observacoes: String(entrada.observacoes ?? "").trim() || null,
    aceiteTaxa: entrada.aceite_taxa === true,
  };
}

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/** Resumo da ficha (pop-up do operador e mensagem de confirmação). */
export function resumoFicha(f: FichaAgendamento, taxa: Taxa, cliente: string | null): string {
  const linhas = [
    `${NOME_SERVICO[f.servico]}${cliente ? ` — ${cliente}` : ""}`,
    `Endereço: ${f.endereco} (${taxa.distanciaIdaKm} km de BH)`,
    `Opções: ${f.opcoes.map((o) => `${dataBr(o.data)} ${o.horario}`).join(" | ")}`,
    `Placa(s): ${f.placas.join(", ")}`,
    `Recebe o técnico: ${f.contatoNome} (${f.contatoTelefone})`,
    taxa.cobra
      ? `Deslocamento: ${taxa.kmCobrados} km${taxa.valor != null ? ` = ${formatarReais(taxa.valor)}` : ""}${f.aceiteTaxa ? " (aceito pelo cliente)" : ""}`
      : "Deslocamento: sem taxa",
  ];
  if (f.observacoes) linhas.push(`Obs.: ${f.observacoes}`);
  return linhas.join("\n");
}

/** Trecho do prompt do robô para conduzir o agendamento. */
export function promptAgendamento(p: { modoAgendamento: boolean; cfg: ConfigAgendamento; hoje: string }): string {
  return `
Agendamento de serviço técnico (instalação, manutenção ou retirada)${p.modoAgendamento ? " — esta conversa é para agendar: conduza o agendamento desde o início" : ""}:
- Colete, um pouco por vez: o serviço; o endereço completo (rua, número, bairro, cidade); 3 opções de dia e horário em que o veículo estará disponível (a partir de ${p.hoje.split("-").reverse().join("/")}; dias úteis em horário comercial, salvo se o cliente pedir outro); a(s) placa(s); nome e telefone de quem vai receber o técnico.
- Se o cliente mandar a localização pelo WhatsApp (aparece como "[localização enviada pelo cliente: lat,lng]"), use essas coordenadas em calcular_deslocamento, sem pedir o endereço por escrito; confirme só o que faltar (número, ponto de referência), numa pergunta só, e use o endereço que a ferramenta devolver na ficha.
- Com o endereço (ou a localização), use calcular_deslocamento. Até ${p.cfg.raioKm} km (ida) não há taxa. Acima disso há taxa de deslocamento: informe o valor que a ferramenta devolver e peça o aceite do cliente. Se a ferramenta não trouxer valor (endereço fora da região de BH), NÃO fale de taxa, valor nem distância: diga que o agendamento confere o deslocamento e retorna, e chame o operador do Agendamento. Se o cliente não aceitar a taxa, disser que tem técnico na região ou que o contrato dele não cobra deslocamento, chame o operador sem discutir.
- Se o cliente mandar um link do Google Maps, passe o link como está em calcular_deslocamento (a ferramenta lê o ponto do link), sem pedir o endereço por escrito.
- Se a ferramenta não achar o endereço no mapa mas o cliente já passou rua, número e bairro ou cidade, NÃO peça o endereço de novo nem diga que não achou: siga com o endereço como ele passou.
- Não confirme dia nem horário: diga que o agendamento vai confirmar a melhor opção com o técnico.
- Com tudo coletado (e o aceite da taxa, quando houver), use registrar_agendamento. A mensagem_ao_cliente dele confirma o pedido, por exemplo: "Perfeito,\\nJá passei para o agendamento. Assim que confirmarmos o técnico, te aviso por aqui."`;
}

export const FERRAMENTAS_AGENDAMENTO = [
  {
    name: "calcular_deslocamento",
    description: "Calcula a distância (só ida, pela estrada) do marco zero de Belo Horizonte (Praça Sete) até o endereço e a taxa de deslocamento, se houver.",
    input_schema: {
      type: "object",
      properties: { endereco: { type: "string", description: "Endereço completo (rua, número, bairro, cidade e UF), as coordenadas da localização enviada (lat,lng) ou o link do Google Maps que o cliente mandou." } },
      required: ["endereco"],
    },
  },
  {
    name: "registrar_agendamento",
    description: "Entrega a ficha completa ao setor Agendamento e encerra a sua vez. Só use com todos os dados coletados.",
    input_schema: {
      type: "object",
      properties: {
        servico: { type: "string", enum: [...SERVICOS_AGENDAMENTO] },
        cliente_nome: { type: "string", description: "Nome do cliente ou da empresa (obrigatório quando o cliente não foi identificado pelo cadastro)." },
        endereco: { type: "string" },
        opcoes: {
          type: "array",
          description: "3 opções de dia e horário informadas pelo cliente.",
          items: {
            type: "object",
            properties: { data: { type: "string", description: "AAAA-MM-DD" }, horario: { type: "string", description: "Ex.: 8h às 12h, a partir das 14h" } },
            required: ["data", "horario"],
          },
        },
        placas: { type: "array", items: { type: "string" } },
        contato_nome: { type: "string" },
        contato_telefone: { type: "string" },
        aceite_taxa: { type: "boolean", description: "O cliente aceitou a taxa de deslocamento (quando houver)." },
        observacoes: { type: "string" },
        mensagem_ao_cliente: { type: "string", description: "Confirmação ao cliente de que o pedido foi para o agendamento." },
      },
      required: ["servico", "endereco", "opcoes", "placas", "contato_nome", "contato_telefone", "mensagem_ao_cliente"],
    },
  },
] as const;
