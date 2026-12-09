/**
 * Gera o PDF do relatório de aceite/recusa do termo técnico e anexa ao chamado (ticket_attachments).
 * Chamado logo depois da resposta do cliente e pelo botão "Relatório" no chamado (regera para termos antigos).
 */
import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { textoSeguroPdf } from "@/lib/contratos";
import { serviceTypeLabel, termNumberLabel } from "@/lib/technical-terms";
import {
  NOTA_ID_DISPOSITIVO, decisaoTexto, nomeArquivoRelatorio, secoesRelatorio,
  type DadosRelatorio, type EvidenciaDispositivo, type EvidenciaLocalizacao,
} from "@/lib/termo-evidencia";

const BUCKET = "ticket-attachments";

async function montarPdf(d: DadosRelatorio, textoTermo: string, tituloTermo: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Relatório de ${d.status === "recusado" ? "recusa" : "aceite"} — termo ${d.termoNumero}`);
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [L, A] = [595.28, 841.89];
  const M = 48;
  const largura = L - 2 * M;
  let pagina = pdf.addPage([L, A]);
  let y = A - M;
  let nPag = 1;
  const cinza = rgb(0.4, 0.4, 0.4);
  const escuro = rgb(0.07, 0.09, 0.15);
  const rodape = () => pagina.drawText(textoSeguroPdf(`${d.empresa} — relatório do termo ${d.termoNumero} — página ${nPag}`), { x: M, y: 24, size: 8, font: fonte, color: cinza });
  const nova = () => { rodape(); pagina = pdf.addPage([L, A]); nPag++; y = A - M; };
  const quebrar = (t: string, f: typeof fonte, tam: number, larg: number): string[] => {
    const out: string[] = [];
    for (const par of textoSeguroPdf(t).split("\n")) {
      let atual = "";
      for (const p of par.split(/\s+/).filter(Boolean)) {
        const teste = atual ? `${atual} ${p}` : p;
        if (f.widthOfTextAtSize(teste, tam) <= larg) { atual = teste; continue; }
        if (atual) out.push(atual);
        atual = p;
        while (f.widthOfTextAtSize(atual, tam) > larg) {
          let c = atual.length - 1;
          while (c > 1 && f.widthOfTextAtSize(atual.slice(0, c), tam) > larg) c--;
          out.push(atual.slice(0, c)); atual = atual.slice(c);
        }
      }
      out.push(atual);
    }
    return out;
  };
  const texto = (t: string, f = fonte, tam = 9.5, x = M, larg = largura, cor = escuro) => {
    for (const l of quebrar(t, f, tam, larg)) {
      if (y - tam * 1.4 < M) nova();
      pagina.drawText(l, { x, y: y - tam, size: tam, font: f, color: cor });
      y -= tam * 1.4;
    }
  };

  texto(`RELATÓRIO DE ${d.status === "recusado" ? "RECUSA" : "ACEITE"} DE TERMO DE SERVIÇO TÉCNICO`, negrito, 13);
  y -= 2;
  texto(`${d.empresa} · Termo ${d.termoNumero}${d.protocolo ? ` · Protocolo #${d.protocolo}` : ""} · Resultado: ${decisaoTexto(d.status)}`, fonte, 9.5, M, largura, cinza);
  y -= 6;

  const colRotulo = 165;
  for (const s of secoesRelatorio(d)) {
    if (y - 40 < M) nova();
    y -= 6;
    pagina.drawRectangle({ x: M, y: y - 15, width: largura, height: 16, color: rgb(0.93, 0.95, 0.98) });
    pagina.drawText(textoSeguroPdf(s.titulo), { x: M + 6, y: y - 11.5, size: 10, font: negrito, color: escuro });
    y -= 20;
    for (const [rot, val] of s.linhas) {
      const linhas = quebrar(val, fonte, 9, largura - colRotulo);
      if (y - linhas.length * 12.6 < M) nova();
      pagina.drawText(textoSeguroPdf(rot), { x: M + 6, y: y - 9, size: 9, font: negrito, color: cinza });
      for (const l of linhas) {
        pagina.drawText(l, { x: M + colRotulo, y: y - 9, size: 9, font: fonte, color: escuro });
        y -= 12.6;
      }
      y -= 1.5;
    }
  }
  y -= 6;
  texto(NOTA_ID_DISPOSITIVO, fonte, 8, M, largura, cinza);
  texto("Os horários são os do servidor no momento de cada passo. O IP é o informado pela rede no momento da resposta.", fonte, 8, M, largura, cinza);

  nova();
  texto(`TEXTO DO TERMO APRESENTADO AO CLIENTE${tituloTermo ? ` — ${tituloTermo}` : ""}`, negrito, 11);
  y -= 4;
  texto(textoTermo || "(sem texto)", fonte, 9);
  rodape();
  return pdf.save();
}

/** Gera o relatório do termo e anexa ao chamado. Devolve o caminho do arquivo. */
export async function gerarRelatorioTermo(admin: any, termId: string): Promise<{ path: string; fileName: string } | null> {
  const { data: t } = await admin.from("technical_service_terms").select("*").eq("id", termId).maybeSingle();
  if (!t || !t.ticket_id || !t.responded_at) return null;

  const [{ data: ticket }, { data: criador }, { data: marca }, { data: sol }] = await Promise.all([
    admin.from("service_tickets").select("protocol_number, contact_name, contact_phone").eq("id", t.ticket_id).maybeSingle(),
    t.created_by ? admin.from("profiles").select("full_name").eq("user_id", t.created_by).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("crm_proposal_settings").select("company_name").limit(1).maybeSingle(),
    admin.from("solicitacoes_servico").select("chat_id").eq("term_id", termId).maybeSingle(),
  ]);
  const { data: chat } = sol?.chat_id
    ? await admin.from("zapi_chats").select("contact_name, phone").eq("id", sol.chat_id).maybeSingle()
    : { data: null };

  const protocolo = (ticket?.protocol_number as number | null) ?? null;
  const termoNumero = termNumberLabel(t.seq, protocolo);
  const textoTermo = String(t.term_text ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").trim();
  const dados: DadosRelatorio = {
    empresa: marca?.company_name || "Online Rastreamento",
    protocolo,
    termoNumero,
    servico: serviceTypeLabel(t.service_type, null, t.service_label),
    placa: t.plate,
    cliente: t.client_name,
    titulo: t.term_title,
    status: t.status,
    criadoPor: criador?.full_name ?? null,
    criadoEm: t.created_at,
    enviadoEm: t.sent_at,
    canais: t.sent_channels,
    responsavelNome: t.responsible_name,
    responsavelTelefone: t.responsible_phone,
    responsavelEmail: t.responsible_email,
    conversaContato: chat?.contact_name ?? ticket?.contact_name ?? null,
    conversaTelefone: chat?.phone ?? ticket?.contact_phone ?? null,
    primeiraVisualizacao: t.first_viewed_at,
    ultimaVisualizacao: t.last_viewed_at,
    visualizacoes: t.view_count,
    cpfVerificadoEm: t.cpf_verified_at,
    cpfVerificado: t.viewer_cpf,
    respondidoEm: t.responded_at,
    respondenteNome: t.responder_name,
    respondenteCpf: t.responder_cpf,
    observacao: t.responder_note,
    ip: t.responder_ip,
    userAgent: t.responder_user_agent,
    dispositivo: (t.responder_device as EvidenciaDispositivo | null) ?? null,
    localizacao: (t.responder_geo as EvidenciaLocalizacao | null) ?? null,
    hashTermo: createHash("sha256").update(String(t.term_text ?? ""), "utf8").digest("hex"),
    geradoEm: new Date().toISOString(),
  };

  const bytes = await montarPdf(dados, textoTermo, t.term_title ?? "");
  const fileName = nomeArquivoRelatorio(protocolo, termoNumero, t.status);
  const path = `${t.ticket_id}/${Date.now()}_${fileName}`;
  const { error: upErr } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upErr) throw new Error(`Falha ao salvar o relatório: ${upErr.message}`);
  const { error: insErr } = await admin.from("ticket_attachments").insert({
    ticket_id: t.ticket_id, uploaded_by: null, file_name: fileName, file_path: path, file_size: bytes.length, mime_type: "application/pdf",
  });
  if (insErr) throw new Error(`Falha ao anexar o relatório: ${insErr.message}`);
  await admin.from("technical_service_terms").update({ evidence_report_path: path, evidence_report_at: dados.geradoEm }).eq("id", termId);
  return { path, fileName };
}
