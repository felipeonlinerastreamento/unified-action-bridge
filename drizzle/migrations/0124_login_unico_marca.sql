-- 0124 — Corrige o login único (0122): o Supabase Auth grava app_metadata DEPOIS de inserir o
-- usuário, então o gatilho AFTER INSERT não via app_metadata.sistema. Em 07/12 o usuário de
-- teste do Seu Instalador ganhou perfil e papel aqui por isso (já apagado). Agora o Seu
-- Instalador manda a marca também em user_metadata.sistema, que entra no INSERT.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(NEW.raw_app_meta_data->>'sistema', NEW.raw_user_meta_data->>'sistema', '') = 'seuinstalador' THEN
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
