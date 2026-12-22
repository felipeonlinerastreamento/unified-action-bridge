import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TAMANHOS_PAGINA, type TamanhoPagina } from "@/lib/table-pagination";
import type { PaginationState } from "./use-pagination";
import { cn } from "@/lib/utils";

const ROTULO: Record<TamanhoPagina, string> = { "50": "50", "100": "100", todos: "Todos" };

/** Rodapé da tabela: "Exibir 50/100/Todos", "1–50 de 320" e Anterior/Próxima. */
export function TablePagination<T>({ state, className }: { state: PaginationState<T>; className?: string }) {
  const { tamanho, setTamanho, pagina, totalPaginas, inicio, fim, total, setPagina } = state;
  return (
    <div className={cn("flex flex-wrap items-center justify-end gap-2 border-t px-3 py-2 text-xs text-muted-foreground", className)}>
      <span>Exibir</span>
      <Select value={tamanho} onValueChange={(v) => setTamanho(v as TamanhoPagina)}>
        <SelectTrigger className="h-7 w-[90px]" aria-label="Linhas por página"><SelectValue /></SelectTrigger>
        <SelectContent>
          {TAMANHOS_PAGINA.map((t) => <SelectItem key={t} value={t}>{ROTULO[t]}</SelectItem>)}
        </SelectContent>
      </Select>
      <span>{total ? `${inicio.toLocaleString("pt-BR")}–${fim.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}` : "0 de 0"}</span>
      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Página anterior" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span>Página {pagina + 1} de {totalPaginas}</span>
      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Próxima página" disabled={pagina >= totalPaginas - 1} onClick={() => setPagina(pagina + 1)}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}
