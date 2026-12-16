import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ExternalLink, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth as useGestaoAuth } from "@/hooks/use-auth";
import { enderecoOnline360, linkEntradaOnline360 } from "@/lib/online360.functions";

// A Gestão de eventos (telemetria e fadiga, Movias e YUV) passou para o Online 360, menu Eventos de telemetria
// (decisão 0104 do Online 360). Este endereço só avisa e leva para lá: a equipe entra já logada; os usuários
// dos clientes entram com o e-mail e a senha do Online 360.
export const Route = createFileRoute("/gestao-eventos")({
  head: () => ({ meta: [{ title: "Gestão de eventos | Gestão Online" }] }),
  component: GestaoEventosMudou,
});

function GestaoEventosMudou() {
  const { isAuthenticated, isLoading } = useGestaoAuth();
  const navigate = useNavigate();
  const [abrindo, setAbrindo] = useState(false);
  useEffect(() => {
    if (!isLoading && !isAuthenticated) navigate({ to: "/", replace: true });
  }, [isLoading, isAuthenticated, navigate]);
  if (isLoading || !isAuthenticated) return null;

  const abrir = async () => {
    if (abrindo) return;
    const janela = window.open("about:blank", "_blank");
    if (janela) janela.opener = null;
    setAbrindo(true);
    let url: string;
    try {
      url = (await linkEntradaOnline360({ data: { ir: "eventos" } })).url;
    } catch {
      // Sem acesso de equipe ao Online 360 (usuário de cliente): endereço comum da tela de eventos.
      const { base } = await enderecoOnline360();
      url = `${base.replace(/\/+$/, "")}/#/eventos`;
    }
    if (janela) janela.location.replace(url);
    else window.open(url, "_blank", "noopener,noreferrer");
    setAbrindo(false);
  };

  return (
    <div className="max-w-lg mx-auto mt-24 space-y-4 p-4 text-center">
      <ShieldAlert className="h-8 w-8 mx-auto text-muted-foreground" />
      <h1 className="text-xl font-semibold">A Gestão de eventos agora fica no Online 360</h1>
      <p className="text-sm text-muted-foreground">
        Eventos de telemetria e fadiga (Movias e YUV), tratativas, análises, relatório e regras de risco estão no menu
        <b> Eventos de telemetria</b> do Online 360, com os veículos, motoristas e frotas de lá. Os clientes entram com o
        e-mail e a senha do Online 360.
      </p>
      <Button onClick={abrir} disabled={abrindo}>
        <ExternalLink className="h-4 w-4 mr-2" />
        {abrindo ? "Abrindo…" : "Abrir no Online 360"}
      </Button>
    </div>
  );
}
