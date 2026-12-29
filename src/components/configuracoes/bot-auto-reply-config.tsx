import { ReescreverNoPadrao } from "@/components/robo/reescrever-padrao";
import { PADRAO_ESCRITA_PADRAO } from "@/lib/bot-aprendizado";
import { EvolucaoMeta } from "@/components/robo/evolucao-meta";
import { ConversasComRobo } from "@/components/robo/conversas-com-robo";
import { ModoConversaRobo } from "@/components/robo/modo-conversa";
import { Aprendizado } from "@/components/robo/aprendizado";
import { ValidarAvaliacoes } from "@/components/robo/validar-avaliacoes";
import { AvaliarRespostasRobo } from "@/components/robo/avaliar-respostas";
import { ConversasInternas } from "@/components/configuracoes/conversas-internas";
import { GraduationCap, Target, ThumbsUp, Building2 } from "lucide-react";
import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Bot, Plus, Pencil, Trash2, FlaskConical, Lightbulb, Sparkles, X, ListChecks, Settings2, Eye, Send, PowerOff,
  MessageSquareWarning,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { CATALOG, type CatalogEntry } from "@/lib/bot-catalog";
import { testBotAutoReply, getBotAutoReplyInsights, suggestBotAutoReplyRules } from "@/lib/bot-auto-reply.functions";
import { chavesDoModo, contagemDoAssunto, modoDoRobo, separarRuido, type ModoRobo } from "@/lib/bot-sugestoes";

const CHAVE_DESCARTADAS = "robo-atendimento:descartadas";
const lerDescartadas = (): Set<string> => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_DESCARTADAS) || "[]");
    return new Set(Array.isArray(v) ? v.map(String) : []);
  } catch {
    return new Set();
  }
};

type Settings = {
  id: string;
  is_enabled: boolean;
  observe_only: boolean;
  greeting_seconds: number;
  follow_up_minutes: number;
  start_hour: string;
  end_hour: string;
  max_replies_per_chat: number;
  channel_id: string | null;
  skip_when_ticket_open: boolean;
  fallback_enabled: boolean;
  fallback_text: string;
  padrao_escrita?: string | null;
  ai_enabled: boolean;
  ai_min_confidence: number;
  permite_teste_manual?: boolean;
  robo_seu_instalador_ativo?: boolean;
};

type Rule = {
  id: string;
  name: string;
  is_enabled: boolean;
  keywords: string[];
  reply_text: string;
  reply_text_complete: string | null;
  required_fields: string[];
  target_sector: string | null;
  priority: number;
  from_catalog: boolean;
  catalog_key: string | null;
  is_greeting: boolean;
  create_ticket: boolean;
  ticket_priority: string;
};

const FIELD_OPTIONS: Array<{ key: string; label: string; auto: boolean }> = [
  { key: "cpf_cnpj", label: "CPF/CNPJ", auto: true },
  { key: "placa", label: "Placa", auto: true },
  { key: "periodo", label: "Período", auto: true },
  { key: "email", label: "E-mail / usuário", auto: true },
  { key: "cidade", label: "Cidade", auto: false },
];

const FIELD_LABEL: Record<string, string> = Object.fromEntries(
  FIELD_OPTIONS.map((f) => [f.key, f.label]),
);

const canonicalField = (field: string): string | null => {
  const f = (field || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!f) return null;
  if (f.includes("cpf") || f.includes("cnpj") || f.includes("documento")) return "cpf_cnpj";
  if (f.includes("placa")) return "placa";
  if (f.includes("periodo") || f.includes("data")) return "periodo";
  if (f.includes("cidade")) return "cidade";
  if (f.includes("mail") || f.includes("usuario")) return "email";
  return null;
};

const toCanonicalList = (fields: string[]): string[] => [
  ...new Set((fields || []).map(canonicalField).filter((f): f is string => !!f)),
];

type RuleForm = {
  name: string;
  is_enabled: boolean;
  keywords: string;
  reply_text: string;
  reply_text_complete: string;
  required_fields: string[];
  target_sector: string;
  priority: number;
  is_greeting: boolean;
  create_ticket: boolean;
  ticket_priority: string;
};

const EMPTY_FORM: RuleForm = {
  name: "",
  is_enabled: true,
  keywords: "",
  reply_text: "",
  reply_text_complete: "",
  required_fields: [],
  target_sector: "Atendimento",
  priority: 100,
  is_greeting: false,
  create_ticket: false,
  ticket_priority: "media",
};

const splitList = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

export function BotAutoReplyConfig() {
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [form, setForm] = useState<RuleForm>(EMPTY_FORM);
  const [testText, setTestText] = useState("");
  const [testResult, setTestResult] = useState<any>(null);
  const [testing, setTesting] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [fromSuggestion, setFromSuggestion] = useState<any | null>(null);
  const [mostrarRuido, setMostrarRuido] = useState(false);
  const [descartadas, setDescartadas] = useState<Set<string>>(() => (typeof window === "undefined" ? new Set() : lerDescartadas()));
  const salvarDescartadas = (novo: Set<string>) => {
    setDescartadas(novo);
    try { localStorage.setItem(CHAVE_DESCARTADAS, JSON.stringify([...novo].slice(-500))); } catch { /* navegador sem armazenamento */ }
  };

  const { data: settings } = useQuery<Settings | null>({
    queryKey: ["bot-auto-reply-settings"],
    queryFn: async () => {
      const { data } = await supabase
        .from("bot_auto_reply_settings" as any)
        .select("*")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      return (data as any) || null;
    },
  });

  const { data: rules = [] } = useQuery<Rule[]>({
    queryKey: ["bot-auto-reply-rules"],
    queryFn: async () => {
      const { data } = await supabase
        .from("bot_auto_reply_rules" as any)
        .select("*")
        .order("priority", { ascending: true });
      return ((data as any[]) || []) as Rule[];
    },
  });

  const { data: sectors = [] } = useQuery({
    queryKey: ["sectors-active"],
    queryFn: async () => {
      const { data } = await supabase.from("sectors").select("id, name").eq("is_active", true).order("name");
      return data || [];
    },
  });

  const { data: insights } = useQuery({
    queryKey: ["bot-auto-reply-insights"],
    queryFn: () => getBotAutoReplyInsights({ data: { days: 30 } }),
  });

  const saveSettings = useMutation({
    mutationFn: async (patch: Partial<Settings>) => {
      if (!settings) return;
      const { error } = await supabase
        .from("bot_auto_reply_settings" as any)
        .update(patch as any)
        .eq("id", settings.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bot-auto-reply-settings"] }),
    onError: (e: any) => toast.error(e?.message || "Não foi possível salvar"),
  });

  const patchSettings = (patch: Partial<Settings>) => {
    qc.setQueryData(["bot-auto-reply-settings"], (old: any) => (old ? { ...old, ...patch } : old));
    saveSettings.mutate(patch);
  };

  const enabledCatalogKeys = new Set(rules.map((r) => r.catalog_key).filter(Boolean) as string[]);

  const enableFromCatalog = async (entry: CatalogEntry) => {
    const { error } = await supabase.from("bot_auto_reply_rules" as any).insert({
      name: entry.name,
      keywords: entry.keywords,
      reply_text: entry.reply_text,
      required_fields: toCanonicalList(entry.required_fields),
      target_sector: entry.target_sector,
      from_catalog: true,
      catalog_key: entry.catalog_key,
      is_greeting: !!entry.is_greeting,
      priority: entry.is_greeting ? 900 : 100,
    } as any);
    if (error) { toast.error(error.message); return; }
    toast.success(`Automação "${entry.name}" habilitada`);
    qc.invalidateQueries({ queryKey: ["bot-auto-reply-rules"] });
  };

  const openCreate = () => { setEditing(null); setFromSuggestion(null); setForm(EMPTY_FORM); setDialogOpen(true); };

  const openEdit = (r: Rule) => {
    setEditing(r);
    setFromSuggestion(null);
    setForm({
      name: r.name,
      is_enabled: r.is_enabled,
      keywords: (r.keywords || []).join(", "),
      reply_text: r.reply_text,
      reply_text_complete: r.reply_text_complete || "",
      required_fields: toCanonicalList(r.required_fields || []),
      target_sector: r.target_sector || "Atendimento",
      priority: r.priority,
      is_greeting: r.is_greeting,
      create_ticket: r.create_ticket,
      ticket_priority: r.ticket_priority || "media",
    });
    setDialogOpen(true);
  };

  const toggleField = (key: string) =>
    setForm((f) => ({
      ...f,
      required_fields: f.required_fields.includes(key)
        ? f.required_fields.filter((k) => k !== key)
        : [...f.required_fields, key],
    }));

  const saveRule = async () => {
    if (!form.name.trim() || !form.reply_text.trim()) {
      toast.error("Preencha nome e texto de resposta");
      return;
    }
    const payload: any = {
      name: form.name.trim(),
      is_enabled: form.is_enabled,
      keywords: splitList(form.keywords),
      reply_text: form.reply_text,
      reply_text_complete: form.reply_text_complete.trim() || null,
      required_fields: form.required_fields,
      target_sector: form.target_sector,
      priority: form.priority,
      is_greeting: form.is_greeting,
      create_ticket: form.create_ticket,
      ticket_priority: form.ticket_priority,
    };
    const { error } = editing
      ? await supabase.from("bot_auto_reply_rules" as any).update(payload).eq("id", editing.id)
      : await supabase.from("bot_auto_reply_rules" as any).insert(payload);
    if (error) { toast.error(error.message); return; }
    toast.success(editing ? "Assunto atualizado" : "Assunto criado");
    if (fromSuggestion) setSuggestions((prev) => prev.filter((x) => x !== fromSuggestion));
    setFromSuggestion(null);
    setDialogOpen(false);
    qc.invalidateQueries({ queryKey: ["bot-auto-reply-rules"] });
  };

  const toggleRule = async (r: Rule, v: boolean) => {
    await supabase.from("bot_auto_reply_rules" as any).update({ is_enabled: v }).eq("id", r.id);
    qc.invalidateQueries({ queryKey: ["bot-auto-reply-rules"] });
  };

  const removeRule = async (r: Rule) => {
    if (!confirm(`Excluir a automação "${r.name}"?`)) return;
    await supabase.from("bot_auto_reply_rules" as any).delete().eq("id", r.id);
    toast.success("Automação removida");
    qc.invalidateQueries({ queryKey: ["bot-auto-reply-rules"] });
  };

  const runTest = async () => {
    if (!testText.trim()) return;
    setTesting(true);
    try {
      const res = await testBotAutoReply({ data: { text: testText } });
      setTestResult(res);
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível testar");
    } finally {
      setTesting(false);
    }
  };

  const loadSuggestions = async () => {
    setSuggesting(true);
    try {
      const res = await suggestBotAutoReplyRules({ data: { days: 30 } });
      setSuggestions(res.suggestions);
      if (!res.suggestions.length) toast.info(res.note || "Sem sugestões por enquanto");
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível gerar sugestões");
    } finally {
      setSuggesting(false);
    }
  };

  /** Abre o formulário já preenchido com a sugestão da IA, para revisar antes de criar. */
  const reviewSuggestion = (sug: any) => {
    setEditing(null);
    setFromSuggestion(sug);
    setForm({
      ...EMPTY_FORM,
      name: String(sug.name || ""),
      keywords: (sug.keywords || []).join(", "),
      reply_text: String(sug.reply_text || ""),
      required_fields: toCanonicalList(sug.required_fields || []),
    });
    setDialogOpen(true);
  };

  /** Cria uma automação já preenchida com a pergunta que o robô não entendeu. */
  const createFromQuestion = (sample: { text: string; suggestedKeywords: string[] }) => {
    const words = sample.suggestedKeywords.length ? sample.suggestedKeywords : [sample.text.trim()];
    setEditing(null);
    setFromSuggestion(null);
    setForm({
      ...EMPTY_FORM,
      name: sample.text.trim().slice(0, 60),
      keywords: words.join(", "),
      reply_text: "",
    });
    setDialogOpen(true);
  };

  /** Adiciona as palavras da pergunta a uma automação existente. */
  const addQuestionToRule = async (
    ruleId: string,
    sample: { text: string; suggestedKeywords: string[] },
  ) => {
    const rule = rules.find((r) => r.id === ruleId);
    if (!rule) return;
    const words = sample.suggestedKeywords.length ? sample.suggestedKeywords : [sample.text.trim()];
    const merged = [...new Set([...(rule.keywords || []), ...words])];
    const { error } = await supabase
      .from("bot_auto_reply_rules" as any)
      .update({ keywords: merged })
      .eq("id", ruleId);
    if (error) { toast.error(error.message); return; }
    toast.success(`Pergunta adicionada à automação "${rule.name}"`);
    qc.invalidateQueries({ queryKey: ["bot-auto-reply-rules"] });
    qc.invalidateQueries({ queryKey: ["bot-auto-reply-insights"] });
  };

  const modo = modoDoRobo(settings);
  const naoEntendidas = (insights?.unmatchedSamples ?? []).filter((m) => !descartadas.has(m.text));
  const { uteis: perguntasUteis, ruido: perguntasRuido } = separarRuido(naoEntendidas);
  const perguntasVisiveis = mostrarRuido ? naoEntendidas : perguntasUteis;
  const catalogoDisponivel = CATALOG.filter((e) => !enabledCatalogKeys.has(e.catalog_key));
  const totalSugestoes = suggestions.length + perguntasUteis.length;
  const totalAnalisadas =
    (insights?.totals.sent ?? 0) + (insights?.totals.simulated ?? 0) + (insights?.totals.unmatched ?? 0) + (insights?.totals.skipped ?? 0);
  const duvidas = contagemDoAssunto("Dúvida (resposta padrão)", insights?.topIntents);
  const pct = (n: number) => (totalAnalisadas ? Math.round((n * 100) / totalAnalisadas) : 0);

  const MODOS: Array<{ key: ModoRobo; titulo: string; texto: string; icone: any }> = [
    { key: "desligado", titulo: "Desligado", texto: "Não lê nem responde.", icone: PowerOff },
    { key: "observando", titulo: "Observando", texto: "Classifica e registra, sem enviar nada.", icone: Eye },
    { key: "respondendo", titulo: "Respondendo", texto: "Responde os clientes de verdade.", icone: Send },
  ];

  return (
    <div className="space-y-6">
      {/* Situação: modo + números */}
      <Card>
        <CardContent className="space-y-5 pt-6">
          <div className="space-y-2">
            <Label className="text-base">Como o robô está trabalhando</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              {MODOS.map((m) => {
                const ativo = modo === m.key;
                const Icone = m.icone;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      if (m.key === modo) return;
                      if (m.key === "respondendo" && !confirm("O robô vai responder os clientes de verdade no WhatsApp. Confirma?")) return;
                      patchSettings(chavesDoModo(m.key));
                    }}
                    className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                      ativo
                        ? m.key === "respondendo"
                          ? "border-green-600 bg-green-50 dark:bg-green-950/30"
                          : m.key === "observando"
                            ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30"
                            : "border-foreground/40 bg-muted"
                        : "hover:bg-muted/50"
                    }`}
                  >
                    <Icone className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <span className="block text-sm font-medium">{m.titulo}</span>
                      <span className="block text-xs text-muted-foreground">{m.texto}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {modo !== "respondendo" && (
              <p className="text-xs text-muted-foreground">
                Com o robô sem responder, o sistema não envia menu, respostas por assunto/IA nem cobrança de inatividade.
                Mensagem de fora do horário, de finalização e pesquisa de satisfação continuam sendo enviadas.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            {[
              { label: "Mensagens analisadas (30 dias)", value: totalAnalisadas, hint: null },
              {
                label: modo === "respondendo" ? "Respondidas por assunto" : "Respondidas por assunto (simulado)",
                value: Math.max(0, (insights?.totals.sent ?? 0) + (insights?.totals.simulated ?? 0) - duvidas),
                hint: `${pct(Math.max(0, (insights?.totals.sent ?? 0) + (insights?.totals.simulated ?? 0) - duvidas))}%`,
              },
              { label: "Só \"estou verificando\"", value: duvidas, hint: `${pct(duvidas)}% — quanto menor, melhor` },
              { label: "Não entendidas", value: insights?.totals.unmatched ?? 0, hint: `${pct(insights?.totals.unmatched ?? 0)}%` },
            ].map((k) => (
              <div key={k.label} className="rounded-lg border p-3">
                <div className="text-2xl font-semibold">{k.value}</div>
                <div className="text-xs text-muted-foreground">{k.label}</div>
                {k.hint && <div className="text-xs text-muted-foreground/80">{k.hint}</div>}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="sugestoes" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="sugestoes" className="gap-1">
            <Lightbulb className="h-3.5 w-3.5" /> Sugestões
            {totalSugestoes > 0 && <Badge className="ml-1 h-5 px-1.5">{totalSugestoes}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="assuntos" className="gap-1">
            <ListChecks className="h-3.5 w-3.5" /> Assuntos
            <Badge variant="secondary" className="ml-1 h-5 px-1.5">{rules.filter((r) => r.is_enabled).length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="aprendizado" className="gap-1">
            <GraduationCap className="h-3.5 w-3.5" /> Aprendizado
          </TabsTrigger>
          <TabsTrigger value="meta" className="gap-1">
            <Target className="h-3.5 w-3.5" /> Evolução da meta
          </TabsTrigger>
          <TabsTrigger value="avaliacoes" className="gap-1">
            <ThumbsUp className="h-3.5 w-3.5" /> Avaliações
          </TabsTrigger>
          <TabsTrigger value="internas" className="gap-1">
            <Building2 className="h-3.5 w-3.5" /> Conversas internas
          </TabsTrigger>
          <TabsTrigger value="testar" className="gap-1">
            <FlaskConical className="h-3.5 w-3.5" /> Testar
          </TabsTrigger>
          <TabsTrigger value="config" className="gap-1">
            <Settings2 className="h-3.5 w-3.5" /> Configurações
          </TabsTrigger>
        </TabsList>

        <TabsContent value="aprendizado" className="space-y-4"><Aprendizado /></TabsContent>
        <TabsContent value="meta" className="space-y-4"><EvolucaoMeta /></TabsContent>
        <TabsContent value="internas" className="space-y-4"><ConversasInternas /></TabsContent>
        <TabsContent value="avaliacoes" className="space-y-4"><AvaliarRespostasRobo /><ValidarAvaliacoes /></TabsContent>

        {/* ---------------- SUGESTÕES ---------------- */}
        <TabsContent value="sugestoes" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" /> Novos assuntos sugeridos pela IA
                </CardTitle>
                <CardDescription>
                  A IA lê as mensagens que o robô não entendeu nos últimos 30 dias e agrupa em assuntos. Revise o texto antes de criar.
                </CardDescription>
              </div>
              <Button size="sm" onClick={loadSuggestions} disabled={suggesting}>
                <Lightbulb className="mr-2 h-4 w-4" />
                {suggesting ? "Analisando..." : suggestions.length ? "Gerar de novo" : "Gerar sugestões"}
              </Button>
            </CardHeader>
            <CardContent>
              {!suggestions.length ? (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {suggesting
                    ? "Lendo as mensagens..."
                    : "Clique em \"Gerar sugestões\". Leva alguns segundos e nada é criado sem você revisar."}
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {suggestions.map((s, idx) => (
                    <div key={idx} className="flex flex-col gap-3 rounded-lg border p-4">
                      <div className="font-medium">{s.name}</div>
                      <p className="whitespace-pre-line rounded-md bg-muted/50 p-3 text-sm">{s.reply_text}</p>
                      {!!(s.required_fields || []).length && (
                        <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                          Pede: {(s.required_fields || []).map((f: string) => <Badge key={f} variant="outline">{f}</Badge>)}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1">
                        {(s.keywords || []).slice(0, 10).map((k: string) => (
                          <Badge key={k} variant="secondary" className="font-normal">{k}</Badge>
                        ))}
                      </div>
                      <div className="mt-auto flex gap-2">
                        <Button size="sm" onClick={() => reviewSuggestion(s)}>
                          <Pencil className="mr-1 h-3.5 w-3.5" /> Revisar e criar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setSuggestions((prev) => prev.filter((x) => x !== s))}>
                          <X className="mr-1 h-3.5 w-3.5" /> Descartar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquareWarning className="h-4 w-4" /> Mensagens que o robô não entendeu
              </CardTitle>
              <CardDescription>
                Ensine o robô: crie um assunto novo ou junte a mensagem a um assunto que já existe. Agradecimentos e
                respostas curtas ("ok", "obrigado", placas soltas) ficam escondidos.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {perguntasUteis.length} para revisar
                  {perguntasRuido.length > 0 && ` · ${perguntasRuido.length} curtas escondidas`}
                  {descartadas.size > 0 && ` · ${descartadas.size} ignoradas`}
                </span>
                <div className="flex items-center gap-3">
                  {descartadas.size > 0 && (
                    <button type="button" className="underline" onClick={() => salvarDescartadas(new Set())}>
                      Mostrar ignoradas
                    </button>
                  )}
                  <label className="flex items-center gap-2">
                    <Switch checked={mostrarRuido} onCheckedChange={setMostrarRuido} />
                    Mostrar curtas
                  </label>
                </div>
              </div>
              {!perguntasVisiveis.length ? (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nada para revisar agora. 🎉
                </div>
              ) : (
                <div className="max-h-[32rem] divide-y overflow-y-auto rounded-lg border">
                  {perguntasVisiveis.map((m) => (
                    <div key={m.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">"{m.text}"</p>
                        <p className="text-xs text-muted-foreground">
                          {m.count > 1 ? `${m.count} vezes` : "1 vez"}
                          {!!m.suggestedKeywords.length && ` · palavras: ${m.suggestedKeywords.join(", ")}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button size="sm" variant="outline" onClick={() => createFromQuestion(m)}>
                          <Plus className="mr-1 h-3.5 w-3.5" /> Novo assunto
                        </Button>
                        <Select onValueChange={(v) => addQuestionToRule(v, m)}>
                          <SelectTrigger className="h-8 w-[190px]">
                            <SelectValue placeholder="Juntar a um assunto..." />
                          </SelectTrigger>
                          <SelectContent>
                            {rules.map((r) => (
                              <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Ignorar esta mensagem"
                          onClick={() => salvarDescartadas(new Set([...descartadas, m.text]))}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------- ASSUNTOS ---------------- */}
        <TabsContent value="assuntos" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle>Assuntos que o robô responde</CardTitle>
                <CardDescription>
                  Cada assunto tem palavras-chave, o texto de resposta e os dados que o robô pede. O número mostra
                  quantas mensagens caíram nele em 30 dias.
                </CardDescription>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <ReescreverNoPadrao />
                <Button size="sm" onClick={openCreate}>
                  <Plus className="mr-2 h-4 w-4" /> Novo assunto
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {rules.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  Nenhum assunto ainda. Ative um dos prontos abaixo ou crie um novo.
                </div>
              ) : (
                <div className="divide-y rounded-lg border">
                  {[...rules]
                    .sort((a, b) => contagemDoAssunto(b.name, insights?.topIntents) - contagemDoAssunto(a.name, insights?.topIntents))
                    .map((r) => {
                      const n = contagemDoAssunto(r.name, insights?.topIntents);
                      return (
                        <div key={r.id} className={`flex items-start gap-3 p-3 ${r.is_enabled ? "" : "opacity-60"}`}>
                          <Switch checked={r.is_enabled} onCheckedChange={(v) => toggleRule(r, v)} className="mt-0.5" />
                          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEdit(r)}>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{r.name}</span>
                              <Badge variant={n ? "default" : "outline"} className="h-5 px-1.5">{n} msg</Badge>
                              {r.target_sector && <Badge variant="secondary">{r.target_sector}</Badge>}
                              {r.is_greeting && <Badge variant="outline">saudação</Badge>}
                              {!!(r.required_fields || []).length && (
                                <span className="text-xs text-muted-foreground">
                                  pede {(r.required_fields || []).map((f) => FIELD_LABEL[canonicalField(f) || ""] || f).join(", ")}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 line-clamp-2 whitespace-pre-line text-sm text-muted-foreground">{r.reply_text}</p>
                          </button>
                          <div className="flex shrink-0 items-center">
                            <Button variant="ghost" size="icon" onClick={() => openEdit(r)} title="Editar">
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => removeRule(r)} title="Excluir">
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </CardContent>
          </Card>

          {catalogoDisponivel.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Assuntos prontos para ativar</CardTitle>
                <CardDescription>Já vêm com texto e os dados que o robô deve pedir. Ative com um clique e ajuste depois.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2">
                  {catalogoDisponivel.map((entry) => {
                    const n = contagemDoAssunto(entry.name, insights?.topIntents);
                    return (
                      <div key={entry.catalog_key} className="flex flex-col gap-2 rounded-lg border p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            {entry.name}
                            <Badge variant={n ? "default" : "outline"} className="ml-2 align-middle">{n} msg</Badge>
                          </span>
                          <Button size="sm" onClick={() => enableFromCatalog(entry)}>Ativar</Button>
                        </div>
                        <p className="line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{entry.reply_text}</p>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ---------------- TESTAR ---------------- */}
        <TabsContent value="testar">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4" /> Testar uma mensagem
              </CardTitle>
              <CardDescription>
                Digite uma frase como o cliente escreveria e veja o que o robô responderia. Nada é enviado.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={testText}
                  onChange={(e) => setTestText(e.target.value)}
                  placeholder="Ex.: preciso do relatório da ABC1D23 de 01/09 a 10/09"
                  onKeyDown={(e) => { if (e.key === "Enter") runTest(); }}
                />
                <Button onClick={runTest} disabled={testing}>{testing ? "Testando..." : "Testar"}</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {["Bom dia, preciso da 2ª via do boleto", "Meu caminhão está sem sinal desde ontem", "Quero agendar uma instalação em Betim", "Esqueci a senha do aplicativo"].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    className="rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-muted"
                    onClick={() => setTestText(ex)}
                  >
                    {ex}
                  </button>
                ))}
              </div>
              {testResult && (
                <div className="space-y-2 rounded-lg border p-4 text-sm">
                  {testResult.matched ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={testResult.isFallback ? "secondary" : "default"}>{testResult.ruleName}</Badge>
                        {testResult.sector && <Badge variant="outline">{testResult.sector}</Badge>}
                        {testResult.aiUsed && <Badge variant="outline">pela IA · {Math.round((testResult.aiConfidence || 0) * 100)}%</Badge>}
                        {testResult.isFallback && (
                          <span className="text-xs text-muted-foreground">Não ficou claro: o robô só avisa que está verificando.</span>
                        )}
                      </div>
                      <div className="rounded-md bg-green-50 p-3 dark:bg-green-950/30">
                        <p className="mb-1 text-xs text-muted-foreground">O robô responderia:</p>
                        <p className="whitespace-pre-line">{testResult.replyPreview}</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Reconhecido na mensagem:{" "}
                        {Object.keys(testResult.collected || {}).length
                          ? Object.entries(testResult.collected as Record<string, string>)
                              .map(([k, v]) => `${FIELD_LABEL[k] || k}: ${v}`)
                              .join(" · ")
                          : "—"}
                        {!!testResult.missingFields?.length &&
                          ` · ainda falta: ${testResult.missingFields.map((f: string) => FIELD_LABEL[f] || f).join(", ")}`}
                      </p>
                      {testResult.dataComplete && (
                        <p className="text-xs text-muted-foreground">
                          {testResult.willReply
                            ? "O cliente já enviou tudo — o robô usaria a resposta de confirmação."
                            : "O cliente já enviou tudo e não há resposta de confirmação — o robô ficaria calado e passaria ao operador."}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-muted-foreground">Nenhum assunto responderia — a conversa seguiria direto para o operador.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------- CONFIGURAÇÕES ---------------- */}
        <TabsContent value="config">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bot className="h-5 w-5" /> Como o robô se comporta</CardTitle>
              <CardDescription>As configurações valem para toda a empresa.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50/40 p-4 dark:bg-emerald-950/20">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Fase de testes: habilitar o robô por conversa</Label>
                    <p className="text-sm text-muted-foreground">
                      Com isto ligado, aparece o botão <b>Habilitar robô</b> no topo de cada conversa. O robô responde de verdade
                      só nas conversas em que alguém ligou; todas as outras continuam em modo escuta.
                    </p>
                  </div>
                  <Switch
                    checked={!!settings?.permite_teste_manual}
                    onCheckedChange={(v) => patchSettings({ permite_teste_manual: v } as any)}
                  />
                </div>
                <ConversasComRobo />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-sky-300 bg-sky-50/40 p-4 dark:bg-sky-950/20">
                <div>
                  <Label className="text-base">Robô no WhatsApp do Seu Instalador</Label>
                  <p className="text-sm text-muted-foreground">
                    Responde todas as conversas do número do Seu Instalador (agendamento de serviços), no mesmo horário de
                    funcionamento do robô — sem precisar habilitar conversa por conversa. Não consulta faturas, placas nem
                    chamados da Online. Precisa do <b>modo conversa</b> ligado.
                  </p>
                </div>
                <Switch
                  checked={!!settings?.robo_seu_instalador_ativo}
                  onCheckedChange={(v) => patchSettings({ robo_seu_instalador_ativo: v } as any)}
                />
              </div>

              <ModoConversaRobo settings={settings as any} patchSettings={patchSettings as any} />

              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <Label className="text-base">Não responder quem já tem chamado aberto</Label>
                  <p className="text-sm text-muted-foreground">Evita mensagem automática em atendimentos em andamento.</p>
                </div>
                <Switch
                  checked={!!settings?.skip_when_ticket_open}
                  onCheckedChange={(v) => patchSettings({ skip_when_ticket_open: v })}
                />
              </div>

              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Entendimento por IA</Label>
                    <p className="text-sm text-muted-foreground">
                      Quando as palavras-chave não resolvem, a IA lê a mensagem e escolhe o assunto mais provável.
                    </p>
                  </div>
                  <Switch
                    checked={settings?.ai_enabled !== false}
                    onCheckedChange={(v) => patchSettings({ ai_enabled: v })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Certeza mínima da IA (%)</Label>
                  <Input
                    type="number"
                    min={10}
                    max={100}
                    className="w-32"
                    value={Math.round((settings?.ai_min_confidence ?? 0.6) * 100)}
                    onChange={(e) =>
                      patchSettings({ ai_min_confidence: Math.min(100, Math.max(10, Number(e.target.value) || 60)) / 100 })
                    }
                  />
                  <p className="text-xs text-muted-foreground">Quanto maior, mais conservador: a IA só escolhe quando tem bastante certeza.</p>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border p-4">
                <div>
                  <Label className="text-base">Padrão de escrita</Label>
                  <p className="text-sm text-muted-foreground">
                    Como a equipe escreve no WhatsApp. O robô segue este padrão ao aprender com as conversas, nas sugestões de
                    assunto e no botão "Reescrever no padrão" (aba Assuntos). Coloque exemplos de "Evitar" e "Seguir".
                  </p>
                </div>
                <Textarea
                  rows={12}
                  className="font-mono text-xs"
                  value={settings?.padrao_escrita ?? PADRAO_ESCRITA_PADRAO}
                  onChange={(e) => patchSettings({ padrao_escrita: e.target.value })}
                />
              </div>

              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Resposta quando não ficar claro</Label>
                    <p className="text-sm text-muted-foreground">
                      Usada quando nem as palavras-chave nem a IA identificam o assunto (texto longo, vários pedidos).
                    </p>
                  </div>
                  <Switch
                    checked={settings?.fallback_enabled !== false}
                    onCheckedChange={(v) => patchSettings({ fallback_enabled: v })}
                  />
                </div>
                <Textarea
                  rows={2}
                  value={settings?.fallback_text ?? ""}
                  placeholder="Um momento, por favor, que estou verificando."
                  onChange={(e) => patchSettings({ fallback_text: e.target.value })}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Horário de atuação</Label>
                  <div className="flex items-center gap-2">
                    <Input type="time" value={settings?.start_hour ?? "08:00"} onChange={(e) => patchSettings({ start_hour: e.target.value })} />
                    <span className="text-sm text-muted-foreground">até</span>
                    <Input type="time" value={settings?.end_hour ?? "18:00"} onChange={(e) => patchSettings({ end_hour: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Espera antes de responder (segundos)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={settings?.greeting_seconds ?? 10}
                    onChange={(e) => patchSettings({ greeting_seconds: Math.max(0, Number(e.target.value) || 0) })}
                  />
                  <p className="text-xs text-muted-foreground">Se o operador responder antes, o robô não manda nada.</p>
                </div>
                <div className="space-y-2">
                  <Label>Segunda cobrança (minutos)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={settings?.follow_up_minutes ?? 10}
                    onChange={(e) => patchSettings({ follow_up_minutes: Math.max(0, Number(e.target.value) || 0) })}
                  />
                  <p className="text-xs text-muted-foreground">No modo conversa: o robô fez uma pergunta e o cliente não respondeu nesse tempo; ele cobra uma vez. 0 = não cobra.</p>
                </div>
                <div className="space-y-2">
                  <Label>Máximo de respostas por conversa</Label>
                  <Input
                    type="number"
                    min={1}
                    value={settings?.max_replies_per_chat ?? 2}
                    onChange={(e) => patchSettings({ max_replies_per_chat: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar assunto" : fromSuggestion ? "Revisar sugestão da IA" : "Novo assunto"}</DialogTitle>
            <DialogDescription>Defina como o robô reconhece e responde este assunto. Confira a fila de destino e o texto antes de salvar.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>Palavras-chave (separadas por vírgula)</Label>
              <Input value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>Texto de resposta (quando falta o dado)</Label>
              <Textarea
                rows={4}
                value={form.reply_text}
                onChange={(e) => setForm({ ...form, reply_text: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Variáveis disponíveis: <code>{"{{operatorName}}"}</code> (nome do operador responsável),{" "}
                <code>{"{{contactName}}"}</code> (nome do cliente) e os dados reconhecidos:{" "}
                <code>{"{{cpf_cnpj}}"}</code>, <code>{"{{placa}}"}</code>, <code>{"{{periodo}}"}</code>.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Resposta quando o dado já veio (opcional)</Label>
              <Textarea
                rows={3}
                value={form.reply_text_complete}
                onChange={(e) => setForm({ ...form, reply_text_complete: e.target.value })}
                placeholder="Ex.: Perfeito! Já recebi o CPF/CNPJ {{cpf_cnpj}}. Vou verificar e já te retorno."
              />
              <p className="text-xs text-muted-foreground">
                Em branco: o robô não responde nada quando o cliente já enviou tudo — a conversa segue direto para o operador.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Dados obrigatórios</Label>
              <div className="flex flex-wrap gap-2">
                {FIELD_OPTIONS.map((f) => {
                  const active = form.required_fields.includes(f.key);
                  return (
                    <Button
                      key={f.key}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      onClick={() => toggleField(f.key)}
                    >
                      {f.label}
                    </Button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                O robô reconhece sozinho CPF/CNPJ, placa, período e e-mail. Cidade sempre é pedida.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Fila de destino</Label>
                <Select
                  value={form.target_sector}
                  onValueChange={(v) => setForm({ ...form, target_sector: v })}
                >
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {(sectors as any[]).map((s) => (
                      <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Prioridade (menor responde primeiro)</Label>
                <Input
                  type="number"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                checked={form.is_greeting}
                onCheckedChange={(v) => setForm({ ...form, is_greeting: v })}
              />
              <Label>É a saudação genérica (só responde se nada mais casar)</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={form.is_enabled} onCheckedChange={(v) => setForm({ ...form, is_enabled: v })} />
              <Label>Ativa</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
            <Button onClick={saveRule}>{editing ? "Salvar" : "Criar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
