// Tipos de serviço do Seu Instalador para o cliente da Online (Online Rastreamento), sincronizados com o SI.
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { buscarClientes, tiposDeServicoDoCliente } from "@/lib/seu-instalador.functions";
import { CLIENTE_SI_PADRAO, escolherClienteSi } from "@/lib/solicitacao-si";
import { asList, pick } from "@/components/agenda/shared";

export type TipoServicoSi = { id: string; nome: string };

export function useTiposServicoSi(enabled = true) {
  const buscar = useServerFn(buscarClientes);
  const tipos = useServerFn(tiposDeServicoDoCliente);
  return useQuery({
    queryKey: ["si-tipos-servico-online"],
    enabled,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async (): Promise<{ clienteId: string | null; tipos: TipoServicoSi[] }> => {
      const clientes = asList(await buscar({ data: { search: CLIENTE_SI_PADRAO } }));
      const rot = (c: any) => pick(c, ["name", "nome", "companyName", "razaoSocial"], String(c.id));
      const cli: any = escolherClienteSi(clientes, CLIENTE_SI_PADRAO, rot);
      if (!cli) return { clienteId: null, tipos: [] };
      const lista = asList(await tipos({ data: { clientId: String(cli.id) } }));
      return { clienteId: String(cli.id), tipos: lista.map((s: any) => ({ id: String(s.id), nome: pick(s, ["name", "nome", "title", "label"], String(s.id)) })) };
    },
  });
}
