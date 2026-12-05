/** Regras dos Comunicados internos (puras, testadas). */

export type Destino = "todos" | "setores" | "usuarios";

export interface Comunicado {
  id: string;
  titulo: string;
  corpo: string;
  anexos: Array<{ path: string; nome: string; tamanho?: number }>;
  destino: Destino;
  destino_setores: string[];
  destino_usuarios: string[];
  prazo: string | null;
  exige_ao_entrar: boolean;
  versao: number;
  arquivado: boolean;
  criado_por: string | null;
  created_at: string;
  atualizado_em: string;
}

export interface Leitura {
  comunicado_id: string;
  user_id: string;
  versao: number;
  aberto_em: string;
  ciente_em: string | null;
}

export type SituacaoLeitura = "ciente" | "abriu" | "nao_leu";

/** Situação de um usuário na versão atual do comunicado. */
export function situacaoDoUsuario(c: Pick<Comunicado, "id" | "versao">, userId: string, leituras: Leitura[]): SituacaoLeitura {
  const l = leituras.find((x) => x.comunicado_id === c.id && x.user_id === userId && x.versao === c.versao);
  if (!l) return "nao_leu";
  return l.ciente_em ? "ciente" : "abriu";
}

/** O comunicado é para este usuário (mesma regra da função SQL comunicado_e_para). */
export function eParaUsuario(
  c: Pick<Comunicado, "destino" | "destino_setores" | "destino_usuarios">,
  userId: string,
  setoresDoUsuario: string[],
): boolean {
  if (c.destino === "todos") return true;
  if (c.destino === "usuarios") return c.destino_usuarios.includes(userId);
  return c.destino_setores.some((s) => setoresDoUsuario.includes(s));
}

/** Pendentes do usuário: não arquivados, para ele e sem ciência na versão atual. */
export function pendentesDoUsuario(
  comunicados: Comunicado[],
  userId: string,
  setoresDoUsuario: string[],
  leituras: Leitura[],
): Comunicado[] {
  return comunicados.filter(
    (c) => !c.arquivado && eParaUsuario(c, userId, setoresDoUsuario) && situacaoDoUsuario(c, userId, leituras) !== "ciente",
  );
}

/** Prazo vencido (data local, sem hora). */
export function prazoVencido(prazo: string | null, hoje: Date = new Date()): boolean {
  if (!prazo) return false;
  const d = hoje.toISOString().slice(0, 10);
  return prazo < d;
}

export interface ResumoCiencia {
  total: number;
  cientes: number;
  abriram: number;
  naoLeram: number;
  pessoas: Array<{ userId: string; nome: string; situacao: SituacaoLeitura; quando: string | null }>;
}

/** Painel do gestor: quem confirmou, quem abriu sem confirmar e quem nem abriu (cientes por último). */
export function resumoCiencia(
  c: Comunicado,
  pessoas: Array<{ userId: string; nome: string; setores: string[] }>,
  leituras: Leitura[],
): ResumoCiencia {
  const alvo = pessoas.filter((p) => eParaUsuario(c, p.userId, p.setores));
  const lista = alvo.map((p) => {
    const l = leituras.find((x) => x.comunicado_id === c.id && x.user_id === p.userId && x.versao === c.versao);
    const situacao: SituacaoLeitura = !l ? "nao_leu" : l.ciente_em ? "ciente" : "abriu";
    return { userId: p.userId, nome: p.nome, situacao, quando: l?.ciente_em ?? l?.aberto_em ?? null };
  });
  const ordem: Record<SituacaoLeitura, number> = { nao_leu: 0, abriu: 1, ciente: 2 };
  lista.sort((a, b) => ordem[a.situacao] - ordem[b.situacao] || a.nome.localeCompare(b.nome, "pt-BR"));
  return {
    total: lista.length,
    cientes: lista.filter((p) => p.situacao === "ciente").length,
    abriram: lista.filter((p) => p.situacao === "abriu").length,
    naoLeram: lista.filter((p) => p.situacao === "nao_leu").length,
    pessoas: lista,
  };
}

/** Nome de arquivo seguro para o Storage (sem acento, espaço vira hífen). */
export function nomeArquivoSeguro(nome: string): string {
  const base = String(nome || "arquivo")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return (base || "arquivo").slice(0, 120);
}
