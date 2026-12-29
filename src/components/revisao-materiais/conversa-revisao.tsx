import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ClipboardCheck, ClipboardList, FileText, Loader2, MessageSquare, Mic, Paperclip, Plus, Send, Square, Trash2, X, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { APELIDOS_IA, apelidoSala, iasDaVez } from "@/lib/revisao-materiais";
import { atualizarRevisaoFn, atualizarSalaFn, responderConversaFn, responderSalaFn } from "@/lib/revisao-materiais.functions";
import { caminhoArquivo, ehAudio, ehVideo, erroArquivo, NOME_PROVEDOR, PROVEDORES, situacaoResposta, type Provedor, type StatusResposta } from "@/lib/revisao-materiais";
import { copiaParaIa } from "@/components/revisao-materiais/arquivo";

const db = supabase as any;
const BUCKET = "revisao-materiais";
const hora = (v: string) => new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Mensagem = {
  id: string; autor: "pessoa" | Provedor; autor_nome: string | null; texto: string | null; anexo_path: string | null; anexo_nome: string | null;
  anexo_mime: string | null; anexo_transcricao?: string | null; status: StatusResposta; erro: string | null; modelo: string | null; created_at: string; created_by: string | null;
};
export type Pendencia = {
  id: string; texto: string; categoria: string | null; origem: string; status: "pendente" | "conferido";
  autor_nome: string | null; conferido_nome: string | null; conferido_em: string | null; created_at: string;
};

/** Pendências da revisão (a memória que vai para as IAs em toda conversa). */
/** De quem é a lista de pendências: de uma revisão ou da sala (memória da sala). */
export type DonoPendencias = { revisao_id: string } | { sala_id: string };
const colunaDono = (d: DonoPendencias) => ("revisao_id" in d ? ["revisao_id", d.revisao_id] : ["sala_id", d.sala_id]) as [string, string];

/** Onde a conversa acontece: na revisão de uma arte ou numa conversa de sala. */
export type AlvoConversa = { tipo: "revisao"; id: string } | { tipo: "sala"; conversaId: string; salaId: string };

export function usePendencias(dono: DonoPendencias | null) {
  const [col, valor] = dono ? colunaDono(dono) : ["", ""];
  return useQuery({
    queryKey: ["revisao-pendencias", col, valor],
    enabled: !!valor,
    queryFn: async () => {
      const { data, error } = await db.from("revisao_materiais_pendencias").select("*").eq(col, valor).order("created_at");
      if (error) throw error;
      return (data ?? []) as Pendencia[];
    },
  });
}

/** Marca um item como pendente de conferência (de um apontamento de IA, da conversa ou digitado). */
export async function marcarPendente(dono: DonoPendencias, texto: string, origem: string, categoria?: string | null) {
  const t = texto.trim().slice(0, 1500);
  if (!t) return false;
  const { error } = await db.from("revisao_materiais_pendencias").insert({ ...dono, texto: t, origem, categoria: categoria ?? null });
  if (error) { toast.error(`Não consegui marcar (${error.message}).`); return false; }
  toast.success("Marcado como pendente de conferência.");
  return true;
}

function Anexo({ m }: { m: Mensagem }) {
  const q = useQuery({
    queryKey: ["revisao-anexo", m.anexo_path],
    enabled: !!m.anexo_path,
    staleTime: 50 * 60_000,
    queryFn: async () => (await db.storage.from(BUCKET).createSignedUrl(m.anexo_path, 3600)).data?.signedUrl as string | undefined,
  });
  if (!m.anexo_path) return null;
  if (!q.data) return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
  if (m.anexo_mime?.startsWith("video/")) return <video src={q.data} controls className="mt-1 max-h-48 rounded border" />;
  if (m.anexo_mime?.startsWith("audio/")) {
    return (
      <div className="mt-1 space-y-1">
        <audio src={q.data} controls className="h-9 max-w-full" />
        {m.anexo_transcricao
          ? <div className="text-xs text-muted-foreground italic whitespace-pre-wrap">Transcrição: {m.anexo_transcricao}</div>
          : <div className="text-xs text-muted-foreground">A transcrição aparece aqui quando as IAs começarem a responder.</div>}
      </div>
    );
  }
  return m.anexo_mime?.startsWith("image/")
    ? <a href={q.data} target="_blank" rel="noreferrer"><img src={q.data} alt={m.anexo_nome ?? ""} className="mt-1 max-h-40 rounded border object-contain" /></a>
    : <a href={q.data} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-primary text-xs"><FileText className="h-3.5 w-3.5" />{m.anexo_nome}</a>;
}

/** Conversa da equipe com as IAs sobre a peça, com anexo, e a lista de pendências ao lado. */
export function ConversaRevisao({ alvo, disponiveis, participantes, pendencias, aoMudarPendencias, tituloPendencias, vazio, salasMencao }: {
  alvo: AlvoConversa; disponiveis: string[]; participantes: string[]; pendencias: Pendencia[]; aoMudarPendencias: () => void;
  tituloPendencias?: string; vazio?: string;
  /** Outras salas que dá para chamar com @ nesta conversa. */
  salasMencao?: { id: string; nome: string }[];
}) {
  const responderRev = useServerFn(responderConversaFn);
  const responderSala = useServerFn(responderSalaFn);
  const atualizarRev = useServerFn(atualizarRevisaoFn);
  const atualizarSala = useServerFn(atualizarSalaFn);
  const chave = alvo.tipo === "revisao" ? alvo.id : alvo.conversaId;
  const coluna = alvo.tipo === "revisao" ? "revisao_id" : "conversa_id";
  const dono: DonoPendencias = alvo.tipo === "revisao" ? { revisao_id: alvo.id } : { sala_id: alvo.salaId };
  const atualizar = () => (alvo.tipo === "revisao" ? atualizarRev({ data: { revisaoId: alvo.id } }) : atualizarSala({ data: { conversaId: alvo.conversaId } }));
  const responder = (mensagemId: string, provedores: Provedor[]) => (alvo.tipo === "revisao"
    ? responderRev({ data: { revisaoId: alvo.id, mensagemId, provedores } })
    : responderSala({ data: { conversaId: alvo.conversaId, mensagemId, provedores } }));
  // Arquivos: revisoes/<revisão>/… ou salas/<sala>/<conversa>/…
  const caminho = (nome: string, sufixo: string) => (alvo.tipo === "revisao"
    ? caminhoArquivo(alvo.id, nome, sufixo)
    : caminhoArquivo(alvo.conversaId, nome, sufixo).replace(/^revisoes\//, `salas/${alvo.salaId}/`));
  const q = useQuery({
    queryKey: ["revisao-mensagens", coluna, chave],
    queryFn: async () => {
      const { data, error } = await db.from("revisao_materiais_mensagens")
        .select("id, autor, autor_nome, texto, anexo_path, anexo_nome, anexo_mime, anexo_transcricao, status, erro, modelo, created_at, created_by")
        .eq(coluna, chave).order("created_at");
      if (error) throw error;
      return (data ?? []) as Mensagem[];
    },
    refetchInterval: (query) => ((query.state.data as Mensagem[] | undefined)?.some((m) => m.status === "rodando") ? 4000 : false),
  });
  const msgs = q.data ?? [];
  const rodando = (m: Mensagem) => m.autor !== "pessoa" && situacaoResposta({ provedor: m.autor, status: m.status, iniciado_em: m.created_at }) === "rodando";
  const manusRodando = msgs.some((m) => m.autor === "manus" && rodando(m));
  useEffect(() => {
    if (!manusRodando) return;
    const t = setInterval(() => { atualizar().then(() => q.refetch()).catch(() => undefined); }, 20_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, manusRodando]);

  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: "nearest" }); }, [msgs.length]);

  const padrao = useMemo(() => {
    const base = participantes.filter((p) => disponiveis.includes(p));
    return base.length ? base : disponiveis;
  }, [participantes, disponiveis]);
  const [quem, setQuem] = useState<string[] | null>(null);
  const escolhidas = quem ?? padrao;
  const [texto, setTexto] = useState("");
  const [anexo, setAnexo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [novaPend, setNovaPend] = useState("");

  const escolherAnexo = (f: File | null | undefined) => {
    if (!f) return;
    const e = erroArquivo(f, { audio: true });
    if (e) { toast.error(e); return; }
    setAnexo(f);
  };

  // Gravar áudio pelo microfone (vira anexo, como um áudio do WhatsApp).
  const gravador = useRef<MediaRecorder | null>(null);
  const [gravando, setGravando] = useState(false);
  const gravar = async () => {
    if (gravando) { gravador.current?.stop(); return; }
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) { toast.error("Este navegador não grava áudio."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipo = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined);
      const partes: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setGravando(false);
        const mime = (rec.mimeType || tipo || "audio/webm").split(";")[0];
        const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(partes, { type: mime });
        if (!blob.size) { toast.error("A gravação ficou vazia."); return; }
        const agora = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" }).replace(/:/g, "-");
        escolherAnexo(new File([blob], `audio-${agora}.${ext}`, { type: mime }));
      };
      gravador.current = rec;
      rec.start();
      setGravando(true);
    } catch (e: any) {
      toast.error(e?.name === "NotAllowedError" ? "O navegador não liberou o microfone." : `Não consegui gravar (${e?.message ?? e}).`);
    }
  };
  useEffect(() => () => { if (gravador.current?.state === "recording") gravador.current.stop(); }, []);

  const enviar = async () => {
    const t = texto.trim();
    // @manus, @muse…: só as marcadas respondem; @todos: todas as que têm chave.
    const marcadas = iasDaVez(t, msgs.filter((m) => m.autor === "pessoa").map((m) => m.texto));
    const ias = (marcadas ? marcadas.ias : escolhidas).filter((p) => disponiveis.includes(p)) as Provedor[];
    if (marcadas && !ias.length) { toast.error("A IA marcada com @ está sem chave configurada."); return; }
    if ((!t && !anexo) || !ias.length) return;
    setEnviando(true);
    const enviados: string[] = [];
    try {
      const linha: Record<string, unknown> = { [coluna]: chave, texto: t || null };
      if (anexo && ehAudio(anexo)) {
        // Áudio: vai só o original; o servidor transcreve e as IAs leem o texto.
        const original = caminho(anexo.name, `chat-${crypto.randomUUID().slice(0, 8)}`);
        const up = await db.storage.from(BUCKET).upload(original, anexo, { contentType: anexo.type || "audio/mpeg" });
        if (up.error) throw new Error(`Não consegui enviar o áudio (${up.error.message}).`);
        enviados.push(original);
        Object.assign(linha, { anexo_path: original, anexo_nome: anexo.name, anexo_mime: anexo.type || "audio/mpeg", anexo_ia_path: null, anexo_ia_mime: null });
      } else if (anexo) {
        const copia = await copiaParaIa(anexo);
        const msgId = crypto.randomUUID();
        const original = caminho(anexo.name, `chat-${msgId.slice(0, 8)}`);
        const up = await db.storage.from(BUCKET).upload(original, anexo, { contentType: anexo.type || "application/octet-stream" });
        if (up.error) throw new Error(`Não consegui enviar o anexo (${up.error.message}).`);
        enviados.push(original);
        let ia = original;
        if (!copia.mesma) {
          ia = caminho(anexo.name.replace(/\.[^.]+$/, "") + (copia.duracao != null ? "-quadros" : "") + ".jpg", `chat-${msgId.slice(0, 8)}-ia`);
          const up2 = await db.storage.from(BUCKET).upload(ia, copia.blob, { contentType: copia.mime });
          if (up2.error) throw new Error(`Não consegui preparar o anexo (${up2.error.message}).`);
          enviados.push(ia);
        }
        Object.assign(linha, { anexo_path: original, anexo_nome: anexo.name, anexo_mime: anexo.type || (ehVideo(anexo) ? "video/mp4" : "application/octet-stream"), anexo_ia_path: ia, anexo_ia_mime: copia.mime, anexo_video_duracao: copia.duracao ?? null });
      }
      const { data, error } = await db.from("revisao_materiais_mensagens").insert(linha).select("id").single();
      if (error) throw new Error(error.message);
      setTexto(""); setAnexo(null);
      await q.refetch();
      const r: any = await responder(data.id, ias);
      if (r.semChave?.length) toast.warning(`Sem chave: ${r.semChave.map((p: Provedor) => NOME_PROVEDOR[p]).join(", ")}.`);
      await q.refetch();
    } catch (e: any) {
      if (enviados.length) await db.storage.from(BUCKET).remove(enviados).catch(() => undefined);
      toast.error(e?.message ?? "Falha ao enviar.");
    } finally { setEnviando(false); }
  };

  const alternar = async (p: Pendencia) => {
    const { error } = await db.from("revisao_materiais_pendencias").update({ status: p.status === "pendente" ? "conferido" : "pendente" }).eq("id", p.id);
    if (error) toast.error(error.message); else aoMudarPendencias();
  };
  const apagarPend = async (p: Pendencia) => {
    const { data, error } = await db.from("revisao_materiais_pendencias").delete().eq("id", p.id).select("id");
    if (error || !data?.length) toast.error(error?.message ?? "Só quem marcou ou um gestor pode apagar."); else aoMudarPendencias();
  };
  const addPend = async (t: string, origem = "pessoa") => { if (await marcarPendente(dono, t, origem)) { setNovaPend(""); aoMudarPendencias(); } };

  const abertas = pendencias.filter((p) => p.status === "pendente");
  const conferidas = pendencias.filter((p) => p.status === "conferido");

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,360px)]">
      <div className="rounded-md border flex flex-col min-h-[320px]">
        <div className="px-3 py-2 border-b font-medium flex items-center gap-1"><MessageSquare className="h-4 w-4" />Conversa com as IAs</div>
        <div className="flex-1 overflow-y-auto max-h-[460px] p-3 space-y-3 text-sm">
          {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
            : !msgs.length && vazio ? <p className="text-muted-foreground">{vazio}</p>
            : !msgs.length ? <p className="text-muted-foreground">Pergunte o que quiser sobre a peça (ex.: "o telefone está certo?", "qual título fica melhor?") ou mande a versão corrigida em anexo para as IAs conferirem o que ficou pendente. Todas veem a arte, a análise de cada uma e o que as outras responderam.</p>
            : msgs.map((m) => {
              const pessoa = m.autor === "pessoa";
              const sit = pessoa ? "concluido" : situacaoResposta({ provedor: m.autor as Provedor, status: m.status, iniciado_em: m.created_at });
              return (
                <div key={m.id} className={`flex ${pessoa ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-lg px-3 py-2 ${pessoa ? "bg-primary/10" : "bg-muted"}`}>
                    <div className="text-[11px] text-muted-foreground mb-0.5 flex items-center gap-2">
                      <b className="text-foreground">{pessoa ? m.autor_nome || "Equipe" : NOME_PROVEDOR[m.autor as Provedor]}</b>{hora(m.created_at)}
                    </div>
                    {sit === "rodando" ? <span className="text-muted-foreground flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" />{m.autor === "manus" ? "O Manus está respondendo (alguns minutos)…" : "Escrevendo…"}</span>
                      : sit === "atrasada" ? <span className="text-amber-700 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" />Não respondeu a tempo.</span>
                      : m.status === "erro" ? <span className="text-destructive flex items-start gap-1"><XCircle className="h-3.5 w-3.5 mt-0.5" />{m.erro ?? "Falhou."}</span>
                      : <div className="whitespace-pre-wrap break-words">{m.texto}</div>}
                    <Anexo m={m} />
                    {!pessoa && m.status === "concluido" && m.texto && (
                      <button type="button" className="mt-1 text-[11px] text-primary inline-flex items-center gap-0.5" onClick={() => setNovaPend(m.texto!.slice(0, 600))} title="Leva o texto para a caixa de pendências, para você resumir e marcar">
                        <ClipboardList className="h-3 w-3" />Marcar como pendente
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          <div ref={fim} />
        </div>
        <div className="border-t p-2 space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-muted-foreground">Responder:</span>
            {PROVEDORES.map((p) => {
              const ok = disponiveis.includes(p);
              return (
                <label key={p} className={`flex items-center gap-1 ${ok ? "" : "opacity-50"}`}>
                  <Checkbox disabled={!ok} checked={ok && escolhidas.includes(p)} onCheckedChange={(c) => setQuem(c ? [...new Set([...escolhidas, p])] : escolhidas.filter((x) => x !== p))} />
                  {NOME_PROVEDOR[p]}
                </label>
              );
            })}
          </div>
          {gravando && <div className="flex items-center gap-1 text-xs text-destructive"><span className="h-2 w-2 animate-pulse rounded-full bg-destructive" />Gravando… clique no quadrado para parar e anexar.</div>}
          {anexo && (
            <div className="flex items-center gap-1 text-xs"><Paperclip className="h-3.5 w-3.5" />{anexo.name}
              <button type="button" onClick={() => setAnexo(null)} title="Tirar o anexo"><X className="h-3.5 w-3.5" /></button>
            </div>
          )}
          {(() => {
            // Quem está respondendo: a última IA marcada com @ continua; as outras só ouvem até outro @ ou @todos.
            const vez = iasDaVez("", msgs.filter((m) => m.autor === "pessoa").map((m) => m.texto));
            if (!vez) return null;
            return (
              <div className="text-xs text-muted-foreground">
                Respondendo agora: <span className="font-medium text-foreground">{vez.ias.map((p) => NOME_PROVEDOR[p]).join(", ")}</span>
                {" "}— as outras IAs só acompanham. Use @todos para todas ou @ outra IA para trocar.
              </div>
            );
          })()}
          {(() => {
            // "@": mostra quem pode ser chamado — @todos, cada IA (só ela responde) e as salas (especialista).
            const m = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(texto);
            if (!m) return null;
            const parte = apelidoSala(m[1]).replace(/-/g, "");
            const casa = (a: string) => !parte || a.replace(/-/g, "").includes(parte);
            const ias = ["todos", ...disponiveis.map((p) => APELIDOS_IA[p as Provedor]?.[0]).filter(Boolean) as string[]].filter(casa);
            const salas = (salasMencao ?? []).filter((s) => casa(apelidoSala(s.nome))).slice(0, 8);
            if (!ias.length && !salas.length) return null;
            const completar = (a: string) => setTexto(texto.slice(0, texto.length - m[1].length) + a + " ");
            return (
              <div className="flex flex-wrap items-center gap-1 text-xs">
                {ias.length > 0 && <span className="text-muted-foreground">Quem responde:</span>}
                {ias.map((a) => (
                  <button key={a} type="button" className="rounded-full border border-primary/40 px-2 py-0.5 hover:bg-muted" onClick={() => completar(a)}
                    title={a === "todos" ? "Todas as IAs respondem, uma de cada vez" : "Só esta IA responde"}>@{a}</button>
                ))}
                {salas.length > 0 && <span className="ml-2 text-muted-foreground">Chamar especialista:</span>}
                {salas.map((s) => (
                  <button key={s.id} type="button" className="rounded-full border px-2 py-0.5 hover:bg-muted" onClick={() => completar(apelidoSala(s.nome))}>@{apelidoSala(s.nome)}</button>
                ))}
              </div>
            );
          })()}
          <div className="flex items-end gap-2">
            <label className="shrink-0 cursor-pointer rounded-md border p-2 hover:bg-muted" title="Anexar imagem, PDF, áudio ou vídeo (ex.: a versão corrigida)">
              <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,audio/*,.mp3,.m4a,.ogg,.opus,.wav,.aac,video/mp4,video/webm,video/quicktime" onChange={(e) => { escolherAnexo(e.target.files?.[0]); e.target.value = ""; }} />
              <Paperclip className="h-4 w-4" />
            </label>
            <Button type="button" variant={gravando ? "destructive" : "outline"} size="icon" className="shrink-0" onClick={gravar}
              title={gravando ? "Parar e anexar a gravação" : "Gravar áudio"}>
              {gravando ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
            <Textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={8000} placeholder={(salasMencao ?? []).length ? "Escreva para as IAs… @manus: só ele responde · @todos: todas · @sala: especialista (Enter envia)" : "Escreva para as IAs… @manus: só ele responde · @todos: todas (Enter envia)"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
              onPaste={(e) => { const f = e.clipboardData.files?.[0]; if (f) { e.preventDefault(); escolherAnexo(f); } }} />
            <Button onClick={enviar} disabled={enviando || (!texto.trim() && !anexo) || !escolhidas.some((p) => disponiveis.includes(p))}>
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-md border flex flex-col">
        <div className="px-3 py-2 border-b font-medium flex items-center justify-between gap-1">
          <span className="flex items-center gap-1"><ClipboardList className="h-4 w-4" />{tituloPendencias ?? "Pendentes de conferência"}</span>
          <Badge variant={abertas.length ? "destructive" : "outline"}>{abertas.length}</Badge>
        </div>
        <div className="p-3 space-y-2 text-sm flex-1 overflow-y-auto max-h-[460px]">
          <p className="text-xs text-muted-foreground">Fica guardado nesta revisão e vai para as IAs em toda mensagem: elas lembram o que falta e dizem o que foi resolvido na versão nova. Quem confere marca aqui.</p>
          <div className="flex gap-1">
            <Input value={novaPend} onChange={(e) => setNovaPend(e.target.value)} placeholder="Novo item a conferir…" maxLength={1500}
              onKeyDown={(e) => { if (e.key === "Enter") addPend(novaPend); }} />
            <Button size="icon" variant="outline" onClick={() => addPend(novaPend)} disabled={!novaPend.trim()} title="Marcar como pendente"><Plus className="h-4 w-4" /></Button>
          </div>
          {!pendencias.length && <p className="text-xs text-muted-foreground">Nada marcado. Use "Marcar como pendente" nos apontamentos das IAs ou escreva acima.</p>}
          {[...abertas, ...conferidas].map((p) => (
            <div key={p.id} className={`rounded border p-2 flex items-start gap-2 ${p.status === "conferido" ? "opacity-70" : ""}`}>
              <Checkbox checked={p.status === "conferido"} onCheckedChange={() => alternar(p)} className="mt-0.5" title={p.status === "conferido" ? "Voltar para pendente" : "Marcar como conferido"} />
              <div className="flex-1 min-w-0">
                <div className={`whitespace-pre-wrap break-words ${p.status === "conferido" ? "line-through" : ""}`}>{p.categoria ? <span className="text-[11px] text-muted-foreground mr-1">[{p.categoria}]</span> : null}{p.texto}</div>
                <div className="text-[11px] text-muted-foreground">
                  {p.status === "conferido"
                    ? <span className="inline-flex items-center gap-0.5 text-emerald-700"><ClipboardCheck className="h-3 w-3" />Conferido por {p.conferido_nome || "—"} em {p.conferido_em ? hora(p.conferido_em) : ""}</span>
                    : <>Marcado por {p.autor_nome || "—"} em {hora(p.created_at)}{p.origem !== "pessoa" && p.origem !== "conversa" ? ` · apontado por ${NOME_PROVEDOR[p.origem as Provedor] ?? p.origem}` : ""}</>}
                </div>
              </div>
              <button type="button" onClick={() => apagarPend(p)} title="Apagar item" className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
