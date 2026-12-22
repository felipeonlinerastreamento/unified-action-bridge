// Gamificação › Admin › Metas opcionais: cardápio de metas que o colaborador poderá escolher
// (migração 0139). Por enquanto só a configuração; a liberação é a chave "Liberado".
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSectors } from "@/components/gamificacao/gamif-data";
import { INDICADORES_META, indicadorMeta, textoRegrasMeta, validarOpcaoMeta } from "@/lib/gamif-metas";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

type Opcao = {
  id?: string;
  titulo: string;
  descricao: string | null;
  indicador: string;
  alvo: number;
  prazo_dias: number;
  recompensa_moedas: number;
  recompensa_xp: number;
  parcial_minimo_pct: number | null;
  penalidade_moedas: number;
  penalidade_abaixo_pct: number;
  setores: string[];
  vagas: number | null;
  ativo: boolean;
};

const NOVA: Opcao = {
  titulo: "", descricao: "", indicador: "resolvidos", alvo: 100, prazo_dias: 7,
  recompensa_moedas: 50, recompensa_xp: 20, parcial_minimo_pct: 80,
  penalidade_moedas: 0, penalidade_abaixo_pct: 50, setores: [], vagas: null, ativo: true,
};

const db = supabase as any;

function textoIndicador(o: Opcao): string {
  const ind = indicadorMeta(o.indicador);
  return `${ind?.rotulo ?? ""}: ${ind?.sentido === "menor" ? "até " : ""}${o.alvo} ${ind?.unidade ?? ""}`.trim();
}

const COLUNAS_METAS: TableColumn<Opcao>[] = [
  { id: "meta", label: "Meta", value: (o) => o.titulo },
  { id: "indicador", label: "Indicador e alvo", value: textoIndicador },
  { id: "prazo", label: "Prazo", value: (o) => o.prazo_dias, kind: "number" },
  { id: "recompensa", label: "Recompensa", value: (o) => `${o.recompensa_moedas} moedas · ${o.recompensa_xp} XP` },
  { id: "parcial", label: "Parcial", value: (o) => (o.parcial_minimo_pct != null ? `a partir de ${o.parcial_minimo_pct}%` : "não") },
  { id: "penalidade", label: "Penalidade", value: (o) => (o.penalidade_moedas > 0 ? `−${o.penalidade_moedas} abaixo de ${o.penalidade_abaixo_pct}%` : "não") },
  { id: "situacao", label: "Situação", value: (o) => (o.ativo ? "Ativa" : "Inativa") },
];

export function MetasOpcionaisAdmin() {
  const qc = useQueryClient();
  const { data: sectors = [] } = useSectors();
  const { data: config, error: erroConfig } = useQuery({
    queryKey: ["gamif-metas-config"],
    queryFn: async () => {
      const { data, error } = await db.from("gamif_metas_config").select("*").eq("id", "default").maybeSingle();
      if (error) throw error;
      return data as { liberado: boolean; max_simultaneas: number; saldo_nunca_negativo: boolean } | null;
    },
  });
  const { data: opcoes = [] } = useQuery({
    queryKey: ["gamif-metas-opcoes"],
    queryFn: async () => ((await db.from("gamif_metas_opcoes").select("*").order("ativo", { ascending: false }).order("titulo")).data ?? []) as Opcao[],
  });
  const [editando, setEditando] = useState<Opcao | null>(null);
  const tabela = useTableColumns("gamif-metas-opcoes", COLUNAS_METAS, opcoes);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "gamif-metas-opcoes", resetKeys: [tabela.filters] });
  const th = (id: string) => <ColumnFilterHeader column={COLUNAS_METAS.find((c) => c.id === id)!} state={tabela} />;

  async function salvarConfig(patch: Partial<{ liberado: boolean; max_simultaneas: number; saldo_nunca_negativo: boolean }>) {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await db.from("gamif_metas_config").update({ ...patch, atualizado_por: u.user?.id, atualizado_em: new Date().toISOString() }).eq("id", "default");
    if (error) return toast.error(error.message);
    toast.success("Configuração salva.");
    qc.invalidateQueries({ queryKey: ["gamif-metas-config"] });
  }

  async function salvarOpcao(o: Opcao) {
    const erro = validarOpcaoMeta(o);
    if (erro) return toast.error(erro);
    const payload = { ...o, descricao: o.descricao || null, atualizado_em: new Date().toISOString() };
    delete (payload as any).id; delete (payload as any).criado_em; delete (payload as any).criado_por;
    const { error } = o.id
      ? await db.from("gamif_metas_opcoes").update(payload).eq("id", o.id)
      : await db.from("gamif_metas_opcoes").insert(payload);
    if (error) return toast.error(error.message);
    toast.success("Meta salva.");
    setEditando(null);
    qc.invalidateQueries({ queryKey: ["gamif-metas-opcoes"] });
  }

  if (erroConfig) return <p className="text-sm text-muted-foreground">A configuração das metas ainda não está no banco (migração 0139). Ela entra na próxima publicação.</p>;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Metas opcionais</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Monte o cardápio de metas. O colaborador escolhe uma, lê as regras, aceita e tem um prazo. Ao vencer, ganha a recompensa cheia (100%),
            a parte proporcional (se passar do mínimo) ou perde moedas (se ficar abaixo do piso). O XP nunca é retirado.
          </p>
          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2">
              <Switch checked={!!config?.liberado} onCheckedChange={(v) => salvarConfig({ liberado: v })} />
              <span>{config?.liberado ? "Liberado para os colaboradores" : "Não liberado (só a gestão vê)"}</span>
            </label>
            <label className="flex items-center gap-2">
              <span>Metas ao mesmo tempo por pessoa</span>
              <Input type="number" min={1} max={10} className="w-20" defaultValue={config?.max_simultaneas ?? 2} key={config?.max_simultaneas}
                onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n <= 10 && n !== config?.max_simultaneas) salvarConfig({ max_simultaneas: n }); }} />
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={config?.saldo_nunca_negativo ?? true} onCheckedChange={(v) => salvarConfig({ saldo_nunca_negativo: v })} />
              <span>Desconto nunca deixa o saldo negativo</span>
            </label>
          </div>
          {config?.liberado && <p className="text-xs text-amber-600">Atenção: com a chave ligada, as metas ativas ficam visíveis aos colaboradores. A tela de escolha e a apuração automática entram na próxima etapa.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-base">Cardápio de metas</CardTitle>
          <Button size="sm" onClick={() => setEditando({ ...NOVA })}><Plus className="h-4 w-4 mr-1" />Nova meta</Button>
        </CardHeader>
        <CardContent className="space-y-2">
          <TableToolbar state={tabela} fileName="metas-opcionais" count={tabela.filteredRows.length} semColunas />
          <Table>
            <TableHeader><TableRow>
              <TableHead>{th("meta")}</TableHead><TableHead>{th("indicador")}</TableHead><TableHead>{th("prazo")}</TableHead>
              <TableHead>{th("recompensa")}</TableHead><TableHead>{th("parcial")}</TableHead><TableHead>{th("penalidade")}</TableHead><TableHead>{th("situacao")}</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nenhuma meta cadastrada.</TableCell></TableRow>}
              {paginacao.linhas.map((o) => {
                const ind = indicadorMeta(o.indicador);
                return (
                  <TableRow key={o.id}>
                    <TableCell className="font-medium">{o.titulo}</TableCell>
                    <TableCell className="text-xs">{ind?.rotulo}: {ind?.sentido === "menor" ? "até " : ""}{o.alvo} {ind?.unidade}</TableCell>
                    <TableCell className="text-xs">{o.prazo_dias} dia(s)</TableCell>
                    <TableCell className="text-xs">{o.recompensa_moedas} moedas · {o.recompensa_xp} XP</TableCell>
                    <TableCell className="text-xs">{o.parcial_minimo_pct != null ? `a partir de ${o.parcial_minimo_pct}%` : "não"}</TableCell>
                    <TableCell className="text-xs">{o.penalidade_moedas > 0 ? `−${o.penalidade_moedas} abaixo de ${o.penalidade_abaixo_pct}%` : "não"}</TableCell>
                    <TableCell>{o.ativo ? <Badge>Ativa</Badge> : <Badge variant="outline">Inativa</Badge>}</TableCell>
                    <TableCell><Button size="sm" variant="ghost" onClick={() => setEditando({ ...o })}><Pencil className="h-4 w-4" /></Button></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
        </CardContent>
      </Card>

      {editando && <FormMeta opcao={editando} setores={sectors as any[]} onFechar={() => setEditando(null)} onSalvar={salvarOpcao} />}
    </div>
  );
}

function FormMeta({ opcao, setores, onFechar, onSalvar }: { opcao: Opcao; setores: { id: string; name: string }[]; onFechar: () => void; onSalvar: (o: Opcao) => void }) {
  const [o, setO] = useState<Opcao>(opcao);
  const set = <K extends keyof Opcao>(k: K, v: Opcao[K]) => setO((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const ind = indicadorMeta(o.indicador);
  const erro = validarOpcaoMeta(o);

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{o.id ? "Editar meta" : "Nova meta"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 md:grid-cols-2 text-sm">
          <div className="md:col-span-2 space-y-1"><Label>Título</Label><Input value={o.titulo} onChange={(e) => set("titulo", e.target.value)} placeholder="Ex.: Semana sem cliente esperando" /></div>
          <div className="md:col-span-2 space-y-1"><Label>Descrição (o que o colaborador lê)</Label><Textarea rows={2} value={o.descricao ?? ""} onChange={(e) => set("descricao", e.target.value)} /></div>
          <div className="space-y-1">
            <Label>Indicador</Label>
            <Select value={o.indicador} onValueChange={(v) => set("indicador", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{INDICADORES_META.map((i) => <SelectItem key={i.id} value={i.id}>{i.grupo} · {i.rotulo}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label>Alvo ({ind?.sentido === "menor" ? "no máximo" : "pelo menos"}, em {ind?.unidade})</Label><Input type="number" min={0} step="any" value={o.alvo} onChange={(e) => set("alvo", num(e.target.value))} /></div>
          <div className="space-y-1"><Label>Prazo (dias a partir do aceite)</Label><Input type="number" min={1} max={90} value={o.prazo_dias} onChange={(e) => set("prazo_dias", num(e.target.value))} /></div>
          <div className="space-y-1"><Label>Vagas ao mesmo tempo (vazio = sem limite)</Label><Input type="number" min={1} value={o.vagas ?? ""} onChange={(e) => set("vagas", e.target.value === "" ? null : num(e.target.value))} /></div>
          <div className="space-y-1"><Label>Recompensa em moedas</Label><Input type="number" min={0} value={o.recompensa_moedas} onChange={(e) => set("recompensa_moedas", num(e.target.value))} /></div>
          <div className="space-y-1"><Label>Recompensa em XP</Label><Input type="number" min={0} value={o.recompensa_xp} onChange={(e) => set("recompensa_xp", num(e.target.value))} /></div>
          <div className="space-y-1">
            <Label className="flex items-center gap-2"><Checkbox checked={o.parcial_minimo_pct != null} onCheckedChange={(v) => set("parcial_minimo_pct", v ? 80 : null)} />Recompensa parcial a partir de (%)</Label>
            <Input type="number" min={1} max={99} disabled={o.parcial_minimo_pct == null} value={o.parcial_minimo_pct ?? ""} onChange={(e) => set("parcial_minimo_pct", num(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>Penalidade em moedas (0 = sem penalidade)</Label>
            <div className="flex items-center gap-2">
              <Input type="number" min={0} value={o.penalidade_moedas} onChange={(e) => set("penalidade_moedas", num(e.target.value))} />
              <span className="whitespace-nowrap text-xs">abaixo de</span>
              <Input type="number" min={1} max={100} className="w-20" disabled={!o.penalidade_moedas} value={o.penalidade_abaixo_pct} onChange={(e) => set("penalidade_abaixo_pct", num(e.target.value))} />
              <span className="text-xs">%</span>
            </div>
          </div>
          <div className="md:col-span-2 space-y-1">
            <Label>Setores que podem escolher (nenhum marcado = todos)</Label>
            <div className="flex flex-wrap gap-3">
              {setores.map((s) => (
                <label key={s.id} className="flex items-center gap-1 text-xs">
                  <Checkbox checked={o.setores.includes(s.id)} onCheckedChange={(v) => set("setores", v ? [...o.setores, s.id] : o.setores.filter((x) => x !== s.id))} />{s.name}
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2"><Switch checked={o.ativo} onCheckedChange={(v) => set("ativo", v)} />Ativa no cardápio</label>
        </div>
        <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
          <div className="font-medium">Como o colaborador vai ler antes de aceitar</div>
          {textoRegrasMeta(o).map((l, i) => <div key={i}>• {l}</div>)}
        </div>
        {erro && <p className="text-xs text-destructive">{erro}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button disabled={!!erro} onClick={() => onSalvar(o)}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
