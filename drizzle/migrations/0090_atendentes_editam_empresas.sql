DROP POLICY IF EXISTS "Admins gestors manage companies" ON public.companies;
CREATE POLICY "Staff update companies" ON public.companies FOR UPDATE TO authenticated
USING ((select public.has_role((select auth.uid()),'admin')) OR (select public.has_role((select auth.uid()),'gestor')) OR (select public.has_role((select auth.uid()),'atendente')))
WITH CHECK ((select public.has_role((select auth.uid()),'admin')) OR (select public.has_role((select auth.uid()),'gestor')) OR (select public.has_role((select auth.uid()),'atendente')));
CREATE POLICY "Admins gestors delete companies" ON public.companies FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()),'admin')) OR (select public.has_role((select auth.uid()),'gestor')));

DROP POLICY IF EXISTS "Admins gestors manage company phones" ON public.company_phones;
CREATE POLICY "Staff update company phones" ON public.company_phones FOR UPDATE TO authenticated
USING ((select public.has_role((select auth.uid()),'admin')) OR (select public.has_role((select auth.uid()),'gestor')) OR (select public.has_role((select auth.uid()),'atendente')))
WITH CHECK ((select public.has_role((select auth.uid()),'admin')) OR (select public.has_role((select auth.uid()),'gestor')) OR (select public.has_role((select auth.uid()),'atendente')));
CREATE POLICY "Staff delete company phones" ON public.company_phones FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()),'admin')) OR (select public.has_role((select auth.uid()),'gestor')) OR (select public.has_role((select auth.uid()),'atendente')));