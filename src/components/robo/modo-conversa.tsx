import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EnsinarRobo } from "@/components/robo/ensinar-robo";
import { Link } from "@tanstack/react-router";
import { MessagesSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ASSUNTOS_SIMPLES, lerAssuntosSimples } from "@/lib/robo-simples";

type Props = {
  settings: Record<string, any> | null | undefined;
  patchSettings: (patch: Record<string, any>) => void;
};

/**
 * Modo conversa do robô (robo-agente.server.ts): conduz a conversa inteira, consulta os dados do
 * cliente e chama o operador por pop-up quando não consegue seguir. As instruções escritas aqui entram
 * em toda conversa; a lista mostra onde ele precisou de alguém, para a gestão ir ensinando.
 */
/** Ensinamentos da equipe: pendentes para a gestão aprovar e os que já valem. */
function Ensinos() {
  const qc = useQueryClient();
  const { data: lista = [] } = useQuery({
    queryKey: ["robo-ensinos"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("bot_agente_ensinos")
        .select("id, situacao, texto, status, criado_em").neq("status", "recusado").order("criado_em", { ascending: false }).limit(100);
      return (data ?? []) as any[];
    },
  });
  const decidir = async (id: string, status: "aprovado" | "recusado") => {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await (supabase as any).from("bot_agente_ensinos")
      .update({ status, decidido_por: u.user?.id ?? null, decidido_em: new Date().toISOString() }).eq("id", id);
    if (error) toast.error(error.message.includes("policy") ? "Só a gestão aprova ensinamentos." : error.message);
    qc.invalidateQueries({ queryKey: ["robo-ensinos"] });
  };
  const pendentes = lista.filter((e) => e.status === "pendente");
  const valendo = lista.filter((e) => e.status === "aprovado");
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Ensinado pela equipe</Label>
        <EnsinarRobo />
      </div>
      {pendentes.length > 0 && (
        <ul className="divide-y rounded-md border border-amber-300 bg-background text-sm">
          {pendentes.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-3 p-3">
              <div>
                {e.situacao && <p className="text-xs text-muted-foreground">Quando: {e.situacao}</p>}
                <p className="whitespace-pre-wrap">{e.texto}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" onClick={() => decidir(e.id, "aprovado")}>Aprovar</Button>
                <Button size="sm" variant="outline" onClick={() => decidir(e.id, "recusado")}>Recusar</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {valendo.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nada ensinado ainda. Use "Ensinar o robô" na conversa em que ele chamou alguém.</p>
      ) : (
        <ul className="divide-y rounded-md border bg-background text-sm">
          {valendo.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-3 p-3">
              <div>
                {e.situacao && <p className="text-xs text-muted-foreground">Quando: {e.situacao}</p>}
                <p className="whitespace-pre-wrap">{e.texto}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => decidir(e.id, "recusado")}>Remover</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Robô de agendamento: taxa de deslocamento a partir do marco zero de BH (Praça Sete). */
function AgendamentoRobo({ settings, patchSettings }: Props) {
  const [base, setBase] = useState<string>(settings?.agendamento_base_endereco ?? "");
  useEffect(() => { setBase(settings?.agendamento_base_endereco ?? ""); }, [settings?.agendamento_base_endereco]);
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v.replace(",", ".")) || 0));
  return (
    <div className="space-y-3 rounded-md border bg-background p-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Label className="text-base">Robô de agendamento</Label>
          <p className="text-sm text-muted-foreground">
            Aparece o botão <b>Robô agendamento</b> na conversa. Ele pergunta o serviço (instalação, manutenção ou retirada),
            o endereço, 3 opções de dia e horário, a(s) placa(s) e quem recebe o técnico; calcula a distância pela estrada
            e, acima do raio, informa a taxa e pede o aceite. A ficha vai para Agenda › Solicitações › Pedidos do robô,
            com pop-up para o setor Agendamento.
          </p>
        </div>
        <Switch checked={!!settings?.agendamento_ativo} onCheckedChange={(v) => patchSettings({ agendamento_ativo: v })} />
      </div>
      {settings?.agendamento_ativo && (
        <div className="flex flex-wrap gap-6">
          <div className="space-y-1">
            <Label>Raio sem taxa (km, só ida)</Label>
            <Input type="number" min={0} className="w-28" value={settings?.agendamento_raio_km ?? 30}
              onChange={(e) => patchSettings({ agendamento_raio_km: num(e.target.value) ?? 30 })} />
          </div>
          <div className="space-y-1">
            <Label>Valor por km (R$)</Label>
            <Input type="number" min={0} step="0.01" className="w-28" value={settings?.agendamento_valor_km ?? ""}
              onChange={(e) => patchSettings({ agendamento_valor_km: num(e.target.value) })} />
            <p className="text-xs text-muted-foreground">Passou do raio, cobra todos os km. Vazio: chama o operador.</p>
          </div>
          <div className="flex items-center gap-2 pt-6">
            <Switch checked={!!settings?.agendamento_ida_volta} onCheckedChange={(v) => patchSettings({ agendamento_ida_volta: v })} />
            <Label>Cobrar ida e volta</Label>
          </div>
          <div className="min-w-[280px] flex-1 space-y-1">
            <Label>Ponto zero</Label>
            <Input value={base} onChange={(e) => setBase(e.target.value)}
              onBlur={() => {
                if ((settings?.agendamento_base_endereco ?? "") !== base) {
                  // Endereço novo: a localização é refeita no próximo cálculo.
                  patchSettings({ agendamento_base_endereco: base, agendamento_base_lat: null, agendamento_base_lng: null });
                }
              }} />
            <p className="text-xs text-muted-foreground">Padrão: Praça Sete (marco zero de Belo Horizonte).</p>
          </div>
        </div>
      )}
    </div>
  );
}

export function ModoConversaRobo({ settings, patchSettings }: Props) {
  const [instrucoes, setInstrucoes] = useState<string>(settings?.agente_instrucoes ?? "");
  useEffect(() => { setInstrucoes(settings?.agente_instrucoes ?? ""); }, [settings?.agente_instrucoes]);

  const { data: chamadas = [] } = useQuery({
    queryKey: ["robo-chamadas-operador"],
    enabled: !!settings?.modo_agente,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data } = await (supabase as any).from("bot_auto_reply_log")
        .select("id, chat_id, created_at, incoming_text, detected_intent, reply_text, outcome")
        .eq("rule_name", "Robô (conversa)").in("outcome", ["handoff", "simulated"])
        .order("created_at", { ascending: false }).limit(30);
      return ((data ?? []) as any[]).filter((r) => r.outcome === "handoff" || String(r.detected_intent ?? "").startsWith("Chamaria"));
    },
  });

  return (
    <div className="space-y-4 rounded-lg border border-sky-300 bg-sky-50/40 p-4 dark:bg-sky-950/20">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Label className="flex items-center gap-2 text-base"><MessagesSquare className="h-4 w-4" /> Modo conversa</Label>
          <p className="text-sm text-muted-foreground">
            O robô conduz a conversa desde o "oi": entende o pedido, pede só o que falta e consulta os dados do cliente
            (placas sem comunicação, faturas em aberto, chamados). Quando não entende ou precisa de alguém, <b>não fala nada
            ao cliente</b>: abre um pop-up para o responsável e fica pausado até alguém clicar em <b>Devolver ao robô</b>.
            Vale nas conversas com o robô habilitado (ou em todas, com o robô geral ligado). No modo escuta, só simula.
          </p>
        </div>
        <Switch checked={!!settings?.modo_agente} onCheckedChange={(v) => patchSettings({ modo_agente: v })} />
      </div>

      {settings?.modo_agente && (
        <>
          <div className="space-y-2">
            <Label>Instruções para o robô</Label>
            <p className="text-xs text-muted-foreground">
              Escreva como explicaria a um atendente novo. Ex.: "Relatório de jornada: peça placa e mês e chame o operador."
              "Cliente pedindo desconto: chame o Comercial." Vale para todas as conversas a partir da próxima mensagem.
            </p>
            <Textarea rows={6} value={instrucoes} onChange={(e) => setInstrucoes(e.target.value)}
              onBlur={() => { if ((settings?.agente_instrucoes ?? "") !== instrucoes) patchSettings({ agente_instrucoes: instrucoes }); }} />
          </div>
          <div className="flex flex-wrap gap-6">
            <div className="space-y-1">
              <Label>Espera antes de responder (s)</Label>
              <Input type="number" min={2} max={60} className="w-28" value={settings?.agente_espera_segundos ?? 8}
                onChange={(e) => patchSettings({ agente_espera_segundos: Math.min(60, Math.max(2, Number(e.target.value) || 8)) })} />
              <p className="text-xs text-muted-foreground">Junta mensagens seguidas do cliente numa resposta só.</p>
            </div>
            <div className="space-y-1">
              <Label>Máximo de respostas por conversa</Label>
              <Input type="number" min={3} max={100} className="w-28" value={settings?.agente_max_respostas ?? 20}
                onChange={(e) => patchSettings({ agente_max_respostas: Math.min(100, Math.max(3, Number(e.target.value) || 20)) })} />
              <p className="text-xs text-muted-foreground">Depois disso, chama o operador.</p>
            </div>
            <div className="space-y-1">
              <Label>Avisar o setor se ninguém entrar em (min)</Label>
              <Input type="number" min={1} max={60} className="w-28" value={settings?.agente_escalar_minutos ?? 5}
                onChange={(e) => patchSettings({ agente_escalar_minutos: Math.min(60, Math.max(1, Number(e.target.value) || 5)) })} />
              <p className="text-xs text-muted-foreground">Pop-up de novo para o resto do setor (ou a gestão).</p>
            </div>
          </div>
          <div className="space-y-3 rounded-md border p-3">
            <Label>Quando o robô entra sozinho</Label>
            <p className="text-xs text-muted-foreground">
              Só no horário do robô e nunca em grupos, no canal do Seu Instalador, no setor Comercial, com técnicos
              (cadastro ou nome começando com "Tec"), fornecedores ou contatos com oportunidade aberta no CRM.
              Se um atendente desligar o robô na conversa, ele não volta sozinho naquele atendimento.
            </p>
            <div className="flex flex-wrap gap-6">
              <div className="space-y-1">
                <Label>Cliente sem resposta da equipe há (min)</Label>
                <Input type="number" min={0} max={4320} className="w-28" placeholder="Desligado"
                  value={settings?.robo_auto_ligar_minutos ?? ""}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    patchSettings({ robo_auto_ligar_minutos: e.target.value === "" || !(v > 0) ? null : Math.min(4320, Math.max(15, Math.round(v))) });
                  }} />
                <p className="text-xs text-muted-foreground">O robô liga na conversa, pede desculpas pela demora e segue. Mínimo 15; vazio = desligado.</p>
              </div>
              <div className="space-y-1">
                <Label>Atendente saiu sem responder há (min)</Label>
                <Input type="number" min={0} max={600} className="w-28" placeholder="Desligado"
                  value={settings?.robo_volta_operador_minutos ?? ""}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    patchSettings({ robo_volta_operador_minutos: e.target.value === "" || !(v > 0) ? null : Math.min(600, Math.max(15, Math.round(v))) });
                  }} />
                <p className="text-xs text-muted-foreground">O robô estava na conversa, o atendente entrou e o cliente ficou sem resposta. Mínimo 15.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={settings?.robo_atende_ligacao !== false} onCheckedChange={(v) => patchSettings({ robo_atende_ligacao: v })} />
              <span className="text-sm">Puxar a conversa quando o cliente ligar e cair no aviso de que o número não aceita ligações</span>
            </div>
          </div>
          <div className="space-y-3 rounded-md border p-3">
            <Label>Respostas simples sem habilitar o robô</Label>
            <p className="text-xs text-muted-foreground">
              Só na Online, no horário do robô e quando ninguém da equipe falou no atendimento. O robô espera 45 segundos,
              usa a resposta aprovada e deixa o resto com a equipe. Roubo, urgência, reclamação, valores e cancelamento
              ficam sempre com a equipe, e onde o atendente desligou o robô ele não fala.
            </p>
            {ASSUNTOS_SIMPLES.map((a) => {
              const ligados = lerAssuntosSimples(settings?.robo_simples_assuntos);
              return (
                <div key={a.key} className="flex items-start gap-2">
                  <Switch
                    checked={ligados.includes(a.key)}
                    onCheckedChange={(v) => patchSettings({ robo_simples_assuntos: v ? [...ligados, a.key] : ligados.filter((k) => k !== a.key) })}
                  />
                  <div>
                    <span className="text-sm">{a.nome}</span>
                    <p className="text-xs text-muted-foreground">{a.exemplo}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <AgendamentoRobo settings={settings} patchSettings={patchSettings} />
          <Ensinos />
          <div className="space-y-2">
            <Label>Onde o robô precisou de alguém</Label>
            {chamadas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma chamada ainda.</p>
            ) : (
              <ul className="divide-y rounded-md border bg-background text-sm">
                {chamadas.map((c: any) => (
                  <li key={c.id} className="space-y-1 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{String(c.detected_intent ?? "").replace(/^(Chamou|Chamaria) o operador: /, "")}</span>
                      <span className="text-xs text-muted-foreground">
                        {new Date(c.created_at).toLocaleString("pt-BR")}{c.outcome === "simulated" ? " · escuta" : ""}
                      </span>
                    </div>
                    {c.incoming_text && <p className="text-muted-foreground">Cliente: {c.incoming_text}</p>}
                    {c.reply_text && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{c.reply_text}</p>}
                    <div className="flex items-center gap-3">
                      {c.chat_id && (
                        <Link to="/central" search={{ chat: c.chat_id } as any} className="text-xs text-primary underline">Abrir conversa</Link>
                      )}
                      <EnsinarRobo chatId={c.chat_id} situacao={String(c.detected_intent ?? "").replace(/^(Chamou|Chamaria) o operador: /, "")} compacto />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
