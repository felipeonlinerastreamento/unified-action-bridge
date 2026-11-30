# Permitir que atendentes atualizem empresas e contatos

## Situação atual (conferida no banco)
- Empresas: atendentes só leem e criam. Editar e excluir é só para admin/gestor.
- Telefones da empresa: atendentes leem e criam, mas não editam nem excluem.
- A tela mostra "Empresa salva com sucesso!" mesmo quando nada foi gravado.

## O que muda
1. Atendentes ativos passam a **editar** empresas (dados e contatos) e os telefones vinculados.
2. **Excluir** empresa continua só para admin/gestor.
3. A tela de Empresas passa a confirmar que a gravação aconteceu; se não gravar, mostra "Sem permissão para salvar" em vez de sucesso.

## Detalhes técnicos
- Migração em `companies` e `company_phones`: dividir a política `FOR ALL` de admin/gestor em uma por comando:
  - SELECT/INSERT mantidos como estão;
  - UPDATE: `has_role admin OR gestor OR atendente` (com `(select auth.uid())`), USING e WITH CHECK;
  - DELETE: só admin/gestor.
- A política RESTRICTIVE `is_active_staff()` continua, então usuários inativos seguem bloqueados.
- RPC `salvar_observacao_contato` permanece (continua funcionando).
- Front: nos `update` de empresas/telefones usar `.select('id')` e tratar 0 linhas como erro de permissão.
- Atualizar a regra no AGENTS.md ("UPDATE on companies stays admin/gestor").
