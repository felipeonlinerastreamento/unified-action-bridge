/**
 * Contratos: envio, assinatura eletrônica própria (CPF + código por WhatsApp/e-mail + IP/navegador
 * + hash SHA-256 do texto congelado) e assinatura interna (CONTRATADA e testemunhas).
 * As funções públicas (página /contrato/$token) usam service role e só liberam o texto após o CPF.
 */
import { basePublica } from "@/lib/public-url";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  montarDocumento, montarTermoCiencia, conferirIdentificacao, contratoParaReferencia, ehTermoCiencia, NOME_TERMO_CIENCIA, rotuloDocumento, rotuloNaFrase, tipoDoDocumento, soDigitos, mascararCpf, mascararDestino, gerarCodigo, formatarDoc, dataExtenso,
  MAX_TENTATIVAS_CODIGO, VALIDADE_CODIGO_MIN, type DadosContrato,
} from "@/lib/contratos";
import { MODELO_CONTRATO_LICENCIAMENTO, MODELO_TERMO_ADESAO, MODELO_TERMO_CIENCIA } from "@/lib/contratos-modelos";
import { isValidCpf } from "@/lib/crm-proposal";

type Admin = any;
const adminDb = async (): Promise<Admin> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

const ip = () => getRequestHeader("cf-connecting-ip") || getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() || null;
const ua = () => (getRequestHeader("user-agent") || "").slice(0, 300) || null;

async function sha256(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function assertContratos(supabase: any) {
  const { data, error } = await supabase.rpc("contratos_allowed");
  if (error) throw new Error(`Não foi possível conferir o acesso a Contratos: ${error.message}. Confira se as migrações 0053 e 0054 foram aplicadas no banco.`);
  if (data !== true) throw new Error("Você não tem acesso a Contratos.");
}

async function evento(admin: Admin, contratoId: string, tipo: string, descricao: string | null, userId: string | null = null) {
  await admin.from("contratos_eventos").insert({ contrato_id: contratoId, tipo, descricao, ip: ip(), user_agent: ua(), user_id: userId });
}

async function marca(admin: Admin) {
  const { loadSettings } = await import("./crm-proposal.functions");
  return loadSettings(admin);
}

function baseUrl(brand: any): string {
  return basePublica(brand?.public_base_url);
}

/** Modelos atuais; na primeira vez grava os modelos convertidos dos documentos da empresa. */
async function modelos(admin: Admin) {
  const { data } = await admin.from("contratos_modelos").select("chave, nome, conteudo, versao");
  const porChave = new Map((data || []).map((m: any) => [m.chave, m]));
  const faltam = [
    { chave: "licenciamento", nome: "Contrato de Licenciamento de Uso de Software", conteudo: MODELO_CONTRATO_LICENCIAMENTO },
    { chave: "termo_adesao", nome: "Termo de Adesão (Anexo I)", conteudo: MODELO_TERMO_ADESAO },
    { chave: "termo_ciencia", nome: NOME_TERMO_CIENCIA, conteudo: MODELO_TERMO_CIENCIA },
  ].filter((m) => !porChave.has(m.chave));
  if (faltam.length) {
    await admin.from("contratos_modelos").upsert(faltam, { onConflict: "chave", ignoreDuplicates: true });
    for (const m of faltam) porChave.set(m.chave, { ...m, versao: 1 });
  }
  return { contrato: porChave.get("licenciamento") as any, termo: porChave.get("termo_adesao") as any, ciencia: porChave.get("termo_ciencia") as any };
}

/** Texto do contrato (contrato + Anexo I) e as versões dos modelos usados. */
export async function documentoDoContrato(admin: Admin, c: any, extras: { assinaturas?: string } = {}): Promise<{ html: string; faltando: string[]; versoes: Record<string, number> }> {
  if (ehTermoCiencia(c)) {
    const m = await modelos(admin);
    return { ...montarTermoCiencia(m.ciencia.conteudo, c.dados as DadosContrato, extras), versoes: { termo_ciencia: m.ciencia.versao } };
  }
  if (tipoDoDocumento(c) === "termo") throw new Error("Termo anexado é enviado pelo Autentique na criação.");
  const m = await modelos(admin);
  return { ...montarDocumento(m.contrato.conteudo, m.termo.conteudo, c.dados as DadosContrato, extras), versoes: { licenciamento: m.contrato.versao, termo_adesao: m.termo.versao } };
}

// ------------------------------------------------------------------ envio de mensagens
async function enviarWhatsapp(admin: Admin, brand: any, telefone: string, texto: string) {
  let channelId = brand.whatsapp_channel_id as string | null;
  if (!channelId) {
    const { data: ch } = await admin.from("channels").select("id").eq("is_active", true).not("zapi_instance_id", "is", null).order("created_at").limit(1).maybeSingle();
    channelId = ch?.id ?? null;
  }
  if (!channelId) throw new Error("Nenhum canal de WhatsApp ativo. Defina um em Configurações > CRM.");
  const { loadZapiChannel, zapiSendText } = await import("./zapi.server");
  const channel = await loadZapiChannel(admin, channelId);
  await zapiSendText(channel, telefone, texto);
}

async function enviarEmail(admin: Admin, brand: any, para: string, assunto: string, html: string) {
  const q = admin.from("email_channels").select("email_address, connection_key");
  const { data: ch } = brand.email_channel_id ? await q.eq("id", brand.email_channel_id).maybeSingle() : await q.eq("is_active", true).order("created_at").limit(1).maybeSingle();
  if (!ch) throw new Error("Nenhuma caixa de e-mail configurada. Defina uma em Configurações > CRM.");
  const { getOutlookProfile, sendNewMail, DEFAULT_CONNECTION_KEY } = await import("./outlook.server");
  const connectionKey = ch.connection_key || DEFAULT_CONNECTION_KEY;
  const me = await getOutlookProfile(connectionKey);
  await sendNewMail({ connectionKey, mailbox: ch.email_address, connectedEmail: me.mail || me.userPrincipalName || null }, {
    to: [para.trim()], subject: assunto, html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${html}</div>`, images: [],
  });
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ------------------------------------------------------------------ funções internas (logado)

/**
 * Termo anexado (pedido do Felipe, 16/12/2026): o usuário anexa o PDF do termo a um cliente que já tem
 * documento no Contratos e informa quem assina (nome, e-mail e/ou WhatsApp). Vai direto para o Autentique:
 * cada pessoa recebe pelo e-mail (ou pelo WhatsApp do Autentique, sem e-mail); quem tem os dois também
 * recebe o link pelo WhatsApp da Central. A linha fica tipo 'termo' e segue a sincronização do Autentique.
 */
export const enviarTermoAnexo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    origemId: z.string().uuid(),
    titulo: z.string().trim().min(3).max(120),
    arquivoNome: z.string().trim().max(200),
    pdfBase64: z.string().min(100).max(20_000_000),
    empresaAssina: z.boolean(),
    signatarios: z.array(z.object({
      nome: z.string().trim().min(3).max(160),
      email: z.string().trim().max(200).optional().default(""),
      telefone: z.string().trim().max(30).optional().default(""),
    })).min(1).max(10),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const { validarSignatariosTermo } = await import("@/lib/contratos");
    const erro = validarSignatariosTermo(data.signatarios);
    if (erro) throw new Error(erro);
    const { autentiqueConfigurado, autentiqueSandbox, criarDocumentoAutentique } = await import("@/lib/autentique.server");
    if (!(await autentiqueConfigurado())) throw new Error("O Autentique não está configurado (Configurações › Integrações).");
    const db = supabase as any;
    const admin = await adminDb();
    const { data: o } = await db.from("contratos").select("id, cliente_nome, cliente_documento, dados, categoria, pasta").eq("id", data.origemId).maybeSingle();
    if (!o) throw new Error("Cliente (contrato de origem) não encontrado.");

    const pdf = Uint8Array.from(atob(data.pdfBase64), (ch) => ch.charCodeAt(0));
    if (new TextDecoder().decode(pdf.subarray(0, 5)) !== "%PDF-") throw new Error("O arquivo precisa ser um PDF.");
    const hash = await sha256Bytes(pdf);

    const { telefoneInternacional } = await import("@/lib/contratos");
    const pessoas = data.signatarios.map((p) => ({
      nome: p.nome, email: p.email.includes("@") ? p.email.trim() : "", fone: telefoneInternacional(p.telefone) ?? "",
    }));
    const signers: any[] = pessoas.map((p) => ({ nome: p.nome, acao: "SIGN", email: p.email || null, telefone: p.email ? null : p.fone }));
    let emailEmpresa: string | null = null;
    if (data.empresaAssina) {
      const { data: u } = await admin.auth.admin.getUserById(userId);
      const { data: perfil } = await admin.from("profiles").select("name").eq("user_id", userId).maybeSingle();
      emailEmpresa = u?.user?.email ?? null;
      if (!emailEmpresa) throw new Error("Seu usuário não tem e-mail para assinar pela empresa.");
      signers.push({ nome: perfil?.name || "Online Rastreamento", email: emailEmpresa, acao: "SIGN" });
    }

    // Cria a linha antes para ter o número no nome do documento.
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const { data: novo, error } = await db.from("contratos").insert({
      tipo_documento: "termo", modelo_termo_nome: data.titulo, origem_contrato_id: o.id,
      cliente_nome: o.cliente_nome, cliente_documento: soDigitos(o.cliente_documento),
      dados: { ...(o.dados || {}), data_documento: hoje, termo_anexo: { arquivo: data.arquivoNome, sha256: hash, pessoas: data.signatarios } },
      categoria: o.categoria ?? "cliente", pasta: o.pasta ?? null,
      vigencia_inicio: null, renovacao_automatica: false,
      signatario_nome: pessoas[0].nome, signatario_email: pessoas[0].email || null, signatario_telefone: soDigitos(data.signatarios[0].telefone) || null,
    }).select("id, numero").single();
    if (error) throw new Error(error.message);
    const rotulo = rotuloDocumento({ numero: novo.numero, tipo_documento: "termo", modelo_termo_nome: data.titulo });

    let doc: Awaited<ReturnType<typeof criarDocumentoAutentique>>;
    try {
      doc = await criarDocumentoAutentique({ nome: `${rotulo} — ${o.cliente_nome}`, pdf, arquivo: data.arquivoNome || `termo-${novo.numero}.pdf`, signatarios: signers });
    } catch (e: any) {
      await admin.from("contratos").delete().eq("id", novo.id).eq("status", "rascunho");
      throw new Error(`Autentique: ${e?.message ?? e}`);
    }
    const sigs = doc.signatures || [];
    // As assinaturas voltam na ordem dos signatários.
    const papeis = sigs.map((s, i) => ({
      public_id: s.public_id, nome: s.name,
      papel: emailEmpresa && s.email?.toLowerCase() === emailEmpresa.toLowerCase() ? "contratada" : i < pessoas.length ? "contratante" : "outro",
    }));
    const linkDe = (i: number) => sigs[i]?.link?.short_link ?? null;
    const sandbox = await autentiqueSandbox();
    await admin.from("contratos").update({
      status: "enviado", provedor: "autentique", provedor_documento_id: doc.id, provedor_link: linkDe(0),
      provedor_signatarios: papeis, provedor_verificacao: "nenhuma", provedor_sandbox: sandbox,
      hash_sha256: hash, enviado_em: new Date().toISOString(), modelos_versao: { termo_anexo: 1 },
    }).eq("id", novo.id);
    await evento(admin, novo.id, "enviado", `Termo anexado "${data.arquivoNome}" enviado pelo Autentique${sandbox ? " (teste)" : ""} — documento ${doc.id}, ${pessoas.length} pessoa(s). SHA-256 do PDF ${hash}`, userId);

    // Quem tem e-mail e WhatsApp: além do e-mail do Autentique, o link vai pelo WhatsApp da Central.
    const brand = await marca(admin);
    const empresa = brand.company_name || "Online Rastreamento";
    const whatsapp: string[] = [];
    const erros: string[] = [];
    for (let i = 0; i < pessoas.length; i++) {
      const p = pessoas[i];
      const link = linkDe(i);
      if (!p.email || !p.fone || !link) continue;
      try {
        await enviarWhatsapp(admin, brand, soDigitos(p.fone), `Olá, ${p.nome}! A ${empresa} enviou o ${rotuloNaFrase({ numero: novo.numero, tipo_documento: "termo", modelo_termo_nome: data.titulo })} (${o.cliente_nome}) para sua assinatura eletrônica.\n\nAssine aqui: ${link}`);
        whatsapp.push(p.nome);
      } catch (e: any) { erros.push(`${p.nome}: ${e?.message ?? "falha no WhatsApp"}`); }
    }
    if (whatsapp.length) await evento(admin, novo.id, "reenviado", `Link também pelo WhatsApp da Central para: ${whatsapp.join(", ")}`, userId);
    return { id: novo.id as string, numero: novo.numero as number, whatsapp, erros };
  });

async function sha256Bytes(b: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new Uint8Array(b));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export const prepararModelos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertContratos((context as any).supabase);
    const m = await modelos(await adminDb());
    return { ok: true, versoes: { licenciamento: m.contrato?.versao ?? 1, termo_adesao: m.termo?.versao ?? 1 } };
  });

/** Pré-visualização do documento com os modelos atuais (antes de enviar). */
export const previaContrato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ dados: z.any() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertContratos((context as any).supabase);
    const m = await modelos(await adminDb());
    if ((data.dados as DadosContrato)?.modelo === "termo_ciencia") return montarTermoCiencia(m.ciencia.conteudo, data.dados as DadosContrato);
    return montarDocumento(m.contrato.conteudo, m.termo.conteudo, data.dados as DadosContrato);
  });

/** Busca dados do cliente e veículos no GSystem pelo CPF/CNPJ. */
export const buscarClienteGsystem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ documento: z.string().min(11).max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertContratos((context as any).supabase);
    return dadosClienteGsystem(data.documento);
  });

/** Nome, contato, endereço e veículos do cliente no GSystem pelo CPF/CNPJ (usado no editor e na geração em massa). */
async function dadosClienteGsystem(documento: string) {
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    const doc = soDigitos(documento);
    const pick = (o: any, ks: string[]) => { for (const k of ks) { const v = o?.[k]; if (v != null && String(v).trim()) return String(v).trim(); } return ""; };
    let cli: any = null;
    try { const r = await gsystemApiFetch(`/clientes/${encodeURIComponent(doc)}`); cli = Array.isArray(r) ? r[0] : r?.Items?.[0] ?? r; } catch { /* não encontrado */ }
    if (!cli || (!cli.Nome && !cli.RazaoSocial && !cli.Key)) return { encontrado: false } as const;
    const key = pick(cli, ["Key", "key", "Id", "Codigo"]);
    let end: any = cli.Endereco && typeof cli.Endereco === "object" ? cli.Endereco : cli;
    if (key && !pick(end, ["Logradouro", "Rua", "Endereco"])) {
      try { const r = await gsystemApiFetch(`/clientes/enderecos/${encodeURIComponent(key)}`); end = (Array.isArray(r) ? r[0] : r?.Items?.[0] ?? r) || end; } catch { /* sem endereço */ }
    }
    const endereco = [
      [pick(end, ["Logradouro", "Rua", "Endereco"]), pick(end, ["Numero", "numero"])].filter(Boolean).join(", "),
      pick(end, ["Complemento"]), pick(end, ["Bairro", "bairro"]),
      [pick(end, ["Cidade", "Municipio", "cidade"]), pick(end, ["Uf", "UF", "Estado"])].filter(Boolean).join("/"),
      pick(end, ["Cep", "CEP", "cep"]) ? `CEP ${pick(end, ["Cep", "CEP", "cep"])}` : "",
    ].filter(Boolean).join(", ");
    // Veículos do cliente: tenta o filtro por cliente e confere o campo Cliente de cada um.
    const veiculos: any[] = [];
    if (key) {
      let cursor: string | undefined;
      for (let pagina = 0; pagina < 20; pagina++) {
        const qs = new URLSearchParams({ Limit: "100", Cliente: key });
        if (cursor) qs.set("Cursor", cursor);
        let r: any;
        try { r = await gsystemApiFetch(`/veiculos?${qs.toString()}`); } catch { break; }
        const itens: any[] = Array.isArray(r) ? r : r?.Items ?? r?.items ?? [];
        for (const v of itens) {
          const dono = typeof v.Cliente === "object" ? pick(v.Cliente, ["Key", "Id", "Codigo"]) : String(v.Cliente ?? "");
          if (!dono || dono === key) veiculos.push(v);
        }
        cursor = Array.isArray(r) ? undefined : r?.Pagination?.NextCursor;
        if (!cursor || !r?.Pagination?.HasMore) break;
      }
    }
    return {
      encontrado: true as const,
      nome: pick(cli, ["RazaoSocial", "Nome", "NomeFantasia", "DisplayName"]),
      email: pick(cli, ["Email", "email", "EmailFinanceiro"]),
      telefone: pick(cli, ["Celular", "Telefone", "Fone"]),
      endereco,
      veiculos: veiculos.slice(0, 500).map((v) => ({
        placa: pick(v, ["Placa", "placa"]), chassi: pick(v, ["Chassi", "chassi"]), renavam: pick(v, ["Renavam", "renavam"]),
        marca: pick(v, ["Marca", "marca", "Fabricante"]), modelo: pick(v, ["Modelo", "modelo"]), ano: pick(v, ["AnoModelo", "Ano", "AnoFabricacao"]),
      })).filter((v) => v.placa),
    };
}

/** Congela o texto, gera o hash e envia o link (WhatsApp e/ou e-mail). Também serve para reenviar. */
export const enviarContrato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), whatsapp: z.boolean(), email: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const { data: c } = await admin.from("contratos").select("*").eq("id", data.id).maybeSingle();
    if (!c) throw new Error("Contrato não encontrado.");
    return enviarContratoCore(admin, c, { whatsapp: data.whatsapp, email: data.email }, userId);
  });

/**
 * Congela o texto (se rascunho), grava o hash e manda o link ao signatário; `extras` recebem o mesmo link.
 * Sem CPF do signatário, o link abre com o CPF/CNPJ do cliente (contatos vindos de Empresas não têm CPF).
 */
async function enviarContratoCore(admin: Admin, c: any, data: { whatsapp: boolean; email: boolean }, userId: string | null,
  extras: { nome: string; telefone?: string | null; email?: string | null }[] = []) {
    if (c.status === "assinado" || c.status === "cancelado" || c.status === "aceito_tacito") throw new Error("Este documento já foi assinado, aceito ou cancelado.");
    if (c.provedor === "autentique") throw new Error("Este contrato está no Autentique: use o link do Autentique.");
    if (!c.signatario_nome) throw new Error("Informe o nome de quem assina.");
    if (c.signatario_cpf && !isValidCpf(c.signatario_cpf)) throw new Error("CPF do signatário inválido.");
    if (!c.signatario_cpf && ![11, 14].includes(soDigitos(c.cliente_documento).length)) throw new Error("Sem CPF do signatário, o cliente precisa ter CPF/CNPJ válido para abrir o link.");
    if (data.whatsapp && !soDigitos(c.signatario_telefone)) throw new Error("Informe o WhatsApp do signatário.");
    if (data.email && !String(c.signatario_email || "").includes("@")) throw new Error("Informe o e-mail do signatário.");

    if (c.status === "rascunho") {
      const { html, faltando, versoes } = await documentoDoContrato(admin, c);
      if (faltando.length) throw new Error(`Preencha antes de enviar: ${faltando.join(", ")}.`);
      const hash = await sha256(html);
      const { error } = await admin.from("contratos").update({
        status: "enviado", conteudo_html: html, hash_sha256: hash, enviado_em: new Date().toISOString(),
        modelos_versao: versoes,
      }).eq("id", c.id).eq("status", "rascunho");
      if (error) throw new Error(error.message);
      await evento(admin, c.id, "enviado", `Texto congelado. SHA-256 ${hash}`, userId);
    } else {
      await evento(admin, c.id, "reenviado", null, userId);
    }

    const brand = await marca(admin);
    const url = `${baseUrl(brand)}/contrato/${c.token}`;
    const prazo = ehTermoCiencia(c)
      ? "Você tem 5 (cinco) dias corridos, a partir do recebimento, para apresentar eventual ressalva respondendo a esta mensagem. Sem manifestação nesse prazo, as condições do contrato poderão ser consideradas aceitas.\n\n"
      : "";
    const abrir = c.signatario_cpf ? "informe seu CPF" : `informe o ${soDigitos(c.cliente_documento).length === 14 ? "CNPJ" : "CPF"} do cliente (${c.cliente_nome})`;
    const rodape = `${prazo}Para abrir, ${abrir}. A assinatura é confirmada com um código enviado a você.`;
    const r = await mandarLink(admin, brand, c, url, { whatsapp: data.whatsapp, email: data.email }, rodape);
    for (const x of extras) {
      const rx = await mandarLink(admin, brand, { ...c, signatario_nome: x.nome, signatario_telefone: x.telefone ?? null, signatario_email: x.email ?? null }, url, { whatsapp: data.whatsapp && !!soDigitos(x.telefone), email: data.email && String(x.email || "").includes("@") }, rodape);
      r.enviados.push(...rx.enviados.map((e) => `${e} (${x.nome})`));
      for (const [k, v] of Object.entries(rx.erros)) r.erros[`${k} (${x.nome})`] = v;
    }
    if (r.enviados.length) await evento(admin, c.id, "link_enviado", `Link enviado: ${r.enviados.join(", ")}`, userId);
    return { url, ...r };
}

/** Manda o link de assinatura ao signatário pelo WhatsApp da Central e/ou pela caixa de e-mail do Gestão Online. */
async function mandarLink(admin: Admin, brand: any, c: any, url: string, canais: { whatsapp: boolean; email: boolean }, rodape: string, lembrete = false) {
  const empresa = brand.company_name || "Online Rastreamento";
  const doc = rotuloDocumento(c);
  const docMin = rotuloNaFrase(c);
  const texto = lembrete
    ? `Olá, ${c.signatario_nome || ""}! Lembrete: o ${docMin} (${c.cliente_nome}) da ${empresa} ainda aguarda sua assinatura eletrônica.\n\nAcesse: ${url}\n\n${rodape}`
    : `Olá, ${c.signatario_nome}! A ${empresa} enviou o ${docMin} (${c.cliente_nome}) para sua assinatura eletrônica.\n\nAcesse: ${url}\n\n${rodape}`;
  const enviados: string[] = [];
  const erros: Record<string, string> = {};
  if (canais.whatsapp) {
    try {
      if (!soDigitos(c.signatario_telefone)) throw new Error("sem WhatsApp do signatário");
      await enviarWhatsapp(admin, brand, c.signatario_telefone, texto); enviados.push("whatsapp");
    } catch (e: any) { erros.whatsapp = e?.message ?? "Falha no WhatsApp"; }
  }
  if (canais.email) {
    try {
      if (!String(c.signatario_email || "").includes("@")) throw new Error("sem e-mail do signatário");
      await enviarEmail(admin, brand, c.signatario_email, `${lembrete ? "Lembrete: " : ""}${doc} para assinatura — ${empresa}`,
        `${escHtml(texto).replace(/\n/g, "<br/>").replace(escHtml(url), `<a href="${escHtml(url)}">${escHtml(url)}</a>`)}`);
      enviados.push("email");
    } catch (e: any) { erros.email = e?.message ?? "Falha no e-mail"; }
  }
  return { enviados, erros };
}

// ------------------------------------------------------------------ ações em lote (lista)
const MODOS_REENVIO = ["autentique", "whatsapp", "email", "whatsapp_email"] as const;

/**
 * Reenvia para assinatura os contratos selecionados que ainda aguardam assinatura.
 * Modo "autentique": o próprio Autentique reenvia o convite. Modos WhatsApp/e-mail: o link
 * (do Autentique, gerado por signatário, ou o link próprio do Gestão Online) sai pela Central.
 */
export const reenviarContratosLote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).min(1).max(200), modo: z.enum(MODOS_REENVIO) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const brand = await marca(admin);
    const { data: lista } = await admin.from("contratos").select("*").in("id", data.ids);
    const { reenviarUmContrato } = await import("@/lib/contratos-envio.server");
    const resultado: { id: string; numero: number; ok: boolean; detalhe: string }[] = [];
    const inicio = Date.now();
    for (const c of lista || []) {
      if (Date.now() - inicio > 22_000) { resultado.push({ id: c.id, numero: c.numero, ok: false, detalhe: "não deu tempo nesta rodada: reenvie de novo" }); continue; }
      try {
        if (c.provedor !== "autentique" && data.modo === "autentique") throw new Error("contrato com assinatura própria: escolha WhatsApp ou e-mail");
        const r = await reenviarUmContrato(admin, brand, c, data.modo, userId);
        resultado.push({ id: c.id, numero: c.numero, ok: true, detalhe: r.detalhe });
      } catch (e: any) {
        resultado.push({ id: c.id, numero: c.numero, ok: false, detalhe: String(e?.message ?? e).replace("too_many_resent_emails", "o Autentique já reenviou há pouco tempo") });
      }
    }
    return { resultado };
  });

/** Marca os contratos selecionados como de cliente ou de fornecedor. */
export const categorizarContratos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    ids: z.array(z.string().uuid()).min(1).max(500), categoria: z.enum(["cliente", "fornecedor"]),
    observacao: z.string().trim().max(1000).nullable().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const obs = data.observacao?.trim() || null;
    const { data: lista, error } = await admin.from("contratos").update({ categoria: data.categoria }).in("id", data.ids).neq("categoria", data.categoria).select("id");
    if (error) throw new Error(`${error.message}. Confira se a migração 0061 foi aplicada.`);
    // A observação vale para todos os marcados (mesmo os que já estavam na aba).
    if (obs) {
      const { error: e2 } = await admin.from("contratos").update({ observacao: obs }).in("id", data.ids);
      if (e2) throw new Error(e2.message);
    }
    const rotulo = data.categoria === "fornecedor" ? "fornecedor (aba Fornecedores)" : "cliente (aba Contratos)";
    const movidos = new Set((lista || []).map((c: any) => c.id));
    const eventos = data.ids.filter((id) => movidos.has(id) || obs).map((id) => ({
      contrato_id: id, tipo: "categoria", user_id: userId,
      descricao: `${movidos.has(id) ? `Movido para contrato de ${rotulo}` : "Observação alterada"}${obs ? ` — ${obs}` : ""}`,
    }));
    if (eventos.length) await admin.from("contratos_eventos").insert(eventos);
    return { alterados: movidos.size };
  });

/** Observação livre do contrato (vale para qualquer situação; fica no registro). */
export const salvarObservacaoContratoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), observacao: z.string().trim().max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const obs = data.observacao.trim() || null;
    const { error } = await admin.from("contratos").update({ observacao: obs }).eq("id", data.id);
    if (error) throw new Error(error.message);
    await evento(admin, data.id, "observacao", obs ? `Observação: ${obs}` : "Observação apagada", userId);
    return { ok: true };
  });

/** Pastas em uso no Gestão Online e pastas da conta do Autentique (se conectada). */
export const pastasContratos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertContratos((context as any).supabase);
    const admin = await adminDb();
    const { data } = await admin.from("contratos").select("pasta").not("pasta", "is", null).limit(5000);
    const locais: string[] = [...new Set<string>((data || []).map((x: any) => String(x.pasta)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    let autentique: { id: string; name: string; path: string | null }[] = [];
    let erroAutentique: string | null = null;
    try {
      const { autentiqueConfigurado, listarPastasAutentique } = await import("@/lib/autentique.server");
      if (await autentiqueConfigurado()) autentique = await listarPastasAutentique();
    } catch (e: any) { erroAutentique = String(e?.message ?? e); }
    return { locais, autentique, erroAutentique } as { locais: string[]; autentique: { id: string; name: string; path: string | null }[]; erroAutentique: string | null };
  });

/**
 * Move os contratos selecionados para uma pasta (vazio tira da pasta). Nos contratos do Autentique,
 * move também lá (cria a pasta com o mesmo nome se não existir), quando `noAutentique` for verdadeiro.
 */
export const moverContratosPasta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).min(1).max(500), pasta: z.string().trim().max(80), noAutentique: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const pasta = data.pasta || null;
    const { data: lista } = await admin.from("contratos").select("id, numero, provedor, provedor_documento_id, provedor_pasta_id, pasta, dados").in("id", data.ids);
    let pastaAut: { id: string } | null = null;
    let erroPasta: string | null = null;
    // Pastas do Autentique são só da conta principal: documento da segunda conta muda de pasta só no Gestão.
    const naPrincipal = (c: any) => c.provedor === "autentique" && c.provedor_documento_id && c.dados?.conta_autentique !== "segunda";
    const doAutentique = (lista || []).filter(naPrincipal);
    if (data.noAutentique && doAutentique.length && pasta) {
      try {
        const { listarPastasAutentique, criarPastaAutentique } = await import("@/lib/autentique.server");
        const todas = await listarPastasAutentique();
        pastaAut = todas.find((p) => p.name.trim().toLowerCase() === pasta.toLowerCase()) ?? (await criarPastaAutentique(pasta));
      } catch (e: any) { erroPasta = String(e?.message ?? e); }
    }
    let movidos = 0, noAutentique = 0;
    const falhasAutentique: string[] = [];
    const inicio = Date.now();
    for (const c of lista || []) {
      const upd: Record<string, unknown> = { pasta };
      if (data.noAutentique && naPrincipal(c) && (pastaAut || !pasta) && !erroPasta && Date.now() - inicio < 22_000) {
        try {
          const { moverDocumentoAutentique } = await import("@/lib/autentique.server");
          await moverDocumentoAutentique(c.provedor_documento_id, pastaAut?.id ?? null, c.provedor_pasta_id);
          upd.provedor_pasta_id = pastaAut?.id ?? null;
          noAutentique++;
        } catch (e: any) { falhasAutentique.push(`nº ${c.numero}: ${String(e?.message ?? e)}`); }
      }
      const { error } = await admin.from("contratos").update(upd).eq("id", c.id);
      if (error) throw new Error(`${error.message}. Confira se a migração 0061 foi aplicada.`);
      if ((c.pasta ?? null) !== pasta) await evento(admin, c.id, "pasta", pasta ? `Movido para a pasta "${pasta}"` : "Retirado da pasta", userId);
      movidos++;
    }
    return { movidos, noAutentique, falhasAutentique: erroPasta ? [`pasta no Autentique: ${erroPasta}`] : falhasAutentique };
  });

export const cancelarContrato = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), motivo: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const { error } = await admin.from("contratos").update({ status: "cancelado", cancelado_motivo: data.motivo }).eq("id", data.id).neq("status", "cancelado");
    if (error) throw new Error(error.message);
    await admin.from("contratos_codigos").delete().eq("contrato_id", data.id);
    await evento(admin, data.id, "cancelado", data.motivo, userId);
    return { ok: true };
  });

/** Assinatura de usuário interno: CONTRATADA (uma) ou testemunha (até duas, pessoas diferentes). */
export const assinarInterno = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), papel: z.enum(["contratada", "testemunha"]), cpf: z.string().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const { data: c } = await admin.from("contratos").select("id, status, contratada_assinado_por, testemunhas").eq("id", data.id).maybeSingle();
    if (!c || (c.status !== "enviado" && c.status !== "assinado")) throw new Error("Envie o contrato antes de assinar.");
    const { data: perfil } = await admin.from("profiles").select("name").eq("user_id", userId).maybeSingle();
    const nome = perfil?.name || "Usuário";
    const agora = new Date().toISOString();
    if (data.papel === "contratada") {
      if (c.contratada_assinado_por) throw new Error("A CONTRATADA já assinou.");
      await admin.from("contratos").update({ contratada_assinado_por: userId, contratada_assinado_nome: nome, contratada_assinado_em: agora, contratada_ip: ip() }).eq("id", c.id);
      await evento(admin, c.id, "assinado_contratada", nome, userId);
    } else {
      const ts: any[] = Array.isArray(c.testemunhas) ? c.testemunhas : [];
      if (ts.length >= 2) throw new Error("O contrato já tem duas testemunhas.");
      if (ts.some((t) => t.user_id === userId) || c.contratada_assinado_por === userId) throw new Error("A testemunha deve ser outra pessoa.");
      const cpf = soDigitos(data.cpf);
      if (!isValidCpf(cpf)) throw new Error("Informe o CPF da testemunha.");
      ts.push({ user_id: userId, nome, cpf, assinado_em: agora, ip: ip() });
      await admin.from("contratos").update({ testemunhas: ts }).eq("id", c.id);
      await evento(admin, c.id, "assinado_testemunha", `${nome} (CPF ${mascararCpf(cpf)})`, userId);
    }
    return { ok: true };
  });

// ------------------------------------------------------------------ funções públicas (/contrato/$token)
const tokenSchema = z.string().uuid();
// CPF do signatário ou, quando ele não tem CPF salvo, o CPF/CNPJ do cliente.
const cpfSchema = z.string().trim().max(20).refine((v) => isValidCpf(v) || soDigitos(v).length === 14, "Informe um CPF ou CNPJ válido.");

async function contratoPorToken(admin: Admin, token: string) {
  const { data } = await admin.from("contratos").select("*").eq("token", token).maybeSingle();
  return data as any;
}
function confereCpf(c: any, cpf: string) {
  if (!c || c.status === "rascunho") throw new Error("Contrato não encontrado.");
  if (c.provedor === "autentique") throw new Error("Este contrato é assinado pela plataforma Autentique. Use o link recebido do Autentique.");
  if (!conferirIdentificacao(c, cpf)) throw new Error(c.signatario_cpf ? "CPF não confere com o signatário deste contrato." : "CPF/CNPJ não confere com o cliente deste documento.");
}

/** Só o básico para a tela inicial (sem o texto). */
export const getContratoPublico = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: tokenSchema }).parse(d))
  .handler(async ({ data }) => {
    const admin = await adminDb();
    const c = await contratoPorToken(admin, data.token);
    if (!c || c.status === "rascunho") return null;
    const { brandingFrom } = await import("./crm-proposal.functions");
    // Sem CPF do signatário (ex.: enviado em massa a contatos de Empresas), o link abre com o CPF/CNPJ do cliente.
    const pede = c.signatario_cpf ? "cpf" : soDigitos(c.cliente_documento).length === 14 ? "cnpj" : "cpf";
    return { numero: c.numero as number, titulo: rotuloDocumento(c), termo: tipoDoDocumento(c) === "termo", cliente: c.cliente_nome as string, status: c.status as string, pede: pede as "cpf" | "cnpj", doCliente: !c.signatario_cpf, branding: brandingFrom(await marca(admin)) };
  });

export const abrirContrato = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token: tokenSchema, cpf: cpfSchema }).parse(d))
  .handler(async ({ data }) => {
    const admin = await adminDb();
    const c = await contratoPorToken(admin, data.token);
    confereCpf(c, data.cpf);
    if (!c.visualizado_em) await admin.from("contratos").update({ visualizado_em: new Date().toISOString() }).eq("id", c.id);
    await evento(admin, c.id, "visualizado", c.signatario_cpf ? `CPF ${mascararCpf(c.signatario_cpf)}` : `CPF/CNPJ do cliente ${formatarDoc(c.cliente_documento)}`);
    return {
      numero: c.numero as number, titulo: rotuloDocumento(c), termo: tipoDoDocumento(c) === "termo", status: c.status as string, html: c.conteudo_html as string, hash: c.hash_sha256 as string,
      signatario: c.signatario_nome as string, assinadoEm: c.assinado_em as string | null,
      destinos: {
        whatsapp: soDigitos(c.signatario_telefone) ? mascararDestino(c.signatario_telefone) : null,
        email: String(c.signatario_email || "").includes("@") ? mascararDestino(c.signatario_email) : null,
      },
    };
  });

export const enviarCodigoAssinatura = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token: tokenSchema, cpf: cpfSchema, canal: z.enum(["whatsapp", "email"]) }).parse(d))
  .handler(async ({ data }) => {
    const admin = await adminDb();
    const c = await contratoPorToken(admin, data.token);
    confereCpf(c, data.cpf);
    // Termo de ciência aceito tacitamente ainda pode ser assinado (vira assinado).
    if (c.status !== "enviado" && c.status !== "aceito_tacito") throw new Error("Este contrato não está aguardando assinatura.");
    const destino = data.canal === "whatsapp" ? soDigitos(c.signatario_telefone) : String(c.signatario_email || "");
    if (!destino) throw new Error("Não há contato cadastrado para este canal.");
    const { data: atual } = await admin.from("contratos_codigos").select("*").eq("contrato_id", c.id).maybeSingle();
    const agora = Date.now();
    let enviados = 1;
    let janela = new Date().toISOString();
    if (atual && agora - Date.parse(atual.janela_inicio) < 3_600_000) {
      if (atual.enviados_ultima_hora >= 5) throw new Error("Muitos códigos pedidos. Aguarde alguns minutos e tente de novo.");
      enviados = atual.enviados_ultima_hora + 1;
      janela = atual.janela_inicio;
    }
    const codigo = gerarCodigo(() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
    await admin.from("contratos_codigos").upsert({
      contrato_id: c.id, codigo_hash: await sha256(`${c.id}:${codigo}`), expira_em: new Date(agora + VALIDADE_CODIGO_MIN * 60_000).toISOString(),
      tentativas: 0, canal: data.canal, destino, enviados_ultima_hora: enviados, janela_inicio: janela,
    }, { onConflict: "contrato_id" });
    const brand = await marca(admin);
    const msg = `Seu código para assinar o ${rotuloNaFrase(c)} da ${brand.company_name || "Online Rastreamento"} é ${codigo}. Válido por ${VALIDADE_CODIGO_MIN} minutos. Não compartilhe este código.`;
    if (data.canal === "whatsapp") await enviarWhatsapp(admin, brand, destino, msg);
    else await enviarEmail(admin, brand, destino, `Código de assinatura — ${rotuloNaFrase(c)}`, escHtml(msg));
    await evento(admin, c.id, "codigo_enviado", `${data.canal === "whatsapp" ? "WhatsApp" : "E-mail"} ${mascararDestino(destino)}`);
    return { ok: true, destino: mascararDestino(destino) };
  });

export const assinarContrato = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({
    token: tokenSchema, cpf: cpfSchema, codigo: z.string().regex(/^\d{6}$/, "Código de 6 dígitos."),
    nome: z.string().trim().min(3).max(120), aceite: z.literal(true),
  }).parse(d))
  .handler(async ({ data }) => {
    const admin = await adminDb();
    const c = await contratoPorToken(admin, data.token);
    confereCpf(c, data.cpf);
    // Termo de ciência aceito tacitamente ainda pode ser assinado (vira assinado).
    if (c.status !== "enviado" && c.status !== "aceito_tacito") throw new Error("Este contrato não está aguardando assinatura.");
    const { data: cod } = await admin.from("contratos_codigos").select("*").eq("contrato_id", c.id).maybeSingle();
    if (!cod) throw new Error("Peça o código de verificação primeiro.");
    if (Date.parse(cod.expira_em) < Date.now()) throw new Error("O código expirou. Peça um novo.");
    if (cod.tentativas >= MAX_TENTATIVAS_CODIGO) throw new Error("Muitas tentativas. Peça um novo código.");
    if ((await sha256(`${c.id}:${data.codigo}`)) !== cod.codigo_hash) {
      await admin.from("contratos_codigos").update({ tentativas: cod.tentativas + 1 }).eq("contrato_id", c.id);
      await evento(admin, c.id, "codigo_invalido", null);
      throw new Error("Código incorreto.");
    }
    const agora = new Date().toISOString();
    const { data: ok, error } = await admin.from("contratos").update({
      status: "assinado", assinado_em: agora, assinatura_nome: data.nome, assinatura_ip: ip(), assinatura_user_agent: ua(),
      assinatura_canal: `${cod.canal}:${mascararDestino(cod.destino)}`,
    }).eq("id", c.id).in("status", ["enviado", "aceito_tacito"]).select("id");
    if (error || !ok?.length) throw new Error("Não foi possível registrar a assinatura. Tente novamente.");
    await admin.from("contratos_codigos").delete().eq("contrato_id", c.id);
    await evento(admin, c.id, "assinado_contratante",
      `${data.nome} (${c.signatario_cpf ? `CPF ${mascararCpf(c.signatario_cpf)}` : `pelo CPF/CNPJ do cliente ${formatarDoc(c.cliente_documento)}`}), código confirmado por ${cod.canal === "whatsapp" ? "WhatsApp" : "e-mail"} ${mascararDestino(cod.destino)}. SHA-256 ${c.hash_sha256}`);
    if (c.created_by) {
      await admin.from("notifications").insert({
        user_id: c.created_by, type: "contrato", title: "✍️ Contrato assinado",
        message: `${data.nome} assinou o ${rotuloNaFrase(c)} (${c.cliente_nome}) em ${dataExtenso(agora.slice(0, 10))}.`,
        metadata: { contrato_id: c.id },
      });
    }
    return { ok: true, assinadoEm: agora, hash: c.hash_sha256 as string, documento: formatarDoc(c.cliente_documento) };
  });

// ------------------------------------------------------------------ Autentique
export const statusAutentique = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertContratos((context as any).supabase);
    const { autentiqueConfigurado, autentiqueSandbox } = await import("@/lib/autentique.server");
    return { configurado: await autentiqueConfigurado(), sandbox: await autentiqueSandbox() };
  });

export const enviarAutentique = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(), canal: z.enum(["email", "whatsapp"]), verificacao: z.enum(["nenhuma", "LIVE", "PF_FACIAL", "UPLOAD"]),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const admin = await adminDb();
    const { enviarPeloAutentique } = await import("@/lib/contratos-autentique.server");
    return enviarPeloAutentique({
      contratoId: data.id, userId, verificacao: data.verificacao, canal: data.canal,
      documento: (c: any, extras: { assinaturas?: string }) => documentoDoContrato(admin, c, extras),
    });
  });

export const atualizarAutentique = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertContratos((context as any).supabase);
    const { sincronizarAutentique } = await import("@/lib/contratos-autentique.server");
    return sincronizarAutentique(data.id);
  });

/** Status da integração para Configurações › Integrações. */
async function assertGestor(supabase: any, userId: string) {
  const [{ data: a }, { data: g }] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_role", { _user_id: userId, _role: "gestor" }),
  ]);
  if (a !== true && g !== true) throw new Error("Só administradores e gestores veem esta integração.");
}

export const integracaoAutentique = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId); // não depende das tabelas de Contratos existirem
    const { configAutentique, contaAutentique } = await import("@/lib/autentique.server");
    // Endereço público de produção: o da prévia do Lovable exige login e o Autentique não consegue entregar lá.
    const host = getRequestHeader("x-forwarded-host") || getRequestHeader("host") || "";
    const hostPublico = !host || /lovable|localhost|127\.0\.0\.1/i.test(host) ? "gestao.onlinerastreamento.com.br" : host;
    const webhookUrl = `https://${hostPublico}/api/public/hooks/autentique`;
    const cfg = await configAutentique();
    const base = {
      configurado: !!cfg.token, origemToken: cfg.origemToken, finalToken: cfg.token ? cfg.token.slice(-4) : null,
      sandbox: cfg.sandbox, segredoWebhook: !!cfg.segredo, webhookUrl,
      segundaConfigurada: !!cfg.token2, finalToken2: cfg.token2 ? cfg.token2.slice(-4) : null,
    };
    if (!base.configurado) return { ...base, conta: null, erro: null };
    try {
      const conta = await contaAutentique();
      const admin = await adminDb();
      let contratosNoPainel: number | null = null;
      let ultimoRetorno: string | null = null;
      try {
        const { count } = await admin.from("contratos").select("id", { count: "exact", head: true }).eq("provedor", "autentique");
        const { data: ult } = await admin.from("contratos_eventos").select("created_at").in("tipo", ["assinado_contratante", "assinado_contratada", "visualizado", "recusado"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
        contratosNoPainel = count ?? 0; ultimoRetorno = ult?.created_at ?? null;
      } catch { /* tabelas de Contratos ainda não existem */ }
      let conta2: Awaited<ReturnType<typeof contaAutentique>> | null = null;
      let erro2: string | null = null;
      if (cfg.token2) { try { conta2 = await contaAutentique("segunda"); } catch (e: any) { erro2 = String(e?.message ?? e); } }
      return { ...base, conta, erro: null, contratosNoPainel, ultimoRetorno, conta2, erro2 };
    } catch (e: any) {
      return { ...base, conta: null, erro: String(e?.message ?? e) };
    }
  });

export const importarAutentique = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ pagina: z.number().int().min(1).max(200).default(1), conta: z.enum(["principal", "segunda"]).default("principal") }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const { importarDocumentosAutentique } = await import("@/lib/contratos-autentique.server");
    return importarDocumentosAutentique(userId, data.pagina, data.conta);
  });

/** Consulta no Autentique os contratos ainda pendentes (quando o webhook não chegou). */
export const sincronizarPendentesAutentiqueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertContratos((context as any).supabase);
    const { sincronizarPendentesAutentique } = await import("@/lib/contratos-autentique.server");
    return sincronizarPendentesAutentique();
  });

export const ajustarContratoImportado = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(), cliente_nome: z.string().trim().min(2).max(200), cliente_documento: z.string().max(20),
    vigencia_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), vigencia_meses: z.number().int().min(1).max(120), renovacao_automatica: z.boolean(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const { ajustarImportado } = await import("@/lib/contratos-autentique.server");
    const { id, ...campos } = data;
    await ajustarImportado(id, { ...campos, cliente_documento: soDigitos(campos.cliente_documento) }, userId);
    return { ok: true };
  });

/** Salva a chave do Autentique pela tela (só admin). Valor vazio apaga. A variável de ambiente, se existir, continua valendo. */
export const salvarConfigAutentique = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    token: z.string().trim().max(500).optional(),
    token2: z.string().trim().max(500).optional(),
    sandbox: z.boolean(),
    segredo: z.string().trim().max(500).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: admin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (admin !== true) throw new Error("Só administradores podem alterar a chave do Autentique.");
    const db = await adminDb();
    const gravar = async (chave: string, valor: string | undefined) => {
      if (valor === undefined) return;               // campo não enviado: mantém
      if (valor === "") { await db.from("integracoes_segredos").delete().eq("chave", chave); return; }
      const { error } = await db.from("integracoes_segredos").upsert({ chave, valor, updated_by: userId, updated_at: new Date().toISOString() });
      if (error) throw new Error(`Não foi possível salvar (${error.message}). Confira se a migração 0055 foi aplicada.`);
    };
    await gravar("AUTENTIQUE_API_TOKEN", data.token);
    await gravar("AUTENTIQUE_API_TOKEN_2", data.token2);
    await gravar("AUTENTIQUE_SANDBOX", data.sandbox ? "true" : "false");
    await gravar("AUTENTIQUE_WEBHOOK_SECRET", data.segredo);
    const { limparCacheAutentique, contaAutentique } = await import("@/lib/autentique.server");
    limparCacheAutentique();
    if (data.token2 && data.token === undefined) {
      try { const c2 = await contaAutentique("segunda"); return { ok: true, conta: c2?.name ?? null, erro: null }; }
      catch (e: any) { return { ok: false, conta: null, erro: String(e?.message ?? e) }; }
    }
    try { const conta = await contaAutentique(); return { ok: true, conta: conta?.name ?? null, erro: null }; }
    catch (e: any) { return { ok: false, conta: null, erro: String(e?.message ?? e) }; }
  });

/**
 * Geração em massa (22/12/2026): um documento por empresa de Contatos › Empresas (termo de ciência ou
 * contrato de licenciamento com os mesmos plano/valores para todos), com quem assina = 1º contato escolhido;
 * os demais contatos escolhidos recebem o mesmo link. Contrato puxa endereço e veículos do GSystem; termo
 * cita o último contrato enviado ao cliente. Grava com o login de quem gera (RLS); poucos por chamada (a tela repete).
 */
export const gerarContratosEmMassaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    modelo: z.enum(["termo_ciencia", "licenciamento"]),
    comuns: z.record(z.string(), z.any()).default({}),
    itens: z.array(z.object({
      companyId: z.string().uuid(),
      contatos: z.array(z.object({ nome: z.string().max(200), telefone: z.string().max(30).optional().nullable(), email: z.string().max(200).optional().nullable() })).min(1).max(10),
    })).min(1).max(5),
    enviar: z.boolean(),
    whatsapp: z.boolean(),
    email: z.boolean(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    if (data.enviar && !data.whatsapp && !data.email) throw new Error("Escolha WhatsApp e/ou e-mail para enviar.");
    const admin = await adminDb();
    const { tipoPessoaDoDocumento } = await import("@/lib/contratos-empresas");
    const { EQUIPAMENTOS_PADRAO } = await import("@/lib/contratos-modelos");
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const resultados: { companyId: string; nome: string; id: string | null; numero: number | null; status: string; enviados: string[]; erros: string[] }[] = [];

    for (const item of data.itens) {
      const res = { companyId: item.companyId, nome: "", id: null as string | null, numero: null as number | null, status: "erro", enviados: [] as string[], erros: [] as string[] };
      resultados.push(res);
      try {
        const { data: emp } = await supabase.from("companies").select("id, name, cnpj").eq("id", item.companyId).maybeSingle();
        if (!emp) throw new Error("Empresa não encontrada.");
        res.nome = emp.name;
        const doc = soDigitos(emp.cnpj);
        const tipo = tipoPessoaDoDocumento(doc);
        if (!tipo) throw new Error("Empresa sem CPF/CNPJ válido no cadastro.");
        const dados: DadosContrato = {
          tipo_pessoa: tipo, cliente_nome: emp.name, cliente_documento: doc, endereco: "", planos: ["frotas"], instalacao: "credenciado",
          vigencia_meses: 12, vigencia_inicio: hoje, veiculos: [], equipamentos: EQUIPAMENTOS_PADRAO, local: "São José da Lapa, MG",
          ...(data.comuns as Partial<DadosContrato>),
          modelo: data.modelo, data_documento: (data.comuns as any).data_documento || hoje,
        } as DadosContrato;
        const sig = item.contatos[0];
        const extras: Record<string, unknown> = {};
        if (data.modelo === "licenciamento") {
          try {
            const g: any = await dadosClienteGsystem(doc);
            if (g.encontrado) {
              dados.endereco = g.endereco || dados.endereco;
              if (g.veiculos?.length) dados.veiculos = g.veiculos;
              if (!dados.email_cobranca && g.email) dados.email_cobranca = g.email;
            }
          } catch { /* sem GSystem: fica para completar */ }
        } else {
          const { data: anteriores } = await admin.from("contratos").select("id, numero, status, enviado_em, created_at, cliente_documento, tipo_documento").eq("cliente_documento", doc).limit(200);
          const ref = contratoParaReferencia((anteriores || []) as any[], doc);
          dados.contrato_referencia = ref ? { id: ref.id, numero: ref.numero, enviado_em: ref.enviado_em ?? ref.created_at ?? null } : null;
          Object.assign(extras, { tipo_documento: "termo", modelo_termo_nome: NOME_TERMO_CIENCIA, origem_contrato_id: ref?.id ?? null, vigencia_inicio: null, renovacao_automatica: false });
        }
        const num = (v?: string) => { const n = Number(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
        const row = {
          cliente_nome: emp.name, cliente_documento: doc, dados,
          vigencia_inicio: dados.vigencia_inicio || null, vigencia_meses: dados.vigencia_meses || 12, renovacao_automatica: (data.comuns as any).renovacao_automatica !== false,
          valor_mensal: data.modelo === "licenciamento" ? num(dados.valor_mensalidade) : null, valor_implantacao: data.modelo === "licenciamento" ? num(dados.valor_implantacao) : null,
          signatario_nome: sig.nome.trim() || emp.name, signatario_cpf: null, signatario_email: String(sig.email || "").trim() || null, signatario_telefone: soDigitos(sig.telefone) || null,
          ...extras,
        } as any;
        const { data: novo, error } = await supabase.from("contratos").insert(row).select("*").single();
        if (error) throw new Error(error.message);
        res.id = novo.id; res.numero = novo.numero; res.status = "rascunho";
        await evento(admin, novo.id, "criado", `Gerado em massa a partir de Contatos › Empresas (${emp.name})`, userId);
        if (data.enviar) {
          try {
            const r = await enviarContratoCore(admin, novo, { whatsapp: data.whatsapp, email: data.email }, userId,
              item.contatos.slice(1).map((c) => ({ nome: c.nome, telefone: c.telefone ?? null, email: c.email ?? null })));
            res.status = "enviado";
            res.enviados = r.enviados;
            res.erros = Object.entries(r.erros).map(([k, v]) => `${k}: ${v}`);
          } catch (e: any) {
            res.erros.push(`Ficou como rascunho: ${e?.message ?? e}`);
          }
          await new Promise((ok) => setTimeout(ok, 800)); // espaça os envios do WhatsApp
        }
      } catch (e: any) {
        res.erros.push(e?.message ?? String(e));
      }
    }
    return { resultados };
  });

// ------------------------------------------------------------------ alterar situação à mão
/**
 * Gestor/admin muda a situação de um contrato (ex.: assinado em papel ou fora do sistema).
 * "Assinado" segue o fluxo de assinado: data, canal manual, início da vigência, evento no registro e aviso a quem criou.
 */
export const alterarSituacaoContratoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    para: z.enum(["assinado", "enviado", "nao_assinado", "cancelado"]),
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    observacao: z.string().trim().max(500).nullable().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    await assertGestor(supabase, userId).catch(() => { throw new Error("Só administradores e gestores podem alterar a situação do contrato."); });
    const { patchSituacao, dataDaAssinatura, EVENTO_DA_SITUACAO, SITUACAO_MANUAL_LABEL } = await import("@/lib/contratos-situacao");
    const { hojeSP, formatDataBR } = await import("@/lib/finance");
    const admin = await adminDb();
    const { data: c } = await admin.from("contratos").select("id, numero, status, provedor, enviado_em, token, provedor_documento_id, tipo_documento, vigencia_inicio, dados, cliente_nome, modelo_termo_nome, created_by").eq("id", data.id).maybeSingle();
    if (!c) throw new Error("Contrato não encontrado.");
    if (c.status === data.para) return { ok: true, mudou: false };
    const obs = data.observacao?.trim() || null;
    const patch = patchSituacao(c, data.para, { data: data.data, motivo: obs, hoje: hojeSP() });
    const { data: ok, error } = await admin.from("contratos").update(patch).eq("id", c.id).eq("status", c.status).select("id");
    if (error) throw new Error(error.message);
    if (!ok?.length) throw new Error("O contrato mudou enquanto você alterava. Abra de novo e tente outra vez.");
    if (data.para !== "enviado") await admin.from("contratos_codigos").delete().eq("contrato_id", c.id);
    const quando = data.para === "assinado" ? ` em ${formatDataBR(dataDaAssinatura(c, data.data, hojeSP()))}` : "";
    await evento(admin, c.id, EVENTO_DA_SITUACAO[data.para], `Alterado à mão para "${SITUACAO_MANUAL_LABEL[data.para]}"${quando}${obs ? ` — ${obs}` : ""}`, userId);
    if (data.para === "assinado" && c.created_by && c.created_by !== userId) {
      await admin.from("notifications").insert({
        user_id: c.created_by, type: "contrato", title: "✍️ Contrato assinado",
        message: `O ${rotuloNaFrase(c)} (${c.cliente_nome}) foi marcado como assinado.`,
        metadata: { contrato_id: c.id },
      });
    }
    return { ok: true, mudou: true };
  });
