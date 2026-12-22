import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ImportReport, UserMapping } from "@/lib/gamif-import";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

type LinhaTabela = ImportReport["tables"][number];
type LinhaSaldo = ImportReport["balances"][number];
const situacaoSaldo = (b: LinhaSaldo) => (b.status === "ligado" ? "ligado" : `${b.status} (guardado)`);

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

/** Importação encerrada na virada: mostra só o relatório histórico e os excluídos. */
export function ImportacaoTop() {
  const { data: last } = useQuery({
    queryKey: ["gamif-import-last"],
    queryFn: async () => {
      const { data } = await supabase.from("gamif_import_runs").select("report, created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
      return (data?.report ?? null) as ImportReport | null;
    },
  });
  const { data: excluded = [] } = useQuery({
    queryKey: ["gamif-import-exclusions"],
    queryFn: async () => {
      const { data } = await supabase.from("gamif_import_exclusions").select("legacy_id, name").order("name");
      return data ?? [];
    },
  });
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Importação do TOP Gamific (encerrada)</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">A migração terminou e a importação foi desativada. O TOP Gamific ficou só para consulta; daqui em diante tudo é lançado aqui na Gamificação.</p>
          {last && <p className="text-muted-foreground">Última importação: {fmt(last.ran_at)} · dados do TOP de {fmt(last.exported_at)}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2">Excluídos da gamificação<Badge variant="outline">{excluded.length}</Badge></CardTitle></CardHeader>
        <CardContent className="text-sm space-y-1">
          <p className="text-xs text-muted-foreground">Pessoas vindas do TOP que ficaram fora da gamificação. As tarefas delas foram mantidas, sem vínculo com essas pessoas.</p>
          <p>{excluded.length ? excluded.map((x) => x.name ?? x.legacy_id).join(" · ") : "Nenhum."}</p>
        </CardContent>
      </Card>
      {last && <Relatorio r={last} />}
    </div>
  );
}

function Pessoas({ title, list, variant }: { title: string; list: UserMapping[]; variant: "default" | "secondary" | "destructive" }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2">{title}<Badge variant={variant}>{list.length}</Badge></CardTitle></CardHeader>
      <CardContent className="text-sm divide-y">
        {list.length === 0 && <p className="text-muted-foreground">Nenhum.</p>}
        {list.map((m) => (
          <div key={m.legacyId} className="py-1.5">
            <div>{m.name}</div>
            <div className="text-xs text-muted-foreground">{m.email ?? "sem e-mail"} · {m.reason}</div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Relatorio({ r }: { r: ImportReport }) {
  const diffs = r.balances.filter((b) => !b.ok).length;
  const colunasT = useMemo<TableColumn<LinhaTabela>[]>(() => [
    { id: "tabela", label: "Tabela do TOP", value: (t) => t.table },
    { id: "top", label: "TOP", value: (t) => t.top, kind: "number" },
    { id: "gs", label: "Gestão Online", value: (t) => t.gs, kind: "number" },
    { id: "obs", label: "Observação", value: (t) => t.note },
  ], []);
  const tabelaT = useTableColumns("gamif-import-tabelas", colunasT, r.tables);
  const paginacaoT = usePagination(tabelaT.filteredRows, { storageKey: "gamif-import-tabelas", resetKeys: [tabelaT.filters, r] });
  const thT = (id: string) => <ColumnFilterHeader column={colunasT.find((c) => c.id === id)!} state={tabelaT} />;
  const colunasS = useMemo<TableColumn<LinhaSaldo>[]>(() => [
    { id: "pessoa", label: "Pessoa", value: (b) => (b.gsName && b.gsName !== b.name ? `${b.name} (${b.gsName})` : b.name) },
    { id: "situacao", label: "Situação", value: situacaoSaldo },
    { id: "topCoins", label: "Moedas TOP", value: (b) => b.topCoins, kind: "number" },
    { id: "gsCoins", label: "Moedas Gestão Online", value: (b) => b.gsCoins, kind: "number" },
    { id: "topXp", label: "XP TOP", value: (b) => b.topXp, kind: "number" },
    { id: "gsXp", label: "XP Gestão Online", value: (b) => b.gsXp, kind: "number" },
    { id: "ajuste", label: "Ajuste da migração", value: (b) => b.adjustmentCoins, kind: "number" },
  ], []);
  const tabelaS = useTableColumns("gamif-import-saldos", colunasS, r.balances);
  const paginacaoS = usePagination(tabelaS.filteredRows, { storageKey: "gamif-import-saldos", resetKeys: [tabelaS.filters, r] });
  const thS = (id: string) => <ColumnFilterHeader column={colunasS.find((c) => c.id === id)!} state={tabelaS} />;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Pessoas title="Ligados" list={r.users.linked} variant="default" />
        <Pessoas title="Pendentes" list={r.users.pending} variant="secondary" />
        <Pessoas title="Duplicados" list={r.users.duplicates} variant="destructive" />
      </div>
      {r.unmatchedSquads.length > 0 && (
        <p className="text-sm text-muted-foreground">Squads sem setor correspondente no Gestão Online: {r.unmatchedSquads.join(", ")}.</p>
      )}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Contagem por tabela (TOP x Gestão Online)</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <TableToolbar state={tabelaT} fileName="importacao-top-tabelas" count={tabelaT.filteredRows.length} semColunas />
          <Table>
            <TableHeader><TableRow><TableHead>{thT("tabela")}</TableHead><TableHead className="text-right">{thT("top")}</TableHead><TableHead className="text-right">{thT("gs")}</TableHead><TableHead>{thT("obs")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {tabelaT.filteredRows.length === 0 && <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground py-6">Nenhuma linha com esses filtros.</TableCell></TableRow>}
              {paginacaoT.linhas.map((t) => (
                <TableRow key={t.table}>
                  <TableCell className="font-mono text-xs">{t.table}</TableCell>
                  <TableCell className="text-right">{t.top}</TableCell>
                  <TableCell className={`text-right ${t.gs !== null && t.gs < t.top - (t.excluded ?? 0) && t.table !== "platform_settings" ? "text-destructive font-medium" : ""}`}>{t.gs ?? "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{t.note}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination state={paginacaoT} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2">Saldo por pessoa (TOP x Gestão Online){diffs === 0 ? <Badge>todos iguais</Badge> : <Badge variant="destructive">{diffs} diferente(s)</Badge>}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <TableToolbar state={tabelaS} fileName="importacao-top-saldos" count={tabelaS.filteredRows.length} semColunas />
          <Table>
            <TableHeader><TableRow><TableHead>{thS("pessoa")}</TableHead><TableHead>{thS("situacao")}</TableHead><TableHead className="text-right">{thS("topCoins")}</TableHead><TableHead className="text-right">{thS("gsCoins")}</TableHead><TableHead className="text-right">{thS("topXp")}</TableHead><TableHead className="text-right">{thS("gsXp")}</TableHead><TableHead className="text-right">{thS("ajuste")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {tabelaS.filteredRows.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-sm text-muted-foreground py-6">Nenhuma pessoa com esses filtros.</TableCell></TableRow>}
              {paginacaoS.linhas.map((b) => (
                <TableRow key={`${b.name}-${b.email}`}>
                  <TableCell>{b.name}{b.gsName && b.gsName !== b.name ? <span className="text-xs text-muted-foreground"> ({b.gsName})</span> : null}</TableCell>
                  <TableCell><Badge variant={b.status === "ligado" ? "default" : "secondary"}>{situacaoSaldo(b)}</Badge></TableCell>
                  <TableCell className="text-right">{b.topCoins}</TableCell>
                  <TableCell className={`text-right ${b.topCoins !== b.gsCoins ? "text-destructive font-medium" : ""}`}>{b.gsCoins}</TableCell>
                  <TableCell className="text-right">{b.topXp}</TableCell>
                  <TableCell className={`text-right ${b.topXp !== b.gsXp ? "text-destructive font-medium" : ""}`}>{b.gsXp}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{b.adjustmentCoins > 0 ? `+${b.adjustmentCoins}` : b.adjustmentCoins}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination state={paginacaoS} />
        </CardContent>
      </Card>
    </div>
  );
}
