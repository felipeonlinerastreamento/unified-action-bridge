import { createFileRoute } from "@tanstack/react-router";
import { ContatosTabela } from "@/components/empresas/contatos-tabela";
import { PadraoServicosEmpresa } from "@/components/empresas/padrao-servicos";
import { useServerFn } from "@tanstack/react-start";
import { sincronizarSituacaoEmpresas } from "@/lib/empresas-situacao.functions";
import { notificacoesDoContato, type NotificacaoContato } from "@/lib/contato-notificacoes";
import { useMemo, useState } from "react";
import { SEGMENTOS_SUGERIDOS } from "@/lib/posvenda-carteira-extras";
import { buscarSegmentoPorCnpjFn } from "@/lib/segmento-cnpj.functions";
import { cnpjConsultavel, SEGMENTO_A_DEFINIR } from "@/lib/segmento-cnae";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { ContatosAbas } from "@/components/contatos/contatos-abas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Building2,
  Plus,
  Search,
  Phone,
  Mail,
  FileText,
  Trash2,
  Pencil,
  X,
  MessageSquare,
  Send,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Checkbox } from "@/components/ui/checkbox";
import { lerTodasAsPaginas, telefonesRemovidos } from "@/lib/empresa-telefones";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

const PLAN_TIERS = ["Prime", "Plus", "Core"] as const;

export const Route = createFileRoute("/empresas")({
  component: EmpresasPage,
});

interface Company {
  id: string;
  name: string;
  cnpj: string | null;
  plan_tier: string | null;
  segmento?: string | null;
  phone: string | null;
  emails: string[];
  contacts: any[];
  instructions: string;
  notes: string;
  maintenance_script: string;
  installation_script: string;
  created_at: string;
  is_active?: boolean;
  situacao_gsystem?: string | null;
  situacao_gsystem_em?: string | null;
}

interface CompanyPhone {
  id: string;
  company_id: string;
  phone_number: string;
  contact_name?: string | null;
}

interface ServiceTemplate {
  id: string; // local id (uuid from db or temp-)
  /** Item de Configurações › Encaminhamento › Liberação de Equipamento (null = texto antigo). */
  liberacao_item_id?: string | null;
  name: string;
  description: string;
  position: number;
  _isNew?: boolean;
  _deleted?: boolean;
}

function EmpresasPage() {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const [salvandoObs, setSalvandoObs] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [aba, setAba] = useState<"ativas" | "inativas">("ativas");
  const sincronizar = useServerFn(sincronizarSituacaoEmpresas);
  const [sincronizando, setSincronizando] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [observationsCompany, setObservationsCompany] = useState<Company | null>(null);
  const [newObservation, setNewObservation] = useState("");

  // Form state
  const [formName, setFormName] = useState("");
  const [formCnpj, setFormCnpj] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formPlanTier, setFormPlanTier] = useState("");
  const [formSegmento, setFormSegmento] = useState("");
  const [segmentoCnae, setSegmentoCnae] = useState<string | null>(null);
  const [buscandoSegmento, setBuscandoSegmento] = useState(false);
  const [formEmails, setFormEmails] = useState("");
  const [formInstructions, setFormInstructions] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formMaintenanceScript, setFormMaintenanceScript] = useState("");
  const [formInstallationScript, setFormInstallationScript] = useState("");
  const [formServiceTemplates, setFormServiceTemplates] = useState<ServiceTemplate[]>([]);
  const [formPlatformIds, setFormPlatformIds] = useState<string[]>([]);
  const [formPhones, setFormPhones] = useState<string[]>([""]);
  /** Telefones que a empresa tinha quando a tela abriu: ao salvar, só sai o que a pessoa tirou. */
  const [originalPhones, setOriginalPhones] = useState<string[]>([]);
  const [formContacts, setFormContacts] = useState<{ name: string; sector: string; phone: string; email: string; is_prime?: boolean; notificacoes?: NotificacaoContato[]; observacao?: string }[]>([
    { name: "", sector: "", phone: "", email: "", is_prime: false, notificacoes: [], observacao: "" },
  ]);


  const { data: companies = [], isLoading } = useQuery({
    queryKey: ["companies"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("*")
        .order("name");
      if (error) throw error;
      return (data || []) as Company[];
    },
    enabled: isAuthenticated,
  });

  const { data: companyPhones = [] } = useQuery({
    queryKey: ["company-phones"],
    queryFn: async () => {
      // O banco devolve no máximo 1.000 linhas por consulta: lê todas as páginas (22/12).
      return await lerTodasAsPaginas<CompanyPhone>((de, ate) =>
        supabase.from("company_phones").select("*").order("id").range(de, ate) as any,
      );
    },
    enabled: isAuthenticated,
  });

  const { data: platforms = [] } = useQuery({
    queryKey: ["platforms"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platforms")
        .select("id, name, description, is_active")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data || []) as { id: string; name: string; description: string; is_active: boolean }[];
    },
    enabled: isAuthenticated,
  });

  // Segmentos já usados no cadastro + sugestões, para manter os nomes iguais.
  const segmentosSugeridos = useMemo(() => {
    const usados = companies.map((c) => (c.segmento || "").trim()).filter(Boolean);
    const vistos = new Map<string, string>();
    for (const s of [...usados, ...SEGMENTOS_SUGERIDOS]) {
      const k = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (!vistos.has(k)) vistos.set(k, s);
    }
    return [...vistos.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [companies]);

  const resetForm = () => {
    setFormName("");
    setFormCnpj("");
    setFormPhone("");
    setFormPlanTier("");
    setFormSegmento("");
    setSegmentoCnae(null);
    setFormEmails("");
    setFormInstructions("");
    setFormNotes("");
    setFormMaintenanceScript("");
    setFormInstallationScript("");
    setFormServiceTemplates([]);
    setFormPlatformIds([]);

    setFormPhones([""]);
    setOriginalPhones([]);
    setFormContacts([{ name: "", sector: "", phone: "", email: "", is_prime: false }]);
    setEditingCompany(null);
  };

  const openEdit = async (company: Company) => {
    // Telefones desta empresa lidos direto do banco (a lista geral pode estar desatualizada), 22/12.
    const { data: fresh } = await supabase.from("company_phones").select("*").eq("company_id", company.id);
    const phoneRows = ((fresh as CompanyPhone[] | null) ?? companyPhones.filter((p) => p.company_id === company.id));
    setOriginalPhones(phoneRows.map((p) => p.phone_number));
    const phones = phoneRows.map((p) => p.phone_number);
    const nameByPhone = new Map(
      phoneRows
        .filter((p) => (p.contact_name || "").trim())
        .map((p) => [p.phone_number.replace(/\D/g, ""), (p.contact_name || "").trim()])
    );
    setEditingCompany(company);
    setFormName(company.name);
    setFormCnpj(company.cnpj || "");
    setFormPhone(company.phone || "");
    setFormPlanTier(company.plan_tier || "");
    setFormSegmento(company.segmento || "");
    setSegmentoCnae(null);
    setFormEmails((company.emails || []).join(", "));
    setFormInstructions(company.instructions || "");
    setFormNotes(company.notes || "");
    setFormMaintenanceScript(company.maintenance_script || "");
    setFormInstallationScript(company.installation_script || "");
    setFormPhones(phones.length > 0 ? phones : [""]);
    const baseContacts =
      company.contacts && company.contacts.length > 0
        ? company.contacts.map((c: any) => ({
            name: c.name || nameByPhone.get(String(c.phone || "").replace(/\D/g, "")) || "",
            sector: c.sector || c.role || "",
            phone: c.phone || "",
            email: c.email || "",
            is_prime: !!c.is_prime,
            notificacoes: notificacoesDoContato(c),
            observacao: c.observacao || "",
          }))
        : [];
    // Merge linked phones into the contacts list so they are editable there
    const knownPhones = new Set(
      baseContacts.map((c) => String(c.phone || "").replace(/\D/g, "")).filter(Boolean)
    );
    const mergedContacts = [...baseContacts];
    for (const p of [...phones, company.phone || ""]) {
      const digits = String(p || "").replace(/\D/g, "");
      if (digits && !knownPhones.has(digits)) {
        mergedContacts.push({
          name: nameByPhone.get(digits) || "",
          sector: "",
          phone: p,
          email: "",
          is_prime: false,
          notificacoes: [],
          observacao: "",
        });
        knownPhones.add(digits);
      }
    }
    setFormContacts(
      mergedContacts.length > 0
        ? mergedContacts
        : [{ name: "", sector: "", phone: "", email: "", is_prime: false }]
    );
    setIsDialogOpen(true);

    // Load service templates for this company
    const { data: tpls } = await supabase
      .from("company_service_templates" as any)
      .select("*")
      .eq("company_id", company.id)
      .order("position");
    setFormServiceTemplates(
      ((tpls as any[]) || []).map((t) => ({
        id: t.id,
        liberacao_item_id: t.liberacao_item_id ?? null,
        name: t.name || "",
        description: t.description || "",
        position: t.position ?? 0,
      }))
    );

    // Load linked platforms
    const { data: links } = await supabase
      .from("company_platforms")
      .select("platform_id")
      .eq("company_id", company.id);
    setFormPlatformIds(((links as any[]) || []).map((l) => l.platform_id));
  };

  const openNew = () => {
    resetForm();
    setIsDialogOpen(true);
  };

  /** Contato já gravado e sem mudança de nome/telefone/e-mail: a observação pode ser salva sozinha (qualquer usuário). */
  const contatoGravado = (idx: number) => {
    const orig = editingCompany?.contacts?.[idx];
    const f = formContacts[idx];
    if (!orig || !f) return null;
    const dig = (x: unknown) => String(x ?? "").replace(/\D/g, "");
    const igual = String(orig.name ?? "").trim() === f.name.trim() && dig(orig.phone) === dig(f.phone)
      && String(orig.email ?? "").trim().toLowerCase() === f.email.trim().toLowerCase();
    return igual ? orig : null;
  };

  const salvarObservacao = async (idx: number) => {
    const orig = contatoGravado(idx);
    const f = formContacts[idx];
    if (!editingCompany || !orig || !f || (orig.observacao || "") === (f.observacao || "").trim()) return;
    setSalvandoObs(idx);
    const { error } = await (supabase as any).rpc("salvar_observacao_contato", {
      _company_id: editingCompany.id, _indice: idx, _nome: orig.name ?? "", _telefone: orig.phone ?? "", _email: orig.email ?? "",
      _observacao: f.observacao || "",
    });
    setSalvandoObs(null);
    if (error) { toast.error(error.message); return; }
    const contacts = [...(editingCompany.contacts || [])];
    contacts[idx] = { ...contacts[idx], observacao: (f.observacao || "").trim() };
    setEditingCompany({ ...editingCompany, contacts });
    queryClient.invalidateQueries({ queryKey: ["companies"] });
    toast.success("Observação salva.");
  };

  // Segmento pelo CNPJ (atividade principal na Receita). Só preenche o campo Segmento;
  // automático ao sair do CNPJ quando o segmento está vazio, ou pelo botão (substitui).
  const buscarSegmento = useServerFn(buscarSegmentoPorCnpjFn);
  const sugerirSegmento = async (manual: boolean) => {
    if (!cnpjConsultavel(formCnpj)) {
      if (manual) toast.error("Informe um CNPJ com 14 dígitos (CPF não tem atividade na Receita).");
      return;
    }
    if (!manual && formSegmento.trim()) return;
    setBuscandoSegmento(true);
    try {
      const r = await buscarSegmento({ data: { cnpj: formCnpj } });
      setSegmentoCnae(r.cnaeDescricao ? `${r.cnae ? `${r.cnae} — ` : ""}${r.cnaeDescricao}` : null);
      if (r.segmento) {
        setFormSegmento(r.segmento);
        toast.success(`Segmento preenchido pelo CNPJ: ${r.segmento}. Confira e salve.`);
      } else {
        if (!formSegmento.trim()) setFormSegmento(SEGMENTO_A_DEFINIR);
        if (manual) toast.warning(`A atividade desse CNPJ não tem segmento correspondente; ficou "${SEGMENTO_A_DEFINIR}". Escolha da lista se souber.`);
      }
    } catch (e: any) {
      if (manual) toast.error(e?.message ?? "Não foi possível consultar o CNPJ.");
    } finally {
      setBuscandoSegmento(false);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const emails = formEmails
        .split(",")
        .map((e) => e.trim())
        .filter(Boolean);
      const contacts = formContacts.filter((c) => c.name.trim() || c.phone.trim() || c.email.trim());
      const companyData = {
        name: formName.trim(),
        cnpj: formCnpj.trim() || null,
        phone: formPhone.trim() || null,
        plan_tier: formPlanTier || null,
        // Sem segmento: grava "A definir" (conta como atividade de quem salvou no Histórico do Pós-venda).
        segmento: formSegmento.trim() || SEGMENTO_A_DEFINIR,
        emails,
        contacts,
        instructions: formInstructions.trim(),
        notes: formNotes.trim(),
        maintenance_script: formMaintenanceScript,
        installation_script: formInstallationScript,
      };

      let companyId: string;

      if (editingCompany) {
        const { data: upd, error } = await supabase
          .from("companies")
          .update(companyData)
          .eq("id", editingCompany.id)
          .select("id");
        if (error) throw error;
        if (!upd || upd.length === 0) throw new Error("Sem permissão para salvar esta empresa.");
        companyId = editingCompany.id;

        // Só sai do cadastro o telefone que a pessoa tirou da tela. Antes apagava todos e regravava os da
        // tela, e números ligados pela Central que a tela não carregou sumiam (Fóssil Limpeza, 22/12).
        const atuais = [
          ...formPhones.map((p) => p.trim()),
          ...contacts.map((c: any) => String(c.phone || "").trim()),
        ].filter(Boolean);
        const removidos = telefonesRemovidos(originalPhones, atuais);
        if (removidos.length) {
          const { error: delErr } = await supabase
            .from("company_phones")
            .delete()
            .eq("company_id", companyId)
            .in("phone_number", removidos);
          if (delErr) console.warn("Não foi possível tirar os telefones removidos:", delErr.message);
        }
      } else {
        const { data, error } = await supabase
          .from("companies")
          .insert(companyData)
          .select("id")
          .single();
        if (error) throw error;
        companyId = data.id;
      }

      // Insert phones (linked phones tab + phones from contacts)
      const phoneNumbers = Array.from(
        new Set(
          [
            ...formPhones.map((p) => p.trim()),
            ...contacts.map((c) => String(c.phone || "").trim()),
          ].filter(Boolean)
        )
      );
      if (phoneNumbers.length > 0) {
        // Keep the contact name attached to each phone so it never shows up blank
        const nameByDigits = new Map<string, string>();
        for (const c of contacts) {
          const digits = String(c.phone || "").replace(/\D/g, "");
          const nome = String(c.name || "").trim();
          if (digits && nome && !nameByDigits.has(digits)) nameByDigits.set(digits, nome);
        }
        for (const p of companyPhones) {
          const digits = p.phone_number.replace(/\D/g, "");
          const nome = String(p.contact_name || "").trim();
          if (digits && nome && !nameByDigits.has(digits)) nameByDigits.set(digits, nome);
        }
        // O número é único no sistema (identifica a empresa no Chat): o que já pertence a outra
        // empresa não é regravado aqui, e a empresa é salva mesmo assim, com um aviso.
        const { data: deOutras } = await supabase
          .from("company_phones")
          .select("phone_number, company_id, companies(name)")
          .in("phone_number", phoneNumbers)
          .neq("company_id", companyId);
        const ocupados = new Map<string, string>(
          (deOutras || []).map((r: any) => [r.phone_number as string, (r.companies?.name as string) || "outra empresa"]),
        );
        const livres = phoneNumbers.filter((n) => !ocupados.has(n));
        if (livres.length) {
          // upsert ignorando duplicados: se o número já existir (desta empresa ou de outra que a
          // consulta não enxergou), não derruba o salvamento da empresa.
          const { error } = await supabase.from("company_phones").upsert(
            livres.map((phone_number) => ({
              company_id: companyId,
              phone_number,
              contact_name: nameByDigits.get(phone_number.replace(/\D/g, "")) || null,
            })),
            { onConflict: "phone_number", ignoreDuplicates: true },
          );
          if (error) throw error;
        }
        if (ocupados.size) {
          toast.warning(
            `Empresa salva. ${ocupados.size} telefone(s) já ligado(s) a outra empresa não foram vinculados a esta: ` +
              [...ocupados].map(([n, emp]) => `${n} (${emp})`).join(", "),
            { duration: 12000 },
          );
        }
      }

      // Sync service templates: delete marked, update existing, insert new
      const toDelete = formServiceTemplates.filter((t) => t._deleted && !t._isNew);
      const toUpdate = formServiceTemplates.filter(
        (t) => !t._deleted && !t._isNew && t.name.trim()
      );
      const toInsert = formServiceTemplates.filter(
        (t) => !t._deleted && t._isNew && t.name.trim()
      );

      if (toDelete.length > 0) {
        await supabase
          .from("company_service_templates" as any)
          .delete()
          .in("id", toDelete.map((t) => t.id));
      }
      for (const [idx, t] of toUpdate.entries()) {
        await supabase
          .from("company_service_templates" as any)
          .update({
            name: t.name.trim(),
            description: t.description,
            position: idx,
            liberacao_item_id: t.liberacao_item_id ?? null,
          })
          .eq("id", t.id);
      }
      if (toInsert.length > 0) {
        const baseIdx = toUpdate.length;
        await supabase.from("company_service_templates" as any).insert(
          toInsert.map((t, i) => ({
            company_id: companyId,
            name: t.name.trim(),
            description: t.description,
            position: baseIdx + i,
            liberacao_item_id: t.liberacao_item_id ?? null,
          }))
        );
      }

      // Sync platforms
      await supabase.from("company_platforms").delete().eq("company_id", companyId);
      if (formPlatformIds.length > 0) {
        const { error: platErr } = await supabase.from("company_platforms").insert(
          formPlatformIds.map((platform_id) => ({ company_id: companyId, platform_id }))
        );
        if (platErr) throw platErr;
      }
    },

    onSuccess: () => {
      toast.success(editingCompany ? "Empresa atualizada" : "Empresa cadastrada");
      queryClient.invalidateQueries({ queryKey: ["companies"] });
      queryClient.invalidateQueries({ queryKey: ["company-phones"] });
      setIsDialogOpen(false);
      resetForm();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao salvar"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase
        .from("companies")
        .delete({ count: "exact" })
        .eq("id", id);
      if (error) throw error;
      if (!count) throw new Error("Não foi possível remover: sem permissão para excluir esta empresa.");
    },
    onSuccess: () => {
      toast.success("Empresa removida");
      queryClient.invalidateQueries({ queryKey: ["companies"] });
      queryClient.invalidateQueries({ queryKey: ["company-phones"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao remover"),
  });

  // Observations queries
  const { data: observations = [], isLoading: obsLoading } = useQuery({
    queryKey: ["company-observations", observationsCompany?.id],
    queryFn: async () => {
      if (!observationsCompany) return [];
      const { data, error } = await supabase
        .from("company_observations")
        .select("*")
        .eq("company_id", observationsCompany.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    enabled: !!observationsCompany && isAuthenticated,
  });

  const addObservationMutation = useMutation({
    mutationFn: async () => {
      if (!observationsCompany || !user) throw new Error("Sessão inválida");
      const content = newObservation.trim();
      if (!content) throw new Error("Escreva uma observação");

      const { data: profileData } = await supabase
        .from("profiles")
        .select("name")
        .eq("user_id", user.id)
        .maybeSingle();
      const authorName =
        profileData?.name?.trim() || user.email || "Colaborador";

      const { error } = await supabase.from("company_observations").insert({
        company_id: observationsCompany.id,
        content,
        created_by: user.id,
        author_name: authorName,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setNewObservation("");
      queryClient.invalidateQueries({
        queryKey: ["company-observations", observationsCompany?.id],
      });
    },
    onError: (err: any) =>
      toast.error(err?.message || "Erro ao adicionar observação"),
  });

  const formatObsDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const getInitials = (name: string) =>
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "?";

  const ativas = companies.filter((c) => c.is_active !== false);
  const inativas = companies.filter((c) => c.is_active === false);
  const daAba = aba === "ativas" ? ativas : inativas;
  // Inativas aparecem todas; Ativas pedem a busca (são muitas).
  const hasSearch = searchTerm.trim().length > 0 || aba === "inativas";
  const filtered = !hasSearch ? [] : daAba.filter((c) => {
    const s = searchTerm.toLowerCase();
    return (
      c.name.toLowerCase().includes(s) ||
      (c.cnpj || "").toLowerCase().includes(s) ||
      companyPhones.some(
        (p) => p.company_id === c.id && p.phone_number.includes(s)
      )
    );
  });

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "nome", label: "Nome", value: (c) => c.name },
    { id: "cnpj", label: "CNPJ", value: (c) => c.cnpj || "" },
    { id: "plano", label: "Plano", value: (c) => c.plan_tier || "" },
    { id: "segmento", label: "Segmento", value: (c) => c.segmento || "" },
    { id: "emails", label: "E-mails", value: (c) => (c.emails || []).join(", ") },
  ], []);
  const tabela = useTableColumns<any>("empresas", colunas, filtered);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "empresas", resetKeys: [tabela.filters, searchTerm, aba] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  if (authLoading || !isAuthenticated) return null;

  return (
    <AppLayout>
      <div className="space-y-4">
        <ContatosAbas />
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Empresas</h1>
            <p className="text-sm text-muted-foreground">
              {companies.length} empresa(s) cadastrada(s)
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={sincronizando} title="Lê a situação dos clientes no GSystem e passa os inativos para a aba Inativos"
              onClick={async () => {
                setSincronizando(true);
                try {
                  const r = await sincronizar();
                  toast.success(`Situação atualizada pelo GSystem: ${r.empresasInativas} empresa(s) inativa(s).`);
                  queryClient.invalidateQueries({ queryKey: ["companies"] });
                } catch (e: any) {
                  toast.error(e?.message ?? "Falha ao sincronizar com o GSystem.");
                } finally {
                  setSincronizando(false);
                }
              }}>
              {sincronizando ? "Sincronizando…" : "Sincronizar com GSystem"}
            </Button>
            <Button onClick={openNew}>
              <Plus className="h-4 w-4 mr-2" /> Nova Empresa
            </Button>
          </div>
        </div>

        <Tabs value={aba} onValueChange={(v) => setAba(v as "ativas" | "inativas")}>
          <TabsList>
            <TabsTrigger value="ativas">Ativas ({ativas.length})</TabsTrigger>
            <TabsTrigger value="inativas">Inativos ({inativas.length})</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome, CNPJ ou telefone..."
            className="pl-9"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {hasSearch && (
          <TableToolbar state={tabela} fileName="empresas" semColunas count={tabela.filteredRows.length}>
            <div className="mr-auto flex items-center gap-4 text-xs">{th("plano")}{th("segmento")}</div>
          </TableToolbar>
        )}
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{th("nome")}</TableHead>
                <TableHead>{th("cnpj")}</TableHead>
                
                <TableHead>{th("emails")}</TableHead>
                <TableHead className="w-24">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!hasSearch ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-10 text-muted-foreground">
                    <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    Use o campo de busca acima para consultar empresas.
                  </TableCell>
                </TableRow>
              ) : tabela.filteredRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                    {isLoading ? "Carregando..." : "Nenhuma empresa encontrada"}
                  </TableCell>
                </TableRow>
              ) : (
                paginacao.linhas.map((company: any) => {
                  return (
                    <TableRow key={company.id}>
                      <TableCell className="font-medium">
                        <button
                          type="button"
                          onClick={() => setObservationsCompany(company)}
                          className="text-left text-primary hover:underline focus:outline-none focus-visible:underline inline-flex items-center gap-1.5"
                          title="Ver observações"
                        >
                          <MessageSquare className="h-3.5 w-3.5 opacity-60" />
                          {company.name}
                        </button>
                        {company.is_active === false && (
                          <span className="ml-2 text-xs text-muted-foreground" title={company.situacao_gsystem_em ? `Lido do GSystem em ${new Date(company.situacao_gsystem_em).toLocaleString("pt-BR")}` : undefined}>
                            {company.situacao_gsystem || "Inativo"} no GSystem
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span>{company.cnpj || "—"}</span>
                          {company.plan_tier && (
                            <Badge
                              variant={company.plan_tier === "Prime" ? "default" : "secondary"}
                              className="text-[10px]"
                            >
                              {company.plan_tier}
                            </Badge>
                          )}
                          {company.segmento && (
                            <Badge variant="outline" className="text-[10px]">{company.segmento}</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {(company.emails || []).length > 0
                          ? company.emails.join(", ")
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(company)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              if (confirm("Remover esta empresa?"))
                                deleteMutation.mutate(company.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
          {hasSearch && <TablePagination state={paginacao} />}
        </Card>
      </div>

      {/* Dialog for create/edit */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => { if (!open) { resetForm(); } setIsDialogOpen(open); }}>
        <DialogContent className="max-w-5xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingCompany ? "Editar Empresa" : "Nova Empresa"}
            </DialogTitle>
          </DialogHeader>

          <Tabs defaultValue="dados" className="mt-2">
            <TabsList className="flex flex-wrap h-auto">
              <TabsTrigger value="dados">Dados</TabsTrigger>
              <TabsTrigger value="contatos">Contatos</TabsTrigger>
              <TabsTrigger value="instrucoes">Instruções</TabsTrigger>
              <TabsTrigger value="padrao-servicos">Padrão Serviços</TabsTrigger>
              <TabsTrigger value="plataformas">Plataformas</TabsTrigger>
            </TabsList>

            <TabsContent value="dados" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Nome *</Label>
                  <Input
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Nome da empresa"
                  />
                </div>
                <div className="space-y-2">
                  <Label>CNPJ</Label>
                  <Input
                    value={formCnpj}
                    onChange={(e) => setFormCnpj(e.target.value)}
                    onBlur={() => void sugerirSegmento(false)}
                    placeholder="00.000.000/0000-00"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Segmento</Label>
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" disabled={buscandoSegmento || !cnpjConsultavel(formCnpj)} onClick={() => void sugerirSegmento(true)}>
                    {buscandoSegmento ? "Consultando…" : "Buscar pelo CNPJ"}
                  </Button>
                </div>
                <Input
                  list="empresas-segmentos"
                  value={formSegmento}
                  onChange={(e) => setFormSegmento(e.target.value)}
                  placeholder="Ex.: Transporte de cargas, Locadora, Mineração"
                  maxLength={80}
                />
                <datalist id="empresas-segmentos">
                  {segmentosSugeridos.map((s) => <option key={s} value={s} />)}
                </datalist>
                {segmentoCnae && <p className="text-[11px] text-muted-foreground">Atividade na Receita: {segmentoCnae}</p>}
                <p className="text-[11px] text-muted-foreground">Preenchido sozinho pelo CNPJ quando estiver vazio; sem segmento encontrado fica "{SEGMENTO_A_DEFINIR}". Você pode trocar. Aparece em CRM › Pós-venda › Carteira.</p>
              </div>

              <div className="space-y-2">
                <Label>Plano do cliente</Label>
                <div className="flex flex-wrap gap-4">
                  {PLAN_TIERS.map((tier) => (
                    <label key={tier} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={formPlanTier === tier}
                        onCheckedChange={(v) => setFormPlanTier(v ? tier : "")}
                      />
                      <span>{tier}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Telefone principal</Label>
                <Input
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="(00) 00000-0000"
                />
              </div>


              <div className="space-y-2">
                <Label>E-mails (separados por vírgula)</Label>
                <Input
                  value={formEmails}
                  onChange={(e) => setFormEmails(e.target.value)}
                  placeholder="email1@empresa.com, email2@empresa.com"
                />
              </div>

              <Separator />

              {/* Linked phones for lookup */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Telefones vinculados (para identificação automática)</Label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setFormPhones([...formPhones, ""])}
                  >
                    <Plus className="h-3 w-3 mr-1" /> Adicionar
                  </Button>
                </div>
                {formPhones.map((phone, idx) => (
                  <div key={idx} className="flex gap-2">
                    <Input
                      value={phone}
                      onChange={(e) => {
                        const newPhones = [...formPhones];
                        newPhones[idx] = e.target.value;
                        setFormPhones(newPhones);
                      }}
                      placeholder="5511999999999"
                    />
                    {formPhones.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setFormPhones(formPhones.filter((_, i) => i !== idx))
                        }
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <Label>Observação</Label>
                <Textarea
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Informações importantes sobre a empresa (aparecem no Pós-venda)..."
                  rows={4}
                />
              </div>
            </TabsContent>

            <TabsContent value="contatos" className="space-y-2 mt-4">
              <div className="flex items-center justify-between">
                <Label>Contatos da empresa</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setFormContacts([...formContacts, { name: "", sector: "", phone: "", email: "", is_prime: false, notificacoes: [], observacao: "" }])
                  }
                >
                  <Plus className="h-3 w-3 mr-1" /> Adicionar
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Marque em "Recebe" quais avisos vão para cada contato. Pode marcar o mesmo aviso em vários contatos: todos recebem
                (ex.: o Reconnect envia os eventos de veículo sem comunicação para os contatos marcados).
              </p>
              <ContatosTabela
                contatos={formContacts}
                onChange={setFormContacts}
                salvarObservacao={salvarObservacao}
                contatoGravado={contatoGravado}
                salvandoObs={salvandoObs}
                empresaNome={editingCompany?.name}
              />
            </TabsContent>

            <TabsContent value="instrucoes" className="space-y-2 mt-4">
              <Label>Instruções de atendimento</Label>
              <Textarea
                value={formInstructions}
                onChange={(e) => setFormInstructions(e.target.value)}
                placeholder="Instruções específicas para atendimento desta empresa..."
                rows={10}
              />
            </TabsContent>

            <TabsContent value="padrao-servicos" className="space-y-3 mt-4">
              <PadraoServicosEmpresa itens={formServiceTemplates} onChange={setFormServiceTemplates} />
            </TabsContent>

            <TabsContent value="plataformas" className="space-y-3 mt-4">
              <div>
                <Label>Plataformas do cliente</Label>
                <p className="text-xs text-muted-foreground">
                  Selecione uma ou mais plataformas. Cadastre novas em Configurações → Encaminhamento → Plataforma.
                </p>
              </div>
              {platforms.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">
                  Nenhuma plataforma cadastrada ainda.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {platforms.map((p) => {
                    const checked = formPlatformIds.includes(p.id);
                    return (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() =>
                          setFormPlatformIds((prev) =>
                            prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                          )
                        }
                        className={`flex items-start gap-2 rounded-md border p-2 text-left transition-colors ${
                          checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                        }`}
                      >
                        <span
                          className={`mt-0.5 h-4 w-4 shrink-0 rounded border flex items-center justify-center text-[10px] ${
                            checked ? "bg-primary text-primary-foreground border-primary" : "border-muted-foreground/40"
                          }`}
                        >
                          {checked ? "✓" : ""}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium truncate">{p.name}</span>
                          {p.description && (
                            <span className="block text-xs text-muted-foreground line-clamp-2">
                              {p.description}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </TabsContent>

          </Tabs>


          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancelar</Button>
            </DialogClose>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={!formName.trim() || saveMutation.isPending}
            >
              {saveMutation.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Observations dialog */}
      <Dialog
        open={!!observationsCompany}
        onOpenChange={(open) => {
          if (!open) {
            setObservationsCompany(null);
            setNewObservation("");
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5" />
              Observações — {observationsCompany?.name}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-2">
            <Label>Nova observação</Label>
            <Textarea
              value={newObservation}
              onChange={(e) => setNewObservation(e.target.value)}
              placeholder="Escreva uma observação sobre este cliente..."
              rows={3}
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() => addObservationMutation.mutate()}
                disabled={
                  !newObservation.trim() || addObservationMutation.isPending
                }
              >
                <Send className="h-4 w-4 mr-2" />
                {addObservationMutation.isPending
                  ? "Adicionando..."
                  : "Adicionar observação"}
              </Button>
            </div>
          </div>

          <Separator />

          <div className="flex-1 min-h-0">
            <div className="text-xs text-muted-foreground mb-2">
              Histórico ({observations.length})
            </div>
            <ScrollArea className="h-[40vh] pr-3">
              {obsLoading ? (
                <div className="text-sm text-muted-foreground text-center py-8">
                  Carregando histórico...
                </div>
              ) : observations.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-8">
                  Nenhuma observação registrada ainda.
                </div>
              ) : (
                <div className="space-y-3">
                  {observations.map((obs: any) => (
                    <div
                      key={obs.id}
                      className="flex gap-3 rounded-md border border-border p-3 bg-muted/30"
                    >
                      <Avatar className="h-8 w-8 shrink-0">
                        <AvatarFallback className="text-xs bg-primary/10 text-primary">
                          {getInitials(obs.author_name || "?")}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-sm font-medium text-foreground truncate">
                            {obs.author_name || "Colaborador"}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {formatObsDate(obs.created_at)}
                          </span>
                        </div>
                        <p className="text-sm text-foreground whitespace-pre-wrap break-words">
                          {obs.content}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
