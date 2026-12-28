import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, FolderKanban, Loader2, MessageSquarePlus, MessagesSquare, Pencil, Plus, ScanEye, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConversaRevisao, usePendencias } from "@/components/revisao-materiais/conversa-revisao";
import { respostasLidas, SELECT_REVISAO, type RevisaoLinha } from "@/components/revisao-materiais/resultado-revisao";
import { notaMedia } from "@/lib/revisao-materiais";

const db = supabase as any;
const dataCurta = (v: string) => new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export type Sala = { id: string; nome: string; descricao: string; arquivada: boolean; geral?: boolean; created_by: string | null; autor_nome: string | null; created_at: string; updated_at: string };
type Conversa = { id: string; sala_id: string; titulo: string; autor_nome: string | null; created_by: string | null; created_at: string; updated_at: string };

/** Anexos de uma conversa de sala ficam em salas/<sala>/<conversa>/. */
async function apagarPasta(pasta: string) {
  try {
    const { data } = await db.storage.from("revisao-materiais").list(pasta, { limit: 1000 });
    const caminhos = ((data ?? []) as { name: string }[]).map((f) => `${pasta}/${f.name}`);
    if (caminhos.length) await db.storage.from("revisao-materiais").remove(caminhos);
  } catch { /* o arquivo sem dono não atrapalha */ }
}

/** Salas ativas (para escolher a sala de uma revisão nova). */
export function useSalas() {
  return useQuery({
    queryKey: ["revisao-salas"],
    queryFn: async () => {
      const { data, error } = await db.from("revisao_salas").select("*").order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Sala[];
    },
  });
}

/**
 * Aba Salas: cada sala é um projeto com descrição (todas as IAs seguem), memória de pendências própria,
 * várias conversas paralelas e as revisões de arte feitas nela.
 */
export function SalasRevisao({ disponiveis, gestor, aoAbrirRevisao, aoNovaRevisao }: {
  disponiveis: string[]; gestor: boolean; aoAbrirRevisao: (id: string) => void; aoNovaRevisao: (salaId: string) => void;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const salas = useSalas();
  const [verArquivadas, setVerArquivadas] = useState(false);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [nova, setNova] = useState(false);
  const lista = (salas.data ?? []).filter((s) => !s.geral && (verArquivadas || !s.arquivada));
  const sala = (salas.data ?? []).find((s) => s.id === selecionada) ?? null;
  useEffect(() => { if (!selecionada && lista.length) setSelecionada(lista[0].id); }, [lista, selecionada]);

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <div className="space-y-2">
        <Button className="w-full" onClick={() => setNova(true)}><Plus className="h-4 w-4 mr-1" />Nova sala</Button>
        <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={verArquivadas} onCheckedChange={setVerArquivadas} />Mostrar arquivadas</label>
        {salas.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
          : !lista.length ? <p className="text-sm text-muted-foreground">Nenhuma sala ainda. Crie uma por projeto (ex.: "Campanha de Natal", "Feira Fenatran") e descreva o contexto: todas as IAs seguem a descrição.</p>
          : lista.map((s) => (
            <button key={s.id} type="button" onClick={() => setSelecionada(s.id)}
              className={`w-full text-left rounded-md border px-3 py-2 text-sm hover:bg-muted ${s.id === selecionada ? "border-primary bg-primary/5" : ""}`}>
              <div className="font-medium flex items-center gap-1"><FolderKanban className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{s.nome}</span>{s.arquivada && <Badge variant="outline" className="ml-auto text-[10px]">arquivada</Badge>}</div>
              {s.descricao && <div className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{s.descricao}</div>}
            </button>
          ))}
      </div>
      <div>
        {sala ? <SalaAberta key={sala.id} sala={sala} disponiveis={disponiveis} podeEditar={gestor || sala.created_by === user?.id}
          aoMudar={() => qc.invalidateQueries({ queryKey: ["revisao-salas"] })} aoApagar={() => { setSelecionada(null); qc.invalidateQueries({ queryKey: ["revisao-salas"] }); }}
          aoAbrirRevisao={aoAbrirRevisao} aoNovaRevisao={aoNovaRevisao} />
          : !salas.isLoading && <p className="text-sm text-muted-foreground">Escolha ou crie uma sala.</p>}
      </div>
      <EditarSala aberta={nova} aoFechar={() => setNova(false)} aoSalvar={(id) => { setNova(false); qc.invalidateQueries({ queryKey: ["revisao-salas"] }); setSelecionada(id); }} />
    </div>
  );
}

/** Criar (sem sala) ou editar nome e descrição de uma sala. */
function EditarSala({ aberta, sala, aoFechar, aoSalvar }: { aberta: boolean; sala?: Sala; aoFechar: () => void; aoSalvar: (id: string) => void }) {
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (aberta) { setNome(sala?.nome ?? ""); setDescricao(sala?.descricao ?? ""); } }, [aberta, sala]);
  const salvar = async () => {
    if (!nome.trim()) return;
    setSalvando(true);
    try {
      const campos = { nome: nome.trim(), descricao: descricao.trim() };
      const r = sala
        ? await db.from("revisao_salas").update(campos).eq("id", sala.id).select("id")
        : await db.from("revisao_salas").insert(campos).select("id");
      if (r.error) throw r.error;
      if (!r.data?.length) throw new Error("Só quem criou a sala ou um gestor pode editá-la.");
      toast.success(sala ? "Sala atualizada: as próximas respostas seguem a descrição nova." : "Sala criada.");
      aoSalvar(r.data[0].id);
    } catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(false); }
  };
  return (
    <Dialog open={aberta} onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{sala ? "Editar sala" : "Nova sala"}</DialogTitle>
          <DialogDescription>A descrição vai para Claude, ChatGPT, Muse e Manus em toda conversa e revisão desta sala: diga o objetivo, o público, o tom, o que pode e o que não pode.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div><Label>Nome</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} placeholder="Ex.: Campanha de Natal 2026" /></div>
          <div>
            <Label>Descrição e orientações</Label>
            <Textarea rows={10} value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={8000}
              placeholder={"Ex.:\nObjetivo: vender o Online 360 para frotistas de BH.\nPúblico: gestores de frota de 30 a 55 anos.\nTom: próximo e direto, sem gírias.\nSempre: logo no rodapé, WhatsApp comercial.\nNunca: prometer desconto."} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando || !nome.trim()}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SalaAberta({ sala, disponiveis, podeEditar, aoMudar, aoApagar, aoAbrirRevisao, aoNovaRevisao }: {
  sala: Sala; disponiveis: string[]; podeEditar: boolean; aoMudar: () => void; aoApagar: () => void;
  aoAbrirRevisao: (id: string) => void; aoNovaRevisao: (salaId: string) => void;
}) {
  const todas = useSalas();
  const salasMencao = (todas.data ?? []).filter((s) => !s.geral && !s.arquivada && s.id !== sala.id).map((s) => ({ id: s.id, nome: s.nome }));
  const [editar, setEditar] = useState(false);
  const [aba, setAba] = useState<"conversas" | "revisoes">("conversas");
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [novoTitulo, setNovoTitulo] = useState("");
  const pend = usePendencias({ sala_id: sala.id });

  const conversas = useQuery({
    queryKey: ["revisao-salas-conversas", sala.id],
    queryFn: async () => {
      const { data, error } = await db.from("revisao_salas_conversas").select("*").eq("sala_id", sala.id).order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Conversa[];
    },
  });
  const revisoes = useQuery({
    queryKey: ["revisao-materiais-sala", sala.id],
    queryFn: async () => {
      const { data, error } = await db.from("revisao_materiais").select(SELECT_REVISAO).eq("sala_id", sala.id).order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      return (data ?? []) as RevisaoLinha[];
    },
  });
  const lista = conversas.data ?? [];
  useEffect(() => { if (!conversaId && lista.length) setConversaId(lista[0].id); }, [lista, conversaId]);
  const conversa = lista.find((c) => c.id === conversaId) ?? null;
  const participantes = useMemo(() => disponiveis, [disponiveis]);

  const criarConversa = async () => {
    const titulo = novoTitulo.trim() || `Conversa ${lista.length + 1}`;
    const { data, error } = await db.from("revisao_salas_conversas").insert({ sala_id: sala.id, titulo }).select("id").single();
    if (error) { toast.error(error.message); return; }
    setNovoTitulo("");
    await conversas.refetch();
    setConversaId(data.id);
  };
  const renomear = async (c: Conversa) => {
    const t = prompt("Nome da conversa", c.titulo)?.trim();
    if (!t || t === c.titulo) return;
    const { error } = await db.from("revisao_salas_conversas").update({ titulo: t.slice(0, 200) }).eq("id", c.id);
    if (error) toast.error(error.message); else conversas.refetch();
  };
  const apagarConversa = async (c: Conversa) => {
    if (!confirm(`Apagar a conversa "${c.titulo}" e as mensagens dela?`)) return;
    const { data, error } = await db.from("revisao_salas_conversas").delete().eq("id", c.id).select("id");
    if (error || !data?.length) { toast.error(error?.message ?? "Só quem abriu a conversa ou um gestor pode apagá-la."); return; }
    await apagarPasta(`salas/${sala.id}/${c.id}`);
    if (conversaId === c.id) setConversaId(null);
    conversas.refetch();
  };
  const arquivar = async () => {
    const { data, error } = await db.from("revisao_salas").update({ arquivada: !sala.arquivada }).eq("id", sala.id).select("id");
    if (error || !data?.length) toast.error(error?.message ?? "Só quem criou a sala ou um gestor pode arquivá-la."); else aoMudar();
  };
  const apagarSala = async () => {
    if (!confirm(`Apagar a sala "${sala.nome}" com todas as conversas e a memória? As revisões feitas nela continuam no Histórico, sem sala.`)) return;
    const { data, error } = await db.from("revisao_salas").delete().eq("id", sala.id).select("id");
    if (error || !data?.length) { toast.error(error?.message ?? "Só quem criou a sala ou um gestor pode apagá-la."); return; }
    for (const c of lista) await apagarPasta(`salas/${sala.id}/${c.id}`);
    toast.success("Sala apagada.");
    aoApagar();
  };

  return (
    <div className="space-y-3">
      <div className="rounded-md border p-3 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold flex items-center gap-1"><FolderKanban className="h-4 w-4" />{sala.nome}</h2>
          {sala.arquivada && <Badge variant="outline">arquivada</Badge>}
          <span className="text-xs text-muted-foreground">criada por {sala.autor_nome || "—"}</span>
          {podeEditar && sala.geral && (
            <div className="ml-auto"><Button size="sm" variant="outline" onClick={() => setEditar(true)}><Pencil className="h-3.5 w-3.5 mr-1" />Editar orientação</Button></div>
          )}
          {podeEditar && !sala.geral && (
            <div className="ml-auto flex gap-1">
              <Button size="sm" variant="outline" onClick={() => setEditar(true)}><Pencil className="h-3.5 w-3.5 mr-1" />Editar</Button>
              <Button size="sm" variant="ghost" onClick={arquivar} title={sala.arquivada ? "Reabrir" : "Arquivar"}>{sala.arquivada ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}</Button>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={apagarSala} title="Apagar sala"><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          )}
        </div>
        <p className="text-sm whitespace-pre-wrap text-muted-foreground">{sala.descricao || "Sem descrição. Edite a sala para dizer às IAs o objetivo, o público e o tom deste projeto."}</p>
      </div>

      {!sala.geral && <div className="flex gap-2">
        <Button size="sm" variant={aba === "conversas" ? "default" : "outline"} onClick={() => setAba("conversas")}><MessagesSquare className="h-4 w-4 mr-1" />Conversas ({lista.length})</Button>
        <Button size="sm" variant={aba === "revisoes" ? "default" : "outline"} onClick={() => setAba("revisoes")}><ScanEye className="h-4 w-4 mr-1" />Revisões da sala ({revisoes.data?.length ?? 0})</Button>
      </div>}

      {aba === "conversas" ? (
        <div className="grid gap-3 xl:grid-cols-[220px_1fr]">
          <div className="space-y-1.5">
            <div className="flex gap-1">
              <Input value={novoTitulo} onChange={(e) => setNovoTitulo(e.target.value)} placeholder="Nova conversa…" maxLength={200} onKeyDown={(e) => { if (e.key === "Enter") criarConversa(); }} />
              <Button size="icon" variant="outline" onClick={criarConversa} title="Abrir conversa"><MessageSquarePlus className="h-4 w-4" /></Button>
            </div>
            {conversas.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : lista.map((c) => (
              <div key={c.id} className={`group rounded-md border px-2 py-1.5 text-sm cursor-pointer hover:bg-muted ${c.id === conversaId ? "border-primary bg-primary/5" : ""}`} onClick={() => setConversaId(c.id)}>
                <div className="flex items-center gap-1">
                  <span className="truncate font-medium flex-1">{c.titulo}</span>
                  <button type="button" className="opacity-0 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); renomear(c); }} title="Renomear"><Pencil className="h-3 w-3" /></button>
                  <button type="button" className="opacity-0 group-hover:opacity-100 text-destructive" onClick={(e) => { e.stopPropagation(); apagarConversa(c); }} title="Apagar"><Trash2 className="h-3 w-3" /></button>
                </div>
                <div className="text-[11px] text-muted-foreground">{c.autor_nome || "—"} · {dataCurta(c.updated_at)}</div>
              </div>
            ))}
            {!conversas.isLoading && !lista.length && <p className="text-xs text-muted-foreground">Abra conversas separadas para cada assunto da sala (ex.: "Texto do banner", "Escolha de cores").</p>}
          </div>
          {conversa ? (
            <ConversaRevisao key={conversa.id} alvo={{ tipo: "sala", conversaId: conversa.id, salaId: sala.id }} disponiveis={disponiveis} participantes={participantes}
              pendencias={pend.data ?? []} aoMudarPendencias={() => pend.refetch()} tituloPendencias="Memória da sala (pendências)" salasMencao={salasMencao}
              vazio={`Converse com as IAs sobre "${conversa.titulo}". Todas seguem a descrição da sala "${sala.nome}", lembram as pendências da sala e veem o que as outras responderam. Anexe imagem, PDF ou vídeo quando precisar.`} />
          ) : <p className="text-sm text-muted-foreground">Abra uma conversa ao lado.</p>}
        </div>
      ) : (
        <div className="space-y-2">
          <Button size="sm" onClick={() => aoNovaRevisao(sala.id)}><Plus className="h-4 w-4 mr-1" />Nova revisão nesta sala</Button>
          {revisoes.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
            : !(revisoes.data ?? []).length ? <p className="text-sm text-muted-foreground">Nenhuma revisão nesta sala. As revisões feitas aqui seguem a descrição da sala.</p>
            : (revisoes.data ?? []).map((r) => {
              const lidos = respostasLidas(r);
              const media = notaMedia(lidos.map((x) => x.lido));
              const pendentes = (r.revisao_materiais_pendencias ?? []).filter((p) => p.status === "pendente").length;
              return (
                <button key={r.id} type="button" onClick={() => aoAbrirRevisao(r.id)} className="w-full text-left rounded-md border px-3 py-2 text-sm hover:bg-muted flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.titulo}</span>
                  <span className="text-xs text-muted-foreground">{r.autor_nome || "—"} · {dataCurta(r.created_at)}</span>
                  {media != null && <Badge variant="outline">nota {media.toLocaleString("pt-BR")}</Badge>}
                  {pendentes > 0 && <Badge variant="destructive">{pendentes} pendente(s)</Badge>}
                </button>
              );
            })}
        </div>
      )}
      <EditarSala aberta={editar} sala={sala} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); aoMudar(); }} />
    </div>
  );
}
