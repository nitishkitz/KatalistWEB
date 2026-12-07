-- Identity and membership (batch B2, 8 Dec 2026).
--
-- Why: the 8 Dec test programme found that a signed-in user could write any phone number or email
-- into their own profile (RLS-004), that such an unverified phone blocked the real owner's sign-up
-- (RLS-013), that add_list_member skipped the connection rule that add_connected_list_member
-- already applies (MEM-009), and that a List's kind could be changed after creation.
--
-- Every statement is re-runnable.

-- ============ (a) Profile identity guard (RLS-004) ============
-- A trigger rather than a column grant, because onboarding upserts {id, display_name, phone_e164,
-- email} from the client (ONB-005 must keep passing).
--
-- The guard is SECURITY INVOKER on purpose: inside a SECURITY DEFINER function current_user is the
-- function owner, so a definer guard could not tell a client statement from a trusted one. The
-- verified phone and email come from auth.users through the definer helper below, which returns a
-- row only for the signed-in user's own id. Definer RPCs (which run as their owner), the service
-- role and migrations are trusted.

CREATE OR REPLACE FUNCTION katalist_priv.verified_identity_of(p_user uuid)
RETURNS TABLE (auth_phone text, auth_email text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
  SELECT CASE WHEN u.phone IS NULL OR u.phone = '' THEN NULL
              WHEN left(u.phone, 1) = '+' THEN u.phone ELSE '+' || u.phone END,
         lower(NULLIF(u.email, ''))
    FROM auth.users u
   WHERE u.id = p_user AND p_user = auth.uid()
$$;
REVOKE ALL ON FUNCTION katalist_priv.verified_identity_of(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION katalist_priv.verified_identity_of(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION katalist_priv.guard_profile_identity()
RETURNS trigger LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
DECLARE v_phone text; v_email text;
BEGIN
  -- Service role, migrations and definer functions (which run as their owner) are trusted.
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  SELECT i.auth_phone, i.auth_email INTO v_phone, v_email
    FROM katalist_priv.verified_identity_of(NEW.id) i;

  IF NEW.phone_e164 IS NOT NULL
     AND NEW.phone_e164 IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.phone_e164 END)
     AND NEW.phone_e164 IS DISTINCT FROM v_phone THEN
    RAISE EXCEPTION 'Your phone number can only change through sign-in.' USING ERRCODE = '42501';
  END IF;

  -- Email: may be set while empty (the optional onboarding field; the placeholder address that
  -- phone sign-in creates counts as empty), or to the verified auth email. A person may always
  -- clear their own email (NEW.email IS NULL): clearing claims nothing (decision T-24).
  IF TG_OP = 'UPDATE' AND OLD.email IS NOT NULL
     AND NEW.email IS NOT NULL
     AND OLD.email NOT LIKE '%@users.katalist.invalid'
     AND NEW.email IS DISTINCT FROM OLD.email
     AND lower(COALESCE(NEW.email, '')) IS DISTINCT FROM COALESCE(v_email, '') THEN
    RAISE EXCEPTION 'Your email can only change through account settings.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION katalist_priv.guard_profile_identity() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_profiles_identity_guard ON public.profiles;
CREATE TRIGGER trg_profiles_identity_guard BEFORE INSERT OR UPDATE OF phone_e164, email ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.guard_profile_identity();

-- ============ (b) Phone squatter on sign-up (RLS-013) ============
-- Copied from 20260824092736_uat_profile_and_rate_limits.sql (the newest definition). The only
-- change is the block before the profile insert.
--
-- A phone in auth.users.phone is verified and unique, so it is authoritative: any other profile
-- that carries the same number (written before the guard above existed) loses it. A phone that
-- only comes from raw_user_meta_data is chosen by the person signing up and is not verified, so it
-- never displaces another account's number; if another profile already holds it, the new profile
-- is created without it.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, katalist_priv
as $$
declare
  v_phone text;
  v_email text;
  v_name text;
  v_age_text text;
  v_age smallint;
  v_occupation text;
  v_uat_profile_complete boolean;
  v_actor uuid;
begin
  v_phone := nullif(coalesce(new.phone, new.raw_user_meta_data ->> 'phone'), '');
  if v_phone is not null and left(v_phone, 1) <> '+' then
    v_phone := '+' || regexp_replace(v_phone, '[^0-9]', '', 'g');
  end if;
  v_email := nullif(new.email, '');
  v_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    v_email,
    v_phone,
    'Katalist user'
  );
  v_uat_profile_complete :=
    coalesce(new.raw_user_meta_data ->> 'uat_profile_complete', '') = 'true';

  if v_uat_profile_complete then
    v_name := regexp_replace(
      btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')),
      '[[:space:]]+',
      ' ',
      'g'
    );
    if char_length(v_name) not between 1 and 100 then
      raise exception 'UAT profile requires a valid full name';
    end if;

    v_age_text := btrim(coalesce(new.raw_user_meta_data ->> 'age', ''));
    if v_age_text !~ '^[0-9]{1,3}$'
      or v_age_text::integer not between 1 and 120 then
      raise exception 'UAT profile requires an age between 1 and 120';
    end if;
    v_age := v_age_text::smallint;

    v_occupation := regexp_replace(
      btrim(coalesce(new.raw_user_meta_data ->> 'occupation', '')),
      '[[:space:]]+',
      ' ',
      'g'
    );
    if char_length(v_occupation) not between 1 and 100 then
      raise exception 'UAT profile requires a valid occupation';
    end if;
  end if;

  if v_phone is not null then
    if nullif(new.phone, '') is not null then
      update public.profiles set phone_e164 = null
       where phone_e164 = v_phone and id <> new.id;
    elsif exists (select 1 from public.profiles p where p.phone_e164 = v_phone and p.id <> new.id) then
      v_phone := null;
    end if;
  end if;

  insert into public.profiles (
    id,
    phone_e164,
    email,
    display_name,
    age,
    occupation
  )
  values (
    new.id,
    v_phone,
    v_email,
    v_name,
    v_age,
    v_occupation
  )
  on conflict (id) do nothing;

  -- Claim path first: never mint a second actor for a person who already exists externally.
  v_actor := katalist_priv.claim_external_for_profile(new.id, v_phone, v_email);

  if v_actor is null
    and not exists (select 1 from public.actors a where a.profile_id = new.id) then
    insert into public.actors (kind, profile_id)
    values ('user', new.id)
    on conflict do nothing;
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ============ (c) A connection is required to add a member ============
-- Copied from 20260818144945_edbf836d-52e8-4fd2-867c-01bfd663c6cb.sql (the only definition).
-- The error text is matched by MEM-009, so it stays exactly as it is.

CREATE OR REPLACE FUNCTION public.add_list_member(p_list_id uuid, p_profile_id uuid, p_role public.list_role DEFAULT 'collaborator')
RETURNS public.list_members LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'pg_catalog','public','katalist_priv' AS $$
DECLARE
  v_member public.list_members;
BEGIN
  IF NOT katalist_priv.is_list_owner(p_list_id) THEN
    RAISE EXCEPTION 'only the List Owner can add members';
  END IF;
  IF katalist_priv.is_blocked_between(auth.uid(), p_profile_id)
     OR NOT katalist_priv.are_connected(auth.uid(), p_profile_id) THEN
    RAISE EXCEPTION 'connect in Team before adding this member' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_profile_id) THEN
    RAISE EXCEPTION 'unknown person';
  END IF;

  INSERT INTO public.list_members (list_id, profile_id, role, added_by_profile_id)
  VALUES (p_list_id, p_profile_id, COALESCE(p_role, 'collaborator'), auth.uid())
  ON CONFLICT (list_id, profile_id) DO UPDATE SET role = EXCLUDED.role
  RETURNING * INTO v_member;

  RETURN v_member;
END;
$$;
REVOKE ALL ON FUNCTION public.add_list_member(uuid, uuid, public.list_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_list_member(uuid, uuid, public.list_role) TO authenticated, service_role;

-- ============ (d) A List's kind cannot change ============
-- Copied from 20260818144945_edbf836d-52e8-4fd2-867c-01bfd663c6cb.sql. The function stays in the
-- public schema and the existing trigger (trg_lists_immutable) is untouched; only the body changes.

CREATE OR REPLACE FUNCTION public.enforce_list_immutability()
RETURNS trigger LANGUAGE plpgsql SET search_path = 'pg_catalog','public' AS $$
BEGIN
  IF NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'lists.id is immutable';
  END IF;
  IF NEW.owner_profile_id <> OLD.owner_profile_id THEN
    RAISE EXCEPTION 'List ownership cannot be transferred';
  END IF;
  IF NEW.context IS DISTINCT FROM OLD.context THEN
    RAISE EXCEPTION 'a List''s context cannot change';
  END IF;
  IF NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'A List''s kind cannot change.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
