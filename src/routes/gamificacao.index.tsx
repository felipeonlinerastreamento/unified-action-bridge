import { createFileRoute } from "@tanstack/react-router";
import { GamifResumo } from "@/components/gamificacao/gamif-resumo";

export const Route = createFileRoute("/gamificacao/")({
  head: () => ({ meta: [{ title: "Dashboard da Gamificação | Gestão Online" }, { name: "description", content: "Seu saldo de AtentaCoins, XP, nível e últimos lançamentos." }, { property: "og:title", content: "Dashboard da Gamificação | Gestão Online" }, { property: "og:description", content: "Saldo, XP e lançamentos recentes." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: () => <GamifResumo />,
});

