// Kanban de conversas em colunas editáveis: quadro "agendamento" (Central de Agendamento, os dois números) e
// quadro "chat" (menu Chat). Cada quadro tem colunas próprias e a conversa guarda a coluna de cada quadro.
// Arrastar o cartão muda a coluna; clicar abre a conversa na lista.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Loader2, Plus, Settings2, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { CORES_KANBAN, NOMES_CORES, agruparPorColuna, moverColuna, type ColunaKanban } from "@/lib/agendamento-kanban";

const db = supabase as any;

function tempoDesde(iso?: string) {
  if (!iso) return "";
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

export type QuadroKanban = "agendamento" | "chat";
const CAMPO_DO_QUADRO: Record<QuadroKanban, { coluna: string; chat: string }> = {
  agendamento: { coluna: "kanban_coluna_id", chat: "kanbanColunaId" },
  chat: { coluna: "kanban_chat_coluna_id", chat: "kanbanChatColunaId" },
};

export function useColunasKanban(quadro: QuadroKanban = "agendamento") {
  return useQuery({
    queryKey: ["agendamento-kanban-colunas", quadro],
    queryFn: async () => {
      const { data, error } = await db.from("agendamento_kanban_colunas").select("id, nome, cor, ordem, ativo").eq("ativo", true).eq("quadro", quadro).order("ordem");
      if (error) throw error;
      return (data || []) as ColunaKanban[];
    },
  });
}

export function AgendamentoKanban({ chats, onAbrir, onMovido, onFinalizar, quadro = "agendamento" }: { chats: any[]; onAbrir: (id: string) => void; onMovido: () => void; onFinalizar?: (id: string) => void; quadro?: QuadroKanban }) {
  const qc = useQueryClient();
  const { data: colunas = [], isLoading } = useColunasKanban(quadro);
  const campo = CAMPO_DO_QUADRO[quadro];
  const [editar, setEditar] = useState(false);
  const [sobre, setSobre] = useState<string | null>(null);
  const [movendo, setMovendo] = useState<Record<string, string>>({});

  const chatsComMovimento = useMemo(
    () => chats.map((c) => ({ ...c, kanbanColunaId: movendo[c.attendanceId] ?? c[campo.chat] ?? null })),
    [chats, movendo, campo.chat],
  );
  const grupos = useMemo(() => agruparPorColuna(colunas, chatsComMovimento), [colunas, chatsComMovimento]);

  const mover = async (chatId: string, colunaId: string) => {
    setMovendo((m) => ({ ...m, [chatId]: colunaId }));
    const { error } = await db.from("zapi_chats").update({ [campo.coluna]: colunaId }).eq("id", chatId);
    if (error) {
      toast.error(error.message);
      setMovendo((m) => { const n = { ...m }; delete n[chatId]; return n; });
      return;
    }
    onMovido();
  };

  if (isLoading) return <div className="flex-1 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={() => setEditar(true)}><Settings2 className="h-4 w-4 mr-1" />Editar colunas</Button>
      </div>
      {colunas.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">Nenhuma coluna. Clique em Editar colunas.</div>
      ) : (
        <div className="flex-1 min-h-0 flex gap-3 overflow-x-auto pb-2">
          {colunas.map((col) => (
            <div
              key={col.id}
              className={`w-72 shrink-0 flex flex-col rounded-lg border border-t-4 ${CORES_KANBAN[col.cor] || CORES_KANBAN.slate} bg-muted/30 ${sobre === col.id ? "ring-2 ring-primary/40" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setSobre(col.id); }}
              onDragLeave={() => setSobre((s) => (s === col.id ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setSobre(null);
                const id = e.dataTransfer.getData("chatId");
                if (id) void mover(id, col.id);
              }}
            >
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-sm font-semibold truncate">{col.nome}</span>
                <Badge variant="secondary" className="text-[11px]">{grupos[col.id]?.length ?? 0}</Badge>
              </div>
              <div className="flex-1 min-h-[80px] overflow-y-auto px-2 pb-2 space-y-2">
                {(grupos[col.id] || []).map((c: any) => {
                  const origem = String(c.currentSector?.description || "").split("·")[1]?.trim();
                  const aguardando = c.lastMessage && c.lastMessage.sender?.isMe === false;
                  return (
                    <button
                      key={c.attendanceId}
                      type="button"
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("chatId", c.attendanceId)}
                      onClick={() => onAbrir(c.attendanceId)}
                      className={`w-full text-left rounded-md border bg-background p-2 hover:border-primary/50 cursor-grab active:cursor-grabbing ${aguardando ? "border-amber-500 ring-2 ring-amber-400/70 motion-safe:animate-pulse" : ""}`}
                      title={aguardando ? "Última mensagem é do cliente: aguardando resposta" : undefined}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">{c.contact?.name || c.description}</span>
                        {c.countUnreadMessages > 0 && <Badge className="h-5 px-1.5 text-[10px]">{c.countUnreadMessages}</Badge>}
                      </div>
                      {origem && <div className="text-[10px] text-muted-foreground">{origem}</div>}
                      {c.lastMessage?.text && <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{c.lastMessage.text}</p>}
                      <div className="flex items-center justify-between mt-1 text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-1 truncate"><User className="h-3 w-3" />{c._agentName || "Sem responsável"}</span>
                        <span className={`flex items-center gap-1 ${aguardando ? "rounded bg-amber-500 px-1 text-white font-semibold" : ""}`}><Clock className="h-3 w-3" />{aguardando ? `Cliente aguardando · ${tempoDesde(c.lastMessage?.utcDhMessage)}` : tempoDesde(c.lastMessage?.utcDhMessage)}</span>
                      </div>
                      {onFinalizar && (
                        <div className="mt-1.5 flex justify-end">
                          <span
                            role="button"
                            tabIndex={0}
                            title="Finalizar atendimento"
                            onClick={(e) => { e.stopPropagation(); onFinalizar(c.attendanceId); }}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onFinalizar(c.attendanceId); } }}
                            className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Finalizar
                          </span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      <EditarColunas quadro={quadro} aberto={editar} onFechar={() => setEditar(false)} colunas={colunas} onSalvo={() => qc.invalidateQueries({ queryKey: ["agendamento-kanban-colunas"] })} />
    </div>
  );
}

function EditarColunas({ quadro, aberto, onFechar, colunas, onSalvo }: { quadro: QuadroKanban; aberto: boolean; onFechar: () => void; colunas: ColunaKanban[]; onSalvo: () => void }) {
  const [nova, setNova] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const executar = async (fn: () => Promise<{ error: any }>) => {
    setOcupado(true);
    const { error } = await fn();
    setOcupado(false);
    if (error) toast.error(error.message);
    onSalvo();
  };
  const renomear = (c: ColunaKanban, nome: string) => {
    if (!nome.trim() || nome.trim() === c.nome) return;
    void executar(() => db.from("agendamento_kanban_colunas").update({ nome: nome.trim().slice(0, 60) }).eq("id", c.id));
  };
  const mudarCor = (c: ColunaKanban, cor: string) => void executar(() => db.from("agendamento_kanban_colunas").update({ cor }).eq("id", c.id));
  const mover = async (c: ColunaKanban, d: -1 | 1) => {
    const nova = moverColuna(colunas, c.id, d);
    setOcupado(true);
    for (const x of nova) {
      const antiga = colunas.find((y) => y.id === x.id);
      if (antiga?.ordem !== x.ordem) await db.from("agendamento_kanban_colunas").update({ ordem: x.ordem }).eq("id", x.id);
    }
    setOcupado(false);
    onSalvo();
  };
  const remover = (c: ColunaKanban) => {
    if (colunas.length <= 1) return toast.error("Deixe pelo menos uma coluna.");
    if (!confirm(`Remover a coluna "${c.nome}"? As conversas dela vão para a primeira coluna.`)) return;
    void executar(() => db.from("agendamento_kanban_colunas").update({ ativo: false }).eq("id", c.id));
  };
  const adicionar = () => {
    if (!nova.trim()) return;
    const ordem = Math.max(0, ...colunas.map((c) => c.ordem)) + 1;
    void executar(() => db.from("agendamento_kanban_colunas").insert({ nome: nova.trim().slice(0, 60), cor: "slate", ordem, quadro }));
    setNova("");
  };
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Colunas do Kanban</DialogTitle>
          <DialogDescription>Renomeie, mude a cor, a ordem ou remova. Vale para toda a equipe do Agendamento.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {colunas.map((c, i) => (
            <div key={c.id} className="flex items-center gap-2">
              <Input defaultValue={c.nome} maxLength={60} onBlur={(e) => renomear(c, e.target.value)} className="h-8" />
              <Select value={c.cor} onValueChange={(v) => mudarCor(c, v)}>
                <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.keys(CORES_KANBAN).map((k) => <SelectItem key={k} value={k}>{NOMES_CORES[k]}</SelectItem>)}</SelectContent>
              </Select>
              <Button size="icon" variant="ghost" className="h-8 w-8" disabled={ocupado || i === 0} title="Mover para a esquerda" onClick={() => mover(c, -1)}><ArrowLeft className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" disabled={ocupado || i === colunas.length - 1} title="Mover para a direita" onClick={() => mover(c, 1)}><ArrowRight className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" disabled={ocupado} title="Remover" onClick={() => remover(c)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <div className="flex items-center gap-2 pt-2 border-t">
            <Input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Nova coluna" maxLength={60} className="h-8" onKeyDown={(e) => e.key === "Enter" && adicionar()} />
            <Button size="sm" onClick={adicionar} disabled={ocupado || !nova.trim()}><Plus className="h-4 w-4 mr-1" />Adicionar</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
