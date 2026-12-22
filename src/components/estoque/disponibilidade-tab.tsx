// Estoque › Disponibilidade Física: equipamentos liberados pelo laboratório, por modelo e por operador que liberou.
// Fluxo: Entregue na base → Em manutenção → Disponível (exige chip) → Reservado (chamado) → Com o técnico → Instalado.
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { sincronizarDevolucoesSeuInstalador } from "@/lib/seu-instalador.functions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronDown, History, Loader2, PackageCheck, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { useMovimentacoesItem } from "@/components/estoque/movimentacoes-item-dialog";
import { fetchAll, type Row as EquipRow, useEquipamentosCompletos, acharEquipamento, celulaPadrao } from "@/components/estoque/equip-chips-tab";
import { colunasEquipamento } from "@/lib/estoque-colunas";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import { SITUACOES, TRANSICOES, bloqueioLiberacao, chaveSerie, diasDesde, resumoPorModelo, rotuloSituacao, type Situacao } from "@/lib/disponibilidade";
import { hasChip } from "@/lib/estoque-kpis";
import { sincronizarComSeuInstalador } from "@/lib/disponibilidade-sync";
import { textoKit, useKitPorEquipamento } from "@/components/estoque/equip-chips-tab";

const db = supabase as any;

export type ItemDisponibilidade = {
  serie: string; equipamento_codigo: number | null; modelo: string | null; chip: string | null; situacao: Situacao;
  chamado_id: string | null; liberado_por: string | null; liberado_por_nome: string | null; liberado_em: string | null;
  observacao: string | null; origem: string; tecnico_nome: string | null; cliente_nome: string | null; situacao_desde: string;
};

export function useDisponibilidade(enabled = true) {
  return useQuery({
    queryKey: ["estoque-disponibilidade"],
    enabled,
    staleTime: 20_000,
    queryFn: async () => {
      const out: ItemDisponibilidade[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await db.from("estoque_disponibilidade").select("*").order("situacao_desde", { ascending: false }).range(de, de + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out;
    },
  });
}

/** Equipamento do espelho do GSystem pela série/IMEI. */
export function mapaEquipamentos(equips: EquipRow[]) {
  const m = new Map<string, EquipRow>();
  for (const e of equips) for (const id of [e.equipamento, e.serie]) if (id) m.set(chaveSerie(id), e);
  return m;
}

export function BadgeSituacao({ s }: { s: string }) {
  const c = SITUACOES.find((x) => x.key === s);
  return <Badge variant="outline" className={`text-[11px] ${c?.cor ?? ""}`}>{rotuloSituacao(s)}</Badge>;
}

export function DisponibilidadeTab() {
  const qc = useQueryClient();
  const { data: itens = [], isLoading } = useDisponibilidade();
  const { data: equips = [] } = useQuery({ queryKey: ["estoque-equip-chips"], queryFn: fetchAll, staleTime: 60_000 });
  const porSerie = useMemo(() => mapaEquipamentos(equips), [equips]);
  const { data: kitPorEquip = {} } = useKitPorEquipamento();
  const acessoriosDe = (i: ItemDisponibilidade) => {
    const cod = i.equipamento_codigo ?? porSerie.get(chaveSerie(i.serie))?.codigo;
    return cod != null ? textoKit(kitPorEquip[String(cod)]) : "";
  };
  const [fSit, setFSit] = useState<string>("ativos");
  const [fModelo, setFModelo] = useState("all");
  const [fOperador, setFOperador] = useState("all");
  const [q, setQ] = useState("");
  const [mudar, setMudar] = useState<{ item: ItemDisponibilidade; para: Situacao } | null>(null);
  const [historico, setHistorico] = useState<ItemDisponibilidade | null>(null);
  const mov = useMovimentacoesItem();
  const [liberarNovo, setLiberarNovo] = useState(false);
  const recarregar = () => qc.invalidateQueries({ queryKey: ["estoque-disponibilidade"] });
  // Devoluções para a base feitas no Seu Instalador entram como "Entregue na base" (ao abrir e pelo botão).
  const sincronizar = useServerFn(sincronizarDevolucoesSeuInstalador);
  const [buscando, setBuscando] = useState(false);
  const buscarDevolucoes = async (avisar: boolean) => {
    setBuscando(true);
    try {
      const r = await sincronizar();
      if (r.novas) toast.success(`${r.novas} equipamento(s) entregue(s) na base pelo Seu Instalador.`);
      else if (avisar) toast.info("Nenhuma devolução nova no Seu Instalador.");
      // Número cortado no Seu Instalador que não dá para casar sozinho com o número completo daqui.
      const pendentes = [
        ...(r.ambiguas ?? []).map((a) => `${a.equipamento} (mais de um termina assim: ${a.opcoes.join(", ")})`),
        ...(r.semCorrespondencia ?? []).map((s) => `${s} (nenhum equipamento daqui termina assim)`),
      ];
      if (pendentes.length)
        toast.warning(`Devolução recebida no Seu Instalador sem o número completo. Confira e lance à mão: ${pendentes.join("; ")}`, { duration: 15000 });
      if (r.novas) recarregar();
    } catch (e: any) {
      if (avisar) toast.error(e?.message ?? "Não foi possível consultar o Seu Instalador.");
    } finally {
      setBuscando(false);
    }
  };
  const jaBuscou = useRef(false);
  useEffect(() => {
    if (jaBuscou.current) return;
    jaBuscou.current = true;
    void buscarDevolucoes(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chipDe = (i: ItemDisponibilidade) => porSerie.get(chaveSerie(i.serie))?.raw?.Chip || i.chip || "";
  const modelos = useMemo(() => [...new Set(itens.map((i) => i.modelo).filter(Boolean) as string[])].sort(), [itens]);
  const operadores = useMemo(() => [...new Set(itens.map((i) => i.liberado_por_nome).filter(Boolean) as string[])].sort(), [itens]);
  const contagem = useMemo(() => Object.fromEntries(SITUACOES.map((s) => [s.key, itens.filter((i) => i.situacao === s.key).length])), [itens]);
  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return itens.filter((i) => {
      if (fSit === "ativos" ? ["instalado", "descarte"].includes(i.situacao) : fSit !== "all" && i.situacao !== fSit) return false;
      if (fModelo !== "all" && i.modelo !== fModelo) return false;
      if (fOperador !== "all" && i.liberado_por_nome !== fOperador) return false;
      if (t && !`${i.serie} ${i.modelo ?? ""} ${i.observacao ?? ""} ${i.tecnico_nome ?? ""} ${i.cliente_nome ?? ""}`.toLowerCase().includes(t)) return false;
      return true;
    });
  }, [itens, fSit, fModelo, fOperador, q]);
  // Lista com as colunas da Disponibilidade + todas as do equipamento (as mesmas da aba Equipamentos e Chips).
  const { porChave } = useEquipamentosCompletos();
  const colunas = useMemo<TableColumn<ItemDisponibilidade>[]>(() => [
    { id: "serie", label: "Série/IMEI", value: (i) => i.serie },
    { id: "modelo", label: "Modelo", value: (i) => i.modelo },
    { id: "chip", label: "Chip", value: (i) => chipDe(i) },
    { id: "acessorios", label: "Acessórios", value: (i) => acessoriosDe(i) },
    { id: "situacao", label: "Situação", value: (i) => rotuloSituacao(i.situacao) },
    { id: "ha", label: "Há (dias)", value: (i) => diasDesde(i.situacao_desde) },
    { id: "liberado_por", label: "Liberado por", value: (i) => i.liberado_por_nome },
    { id: "observacao", label: "Observação", value: (i) => i.observacao },
    { id: "origem", label: "Origem", value: (i) => (i.origem === "seu_instalador" ? `Seu Instalador${i.tecnico_nome ? ` · ${i.tecnico_nome}` : ""}` : "Laboratório") },
    ...colunasEquipamento<ItemDisponibilidade>((i) => acharEquipamento(porChave, [i.serie, i.equipamento_codigo]), {
      sem: ["equipamento", "modelo", "chip", "acessorios"],
      prefixo: "eq_",
      rotulos: { observacao: "Observação do equipamento", status: "Status no GSystem" },
    }),
    { id: "acoes", label: "Ações", value: () => "", data: false },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [porChave, porSerie, kitPorEquip]);
  const tabela = useTableColumns("estoque-disponibilidade-v1", colunas, filtrados);
  const linhas = tabela.filteredRows;
  const paginacao = usePagination(linhas, { storageKey: "estoque-disponibilidade", resetKeys: [tabela.filters, filtrados] });
  const resumo = useMemo(() => resumoPorModelo(itens.filter((i) => fOperador === "all" || i.liberado_por_nome === fOperador)), [itens, fOperador]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {SITUACOES.map((s) => (
          <button key={s.key} type="button" onClick={() => setFSit(fSit === s.key ? "ativos" : s.key)}
            className={`rounded-lg border p-2 text-left hover:bg-accent ${fSit === s.key ? "ring-2 ring-primary/40" : ""}`}>
            <div className="text-[11px] text-muted-foreground">{s.label}</div>
            <div className="text-xl font-semibold">{contagem[s.key] ?? 0}</div>
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Modelo</TableHead>
                <TableHead className="text-right">Disponível</TableHead>
                <TableHead className="text-right">Reservado</TableHead>
                <TableHead className="text-right">Em manutenção</TableHead>
                <TableHead className="text-right">Entregue na base</TableHead>
                <TableHead className="text-right">Com o técnico</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resumo.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center py-6 text-muted-foreground">Nenhum equipamento na disponibilidade ainda. Use Liberar equipamento.</TableCell></TableRow>
              ) : resumo.map((r) => (
                <TableRow key={r.modelo} className="cursor-pointer hover:bg-accent/50" onClick={() => setFModelo(fModelo === r.modelo ? "all" : r.modelo)}>
                  <TableCell className="font-medium">{r.modelo}</TableCell>
                  <TableCell className="text-right font-semibold text-emerald-700">{r.disponivel}</TableCell>
                  <TableCell className="text-right">{r.reservado}</TableCell>
                  <TableCell className="text-right">{r.em_manutencao}</TableCell>
                  <TableCell className="text-right">{r.entregue_base}</TableCell>
                  <TableCell className="text-right">{r.com_tecnico}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input className="pl-8" placeholder="Pesquisar série/IMEI, modelo, observação, técnico..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={fSit} onValueChange={setFSit}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ativos">Em estoque (sem instalados)</SelectItem>
            <SelectItem value="all">Todas as situações</SelectItem>
            {SITUACOES.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={fModelo} onValueChange={setFModelo}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Modelo" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos os modelos</SelectItem>{modelos.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={fOperador} onValueChange={setFOperador}>
          <SelectTrigger className="w-48"><SelectValue placeholder="Operador" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos os operadores</SelectItem>{operadores.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="outline" size="icon" title="Atualizar" onClick={recarregar}><RefreshCw className="h-4 w-4" /></Button>
        <Button variant="outline" onClick={() => buscarDevolucoes(true)} disabled={buscando}>
          {buscando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}Devoluções do Seu Instalador
        </Button>
        <Button onClick={() => setLiberarNovo(true)}><PackageCheck className="h-4 w-4 mr-1" />Liberar equipamento</Button>
      </div>

      <TableToolbar state={tabela} fileName="estoque-disponibilidade" count={linhas.length} />
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {tabela.visibleColumns.map((c) => (
                  <TableHead key={c.id} className={c.id === "acoes" ? "text-right" : undefined}><ColumnFilterHeader column={c} state={tabela} /></TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={tabela.visibleColumns.length || 1} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
              ) : linhas.length === 0 ? (
                <TableRow><TableCell colSpan={tabela.visibleColumns.length || 1} className="text-center py-8 text-muted-foreground">Nenhum equipamento.</TableCell></TableRow>
              ) : paginacao.linhas.map((i) => {
                const chip = chipDe(i);
                const cel: Record<string, React.ReactNode> = {
                  serie: <TableCell key="serie" className="font-mono text-xs">{i.serie}</TableCell>,
                  modelo: <TableCell key="modelo" className="text-xs">{i.modelo ?? "—"}</TableCell>,
                  chip: <TableCell key="chip" className="text-xs max-w-[160px] truncate" title={chip}>{chip || <span className="text-rose-600">Sem chip</span>}</TableCell>,
                  acessorios: <TableCell key="acessorios" className="text-xs max-w-[180px] truncate" title={acessoriosDe(i)}>{acessoriosDe(i) || "—"}</TableCell>,
                  situacao: <TableCell key="situacao"><BadgeSituacao s={i.situacao} /></TableCell>,
                  ha: <TableCell key="ha" className="text-xs whitespace-nowrap">{diasDesde(i.situacao_desde)} d</TableCell>,
                  liberado_por: <TableCell key="liberado_por" className="text-xs">{i.liberado_por_nome ?? "—"}{i.liberado_em ? <div className="text-[10px] text-muted-foreground">{new Date(i.liberado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</div> : null}</TableCell>,
                  observacao: <TableCell key="observacao" className="text-xs max-w-[220px] truncate" title={i.observacao ?? ""}>{i.observacao ?? "—"}</TableCell>,
                  acoes: (
                    <TableCell key="acoes" className="text-right whitespace-nowrap">
                      <Button size="icon" variant="ghost" className="h-7 w-7" title="Histórico" onClick={() => setHistorico(i)}><History className="h-3.5 w-3.5" /></Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button size="sm" variant="outline" className="h-7">Mudar <ChevronDown className="h-3 w-3 ml-1" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Passar para</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {TRANSICOES[i.situacao].filter((p) => p !== "reservado").map((p) => (
                            <DropdownMenuItem key={p} onSelect={() => setMudar({ item: i, para: p })}>{rotuloSituacao(p)}</DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  ),
                };
                return (
                  <TableRow key={i.serie} {...mov.linha({ titulo: i.serie, subtitulo: i.modelo, serie: i.serie, codigo: i.equipamento_codigo, chip: i.chip })}>
                    {tabela.visibleColumns.map((c) => cel[c.id] ?? celulaPadrao(c, i))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">Reserva para chamado é feita no painel de Liberação do Laboratório (Atendimentos). O que volta do campo passa obrigatoriamente por Em manutenção antes de ficar Disponível.</p>

      {mudar && <MudarSituacaoDialog item={mudar.item} para={mudar.para} chip={chipDe(mudar.item)} onClose={() => setMudar(null)} onDone={recarregar} />}
      {mov.dialog}
      {historico && <HistoricoDialog item={historico} onClose={() => setHistorico(null)} />}
      {liberarNovo && <LiberarNovoDialog equips={equips} itens={itens} onClose={() => setLiberarNovo(false)} onDone={recarregar} />}
    </div>
  );
}

function MudarSituacaoDialog({ item, para, chip, onClose, onDone }: { item: ItemDisponibilidade; para: Situacao; chip: string; onClose: () => void; onDone: () => void }) {
  const { user, profile } = useAuth();
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const bloqueio = para === "disponivel" ? bloqueioLiberacao(chip) : null;
  const salvar = async () => {
    if (bloqueio) return toast.error(bloqueio);
    setSalvando(true);
    const upd: Record<string, unknown> = { situacao: para, updated_at: new Date().toISOString(), observacao: obs.trim() || item.observacao };
    if (para === "disponivel") Object.assign(upd, { liberado_por: user?.id ?? null, liberado_por_nome: profile?.name ?? null, liberado_em: new Date().toISOString(), chamado_id: null, liberacao_item_id: null, chip: chip || null });
    if (para === "entregue_base" || para === "em_manutencao") Object.assign(upd, { chamado_id: null, liberacao_item_id: null });
    const { error } = await db.from("estoque_disponibilidade").update(upd).eq("serie", item.serie).eq("situacao", item.situacao);
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`${item.serie}: ${rotuloSituacao(para)}.`);
    void sincronizarComSeuInstalador([item.serie], para, obs.trim() || null);
    onDone();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{item.serie}: {rotuloSituacao(item.situacao)} → {rotuloSituacao(para)}</DialogTitle>
          <DialogDescription>{item.modelo ?? ""}</DialogDescription>
        </DialogHeader>
        {item.observacao && <div className="rounded-md border bg-muted/40 p-2 text-xs"><b>Observação atual:</b> {item.observacao}</div>}
        {bloqueio && <div className="rounded-md border border-rose-300 bg-rose-50 p-2 text-sm text-rose-800">{bloqueio}</div>}
        <div><Label>{para === "disponivel" ? "O que foi revisado (opcional)" : "Observação (opcional)"}</Label><Textarea rows={3} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando || !!bloqueio}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Confirmar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoricoDialog({ item, onClose }: { item: ItemDisponibilidade; onClose: () => void }) {
  const { data = [], isLoading } = useQuery({
    queryKey: ["estoque-disponibilidade-eventos", item.serie],
    queryFn: async () => {
      const { data, error } = await db.from("estoque_disponibilidade_eventos").select("*").eq("serie", item.serie).order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as any[];
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Histórico · {item.serie}</DialogTitle><DialogDescription>{item.modelo ?? ""}</DialogDescription></DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-2">
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : data.length === 0 ? <p className="text-sm text-muted-foreground">Sem histórico.</p> : data.map((e) => (
            <div key={e.id} className="text-sm border-l-2 pl-2">
              <div className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {e.user_nome ?? "—"}</div>
              <div>{e.de ? `${rotuloSituacao(e.de)} → ` : ""}<b>{rotuloSituacao(e.para)}</b></div>
              {e.observacao && <div className="text-xs text-muted-foreground whitespace-pre-wrap">{e.observacao}</div>}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Liberar equipamento novo (sem chamado): equipamento do GSystem com chip e sem placa, que ainda não está na disponibilidade. */
function LiberarNovoDialog({ equips, itens, onClose, onDone }: { equips: EquipRow[]; itens: ItemDisponibilidade[]; onClose: () => void; onDone: () => void }) {
  const { user, profile } = useAuth();
  const [busca, setBusca] = useState("");
  const [escolhidos, setEscolhidos] = useState<EquipRow[]>([]);
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const jaNaLista = useMemo(() => new Map(itens.map((i) => [chaveSerie(i.serie), i.situacao])), [itens]);
  const candidatos = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return equips.filter((e) => {
      const sit = jaNaLista.get(chaveSerie(e.equipamento ?? e.serie));
      if (sit && sit !== "instalado") return false;
      if (String(e.raw?.Status ?? "").toLowerCase().includes("vincul")) return false;
      if (t && !`${e.equipamento ?? ""} ${e.serie ?? ""} ${e.raw?.Modelo ?? ""}`.toLowerCase().includes(t)) return false;
      return true;
    }).slice(0, 40);
  }, [equips, busca, jaNaLista]);
  const alternar = (e: EquipRow) => setEscolhidos((l) => (l.some((x) => x.codigo === e.codigo) ? l.filter((x) => x.codigo !== e.codigo) : [...l, e]));
  const salvar = async () => {
    if (!confirm(`Liberar ${escolhidos.length} equipamento(s) na Disponibilidade Física?`)) return;
    const semChip = escolhidos.filter((e) => !hasChip(e.raw ?? {}));
    if (semChip.length) return toast.error(`Sem chip: ${semChip.map((e) => e.equipamento ?? e.serie).join(", ")}. Vincule o chip antes de liberar.`);
    setSalvando(true);
    const agora = new Date().toISOString();
    const linhas = escolhidos.map((e) => ({
      serie: String(e.equipamento ?? e.serie), equipamento_codigo: e.codigo, modelo: e.raw?.Modelo ?? null, chip: e.raw?.Chip ?? null,
      situacao: "disponivel", origem: "laboratorio", observacao: obs.trim() || null, chamado_id: null, liberacao_item_id: null,
      liberado_por: user?.id ?? null, liberado_por_nome: profile?.name ?? null, liberado_em: agora, updated_at: agora,
    }));
    const { error } = await db.from("estoque_disponibilidade").upsert(linhas, { onConflict: "serie" });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`${linhas.length} equipamento(s) liberado(s).`);
    void sincronizarComSeuInstalador(linhas.map((l) => l.serie), "disponivel", obs.trim() || null);
    onDone();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Liberar equipamento</DialogTitle>
          <DialogDescription>Equipamentos do estoque (sem placa) que ficam disponíveis para qualquer atividade. O chip é obrigatório.</DialogDescription>
        </DialogHeader>
        <Input placeholder="Pesquisar série/IMEI ou modelo..." value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
        <div className="max-h-64 overflow-y-auto rounded border divide-y">
          {candidatos.length === 0 ? <p className="p-2 text-xs text-muted-foreground">Nenhum equipamento encontrado.</p> : candidatos.map((e) => {
            const sel = escolhidos.some((x) => x.codigo === e.codigo);
            const chip = hasChip(e.raw ?? {});
            return (
              <button key={e.codigo} type="button" onClick={() => alternar(e)} className={`w-full text-left px-2 py-1.5 text-xs hover:bg-accent ${sel ? "bg-accent" : ""}`}>
                <span className="font-mono">{e.equipamento ?? e.serie}</span> · {e.raw?.Modelo ?? "—"} · {chip ? <span className="text-emerald-700">com chip</span> : <span className="text-rose-600">sem chip</span>}{sel ? " ✓" : ""}
              </button>
            );
          })}
        </div>
        {escolhidos.length > 0 && <p className="text-sm">{escolhidos.length} selecionado(s).</p>}
        <div><Label>Observação (opcional)</Label><Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando || escolhidos.length === 0}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Liberar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
