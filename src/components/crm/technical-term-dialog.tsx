import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Copy, Loader2, Package, Plus, Send, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { createTechnicalTerm } from "@/lib/technical-terms.functions";
import {
  FIXED_SERVICE_TYPES,
  defaultTermFor,
  fixedServiceLabel,
  isFixedServiceType,
  missingChecklistItems,
  type TechnicalServiceType,
} from "@/lib/technical-terms";
import { useTechnicalTermTypes } from "@/hooks/use-technical-term-types";
import { useLiberacaoCatalog } from "@/hooks/use-liberacao-equipamento";
import { separarPlacas } from "@/lib/solicitacao-servico";
import { useDisponibilidade } from "@/components/estoque/disponibilidade-tab";
import { disponibilidadeDoItem, pedeRetornoPrevisto, servicoUsaLaboratorio, textoDisponibilidade, type ItemPedido } from "@/lib/laboratorio-itens";

export type TermTicketPrefill = {
  id: string;
  companyId?: string | null;
  clientName?: string | null;
  plate?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
};

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  allowedTypes?: TechnicalServiceType[];
  /** Tipo de serviço já escolhido ao abrir (ex.: comunicado pelo menu Ações); o termo padrão desse tipo vem marcado. */
  tipoInicial?: string;
  ticket?: TermTicketPrefill | null;
  onCreated?: () => void;
}

export function TechnicalTermDialog({ open, onOpenChange, allowedTypes: allowedProp, ticket, onCreated, tipoInicial }: Props) {
  const qc = useQueryClient();
  const create = useServerFn(createTechnicalTerm);
  // Termos cadastrados em Configurações > CRM (novos termos aparecem aqui sozinhos).
  const { all: termTypes, active: activeTerms, isSuccess: termsLoaded } = useTechnicalTermTypes({ enabled: open });
  // Categoria que exige um termo específico: esse termo vale e não pode ser trocado.
  const requiredTermKey = allowedProp?.length === 1 ? allowedProp[0] ?? null : null;
  const [type, setType] = useState<string>("");
  const [termKey, setTermKey] = useState<string>("");
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [clientName, setClientName] = useState("");
  const [companySearch, setCompanySearch] = useState("");
  const [plate, setPlate] = useState("");
  const [equipmentId, setEquipmentId] = useState("");
  const [address, setAddress] = useState("");
  const [respName, setRespName] = useState("");
  const [respPhone, setRespPhone] = useState("");
  const [respEmail, setRespEmail] = useState("");
  const [description, setDescription] = useState("");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [sendWhatsapp, setSendWhatsapp] = useState(true);
  const [sendEmail, setSendEmail] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ url: string; sent: string[]; errors: Record<string, string> } | null>(null);
  // Pedido ao Laboratório (só com chamado): itens escolhidos antes de ir para o agendamento.
  const [itens, setItens] = useState<ItemPedido[]>([]);
  const [novoItem, setNovoItem] = useState("");
  const [novaQtd, setNovaQtd] = useState(1);
  const [retorno, setRetorno] = useState("");
  const [dataLiberacao, setDataLiberacao] = useState("");
  const comChamado = !!ticket?.id;
  const { data: catalogo = [] } = useLiberacaoCatalog(open && comChamado);
  const { data: estoque = [] } = useDisponibilidade(open && comChamado);

  useEffect(() => {
    if (!open) return;
    setType(isFixedServiceType(requiredTermKey) ? requiredTermKey : (tipoInicial ?? ""));
    setTermKey("");
    setCompanyId(ticket?.companyId ?? null);
    setClientName(ticket?.clientName ?? "");
    setCompanySearch("");
    setPlate(ticket?.plate ?? "");
    setEquipmentId("");
    setAddress("");
    setRespName(ticket?.contactName ?? "");
    setRespPhone(ticket?.contactPhone ?? "");
    setRespEmail(ticket?.contactEmail ?? "");
    setDescription("");
    setChecked({});
    setSendWhatsapp(true);
    setSendEmail(false);
    setResult(null);
    setItens([]);
    setNovoItem("");
    setNovaQtd(1);
    setRetorno("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Quando o catálogo termina de carregar, marca o termo padrão (se houver).
  useEffect(() => {
    if (open && termsLoaded && !termKey) {
      const def = defaultTermFor(type || tipoInicial || "", termTypes, requiredTermKey);
      if (def) setTermKey(def);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, termsLoaded]);
  // Trocar o tipo de serviço pré-seleciona o termo padrão desse tipo; sem padrão, mantém a escolha.
  const changeType = (v: string) => {
    setType(v);
    const def = defaultTermFor(v, termTypes, requiredTermKey);
    if (def) setTermKey(def);
  };
  const termCfg = termTypes.find((t) => t.key === termKey);
  const termOptions = useMemo(
    () => (requiredTermKey ? termTypes.filter((t) => t.key === requiredTermKey) : activeTerms),
    [requiredTermKey, termTypes, activeTerms],
  );
  const required = useMemo(() => termCfg?.checklist ?? [], [termCfg]);
  const needsEquipment = !!termCfg?.requires_equipment_id;
  const serviceLabel = fixedServiceLabel(type);
  useEffect(() => setChecked({}), [termKey]);

  const { data: companies = [] } = useQuery({
    queryKey: ["term-company-search", companySearch],
    enabled: open && companySearch.trim().length >= 3,
    queryFn: async () => {
      const { data } = await supabase.from("companies").select("id, name, cnpj").ilike("name", `%${companySearch.trim()}%`).order("name").limit(8);
      return data || [];
    },
  });

  const submit = async () => {
    const checklist = required.map((label) => ({ label, checked: !!checked[label] }));
    const missing = missingChecklistItems(required, checklist);
    if (missing.length) return toast.error(`Marque o checklist: ${missing.join(", ")}`);
    if (!type) return toast.error("Escolha o tipo de serviço");
    if (!termKey) return toast.error("Escolha o termo de aceite");
    if (respName.trim().length < 2) return toast.error("Informe o responsável pela frota");
    if (needsEquipment && !equipmentId.trim()) return toast.error("Informe o ID do equipamento");
    if (!sendWhatsapp && !sendEmail) return toast.error("Escolha WhatsApp e/ou e-mail");
    if (comChamado && pedeRetornoPrevisto(type) && !retorno) return toast.error("Informe a data prevista de retorno ao Laboratório");
    const comItensLab = comChamado && servicoUsaLaboratorio(type) && itens.length > 0;
    if (comItensLab && !/^\d{4}-\d{2}-\d{2}$/.test(dataLiberacao)) return toast.error("Informe a data de liberação no Laboratório");
    const placasTermo = separarPlacas(plate);
    const invalidas = placasTermo.filter((p) => !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(p));
    if (invalidas.length) return toast.error(`Placa inválida: ${invalidas.join(", ")} (use AAA1111 ou AAA1A11, separadas por ;)`);
    setSending(true);
    try {
      const r = await create({
        data: {
          serviceType: type,
          termType: termKey,
          ticketId: ticket?.id ?? null,
          companyId,
          clientName: clientName.trim(),
          plate: placasTermo.join(", "),
          equipmentId: equipmentId.trim(),
          address: address.trim(),
          responsibleName: respName.trim(),
          responsiblePhone: respPhone.trim(),
          responsibleEmail: respEmail.trim(),
          description: description.trim(),
          checklist,
          itensLaboratorio: comChamado && servicoUsaLaboratorio(type) ? itens : [],
          retornoPrevisto: comChamado && pedeRetornoPrevisto(type) && retorno ? retorno : null,
          dataLiberacao: comItensLab ? dataLiberacao : null,
          sendWhatsapp,
          sendEmail,
        },
      });
      setResult(r);
      if (r.sent.length) toast.success("Termo enviado para aceite");
      else toast.warning("Termo criado, mas o envio falhou. Copie o link e envie manualmente.");
      qc.invalidateQueries({ queryKey: ["technical-terms"] });
      onCreated?.();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao criar o termo");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Termo de serviço técnico</DialogTitle>
          <DialogDescription>O responsável pela frota recebe o link, informa o CPF e aceita ou recusa. Só depois do aceite a solicitação é liberada na Agenda.</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
              <CheckCircle2 className="h-5 w-5 text-primary mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">Termo criado e aguardando aceite.</p>
                {result.sent.length > 0 && <p className="text-muted-foreground">Enviado por {result.sent.map((c) => (c === "whatsapp" ? "WhatsApp" : "e-mail")).join(" e ")}.</p>}
                {Object.entries(result.errors).map(([k, v]) => (
                  <p key={k} className="text-destructive">{k === "whatsapp" ? "WhatsApp" : "E-mail"}: {v}</p>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Input readOnly value={result.url} />
              <Button variant="outline" onClick={() => { navigator.clipboard.writeText(result.url); toast.success("Link copiado"); }}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex justify-end"><Button onClick={() => onOpenChange(false)}>Fechar</Button></div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Tipo de serviço *</Label>
                <Select value={type} onValueChange={changeType}>
                  <SelectTrigger aria-label="Tipo de serviço"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {FIXED_SERVICE_TYPES.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cliente</Label>
                {clientName ? (
                  <div className="flex items-center gap-2 rounded-md border px-3 h-9 text-sm">
                    <span className="flex-1 truncate">{clientName}</span>
                    <button type="button" aria-label="Trocar cliente" onClick={() => { setClientName(""); setCompanyId(null); }}>
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Input placeholder="Buscar empresa (3 letras)" value={companySearch} onChange={(e) => setCompanySearch(e.target.value)} />
                    {companies.length > 0 && (
                      <div className="absolute z-50 mt-1 w-full max-h-48 overflow-y-auto rounded-md border bg-popover shadow-md">
                        {companies.map((c: any) => (
                          <button key={c.id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                            onClick={() => { setCompanyId(c.id); setClientName(c.name); setCompanySearch(""); }}>
                            {c.name}
                          </button>
                        ))}
                      </div>
                    )}
                    {companySearch.trim().length >= 3 && companies.length === 0 && (
                      <button type="button" className="text-xs underline text-muted-foreground mt-1" onClick={() => { setClientName(companySearch.trim()); setCompanySearch(""); }}>
                        Usar "{companySearch.trim()}"
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="space-y-1.5"><Label>Placa</Label><Input value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} maxLength={300} placeholder="ABC1D23; DEF4G56" /><p className="text-xs text-muted-foreground">Mais de uma placa? Separe por ponto e vírgula ( ; ).</p></div>
              <div className="space-y-1.5">
                <Label>ID do equipamento {needsEquipment && "*"}</Label>
                <Input value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)} maxLength={100} />
              </div>
              <div className="space-y-1.5 sm:col-span-2"><Label>Endereço do serviço</Label><Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} placeholder="Rua, número, bairro, cidade - UF" /></div>
            </div>

            {required.length > 0 && (
              <div className="rounded-md border p-3 space-y-2">
                <p className="text-sm font-medium">Checklist do termo {termCfg?.label} (obrigatório)</p>
                {required.map((label) => (
                  <label key={label} className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={!!checked[label]} onCheckedChange={(v) => setChecked((c) => ({ ...c, [label]: v === true }))} />
                    {label}
                  </label>
                ))}
              </div>
            )}

            {comChamado && servicoUsaLaboratorio(type) && (
              <div className="rounded-md border p-3 space-y-2">
                <p className="text-sm font-medium flex items-center gap-1.5"><Package className="h-4 w-4" /> Itens para o Laboratório</p>
                <p className="text-xs text-muted-foreground">O chamado entra na fila do Laboratório com estes itens, sem sair da fila do Agendamento. A disponibilidade vem do Estoque › Disponibilidade Física.</p>
                {itens.map((i, idx) => {
                  const d = textoDisponibilidade(disponibilidadeDoItem(catalogo.find((c) => c.id === i.itemId) ?? i.itemName, estoque), i.quantity);
                  return (
                    <div key={`${i.itemId}-${idx}`} className="flex items-center gap-2 text-sm">
                      <span className="flex-1 truncate">{i.quantity}x {i.itemName}</span>
                      <span className={`text-xs ${d.tom === "falta" ? "text-destructive" : d.tom === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>{d.texto}</span>
                      <button type="button" aria-label="Remover item" onClick={() => setItens((l) => l.filter((_, j) => j !== idx))}>
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </button>
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={novoItem} onValueChange={setNovoItem}>
                    <SelectTrigger className="flex-1 min-w-[200px]" aria-label="Item"><SelectValue placeholder="Escolha o equipamento ou acessório" /></SelectTrigger>
                    <SelectContent>
                      {catalogo.map((c) => {
                        const d = textoDisponibilidade(disponibilidadeDoItem(c, estoque));
                        return <SelectItem key={c.id} value={c.id}>{c.name} — {d.texto}</SelectItem>;
                      })}
                    </SelectContent>
                  </Select>
                  <Input type="number" min={1} max={99} value={novaQtd} onChange={(e) => setNovaQtd(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} className="w-20" aria-label="Quantidade" />
                  <Button type="button" variant="outline" size="sm" disabled={!novoItem} onClick={() => {
                    const c = catalogo.find((x) => x.id === novoItem);
                    if (!c) return;
                    setItens((l) => [...l, { itemId: c.id, itemName: c.name, quantity: novaQtd }]);
                    setNovoItem("");
                    setNovaQtd(1);
                  }}><Plus className="h-4 w-4 mr-1" /> Adicionar</Button>
                </div>
                {itens.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <Label htmlFor="termo-data-liberacao">Data de liberação no Laboratório *</Label>
                    <Input id="termo-data-liberacao" type="date" value={dataLiberacao} onChange={(e) => setDataLiberacao(e.target.value)} className="w-48" />
                  </div>
                )}
                {pedeRetornoPrevisto(type) && (
                  <div className="space-y-1.5 pt-1">
                    <Label>Data prevista de retorno ao Laboratório *</Label>
                    <Input type="date" value={retorno} onChange={(e) => setRetorno(e.target.value)} className="w-48" />
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-sm font-medium">Responsável pela frota</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5"><Label>Nome *</Label><Input value={respName} onChange={(e) => setRespName(e.target.value)} maxLength={200} /></div>
                <div className="space-y-1.5"><Label>WhatsApp</Label><Input value={respPhone} onChange={(e) => setRespPhone(e.target.value)} maxLength={40} placeholder="31 99999-9999" /></div>
                <div className="space-y-1.5"><Label>E-mail</Label><Input type="email" value={respEmail} onChange={(e) => setRespEmail(e.target.value)} maxLength={200} /></div>
              </div>
            </div>

            <div className="space-y-1.5"><Label>Observações para o termo</Label><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={3000} /></div>

            <div className="space-y-1.5">
              <Label>Termo de aceite *</Label>
              <Select value={termKey} onValueChange={setTermKey} disabled={!!requiredTermKey}>
                <SelectTrigger aria-label="Termo de aceite"><SelectValue placeholder={termOptions.length ? "Selecione o termo que será enviado" : "Nenhum termo ativo cadastrado"} /></SelectTrigger>
                <SelectContent>
                  {termOptions.map((t) => (
                    <SelectItem key={t.key} value={t.key}>
                      {t.label}{t.default_service_type ? ` (padrão de ${fixedServiceLabel(t.default_service_type)})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {termCfg && <p className="text-xs text-muted-foreground">Será enviado: "{termCfg.title}"{serviceLabel ? `, para o serviço de ${serviceLabel}` : ""}. Checklist e mensagens de WhatsApp/e-mail são os deste termo.</p>}
              {requiredTermKey && <p className="text-xs text-muted-foreground">A categoria do chamado exige este termo.</p>}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2 cursor-pointer"><Checkbox checked={sendWhatsapp} onCheckedChange={(v) => setSendWhatsapp(v === true)} /> Enviar por WhatsApp</label>
              <label className="flex items-center gap-2 cursor-pointer"><Checkbox checked={sendEmail} onCheckedChange={(v) => setSendEmail(v === true)} /> Enviar por e-mail</label>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button onClick={submit} disabled={sending}>
                {sending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}
                Enviar para aceite
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
