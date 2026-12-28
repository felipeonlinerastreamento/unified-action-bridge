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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TableColumn } from "@/lib/table-columns";
import { formatBRL } from "@/lib/finance";
import { SITUACAO_LABEL, type Conclusao } from "@/lib/finance-auditoria";
import { conclusoesAuditoriaFn } from "@/lib/finance-auditoria.functions";
import { fin } from "./use-fin";
import { Tabela, todas } from "./auditoria-tab";

type Linha = Conclusao & { id: string; fornecedor_id: string; fornecedor: string };
const DECISAO = { contestar: "Contestar", aceito: "Aceito", resolvido: "Resolvido" } as const;
type Decisao = { fornecedor_id: string; chave: string; decisao: keyof typeof DECISAO; observacao: string | null };
const ORDEM: Record<Conclusao["situacao"], number> = { divergencia: 0, ok: 1, sem_conclusao: 2 };

/** Conclusão por fornecedor, com a evidência e a decisão de quem confere. */
export function Conclusoes() {
  const qc = useQueryClient();
  const buscar = useServerFn(conclusoesAuditoriaFn);
  const q = useQuery({ queryKey: ["fin-auditoria-conclusoes"], retry: false, queryFn: async () => (await buscar()) as Linha[] });
  const d = useQuery({ queryKey: ["fin-auditoria-decisoes"], retry: false, queryFn: async () => (await todas("fin_fornecedor_conclusoes", (x) => x.order("id"))) as Decisao[] });
  const [abrir, setAbrir] = useState<Linha | null>(null);
  const decisoes = useMemo(() => new Map((d.data ?? []).map((x) => [`${x.fornecedor_id}:${x.chave}`, x])), [d.data]);
  const linhas = useMemo(() => [...(q.data ?? [])].sort((a, b) => ORDEM[a.situacao] - ORDEM[b.situacao] || Math.abs(b.valor ?? 0) - Math.abs(a.valor ?? 0)), [q.data]);
  const abertas = linhas.filter((l) => l.situacao === "divergencia" && !decisoes.has(l.id));
  const soma = (sinal: 1 | -1) => abertas.reduce((s, l) => s + Math.max(0, (l.valor ?? 0) * sinal), 0);
  const col = useMemo<TableColumn<Linha>[]>(() => [
    { id: "fornecedor", label: "Fornecedor", value: (l) => l.fornecedor }, { id: "situacao", label: "Situação", value: (l) => SITUACAO_LABEL[l.situacao] }, { id: "titulo", label: "Conclusão", value: (l) => l.titulo },
    { id: "cobrado", label: "Cobrados", kind: "number", value: (l) => l.cobrado }, { id: "ativos", label: "Ativos", kind: "number", value: (l) => l.ativos }, { id: "valor", label: "Diferença (R$)", kind: "number", value: (l) => l.valor },
    { id: "evidencia", label: "Evidência", value: (l) => l.evidencia },
    { id: "decisao", label: "Decisão", value: (l) => { const x = decisoes.get(l.id); return x ? DECISAO[x.decisao] : l.situacao === "divergencia" ? "A decidir" : ""; } },
  ], [decisoes]);
  const erro = q.error || d.error;
  if (erro) return <p className="text-sm text-destructive">Não foi possível montar as conclusões: {(erro as Error).message}</p>;
  if (q.isLoading || d.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  const cards = [["Divergências a decidir", String(abertas.length)], ["Cobrado a mais, a conferir", formatBRL(soma(1))], ["Cobrado a menos, a conferir", formatBRL(soma(-1))]];
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">{cards.map(([r, v]) => <Card key={r}><CardContent className="p-3"><div className="text-xs text-muted-foreground">{r}</div><div className="text-lg font-semibold">{v}</div></CardContent></Card>)}</div>
      <p className="text-xs text-muted-foreground">Diferença não é prova de erro: pode ser pro-rata, cadastro desatualizado no GSystem ou item em estoque ainda cobrado. Confira antes de contestar.</p>
      <Tabela chave="fin-auditoria-conclusoes" colunas={col} linhas={linhas} vazio="Comece importando a base de custos."
        celulas={{
          situacao: (l) => <Badge variant={l.situacao === "divergencia" ? "destructive" : l.situacao === "ok" ? "secondary" : "outline"}>{SITUACAO_LABEL[l.situacao]}</Badge>,
          valor: (l) => (l.valor == null ? "—" : formatBRL(l.valor)), evidencia: (l) => <span className="block min-w-[260px] text-xs text-muted-foreground">{l.evidencia}</span>,
        }}
        acoes={(l) => (l.situacao === "divergencia" ? <Button size="sm" variant="outline" onClick={() => setAbrir(l)}>{decisoes.has(l.id) ? "Rever" : "Decidir"}</Button> : null)} />
      {abrir && <Decidir l={abrir} atual={decisoes.get(abrir.id)} onClose={() => setAbrir(null)} onSalvo={() => { setAbrir(null); qc.invalidateQueries({ queryKey: ["fin-auditoria-decisoes"] }); }} />}
    </div>
  );
}

function Decidir({ l, atual, onClose, onSalvo }: { l: Linha; atual?: Decisao; onClose: () => void; onSalvo: () => void }) {
  const [dec, setDec] = useState<string>(atual?.decisao ?? "");
  const [obs, setObs] = useState(atual?.observacao ?? "");
  const [busy, setBusy] = useState(false);
  const salvar = async () => {
    setBusy(true);
    const { data: s } = await fin.auth.getSession();
    const { titulo, evidencia, cobrado, ativos, diferenca, valor, referencia } = l;
    const { error } = await fin.from("fin_fornecedor_conclusoes").upsert({
      fornecedor_id: l.fornecedor_id, chave: l.chave, decisao: dec, observacao: obs.trim() || null, dados: { titulo, evidencia, cobrado, ativos, diferenca, valor, referencia },
      decidido_por: s?.session?.user?.id ?? null, decidido_em: new Date().toISOString(),
    }, { onConflict: "fornecedor_id,chave" });
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success("Decisão registrada."); onSalvo(); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{l.fornecedor}: {l.titulo}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded bg-muted p-2">{l.evidencia}{l.valor != null && <b className="block">Diferença: {formatBRL(l.valor)}</b>}</div>
          <div><Label>Decisão</Label><Select value={dec} onValueChange={setDec}><SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger><SelectContent>{Object.entries(DECISAO).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Observação</Label><Textarea rows={3} maxLength={1000} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={salvar} disabled={!dec || busy}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
