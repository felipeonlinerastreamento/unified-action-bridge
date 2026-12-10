import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Search, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  buscarClientes,
  criarAgendamento,
  criarSolicitacao,
  tiposDeServicoDoCliente,
} from "@/lib/seu-instalador.functions";
import { asList, errorMessage, minutesOfDaySP, pick } from "./shared";
import { useAuth } from "@/hooks/use-auth";
import { separarCabecalho } from "@/lib/technical-service-cycle";
import { CLIENTE_SI_PADRAO, escolherClienteSi, escolherTipoServico } from "@/lib/solicitacao-si";

export type Prefill = { technicianId?: string; time?: string; region?: string } | null;

/** Dados do termo técnico aceito que liberam e pré-preenchem a solicitação. */
export type TermPrefill = {
  id: string;
  clientName?: string | null;
  plate?: string | null;
  address?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  description?: string | null;
  /** Serviço da solicitação (instalacao, manutencao, retirada ou o nome do serviço) para escolher o tipo no SI. */
  servico?: string | null;
  /** Tipo de serviço já escolhido na solicitação (id do Seu Instalador). */
  servicoSiId?: string | null;
  /** Cliente no Seu Instalador (padrão: Online Rastreamento; o cliente final vai na descrição). */
  clienteSi?: string | null;
};

interface Props {
  date: string;
  onDateChange: (v: string) => void;
  technicians: any[];
  activities: any[];
  prefill: Prefill;
  onConsumePrefill: () => void;
  onCreated: () => void;
  onOpenOs: (activity: any) => void;
  /** Termo aceito (enviado pela conversa do chamado). Sem ele, só admin/gestor registra. */
  term?: TermPrefill | null;
}

function techIdOf(a: any): string {
  const v = a?.technicianId ?? a?.technician?.id;
  return v ? String(v) : "";
}

export function SolicitacoesRegistrar({
  date,
  onDateChange,
  technicians,
  activities,
  prefill,
  onConsumePrefill,
  onCreated,
  onOpenOs,
  term,
}: Props) {
  const { hasRole } = useAuth();
  const isManager = hasRole("admin") || hasRole("gestor");
  const blocked = !term && !isManager;
  const searchClients = useServerFn(buscarClientes);
  const loadServiceTypes = useServerFn(tiposDeServicoDoCliente);
  const createRequest = useServerFn(criarSolicitacao);
  // Com técnico e data definidos, o serviço já vai programado para a timeline (não fica como solicitação).
  const createAppointment = useServerFn(criarAgendamento);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [notifyContact, setNotifyContact] = useState(true);

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientName, setClientName] = useState("");
  const [serviceTypeId, setServiceTypeId] = useState("");
  const [technicianId, setTechnicianId] = useState("");
  const [time, setTime] = useState("09:00");
  const [duration, setDuration] = useState(60);
  const [identifier, setIdentifier] = useState("");
  const [address, setAddress] = useState("");
  const [noAddress, setNoAddress] = useState(false);
  const [description, setDescription] = useState("");
  // Cabeçalho automático e obrigatório quando vem de um termo (Número do protocolo / Cliente); o servidor repõe também.
  const [cabecalho, setCabecalho] = useState("");
  const [created, setCreated] = useState<any | null>(null);
  const idempotencyKey = useRef<string>(crypto.randomUUID());
  // Escolha automática (só uma vez por termo) do cliente e do tipo de serviço.
  const autoCliente = useRef(false);
  const autoTipo = useRef(false);

  // Pré-preenche com o que o termo já reconheceu; o resto o operador digita.
  useEffect(() => {
    if (!term) return;
    setContactName(term.contactName || "");
    setContactPhone(term.contactPhone || "");
    setContactEmail(term.contactEmail || "");
    setIdentifier(term.plate || "");
    setAddress(term.address || "");
    {
      const { cabecalho: cab, resto } = separarCabecalho(term.description || "");
      setCabecalho(cab);
      setDescription(resto);
    }
    setSearch(term.clienteSi || CLIENTE_SI_PADRAO);
    autoCliente.current = true;
    autoTipo.current = true;
  }, [term]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.technicianId) setTechnicianId(prefill.technicianId);
    if (prefill.time) setTime(prefill.time);
    if (prefill.region && !address) setAddress(prefill.region);
    onConsumePrefill();
  }, [prefill, address, onConsumePrefill]);

  const clientsQuery = useQuery({
    queryKey: ["si-clients", debounced],
    enabled: debounced.length >= 3,
    retry: 1,
    queryFn: () => searchClients({ data: { search: debounced } }),
  });
  const clients = useMemo(() => asList(clientsQuery.data), [clientsQuery.data]);

  const serviceTypesQuery = useQuery({
    queryKey: ["si-service-types", clientId],
    enabled: !!clientId,
    queryFn: () => loadServiceTypes({ data: { clientId } }),
  });
  const serviceTypes = useMemo(() => asList(serviceTypesQuery.data), [serviceTypesQuery.data]);

  useEffect(() => {
    if (!term || !autoCliente.current || clientId || !clients.length) return;
    const rot = (c: any) => pick(c, ["name", "nome", "companyName", "razaoSocial"], String(c.id));
    const c = escolherClienteSi(clients, term.clienteSi || CLIENTE_SI_PADRAO, rot);
    autoCliente.current = false;
    if (c) { setClientId(String((c as any).id)); setClientName(rot(c)); setSearch(rot(c)); }
  }, [term, clients, clientId]);

  useEffect(() => {
    if (!term || !autoTipo.current || !clientId || serviceTypeId || !serviceTypes.length) return;
    const t = (term.servicoSiId && serviceTypes.find((x: any) => String(x.id) === String(term.servicoSiId)))
      || escolherTipoServico(serviceTypes, term.servico, (x: any) => pick(x, ["name", "nome", "title", "label"], String(x.id)));
    autoTipo.current = false;
    if (t) setServiceTypeId(String((t as any).id));
  }, [term, clientId, serviceTypes, serviceTypeId]);

  const conflict = useMemo(() => {
    if (!technicianId || !time) return null;
    const [h, m] = time.split(":").map(Number);
    const start = (h || 0) * 60 + (m || 0);
    const end = start + (Number(duration) || 60);
    return (
      activities.find((a) => {
        if (techIdOf(a) !== technicianId) return false;
        const s = minutesOfDaySP(a?.scheduledAt);
        if (s === null) return false;
        const e = s + (Number(a?.durationMinutes ?? a?.duration ?? 60) || 60);
        return s < end && e > start;
      }) ?? null
    );
  }, [activities, technicianId, time, duration]);

  const programar = !!technicianId;
  const mutation = useMutation({
    mutationFn: async () => programar
      ? await createAppointment({
        data: {
          idempotencyKey: idempotencyKey.current,
          clientId,
          technicianId,
          serviceTypeId,
          scheduledAt: `${date}T${time}:00-03:00`,
          durationMinutes: Number(duration) || 60,
          noAddress,
          address: noAddress ? undefined : address.trim(),
          description: [cabecalho, description].filter(Boolean).join("\n") || undefined,
          contactName: contactName.trim(),
          contactPhone: contactPhone.replace(/\D/g, ""),
          notifyContact,
          identifier: identifier || undefined,
          technicalTermId: term?.id,
        },
      })
      : await createRequest({
        data: {
          idempotencyKey: idempotencyKey.current,
          clientId,
          serviceTypeId,
          desiredAt: `${date}T${time}:00-03:00`,
          durationMinutes: Number(duration) || 60,
          address: noAddress ? "Sem endereço" : address.trim(),
          description:
            [cabecalho, technicianId ? `Técnico sugerido: ${technicians.find((t: any) => String(t.id) === technicianId)?.name ?? technicianId}` : "", description]
              .filter(Boolean)
              .join("\n") || undefined,
          contactName: contactName.trim(),
          contactPhone: contactPhone.replace(/\D/g, ""),
          contactEmail: contactEmail.trim() || undefined,
          notifyContact,
          identifier: identifier || undefined,
          technicalTermId: term?.id,
        },
      }),
    onSuccess: (res: any) => {
      toast.success(programar
        ? "Serviço programado na timeline do técnico. A data vale como liberação no Laboratório."
        : "Solicitação registrada — aguardando aprovação no Seu Instalador.");
      const activity = res?.data ?? res;
      setCreated(activity);
      idempotencyKey.current = crypto.randomUUID();
      setIdentifier("");
      setDescription("");
      onCreated();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const canSubmit = !blocked && clientId && serviceTypeId && date && time && (noAddress || address.trim()) && contactName.trim() && contactPhone.replace(/\D/g, "").length >= 8;

  const clearClient = () => {
    setClientId("");
    setClientName("");
    setServiceTypeId("");
    setSearch("");
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Registrar solicitação</CardTitle>
        <CardDescription>O agendamento é criado direto no Seu Instalador.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {blocked && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
            <p>
              Solicitações de instalação, manutenção ou retirada só podem ser abertas após o aceite do termo pelo responsável da frota.
              Envie o termo pela conversa do chamado e, depois do aceite, clique em <strong>Encaminhar ao Seu Instalador</strong>.
            </p>
          </div>
        )}
        {term && (
          <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
            <CheckCircle2 className="mt-0.5 h-4 w-4 text-primary" />
            <p>Termo aceito pelo responsável da frota. Confira os dados e selecione o cliente no Seu Instalador.</p>
          </div>
        )}
        <div className="space-y-2">
          <Label>Cliente {clientName && <span className="text-primary">· {clientName}</span>}</Label>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Digite ao menos 3 letras do nome do cliente"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (clientId) {
                  setClientId("");
                  setClientName("");
                  setServiceTypeId("");
                }
              }}
            />
            {clientId && (
              <button
                type="button"
                aria-label="Trocar cliente"
                onClick={clearClient}
                className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {clientsQuery.isFetching && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> Buscando clientes...
            </p>
          )}
          {clientsQuery.isError && <p className="text-xs text-destructive">{errorMessage(clientsQuery.error)}</p>}
          {!clientId && clients.length > 0 && (
            <div className="max-h-44 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {clients.map((c: any) => {
                const id = String(c.id);
                const label = pick(c, ["name", "nome", "companyName", "razaoSocial"], id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setClientId(id);
                      setClientName(label);
                      setSearch(label);
                      setServiceTypeId("");
                    }}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-muted/60"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Tipo de serviço</Label>
            <Select value={serviceTypeId} onValueChange={setServiceTypeId} disabled={!clientId}>
              <SelectTrigger>
                <SelectValue placeholder={clientId ? "Selecione o serviço" : "Escolha o cliente primeiro"} />
              </SelectTrigger>
              <SelectContent>
                {serviceTypes.map((s: any) => (
                  <SelectItem key={s.id} value={String(s.id)}>
                    {pick(s, ["name", "nome", "title", "label"], String(s.id))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Técnico {technicianId ? "(vai direto para a timeline)" : "(opcional)"}</Label>
            <Select value={technicianId} onValueChange={setTechnicianId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione o técnico" />
              </SelectTrigger>
              <SelectContent>
                {technicians.map((t: any) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {pick(t, ["name", "nome", "fullName"], String(t.id))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Data</Label>
            <Input type="date" value={date} onChange={(e) => onDateChange(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Hora</Label>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Duração (minutos)</Label>
            <Input
              type="number"
              min={15}
              step={15}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
            />
          </div>
          <div className="space-y-2">
            <Label>Identificador (placa / série)</Label>
            <Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="Ex.: ABC1D23" />
          </div>
        </div>

        {conflict && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
            <div>
              <p className="font-medium text-destructive">Este técnico já tem atendimento neste horário.</p>
              <button type="button" className="text-xs underline" onClick={() => onOpenOs(conflict)}>
                Ver {pick(conflict, ["identifier", "title"], "a OS")}
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Switch id="sol-no-address" checked={noAddress} onCheckedChange={setNoAddress} />
            <Label htmlFor="sol-no-address" className="cursor-pointer text-sm">
              Sem endereço definido
            </Label>
          </div>
          {!noAddress && (
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Rua, número, bairro, cidade - UF"
            />
          )}
        </div>

        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Contato <span className="text-destructive">*</span></Label>
              <Input value={contactName} maxLength={200} onChange={(e) => setContactName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Telefone <span className="text-destructive">*</span></Label>
              <Input value={contactPhone} maxLength={30} placeholder="31 99999-9999" onChange={(e) => setContactPhone(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>E-mail</Label>
              <Input type="email" value={contactEmail} maxLength={255} onChange={(e) => setContactEmail(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={notifyContact} onChange={(e) => setNotifyContact(e.target.checked)} />
            Avisar o contato sobre a solicitação
          </label>
          <Label>Observações</Label>
          {cabecalho && (
            <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm whitespace-pre-line" title="Preenchido automaticamente e obrigatório">
              {cabecalho}
            </div>
          )}
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </div>

        {created && (
          <div className="flex items-center gap-2 rounded-md border border-status-done/40 bg-status-done/10 p-3 text-sm">
            <CheckCircle2 className="h-4 w-4 text-status-done" />
            <span>Solicitação registrada — acompanhe em Solicitações › Pendentes.</span>
          </div>
        )}

        <div className="flex justify-end">
          <Button onClick={() => mutation.mutate()} disabled={!canSubmit || mutation.isPending}>
            {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {programar ? "Programar na timeline" : "Registrar solicitação"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
