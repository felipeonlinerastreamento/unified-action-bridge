// Painel de Liberação do Laboratório: ao liberar o item do chamado, escolher os equipamentos disponíveis
// (Estoque › Disponibilidade Física), que ficam reservados para o chamado.
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { useDisponibilidade } from "@/components/estoque/disponibilidade-tab";

/** Pontos de semelhança entre o nome do item pedido e o modelo do equipamento. */
function semelhanca(item: string, modelo: string | null): number {
  const n = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((p) => p.length >= 2);
  const m = new Set(n(modelo ?? ""));
  return n(item).filter((p) => m.has(p)).length;
}

export function ReservarEquipamentosDialog({
  itemNome, quantidade, onClose, onConfirmar,
}: {
  itemNome: string;
  quantidade: number;
  onClose: () => void;
  onConfirmar: (series: string[]) => Promise<void>;
}) {
  const { data: itens = [], isLoading } = useDisponibilidade();
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const disponiveis = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return itens
      .filter((i) => i.situacao === "disponivel")
      .filter((i) => !t || `${i.serie} ${i.modelo ?? ""}`.toLowerCase().includes(t))
      .sort((a, b) => semelhanca(itemNome, b.modelo) - semelhanca(itemNome, a.modelo) || a.situacao_desde.localeCompare(b.situacao_desde));
  }, [itens, busca, itemNome]);
  const alternar = (s: string) => setSel((l) => (l.includes(s) ? l.filter((x) => x !== s) : l.length >= quantidade ? l : [...l, s]));
  const confirmar = async (series: string[]) => {
    setSalvando(true);
    try { await onConfirmar(series); onClose(); } finally { setSalvando(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Liberar {quantidade}x {itemNome}</DialogTitle>
          <DialogDescription>Escolha os equipamentos disponíveis. Eles ficam reservados para este chamado na Disponibilidade Física.</DialogDescription>
        </DialogHeader>
        <Input placeholder="Pesquisar série/IMEI ou modelo..." value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
        <div className="max-h-64 overflow-y-auto rounded border divide-y">
          {isLoading ? <div className="p-3 flex justify-center"><Loader2 className="h-4 w-4 animate-spin" /></div>
            : disponiveis.length === 0 ? <p className="p-2 text-xs text-muted-foreground">Nenhum equipamento disponível. Libere em Estoque › Disponibilidade Física.</p>
            : disponiveis.slice(0, 60).map((i) => (
              <button key={i.serie} type="button" onClick={() => alternar(i.serie)} className={`w-full text-left px-2 py-1.5 text-xs hover:bg-accent ${sel.includes(i.serie) ? "bg-accent" : ""}`}>
                <span className="font-mono">{i.serie}</span> · {i.modelo ?? "—"} · liberado por {i.liberado_por_nome ?? "—"}{sel.includes(i.serie) ? " ✓" : ""}
              </button>
            ))}
        </div>
        <p className="text-sm">{sel.length} de {quantidade} escolhido(s).</p>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={() => { if (confirm(`Liberar ${quantidade}x ${itemNome} sem vincular equipamento?`)) void confirmar([]); }} disabled={salvando} title="Para acessório ou item que não é equipamento">Liberar sem equipamento</Button>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Cancelar</Button>
          <Button onClick={() => { if (confirm(`Liberar e reservar ${sel.join(", ")} para este chamado?`)) void confirmar(sel); }} disabled={salvando || sel.length === 0}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Liberar e reservar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
