/**
 * Relatório de evidência do aceite/recusa do termo de serviço técnico.
 * Regras puras: leitura do dispositivo, validação do que o navegador manda e montagem das seções do PDF.
 */

export type EvidenciaDispositivo = {
  userAgent?: string;
  modelo?: string;
  plataforma?: string;
  versaoPlataforma?: string;
  mobile?: boolean;
  idioma?: string;
  fusoHorario?: string;
  tela?: string;
  toque?: boolean;
  /** SHA-256 das características do navegador/aparelho: identifica o mesmo aparelho, não é o IMEI. */
  idDispositivo?: string;
};

export type EvidenciaLocalizacao =
  | { status: "ok"; lat: number; lng: number; precisao?: number; em?: string }
  | { status: "negada" | "indisponivel" | "tempo_esgotado" | "nao_suportada" };

export type EvidenciaEnviada = { dispositivo?: EvidenciaDispositivo; localizacao?: EvidenciaLocalizacao };

const txt = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : undefined) || undefined;

/** Limpa o que veio do navegador (nunca confiar no formato). */
export function limparEvidencia(e: unknown): EvidenciaEnviada {
  const o = (e && typeof e === "object" ? e : {}) as any;
  const d = (o.dispositivo && typeof o.dispositivo === "object" ? o.dispositivo : {}) as any;
  const dispositivo: EvidenciaDispositivo = {
    userAgent: txt(d.userAgent, 300),
    modelo: txt(d.modelo, 80),
    plataforma: txt(d.plataforma, 60),
    versaoPlataforma: txt(d.versaoPlataforma, 40),
    mobile: typeof d.mobile === "boolean" ? d.mobile : undefined,
    idioma: txt(d.idioma, 40),
    fusoHorario: txt(d.fusoHorario, 60),
    tela: txt(d.tela, 40),
    toque: typeof d.toque === "boolean" ? d.toque : undefined,
    idDispositivo: /^[0-9a-f]{64}$/.test(String(d.idDispositivo ?? "")) ? d.idDispositivo : undefined,
  };
  const l = (o.localizacao && typeof o.localizacao === "object" ? o.localizacao : {}) as any;
  let localizacao: EvidenciaLocalizacao | undefined;
  if (l.status === "ok") {
    const lat = Number(l.lat), lng = Number(l.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      localizacao = { status: "ok", lat, lng, precisao: Number.isFinite(Number(l.precisao)) ? Math.round(Number(l.precisao)) : undefined, em: txt(l.em, 40) };
    }
  } else if (["negada", "indisponivel", "tempo_esgotado", "nao_suportada"].includes(l.status)) {
    localizacao = { status: l.status };
  }
  return { dispositivo, localizacao };
}

/** Sistema e navegador a partir do user agent (sem biblioteca externa). */
export function descreverNavegador(ua: string | null | undefined): { sistema: string; navegador: string; aparelho?: string } {
  const s = String(ua ?? "");
  let sistema = "Desconhecido";
  let aparelho: string | undefined;
  const android = s.match(/Android\s([\d.]+)(?:;\s*([^;)]+))?/);
  const ios = s.match(/(iPhone|iPad|iPod).*?OS\s([\d_]+)/);
  if (android) {
    sistema = `Android ${android[1]}`;
    const m = android[2]?.replace(/\s*Build\/.*$/, "").trim();
    if (m && m !== "K" && !/^wv$/i.test(m)) aparelho = m;
  } else if (ios) {
    sistema = `iOS ${ios[2].replace(/_/g, ".")}`;
    aparelho = ios[1];
  } else if (/Windows NT/.test(s)) sistema = "Windows";
  else if (/Mac OS X/.test(s)) sistema = "macOS";
  else if (/Linux/.test(s)) sistema = "Linux";
  let navegador = "Desconhecido";
  const nav: [RegExp, string][] = [
    [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"], [/EdgA?\/([\d.]+)/, "Edge"], [/OPR\/([\d.]+)/, "Opera"],
    [/FBAN|FBAV/, "Facebook (navegador interno)"], [/Instagram/, "Instagram (navegador interno)"],
    [/CriOS\/([\d.]+)/, "Chrome"], [/Chrome\/([\d.]+)/, "Chrome"], [/FxiOS\/([\d.]+)|Firefox\/([\d.]+)/, "Firefox"],
    [/Version\/([\d.]+).*Safari/, "Safari"],
  ];
  for (const [re, nome] of nav) {
    const m = s.match(re);
    if (m) { const v = m.slice(1).find(Boolean); navegador = v ? `${nome} ${v.split(".")[0]}` : nome; break; }
  }
  return { sistema, navegador, aparelho };
}

export function dataHoraBR(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} (horário de Brasília)`;
}

export function cpfFormatado(c: string | null | undefined): string {
  const d = String(c ?? "").replace(/\D/g, "");
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d || "-";
}

export function telefoneFormatado(t: string | null | undefined): string {
  const d = String(t ?? "").replace(/\D/g, "");
  if (!d) return "-";
  const n = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  if (n.length === 11) return `+55 (${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `+55 (${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return d;
}

export type DadosRelatorio = {
  empresa: string;
  protocolo: number | null;
  termoNumero: string;
  servico: string;
  placa?: string | null;
  cliente?: string | null;
  titulo?: string | null;
  status: string;
  criadoPor?: string | null;
  criadoEm?: string | null;
  enviadoEm?: string | null;
  canais?: string[] | null;
  responsavelNome?: string | null;
  responsavelTelefone?: string | null;
  responsavelEmail?: string | null;
  conversaContato?: string | null;
  conversaTelefone?: string | null;
  primeiraVisualizacao?: string | null;
  ultimaVisualizacao?: string | null;
  visualizacoes?: number | null;
  cpfVerificadoEm?: string | null;
  cpfVerificado?: string | null;
  respondidoEm?: string | null;
  respondenteNome?: string | null;
  respondenteCpf?: string | null;
  observacao?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  dispositivo?: EvidenciaDispositivo | null;
  localizacao?: EvidenciaLocalizacao | null;
  hashTermo: string;
  geradoEm: string;
};

export type Secao = { titulo: string; linhas: [string, string][] };

const CANAL: Record<string, string> = { whatsapp: "WhatsApp", email: "E-mail", link: "Link" };
const LOC: Record<string, string> = {
  negada: "Não autorizada pelo cliente no aparelho",
  indisponivel: "Aparelho não conseguiu obter a localização",
  tempo_esgotado: "Aparelho demorou a responder (tempo esgotado)",
  nao_suportada: "Navegador não oferece localização",
};

export function decisaoTexto(status: string): string {
  return status === "aceito" || status === "enviada" ? "ACEITO" : status === "recusado" ? "RECUSADO" : status.toUpperCase();
}

/** Seções do relatório, na ordem em que vão para o PDF. */
export function secoesRelatorio(d: DadosRelatorio): Secao[] {
  const nav = descreverNavegador(d.dispositivo?.userAgent || d.userAgent);
  const aparelho = [d.dispositivo?.modelo || nav.aparelho].filter(Boolean).join(" ");
  const sistema = d.dispositivo?.plataforma
    ? `${d.dispositivo.plataforma}${d.dispositivo.versaoPlataforma ? ` ${d.dispositivo.versaoPlataforma}` : ""}`
    : nav.sistema;
  const loc = d.localizacao;
  const locTxt = !loc ? "Não registrada (resposta anterior a este relatório ou navegador sem suporte)"
    : loc.status === "ok"
      ? `${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}${loc.precisao ? ` (precisão de ~${loc.precisao} m)` : ""}`
      : LOC[loc.status];
  const s: Secao[] = [
    { titulo: "Identificação", linhas: [
      ["Empresa", d.empresa],
      ["Protocolo", d.protocolo ? `#${d.protocolo}` : "-"],
      ["Termo", d.termoNumero],
      ["Serviço", d.servico],
      ["Placa", d.placa || "-"],
      ["Cliente", d.cliente || "-"],
      ["Resultado", decisaoTexto(d.status)],
    ] },
    { titulo: "Envio", linhas: [
      ["Enviado por", d.criadoPor || "-"],
      ["Criado em", dataHoraBR(d.criadoEm)],
      ["Enviado em", dataHoraBR(d.enviadoEm)],
      ["Canais", (d.canais ?? []).map((c) => CANAL[c] ?? c).join(", ") || "-"],
      ["Destinatário", d.responsavelNome || "-"],
      ["Telefone do destinatário", telefoneFormatado(d.responsavelTelefone)],
      ["E-mail do destinatário", d.responsavelEmail || "-"],
      ...(d.conversaTelefone ? [["Contato da conversa (WhatsApp)", `${d.conversaContato ? `${d.conversaContato} · ` : ""}${telefoneFormatado(d.conversaTelefone)}`] as [string, string]] : []),
    ] },
    { titulo: "Acesso ao termo", linhas: [
      ["Primeira abertura do link", dataHoraBR(d.primeiraVisualizacao)],
      ["Última abertura do link", dataHoraBR(d.ultimaVisualizacao)],
      ["Quantidade de aberturas", d.visualizacoes != null ? String(d.visualizacoes) : "-"],
      ["CPF informado para abrir", cpfFormatado(d.cpfVerificado)],
      ["CPF conferido em", dataHoraBR(d.cpfVerificadoEm)],
    ] },
    { titulo: d.status === "recusado" ? "Recusa" : "Aceite", linhas: [
      ["Data e hora", dataHoraBR(d.respondidoEm)],
      ["Nome", d.respondenteNome || "-"],
      ["CPF", cpfFormatado(d.respondenteCpf)],
      ...(d.observacao ? [[d.status === "recusado" ? "Motivo" : "Observação", d.observacao] as [string, string]] : []),
    ] },
    { titulo: "Aparelho e rede usados na resposta", linhas: [
      ["Endereço IP", d.ip || "-"],
      ["Aparelho", aparelho || (d.dispositivo?.mobile ? "Celular (modelo não informado pelo navegador)" : "-")],
      ["Sistema", sistema],
      ["Navegador", nav.navegador],
      ["ID do dispositivo", d.dispositivo?.idDispositivo || "-"],
      ["Idioma / fuso", [d.dispositivo?.idioma, d.dispositivo?.fusoHorario].filter(Boolean).join(" · ") || "-"],
      ["Tela", d.dispositivo?.tela || "-"],
      ["Localização", locTxt],
      ...(loc?.status === "ok" ? [["Mapa", `https://maps.google.com/?q=${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`] as [string, string]] : []),
      ["Navegador completo (user agent)", d.dispositivo?.userAgent || d.userAgent || "-"],
    ] },
    { titulo: "Integridade", linhas: [
      ["SHA-256 do texto do termo", d.hashTermo],
      ["Relatório gerado em", dataHoraBR(d.geradoEm)],
    ] },
  ];
  return s;
}

export const NOTA_ID_DISPOSITIVO =
  "O ID do dispositivo é um código calculado a partir das características do navegador e do aparelho (modelo, sistema, tela, idioma e fuso). " +
  "Ele permite reconhecer o mesmo aparelho em outras respostas, mas não é o IMEI: navegadores não informam o IMEI nem o número da linha.";

export function nomeArquivoRelatorio(protocolo: number | null, termo: string, status: string): string {
  const tipo = status === "recusado" ? "recusa" : "aceite";
  return `relatorio-${tipo}-termo-${String(termo).replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "")}${protocolo ? `-protocolo-${protocolo}` : ""}.pdf`;
}
