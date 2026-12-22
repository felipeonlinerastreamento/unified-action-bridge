import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBRL } from "@/lib/finance";
import { placasDoClienteFn } from "@/lib/gsystem-placas.functions";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

/** Ficha do cliente: placas com plano e mensalidade do GSystem. Só aparece para quem tem acesso ao Financeiro. */
export function PlacasDoCliente({ gsystemKey, nome }: { gsystemKey: string | null; nome: string }) {
  const ler = useServerFn(placasDoClienteFn);
  const q = useQuery({
    queryKey: ["posvenda-placas", gsystemKey, nome],
    queryFn: () => ler({ data: { gsystemKey, nome } }),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const placas = useMemo(() => (q.data?.permitido ? q.data.placas : []), [q.data]);
  type Placa = (typeof placas)[number];
  const colunas = useMemo<TableColumn<Placa>[]>(() => [
    { id: "placa", label: "Placa", value: (p) => p.placa },
    { id: "plano", label: "Plano", value: (p) => p.plano ?? "" },
    { id: "mensalidade", label: "Mensalidade", kind: "number", value: (p) => p.mensalidade ?? null },
    { id: "status", label: "Status", value: (p) => p.status ?? "" },
  ], []);
  const tabela = useTableColumns("posvenda-placas", colunas, placas);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "posvenda-placas", resetKeys: [tabela.filters, gsystemKey, nome] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;
  if (q.data && !q.data.permitido) return null;
  return (
    <div className="rounded-md border p-3 text-sm space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">Placas, plano e mensalidade (GSystem)</div>
        {q.data?.permitido && <div className="text-muted-foreground">{q.data.qtd_ativas} ativa(s) · {formatBRL(q.data.total_mensal_ativas)}/mês</div>}
      </div>
      {q.isLoading && <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Lendo no GSystem…</div>}
      {q.isError && <div className="text-destructive">Não deu para ler no GSystem agora.</div>}
      {q.data?.permitido && (
        q.data.placas.length === 0 ? <div className="text-muted-foreground">Nenhuma placa encontrada para este cliente no GSystem.</div> : (
          <div className="space-y-2">
          <TableToolbar state={tabela} fileName="placas-do-cliente" semColunas count={tabela.filteredRows.length} />
          <Table>
            <TableHeader><TableRow><TableHead>{th("placa")}</TableHead><TableHead>{th("plano")}</TableHead><TableHead className="text-right">{th("mensalidade")}</TableHead><TableHead>{th("status")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {tabela.filteredRows.length === 0 && (
                <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Nenhuma placa com esses filtros.</TableCell></TableRow>
              )}
              {paginacao.linhas.map((p) => (
                <TableRow key={p.placa} className={/inativ|cancel|exclu|desativ/i.test(p.status ?? "") ? "text-muted-foreground" : undefined}>
                  <TableCell className="font-mono">{p.placa}</TableCell>
                  <TableCell>{p.plano ?? "—"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{p.mensalidade != null ? formatBRL(p.mensalidade) : "—"}</TableCell>
                  <TableCell>{p.status ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
          </div>
        )
      )}
      {q.data?.permitido && !q.data.completo && <div className="text-xs text-muted-foreground">A leitura do GSystem passou do tempo; pode faltar placa.</div>}
    </div>
  );
}
