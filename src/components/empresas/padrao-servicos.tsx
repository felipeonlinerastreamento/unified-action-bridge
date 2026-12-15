// Padrão de serviços da empresa: itens de Configurações › Encaminhamento › Liberação de Equipamento, cada um
// com a sua observação. Linhas antigas (texto livre, sem item) aparecem para encaixar num item.

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLiberacaoCatalog } from "@/hooks/use-liberacao-equipamento";

export type PadraoServico = {
  id: string;
  liberacao_item_id?: string | null;
  name: string;
  description: string;
  position: number;
  _isNew?: boolean;
  _deleted?: boolean;
};

export function PadraoServicosEmpresa({ itens, onChange }: { itens: PadraoServico[]; onChange: (f: (prev: PadraoServico[]) => PadraoServico[]) => void }) {
  const { data: catalogo = [], isLoading } = useLiberacaoCatalog();
  const alterar = (id: string, patch: Partial<PadraoServico>) =>
    onChange((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const remover = (id: string) =>
    onChange((prev) => prev.flatMap((t) => (t.id !== id ? [t] : t._isNew ? [] : [{ ...t, _deleted: true }])));
  const escolher = (id: string, itemId: string) => {
    const item = catalogo.find((c) => c.id === itemId);
    if (item) alterar(id, { liberacao_item_id: item.id, name: item.name });
  };
  const visiveis = itens.filter((t) => !t._deleted);
  const comItem = visiveis.filter((t) => t.liberacao_item_id || t._isNew);
  const antigos = visiveis.filter((t) => !t.liberacao_item_id && !t._isNew);
  const usados = new Set(visiveis.map((t) => t.liberacao_item_id).filter(Boolean));

  const SeletorItem = ({ t }: { t: PadraoServico }) => (
    <Select value={t.liberacao_item_id ?? ""} onValueChange={(v) => escolher(t.id, v)}>
      <SelectTrigger className="sm:w-72"><SelectValue placeholder={isLoading ? "Carregando…" : "Escolha o item"} /></SelectTrigger>
      <SelectContent>
        {catalogo.map((c) => (
          <SelectItem key={c.id} value={c.id} disabled={usados.has(c.id) && c.id !== t.liberacao_item_id}>{c.name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label>Padrão de Serviços</Label>
          <p className="text-xs text-muted-foreground">
            Equipamentos instalados para o cliente (itens de Configurações › Encaminhamento › Liberação de Equipamento), com a
            observação de cada um. Entram na descrição do chamado de Liberação de Equipamento.
          </p>
        </div>
        <Button variant="outline" size="sm"
          onClick={() => onChange((prev) => [...prev, { id: `tmp-${Date.now()}-${prev.length}`, liberacao_item_id: null, name: "", description: "", position: prev.length, _isNew: true }])}>
          <Plus className="h-3 w-3 mr-1" /> Adicionar item
        </Button>
      </div>

      {comItem.length === 0 && antigos.length === 0 && (
        <div className="text-sm text-muted-foreground italic border border-dashed rounded p-4 text-center">Nenhum item. Clique em "Adicionar item".</div>
      )}

      {comItem.length > 0 && (
        <div className="space-y-2">
          {comItem.map((t) => (
            <div key={t.id} className="flex flex-col gap-2 rounded-md border p-2 sm:flex-row sm:items-center">
              <SeletorItem t={t} />
              <Input value={t.description} onChange={(e) => alterar(t.id, { description: e.target.value })} placeholder="Observações" className="flex-1" maxLength={1000} />
              <Button variant="ghost" size="icon" aria-label="Remover item" onClick={() => remover(t.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>
          ))}
        </div>
      )}

      {antigos.length > 0 && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="text-xs font-medium text-amber-900 dark:text-amber-100">
            Texto antigo para encaixar: escolha o item correspondente (o texto vira a observação) ou apague depois de cadastrar os itens acima.
          </p>
          {antigos.map((t) => (
            <div key={t.id} className="space-y-1 rounded border bg-background p-2">
              <p className="text-xs text-muted-foreground">{t.name}</p>
              <p className="whitespace-pre-wrap text-sm">{t.description || "—"}</p>
              <div className="flex items-center gap-2">
                <SeletorItem t={t} />
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remover(t.id)}>
                  <Trash2 className="mr-1 h-4 w-4" /> Apagar texto antigo
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
