-- 0122 — Login único com o Seu Instalador (decisão do Felipe, 07/12/2026)
-- O Seu Instalador sai do Lovable e passa a usar este mesmo Supabase, no esquema
-- `seuinstalador` (app próprio no Fly). Os dois sistemas dividem o auth.users:
-- * Usuário criado pelo Seu Instalador vem com app_metadata.sistema = 'seuinstalador'
--   (só o servidor define app_metadata). Esse usuário NÃO é equipe do Gestão: sem perfil
--   nem papel aqui (a regra "Only active staff" continua fechando os dados para ele).
-- * Mesmo e-mail = mesmo usuário. Se o admin do Gestão cadastra um e-mail que já existe
--   (ex.: técnico/operador do Seu Instalador), o Gestão só cria o perfil e o papel dele aqui
--   (gestao_vincular_usuario_existente); a senha continua a mesma.
-- * Inativar/excluir no Gestão um login que também é usado no Seu Instalador não bane nem
--   apaga o login (usuario_no_seuinstalador); só tira o acesso ao Gestão.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(NEW.raw_app_meta_data->>'sistema', '') = 'seuinstalador' THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.profiles (user_id, name) VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'name', NEW.raw_user_meta_data->>'full_name', NEW.email, ''));
  IF COALESCE(NEW.raw_user_meta_data->>'tipo', '') <> 'ge_cliente' THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'atendente');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Cria perfil + papel 'atendente' do Gestão para um login que já existe (pelo e-mail).
-- Devolve o id do login; NULL se o e-mail não existe; erro se já é da equipe do Gestão.
CREATE OR REPLACE FUNCTION public.gestao_vincular_usuario_existente(p_email text, p_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid;
BEGIN
  SELECT id INTO v_uid FROM auth.users WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'Este e-mail já é de um usuário do Gestão';
  END IF;
  INSERT INTO public.profiles (user_id, name) VALUES (v_uid, coalesce(nullif(trim(p_name), ''), p_email));
  INSERT INTO public.user_roles (user_id, role)
  SELECT v_uid, 'atendente' WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid);
  RETURN v_uid;
END $$;
REVOKE ALL ON FUNCTION public.gestao_vincular_usuario_existente(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestao_vincular_usuario_existente(text, text) TO service_role;

-- O login também é usado no Seu Instalador? (esquema pode ainda não existir)
CREATE OR REPLACE FUNCTION public.usuario_no_seuinstalador(p_uid uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v boolean := false;
BEGIN
  IF to_regclass('seuinstalador.profiles') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM seuinstalador.profiles WHERE id = $1)' INTO v USING p_uid;
  END IF;
  RETURN coalesce(v, false);
END $$;
REVOKE ALL ON FUNCTION public.usuario_no_seuinstalador(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usuario_no_seuinstalador(uuid) TO service_role;
