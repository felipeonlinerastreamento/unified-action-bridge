// Diagnóstico de um chip Kore (Estoque › Chips, Configurações › Integrações e Central › Ações pela placa): cadastro, conexão, bloqueios,
// sessões de dados de hoje e ontem, histórico de ações e bloquear/desbloquear (só admin/gestor, com motivo).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RefreshCw, Lock, Unlock, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { acaoChipKore, diagnosticoChipKore } from "@/lib/kore.functions";
import { ACOES_KORE, dataKore, rotuloConexaoKore, rotuloStatusKore, type AcaoKore } from "@/lib/kore";

const dataHora = (v: string | null | undefined) => {
  const iso = dataKore(v);
  return iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : v || "—";
};
const duracao = (s: number | null) => (s == null ? "—" : s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

type Sessao = { inicio: string | null; fim: string | null; duracao: number | null; total: string | number | null; apn: string | null; tecnologia: string | null };
const diaDe = (v: string | null) => { const iso = dataKore(v); return iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : null; };
const diaBR = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);
const COLUNAS_SESSAO: TableColumn<Sessao>[] = [
  { id: "inicio", label: "Início", value: (s) => diaDe(s.inicio), kind: "date", optionLabel: diaBR },
  { id: "fim", label: "Fim", value: (s) => diaDe(s.fim), kind: "date", optionLabel: diaBR },
  { id: "duracao", label: "Duração (s)", value: (s) => s.duracao, kind: "number" },
  { id: "total", label: "Total", value: (s) => (s.total == null ? null : String(s.total)) },
  { id: "apn", label: "APN", value: (s) => s.apn },
  { id: "tecnologia", label: "Tecnologia", value: (s) => s.tecnologia },
];

function SessoesKore({ sessoes, iccid }: { sessoes: Sessao[]; iccid: string }) {
  const tabela = useTableColumns("chip-kore-sessoes", COLUNAS_SESSAO, sessoes);
  return (
    <div className="space-y-2">
      <TableToolbar state={tabela} fileName={`sessoes-kore-${iccid}`} count={tabela.filteredRows.length} />
      <div className="overflow-x-auto rounded border">
        <Table>
          <TableHeader><TableRow>
            {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs whitespace-nowrap"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
          </TableRow></TableHeader>
          <TableBody>
            {tabela.filteredRows.map((s, i) => (
              <TableRow key={i}>
                {tabela.visibleColumns.map((c) => (
                  <TableCell key={c.id} className="text-xs p-1.5">
                    {c.id === "inicio" ? dataHora(s.inicio) : c.id === "fim" ? dataHora(s.fim) : c.id === "duracao" ? duracao(s.duracao) : String(c.value(s) ?? "—")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {!tabela.filteredRows.length && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-center text-xs text-muted-foreground py-3">Nenhuma sessão com esses filtros.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function ChipKoreDialog({ iccid, placa, placasSugeridas = [], onClose }: {
  iccid?: string | null; placa?: string | null; placasSugeridas?: string[]; onClose: () => void;
}) {
  const diagnostico = useServerFn(diagnosticoChipKore);
  const executar = useServerFn(acaoChipKore);
  const [alvo, setAlvo] = useState<{ iccid?: string; placa?: string } | null>(iccid ? { iccid } : placa ? { placa } : null);
  const [digitado, setDigitado] = useState(placa ?? "");
  const q = useQuery({ queryKey: ["chip-kore", alvo], enabled: !!alvo, retry: false, staleTime: 0, queryFn: () => diagnostico({ data: alvo! }) });
  const d = q.data as any;
  const iccidAtual: string = d?.iccid ?? iccid ?? "";
  const buscar = (v: string) => {
    const t = v.trim();
    if (!t) return;
    setAlvo(/^\d[\d\s]{14,}$/.test(t) ? { iccid: t.replace(/\D/g, "") } : { placa: t.toUpperCase() });
  };
  const sim = d?.sim ?? {};
  const [acao, setAcao] = useState<AcaoKore | null>(null);
  const [motivo, setMotivo] = useState("");
  const [tipoBloqueio, setTipoBloqueio] = useState<"administrativo" | "financeiro">("administrativo");
  const [enviando, setEnviando] = useState(false);

  const confirmar = async () => {
    if (!acao) return;
    setEnviando(true);
    try {
      const r = await executar({ data: { iccid: iccidAtual, acao, motivo, tipoBloqueio } });
      toast.success(r.detalhe);
      setAcao(null); setMotivo("");
      q.refetch();
    } catch (e: any) { toast.error(e?.message ?? "Falha na Kore."); }
    finally { setEnviando(false); }
  };

  const bloqueado = sim.status === "bloqueado";
  const linhas: [string, any][] = d?.encontrado ? [
    ["Linha (MSISDN)", sim.msisdn],
    ["Situação", rotuloStatusKore(sim.status, sim.suspensao)],
    ["Motivo do bloqueio", sim.motivo_bloqueio],
    ["Conexão", rotuloConexaoKore(sim.conexao === "nunca_conecto" ? "nunca_conectou" : sim.conexao)],
    ["Último acesso", dataHora(sim.ultimo_acesso)],
    ["Ativação (HLR)", dataHora(sim.data_hlr)],
    ["Operadora / rede", [sim.operadora, sim.rede].filter(Boolean).join(" · ")],
    ["Tecnologia", sim.tecnologia],
    ["Última APN", sim.ultima_apn],
    ["Consumo do mês", sim.servicos?.dados?.consumo ?? sim.consumo],
    ["Produto / modalidade", [sim.produto, sim.modalidade].filter(Boolean).join(" · ")],
    ["Bloqueio funcional / administrativo", `${sim.bloqueio_funcional ? "sim" : "não"} / ${sim.bloqueio_administrativo ? "sim" : "não"}`],
  ] : [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chip Kore {iccidAtual}</DialogTitle>
          <DialogDescription>Situação do chip direto na Kore (Saitro).</DialogDescription>
        </DialogHeader>
        {!iccid && (
          <div className="space-y-2">
            <Label>Placa ou ICCID</Label>
            <div className="flex gap-2">
              <Input value={digitado} onChange={(e) => setDigitado(e.target.value)} onKeyDown={(e) => e.key === "Enter" && buscar(digitado)}
                placeholder="ABC1D23 ou 8955…" className="font-mono max-w-xs" />
              <Button variant="outline" onClick={() => buscar(digitado)}><Search className="h-4 w-4 mr-1" />Consultar</Button>
            </div>
            {placasSugeridas.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {placasSugeridas.map((p) => (
                  <Button key={p} size="sm" variant="outline" className="h-7 font-mono" onClick={() => { setDigitado(p); buscar(p); }}>{p}</Button>
                ))}
              </div>
            )}
          </div>
        )}
        {q.isFetching && !d && <div className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Consultando a Kore…</div>}
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {d && !d.encontrado && <p className="text-sm">{d.motivo}</p>}
        {d?.encontrado && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={bloqueado || sim.suspensao ? "destructive" : "outline"}>{rotuloStatusKore(sim.status, sim.suspensao)}</Badge>
              <Badge variant={sim.conexao === "online" ? "default" : "secondary"}>{rotuloConexaoKore(sim.conexao === "nunca_conecto" ? "nunca_conectou" : sim.conexao)}</Badge>
              <Button size="sm" variant="ghost" onClick={() => q.refetch()} disabled={q.isFetching}><RefreshCw className="h-4 w-4 mr-1" />Atualizar</Button>
              {d.pode?.gerir && (bloqueado
                ? <Button size="sm" variant="outline" onClick={() => setAcao("desbloquear")}><Unlock className="h-4 w-4 mr-1" />{ACOES_KORE.desbloquear.rotulo}</Button>
                : <Button size="sm" variant="outline" onClick={() => setAcao("bloquear")}><Lock className="h-4 w-4 mr-1" />{ACOES_KORE.bloquear.rotulo}</Button>)}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              {linhas.flatMap(([k, v]) => [<dt key={`k-${k}`} className="text-muted-foreground">{k}</dt>, <dd key={`v-${k}`}>{v || "—"}</dd>])}
            </dl>
            <div>
              <div className="font-medium mb-1">Sessões de dados (hoje e ontem)</div>
              {d.erroSessoes && <p className="text-xs text-destructive">{d.erroSessoes}</p>}
              {d.sessoes.length === 0 ? <p className="text-muted-foreground">Nenhuma sessão de dados.</p> : (
                <SessoesKore sessoes={d.sessoes as Sessao[]} iccid={iccidAtual} />
              )}
            </div>
            {d.historico.length > 0 && (
              <div>
                <div className="font-medium mb-1">Ações pelo Gestão</div>
                <ul className="space-y-1 text-xs">
                  {d.historico.map((h: any, i: number) => (
                    <li key={i}>
                      {new Date(h.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · {h.acao === "bloquear" ? "Bloqueio" : "Desbloqueio"}
                      {h.ok ? "" : " (falhou)"} · {h.motivo}{h.detalhe ? ` — ${h.detalhe}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        <AlertDialog open={!!acao} onOpenChange={(o) => !o && setAcao(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{acao ? ACOES_KORE[acao].rotulo : ""}</AlertDialogTitle>
              <AlertDialogDescription>{acao ? ACOES_KORE[acao].aviso : ""} Fica registrado com seu nome.</AlertDialogDescription>
            </AlertDialogHeader>
            {acao === "bloquear" && (
              <div className="space-y-1">
                <Label>Tipo de bloqueio</Label>
                <Select value={tipoBloqueio} onValueChange={(v) => setTipoBloqueio(v as any)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="administrativo">Administrativo</SelectItem><SelectItem value="financeiro">Financeiro</SelectItem></SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1">
              <Label>Motivo</Label>
              <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={enviando}>Cancelar</AlertDialogCancel>
              <AlertDialogAction disabled={enviando || motivo.trim().length < 5} onClick={(e) => { e.preventDefault(); confirmar(); }}>
                {enviando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Confirmar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
