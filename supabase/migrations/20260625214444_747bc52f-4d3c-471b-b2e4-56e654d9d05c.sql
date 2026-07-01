CREATE OR REPLACE FUNCTION public.claim_first_admin(_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM public.user_roles WHERE role = 'admin';
  IF v_count > 0 THEN
    RETURN private.has_role(_user_id, 'admin');
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (_user_id, 'admin')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_first_admin(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.claim_first_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.claim_first_admin(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_first_admin(uuid) TO service_role;