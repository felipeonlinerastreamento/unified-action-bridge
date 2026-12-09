import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import {
  cliqueEmControle, deEntradas, deSituacao, deVinculos, filtroVinculos, juntarMovimentacoes,
  type ItemRef, type Movimentacao,
} from "@/lib/estoque-movimentacoes";

const db = supabase as any;
const LIMITE = 30;

const COR: Record<Movimentacao["origem"], string> = {
  vinculo: "border-amber-400",
  situacao: "border-sky-400",
  entrada: "border-emerald-400",
};

/** Janela com as últimas movimentações de um item do estoque (usada em todas as abas). */
export function MovimentacoesItemDialog({ item, onClose }: { item: ItemRef | null; onClose: () => void }) {
  const filtro = item ? filtroVinculos(item) : null;
  const serie = String(item?.serie ?? "").trim();
  const acessorioId = String(item?.acessorioId ?? "").trim();

  const { data = [], isLoading, error } = useQuery({
    enabled: !!item,
    queryKey: ["estoque-movimentacoes-item", filtro, serie, acessorioId],
    queryFn: async () => {
      const [v, s, e] = await Promise.all([
        filtro
          ? db.from("gsystem_vinculos_historico").select("*").or(filtro).order("created_at", { ascending: false }).limit(LIMITE)
          : Promise.resolve({ data: [] }),
        serie
          ? db.from("estoque_disponibilidade_eventos").select("*").eq("serie", serie).order("created_at", { ascending: false }).limit(LIMITE)
          : Promise.resolve({ data: [] }),
        acessorioId
          ? db.from("accessory_entradas").select("*").eq("accessory_id", acessorioId).order("criado_em", { ascending: false }).limit(LIMITE)
          : Promise.resolve({ data: [] }),
      ]);
      const erro = v.error || s.error || e.error;
      if (erro) throw erro;
      return juntarMovimentacoes([deVinculos(v.data), deSituacao(s.data), deEntradas(e.data)], LIMITE);
    },
  });

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Últimas movimentações · {item?.titulo}</DialogTitle>
          <DialogDescription>{item?.subtitulo || "Vínculos, chips, kit, situação física e entradas, da mais recente para a mais antiga."}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] overflow-y-auto space-y-2 pr-1">
          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
          ) : error ? (
            <p className="text-sm text-destructive">Não foi possível carregar as movimentações.</p>
          ) : data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma movimentação registrada para este item.</p>
          ) : (
            data.map((m) => (
              <div key={m.id} className={`text-sm border-l-2 pl-3 py-0.5 ${COR[m.origem]}`}>
                <div className="text-xs text-muted-foreground">
                  {m.data ? new Date(m.data).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"} · {m.usuario || "Sistema"}
                </div>
                <div className="font-medium flex items-center gap-2">
                  {m.tipo}
                  {m.falhou && <Badge variant="destructive" className="text-[10px] px-1.5 py-0">Falhou</Badge>}
                </div>
                {m.detalhe && <div className="text-xs text-muted-foreground whitespace-pre-wrap">{m.detalhe}</div>}
              </div>
            ))
          )}
        </div>
        {data.length >= LIMITE && <p className="text-xs text-muted-foreground">Mostrando as {LIMITE} mais recentes. O restante está na aba Histórico.</p>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Liga o clique da linha à janela de movimentações.
 * Uso: const mov = useMovimentacoesItem(); <TableRow {...mov.linha(ref)}> … {mov.dialog}
 */
export function useMovimentacoesItem() {
  const [item, setItem] = useState<ItemRef | null>(null);
  return {
    abrir: setItem,
    linha: (ref: ItemRef) => ({
      className: "cursor-pointer hover:bg-accent/40",
      title: "Clique para ver as últimas movimentações",
      onClick: (e: React.MouseEvent<HTMLTableRowElement>) => {
        if (cliqueEmControle(e.target, e.currentTarget)) return;
        setItem(ref);
      },
    }),
    dialog: <MovimentacoesItemDialog item={item} onClose={() => setItem(null)} />,
  };
}
