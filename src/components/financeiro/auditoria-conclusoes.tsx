import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TableColumn } from "@/lib/table-columns";
import { formatBRL } from "@/lib/finance";
import { SITUACAO_LABEL, type Conclusao } from "@/lib/finance-auditoria";
import { conclusoesAuditoriaFn } from "@/lib/finance-auditoria.functions";
import { fin } from "./use-fin";
import { Tabela, todas } from "./auditoria-tab";

type Linha = Conclusao & { id: string; fornecedor_id: string; fornecedor: string };
type Concluida = { id: string; fornecedor_id: string; chave: string; observacao: string; concluido_por_nome: string | null; concluido_em: string; dados: { titulo?: string; valor?: number | null } | null };
const quando = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const quem = (c?: Concluida) => (c ? c.concluido_por_nome || "Usuário sem nome" : "");
const ORDEM: Record<Conclusao["situacao"], number> = { divergencia: 0, ok: 1, sem_conclusao: 2 };

/** Conclusão por fornecedor, com a evidência, a observação e quem marcou como concluída. */
export function Conclusoes() {
  const qc = useQueryClient();
  const buscar = useServerFn(conclusoesAuditoriaFn);
  const q = useQuery({ queryKey: ["fin-auditoria-conclusoes"], retry: false, queryFn: async () => (await buscar()) as Linha[] });
  const d = useQuery({ queryKey: ["fin-auditoria-concluidas"], retry: false, queryFn: async () => (await todas("fin_fornecedor_conclusoes", (x) => x.order("id"))) as Concluida[] });
  const [abrir, setAbrir] = useState<Linha | null>(null);
  const concluidas = useMemo(() => new Map((d.data ?? []).map((x) => [`${x.fornecedor_id}:${x.chave}`, x])), [d.data]);
  const linhas = useMemo(() => [...(q.data ?? [])].sort((a, b) => ORDEM[a.situacao] - ORDEM[b.situacao] || Math.abs(b.valor ?? 0) - Math.abs(a.valor ?? 0)), [q.data]);
  const abertas = linhas.filter((l) => l.situacao !== "sem_conclusao" && !concluidas.has(l.id));
  const soma = (sinal: 1 | -1) => abertas.reduce((s, l) => s + Math.max(0, (l.valor ?? 0) * sinal), 0);
  const col = useMemo<TableColumn<Linha>[]>(() => [
    { id: "fornecedor", label: "Fornecedor", value: (l) => l.fornecedor }, { id: "situacao", label: "Situação", value: (l) => SITUACAO_LABEL[l.situacao] }, { id: "titulo", label: "Conclusão", value: (l) => l.titulo },
    { id: "cobrado", label: "Cobrados", kind: "number", value: (l) => l.cobrado }, { id: "ativos", label: "Ativos", kind: "number", value: (l) => l.ativos }, { id: "valor", label: "Diferença (R$)", kind: "number", value: (l) => l.valor },
    { id: "evidencia", label: "Evidência", value: (l) => l.evidencia },
    { id: "status", label: "Status", value: (l) => (concluidas.has(l.id) ? "Concluída" : l.situacao === "sem_conclusao" ? "" : "A concluir") },
    { id: "obs", label: "Observação", value: (l) => concluidas.get(l.id)?.observacao }, { id: "quem", label: "Quem concluiu", value: (l) => quem(concluidas.get(l.id)) },
    { id: "quando", label: "Concluída em", kind: "date", value: (l) => { const c = concluidas.get(l.id); return c ? new Date(c.concluido_em).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : null; } },
  ], [concluidas]);
  const erro = q.error || d.error;
  if (erro) return <p className="text-sm text-destructive">Não foi possível montar as conclusões: {(erro as Error).message}</p>;
  if (q.isLoading || d.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  const cards = [["A concluir", String(abertas.length)], ["Cobrado a mais, a conferir", formatBRL(soma(1))], ["Cobrado a menos, a conferir", formatBRL(soma(-1))]];
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">{cards.map(([r, v]) => <Card key={r}><CardContent className="p-3"><div className="text-xs text-muted-foreground">{r}</div><div className="text-lg font-semibold">{v}</div></CardContent></Card>)}</div>
      <p className="text-xs text-muted-foreground">Diferença não é prova de erro: pode ser pro-rata, cadastro desatualizado no GSystem ou item em estoque ainda cobrado. Confira antes de contestar.</p>
      <Tabela chave="fin-auditoria-conclusoes" colunas={col} linhas={linhas} ordemPor="fornecedor" vazio="Comece importando a base de custos."
        celulas={{
          situacao: (l) => <Badge variant={l.situacao === "divergencia" ? "destructive" : l.situacao === "ok" ? "secondary" : "outline"}>{SITUACAO_LABEL[l.situacao]}</Badge>,
          valor: (l) => (l.valor == null ? "—" : formatBRL(l.valor)), status: (l) => (concluidas.has(l.id) ? <Badge variant="secondary">Concluída</Badge> : l.situacao === "sem_conclusao" ? "—" : <Badge variant="outline" className="border-amber-500 text-amber-700">A concluir</Badge>),
          obs: (l) => <span className="block min-w-[180px] whitespace-pre-wrap">{concluidas.get(l.id)?.observacao ?? "—"}</span>, quando: (l) => { const c = concluidas.get(l.id); return c ? quando(c.concluido_em) : "—"; },
          evidencia: (l) => <span className="block min-w-[260px] text-xs text-muted-foreground">{l.evidencia}</span>,
        }}
        acoes={(l) => (l.situacao !== "sem_conclusao" ? <Button size="sm" variant="outline" onClick={() => setAbrir(l)}>{concluidas.has(l.id) ? "Ver" : "Concluir"}</Button> : null)} />
      {abrir && <Concluir l={abrir} atual={concluidas.get(abrir.id)} onClose={() => setAbrir(null)} onSalvo={() => { setAbrir(null); qc.invalidateQueries({ queryKey: ["fin-auditoria-concluidas"] }); }} />}
    </div>
  );
}

function Concluir({ l, atual, onClose, onSalvo }: { l: Linha; atual?: Concluida; onClose: () => void; onSalvo: () => void }) {
  const [obs, setObs] = useState(atual?.observacao ?? "");
  const [busy, setBusy] = useState(false);
  const gravar = async (acao: PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setBusy(true);
    const { error } = await acao;
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success(ok); onSalvo(); }
  };
  const concluir = () => {
    const { titulo, evidencia, cobrado, ativos, diferenca, valor, referencia } = l;
    // Autor e data não vão daqui: o banco grava quem está logado.
    return gravar(fin.from("fin_fornecedor_conclusoes").upsert({ fornecedor_id: l.fornecedor_id, chave: l.chave, observacao: obs.trim(), dados: { titulo, evidencia, cobrado, ativos, diferenca, valor, referencia } }, { onConflict: "fornecedor_id,chave" }), atual ? "Observação alterada." : "Marcada como concluída.");
  };
  const reabrir = () => { if (confirm("Reabrir esta conclusão? A observação sai da lista e fica só no histórico.")) gravar(fin.from("fin_fornecedor_conclusoes").delete().eq("id", atual!.id), "Conclusão reaberta."); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{l.fornecedor}: {l.titulo}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded bg-muted p-2">{l.evidencia}{l.valor != null && <b className="block">Diferença: {formatBRL(l.valor)}</b>}</div>
          {atual && <p className="text-xs text-muted-foreground">Concluída por <b>{quem(atual)}</b> em {quando(atual.concluido_em)}. Na hora: {atual.dados?.titulo}{atual.dados?.valor != null && ` (${formatBRL(atual.dados.valor)})`}.</p>}
          <div><Label>Observação (obrigatória)</Label><Textarea rows={4} maxLength={1000} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="O que foi verificado e o que ficou resolvido" /></div>
          <p className="text-xs text-muted-foreground">Seu nome e a data ficam registrados.</p>
        </div>
        <DialogFooter>
          {atual && <Button variant="ghost" className="mr-auto" onClick={reabrir} disabled={busy}>Reabrir</Button>}
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button onClick={concluir} disabled={busy || !obs.trim() || obs.trim() === atual?.observacao}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{atual ? "Salvar observação" : "Marcar como concluída"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
