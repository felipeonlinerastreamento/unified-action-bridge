// Cadastro do fornecedor do chip por faixa de ICCID (Estoque › Equipamentos & Chips).
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { faixasEncontradas } from "@/lib/chip-fornecedor";

const db = supabase as any;

export function useFornecedoresChip() {
  return useQuery({
    queryKey: ["estoque-chip-fornecedores"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("estoque_chip_fornecedores").select("prefixo, fornecedor");
      if (error) throw error;
      return Object.fromEntries(((data || []) as any[]).map((x) => [x.prefixo, x.fornecedor])) as Record<string, string>;
    },
  });
}

export function ChipFornecedoresDialog({ aberto, onFechar, chips, mapa }: { aberto: boolean; onFechar: () => void; chips: unknown[]; mapa: Record<string, string> }) {
  const qc = useQueryClient();
  const faixas = useMemo(() => faixasEncontradas(chips), [chips]);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (!aberto) return;
    const v: Record<string, string> = {};
    for (const f of faixas) v[f.prefixo] = mapa[f.prefixo] ?? "";
    setValores(v);
  }, [aberto, faixas, mapa]);

  const salvar = async () => {
    setSalvando(true);
    try {
      const gravar = Object.entries(valores).filter(([p, n]) => n.trim() && n.trim() !== (mapa[p] ?? "")).map(([prefixo, n]) => ({ prefixo, fornecedor: n.trim().slice(0, 80), updated_at: new Date().toISOString() }));
      const apagar = Object.entries(valores).filter(([p, n]) => !n.trim() && mapa[p]).map(([p]) => p);
      if (gravar.length) {
        const { error } = await db.from("estoque_chip_fornecedores").upsert(gravar, { onConflict: "prefixo" });
        if (error) throw new Error(error.message);
      }
      if (apagar.length) {
        const { error } = await db.from("estoque_chip_fornecedores").delete().in("prefixo", apagar);
        if (error) throw new Error(error.message);
      }
      toast.success("Fornecedores salvos.");
      await qc.invalidateQueries({ queryKey: ["estoque-chip-fornecedores"] });
      onFechar();
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && !salvando && onFechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Fornecedor do chip</DialogTitle>
          <DialogDescription>
            O GSystem não informa o fornecedor do chip. Informe o fornecedor de cada faixa de ICCID (6 primeiros dígitos); vale para todos os chips da faixa.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] overflow-y-auto space-y-2">
          {faixas.length === 0 && <p className="text-sm text-muted-foreground">Nenhum chip com ICCID encontrado.</p>}
          {faixas.map((f) => (
            <div key={f.prefixo} className="flex items-center gap-2">
              <div className="w-32 shrink-0">
                <div className="font-mono text-sm">{f.prefixo}…</div>
                <div className="text-[11px] text-muted-foreground">{f.qtd} chip(s)</div>
              </div>
              <Input
                value={valores[f.prefixo] ?? ""}
                maxLength={80}
                placeholder="Ex.: Claro, Vivo, Arqia"
                onChange={(e) => setValores((v) => ({ ...v, [f.prefixo]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onFechar} disabled={salvando}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
