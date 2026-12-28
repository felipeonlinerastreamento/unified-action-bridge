import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ClipboardList, ExternalLink, FileText, Loader2, RefreshCw, Trash2, Users, XCircle } from "lucide-react";
import { ConversaRevisao, marcarPendente, usePendencias } from "@/components/revisao-materiais/conversa-revisao";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { atualizarRevisaoFn, iniciarRevisaoFn } from "@/lib/revisao-materiais.functions";
import {
  juntarApontamentos, lerResultado, NOME_PROVEDOR, notaMedia, ROTULO_CATEGORIA, situacaoResposta, VERIFICACOES,
  type Gravidade, type Problema, type Provedor, type ResultadoRevisao, type StatusResposta,
} from "@/lib/revisao-materiais";

const db = supabase as any;
const BUCKET = "revisao-materiais";

export type RespostaLinha = {
  id: string; provedor: Provedor; modelo: string | null; status: StatusResposta; resultado: unknown; texto: string | null; erro: string | null;
  custo_usd: number | null; creditos: number | null; externo_url: string | null; iniciado_em: string; concluido_em: string | null;
};
export type RevisaoLinha = {
  id: string; titulo: string; contexto: string | null; verificacoes: string[]; provedores: string[]; arquivo_path: string; arquivo_nome: string;
  arquivo_mime: string; ia_path: string; created_by: string | null; autor_nome: string | null; created_at: string;
  revisao_materiais_respostas: RespostaLinha[];
  revisao_materiais_pendencias?: { status: string }[];
  sala_id?: string | null;
  revisao_salas?: { nome: string } | null;
};

export const SELECT_REVISAO = "*, revisao_materiais_respostas(id, provedor, modelo, status, resultado, texto, erro, custo_usd, creditos, externo_url, iniciado_em, concluido_em), revisao_materiais_pendencias(status), revisao_salas(nome)";

const COR_GRAV: Record<Gravidade, string> = {
  alta: "bg-red-50 text-red-800 border-red-200",
  media: "bg-amber-50 text-amber-800 border-amber-200",
  baixa: "bg-slate-50 text-slate-700 border-slate-200",
};
const ROT_GRAV: Record<Gravidade, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
const dataHora = (v?: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

/** Respostas lidas no formato comum (o JSON salvo passa de novo pela leitura tolerante). */
export function respostasLidas(r: RevisaoLinha | undefined) {
  return (r?.revisao_materiais_respostas ?? []).map((x) => ({ ...x, lido: x.resultado ? lerResultado(x.resultado) : null }));
}

export function algumaRodando(r: RevisaoLinha | undefined): boolean {
  return (r?.revisao_materiais_respostas ?? []).some((x) => situacaoResposta(x) === "rodando");
}

/** Janela com o resultado: arte, o que as IAs concordam e a resposta de cada uma lado a lado. */
export function ResultadoRevisaoDialog({ id, aoFechar, disponiveis }: { id: string | null; aoFechar: () => void; disponiveis: string[] }) {
  const qc = useQueryClient();
  const atualizar = useServerFn(atualizarRevisaoFn);
  const iniciar = useServerFn(iniciarRevisaoFn);
  const q = useQuery({
    queryKey: ["revisao-materiais", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await db.from("revisao_materiais").select(SELECT_REVISAO).eq("id", id).maybeSingle();
      if (error) throw error;
      return data as RevisaoLinha | null;
    },
    refetchInterval: (query) => (algumaRodando(query.state.data as RevisaoLinha | undefined) ? 5000 : false),
  });
  const rev = q.data ?? undefined;
  const respostas = useMemo(() => respostasLidas(rev), [rev]);
  const manusRodando = respostas.some((r) => r.provedor === "manus" && situacaoResposta(r) === "rodando");

  // O Manus responde em minutos: enquanto a janela está aberta, confere a tarefa a cada 20 s.
  useEffect(() => {
    if (!id || !manusRodando) return;
    const conferir = () => atualizar({ data: { revisaoId: id } }).then(() => q.refetch()).catch(() => undefined);
    conferir();
    const t = setInterval(conferir, 20_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, manusRodando]);

  const link = useQuery({
    queryKey: ["revisao-materiais-arquivo", rev?.arquivo_path],
    enabled: !!rev?.arquivo_path,
    staleTime: 50 * 60_000,
    queryFn: async () => (await db.storage.from(BUCKET).createSignedUrl(rev!.arquivo_path, 3600)).data?.signedUrl as string | undefined,
  });

  const apontamentos = useMemo(() => juntarApontamentos(respostas.filter((r) => r.status === "concluido").map((r) => ({ provedor: r.provedor, resultado: r.lido }))), [respostas]);
  const juntos = apontamentos.filter((a) => a.provedores.length > 1);
  const media = notaMedia(respostas.map((r) => r.lido));
  const pend = usePendencias(id ? { revisao_id: id } : null);
  const jaPendente = (t: string) => (pend.data ?? []).some((p) => p.texto.trim() === t.trim());
  const pendente = async (texto: string, origem: string, categoria: string) => {
    if (!id || jaPendente(texto)) return;
    if (await marcarPendente({ revisao_id: id }, texto, origem, categoria)) pend.refetch();
  };
  const [refazendo, setRefazendo] = useState<string | null>(null);
  const [apagando, setApagando] = useState(false);

  const refazer = async (p: Provedor) => {
    if (!id) return;
    setRefazendo(p);
    try {
      const r: any = await iniciar({ data: { revisaoId: id, provedores: [p] } });
      if (!r.iniciadas.length) toast.error(`${NOME_PROVEDOR[p]} está sem chave em Configurações › Integrações.`);
      await q.refetch();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao enviar."); }
    finally { setRefazendo(null); }
  };

  const apagar = async () => {
    if (!rev || !confirm(`Apagar a revisão "${rev.titulo}" e o arquivo dela?`)) return;
    setApagando(true);
    try {
      const { data, error } = await db.from("revisao_materiais").delete().eq("id", rev.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem enviou ou um gestor pode apagar esta revisão.");
      // A arte, a cópia para as IAs e os anexos da conversa ficam todos em revisoes/<id>/.
      const { data: arquivos } = await db.storage.from(BUCKET).list(`revisoes/${rev.id}`, { limit: 1000 });
      const caminhos = [...new Set([rev.arquivo_path, rev.ia_path, ...((arquivos ?? []) as { name: string }[]).map((f) => `revisoes/${rev.id}/${f.name}`)])];
      await db.storage.from(BUCKET).remove(caminhos);
      toast.success("Revisão apagada.");
      qc.invalidateQueries({ queryKey: ["revisao-materiais-lista"] });
      aoFechar();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao apagar."); }
    finally { setApagando(false); }
  };

  const ehImagem = rev?.arquivo_mime?.startsWith("image/");
  const ordem = (["claude", "chatgpt", "muse", "manus"] as Provedor[]).filter((p) => respostas.some((r) => r.provedor === p));

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent className="max-w-[95vw] w-[1400px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {rev?.titulo ?? "Revisão"}
            {media != null && <Badge variant="outline">Nota média {media.toLocaleString("pt-BR")}</Badge>}
          </DialogTitle>
          <DialogDescription>
            {rev ? <>{rev.revisao_salas?.nome ? <>Sala {rev.revisao_salas.nome} · </> : null}Enviada por {rev.autor_nome || "—"} em {dataHora(rev.created_at)} · Conferido: {VERIFICACOES.filter((v) => rev.verificacoes?.includes(v.id)).map((v) => v.rotulo).join(", ") || "tudo"}{rev.contexto ? ` · ${rev.contexto}` : ""}</> : "Carregando…"}
          </DialogDescription>
        </DialogHeader>

        {q.isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : !rev ? <p className="text-sm text-muted-foreground">Revisão não encontrada.</p> : (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_1fr]">
              <div className="rounded-md border bg-muted/30 p-2 flex items-center justify-center min-h-[160px]">
                {link.data && rev.arquivo_mime?.startsWith("video/") ? <video src={link.data} controls className="max-h-[420px] w-auto" />
                  : link.data ? (ehImagem
                  ? <a href={link.data} target="_blank" rel="noreferrer"><img src={link.data} alt={rev.arquivo_nome} className="max-h-[420px] w-auto object-contain" /></a>
                  : <a href={link.data} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 text-sm text-primary"><FileText className="h-10 w-10" />{rev.arquivo_nome}</a>)
                  : <Loader2 className="h-4 w-4 animate-spin" />}
              </div>
              <div className="space-y-2">
                <div className="font-medium flex items-center gap-1"><Users className="h-4 w-4" />Onde as IAs concordam</div>
                {algumaRodando(rev) && <p className="text-xs text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Ainda chegando respostas; esta lista atualiza sozinha.</p>}
                {juntos.length ? (
                  <ul className="space-y-2">
                    {juntos.map((a, i) => (
                      <li key={i} className="rounded-md border p-2 text-sm">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <Badge variant="outline" className={COR_GRAV[a.gravidade]}>{ROT_GRAV[a.gravidade]}</Badge>
                          <Badge variant="secondary">{ROTULO_CATEGORIA[a.categoria]}</Badge>
                          <span className="text-xs text-muted-foreground">{a.provedores.map((p) => NOME_PROVEDOR[p]).join(" + ")}</span>
                        </div>
                        <div>{a.itens[0].onde ? <b>{a.itens[0].onde}: </b> : null}{a.itens[0].problema}</div>
                        {a.itens.find((x) => x.sugestao) && <div className="text-xs text-muted-foreground mt-0.5">Sugestão: {a.itens.find((x) => x.sugestao)!.sugestao}</div>}
                        <BotaoPendente feito={jaPendente(textoItem(a.itens[0]))} onClick={() => pendente(textoItem(a.itens[0]), a.itens[0].provedor, ROTULO_CATEGORIA[a.categoria])} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">{respostas.filter((r) => r.status === "concluido").length < 2 ? "Aparece quando pelo menos duas IAs responderem." : "Nenhum problema foi apontado por mais de uma IA."}</p>}
              </div>
            </div>

            <div className={`grid gap-3 md:grid-cols-2 ${ordem.length > 2 ? "xl:grid-cols-4" : ""}`}>
              {ordem.map((p) => {
                const r = respostas.find((x) => x.provedor === p)!;
                const sit = situacaoResposta(r);
                return (
                  <div key={p} className="rounded-md border p-3 space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold">{NOME_PROVEDOR[p]}</div>
                      <Button size="sm" variant="ghost" className="h-7 px-2" title="Pedir de novo a esta IA" disabled={sit === "rodando" || !!refazendo || !disponiveis.includes(p)} onClick={() => refazer(p)}>
                        {refazendo === p ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                    {sit === "rodando" ? (
                      <p className="text-muted-foreground flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" />{p === "manus" ? "O Manus está trabalhando (leva alguns minutos)…" : "Analisando…"}</p>
                    ) : sit === "atrasada" ? (
                      <p className="text-amber-700 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" />Demorou demais. Peça de novo no botão acima.</p>
                    ) : r.status === "erro" ? (
                      <p className="text-destructive flex items-start gap-1"><XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />{r.erro ?? "Falhou."}</p>
                    ) : r.lido ? <Parecer r={r.lido} jaPendente={jaPendente} aoPendente={(pr) => pendente(textoItem(pr), p, ROTULO_CATEGORIA[pr.categoria])} /> : <p className="text-muted-foreground">Sem resposta legível.</p>}
                    <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-2">
                      {r.modelo && <span>{r.modelo}</span>}
                      {r.custo_usd != null && <span>US$ {Number(r.custo_usd).toFixed(4)}</span>}
                      {r.creditos != null && <span>{r.creditos} créditos</span>}
                      {r.externo_url && <a href={r.externo_url} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-0.5">abrir no Manus<ExternalLink className="h-3 w-3" /></a>}
                    </div>
                  </div>
                );
              })}
            </div>

            <ConversaRevisao alvo={{ tipo: "revisao", id: rev.id }} disponiveis={disponiveis} participantes={rev.provedores ?? []} pendencias={pend.data ?? []} aoMudarPendencias={() => pend.refetch()} />

            <div className="flex justify-end">
              <Button size="sm" variant="ghost" className="text-destructive" onClick={apagar} disabled={apagando}>
                {apagando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1" />}Apagar revisão
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Texto do item pendente: onde + problema + sugestão. */
const textoItem = (p: { onde: string; problema: string; sugestao: string }) =>
  `${p.onde ? `${p.onde}: ` : ""}${p.problema}${p.sugestao ? ` (sugestão: ${p.sugestao})` : ""}`;

function BotaoPendente({ feito, onClick }: { feito: boolean; onClick: () => void }) {
  return feito
    ? <span className="mt-1 text-[11px] text-muted-foreground inline-flex items-center gap-0.5"><ClipboardList className="h-3 w-3" />Na lista de pendências</span>
    : <button type="button" onClick={onClick} className="mt-1 text-[11px] text-primary inline-flex items-center gap-0.5"><ClipboardList className="h-3 w-3" />Marcar como pendente</button>;
}

function Parecer({ r, jaPendente, aoPendente }: { r: ResultadoRevisao; jaPendente: (t: string) => boolean; aoPendente: (p: Problema) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {r.nota != null && <Badge variant="outline">Nota {r.nota.toLocaleString("pt-BR")}</Badge>}
        {r.aprovado === true && <Badge className="gap-1 bg-emerald-600"><CheckCircle2 className="h-3 w-3" />Pode publicar</Badge>}
        {r.aprovado === false && <Badge variant="destructive">Precisa ajustar</Badge>}
      </div>
      {r.resumo && <p>{r.resumo}</p>}
      {r.problemas.length ? (
        <ul className="space-y-1.5">
          {r.problemas.map((p, i) => (
            <li key={i} className="rounded border p-1.5">
              <div className="flex flex-wrap items-center gap-1 mb-0.5">
                <Badge variant="outline" className={`text-[10px] ${COR_GRAV[p.gravidade]}`}>{ROT_GRAV[p.gravidade]}</Badge>
                <span className="text-[11px] text-muted-foreground">{ROTULO_CATEGORIA[p.categoria]}{p.onde ? ` · ${p.onde}` : ""}</span>
              </div>
              <div>{p.problema}</div>
              {p.sugestao && <div className="text-xs text-muted-foreground">→ {p.sugestao}</div>}
              <BotaoPendente feito={jaPendente(textoItem(p))} onClick={() => aoPendente(p)} />
            </li>
          ))}
        </ul>
      ) : <p className="text-emerald-700">Nenhum problema apontado.</p>}
      {r.pontos_fortes.length > 0 && (
        <div className="text-xs text-muted-foreground"><b>Pontos fortes:</b> {r.pontos_fortes.join(" · ")}</div>
      )}
    </div>
  );
}
