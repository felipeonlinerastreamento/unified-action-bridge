import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBRL } from "@/lib/finance";
import { placasDoClienteFn } from "@/lib/gsystem-placas.functions";

/** Ficha do cliente: placas com plano e mensalidade do GSystem. Só aparece para quem tem acesso ao Financeiro. */
export function PlacasDoCliente({ gsystemKey, nome }: { gsystemKey: string | null; nome: string }) {
  const ler = useServerFn(placasDoClienteFn);
  const q = useQuery({
    queryKey: ["posvenda-placas", gsystemKey, nome],
    queryFn: () => ler({ data: { gsystemKey, nome } }),
    staleTime: 10 * 60_000,
    retry: false,
  });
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
          <Table>
            <TableHeader><TableRow><TableHead>Placa</TableHead><TableHead>Plano</TableHead><TableHead className="text-right">Mensalidade</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {q.data.placas.map((p) => (
                <TableRow key={p.placa} className={/inativ|cancel|exclu|desativ/i.test(p.status ?? "") ? "text-muted-foreground" : undefined}>
                  <TableCell className="font-mono">{p.placa}</TableCell>
                  <TableCell>{p.plano ?? "—"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{p.mensalidade != null ? formatBRL(p.mensalidade) : "—"}</TableCell>
                  <TableCell>{p.status ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      )}
      {q.data?.permitido && !q.data.completo && <div className="text-xs text-muted-foreground">A leitura do GSystem passou do tempo; pode faltar placa.</div>}
    </div>
  );
}
