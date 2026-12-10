-- One Bucket per Thing (findings 10 Dec, #01).
--
-- Buckets are private, so the rule is per Bucket owner: a person files a Thing in at most one of
-- their own Buckets. Adding a Thing to a Bucket now moves it there out of the owner's other
-- Buckets. Existing duplicates keep the most recently saved membership.
--
-- Writes to bucket_items only go through these RPCs (authenticated has SELECT only), so the rule
-- lives in add_to_bucket rather than in an index. Safe to run more than once.

-- 1. Clean up existing duplicates: keep the newest row per (owner, Thing).
WITH ranked AS (
  SELECT bi.id,
         row_number() OVER (
           PARTITION BY b.owner_profile_id, bi.thing_id
           ORDER BY bi.created_at DESC, bi.id DESC
         ) AS rn
    FROM public.bucket_items AS bi
    JOIN public.buckets AS b ON b.id = bi.bucket_id
   WHERE bi.thing_id IS NOT NULL
)
DELETE FROM public.bucket_items AS bi
 USING ranked
 WHERE bi.id = ranked.id
   AND ranked.rn > 1;

-- 2. Adding a Thing moves it: drop the caller's other memberships first.
CREATE OR REPLACE FUNCTION public.add_to_bucket(
  p_bucket_id uuid,
  p_thing_id uuid DEFAULT NULL,
  p_list_id uuid DEFAULT NULL
)
RETURNS public.bucket_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog','public','katalist_priv'
AS $$
DECLARE
  v_item public.bucket_items;
  v_owner uuid;
  v_moved_from uuid[];
BEGIN
  IF NOT katalist_priv.is_bucket_owner(p_bucket_id) THEN
    RAISE EXCEPTION 'Bucket not found';
  END IF;
  IF num_nonnulls(p_thing_id, p_list_id) <> 1 THEN
    RAISE EXCEPTION 'add exactly one Thing or one List';
  END IF;
  IF p_thing_id IS NOT NULL AND NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF p_list_id IS NOT NULL AND NOT katalist_priv.can_view_list(p_list_id) THEN
    RAISE EXCEPTION 'List not found';
  END IF;

  IF p_thing_id IS NOT NULL THEN
    SELECT b.owner_profile_id INTO v_owner FROM public.buckets AS b WHERE b.id = p_bucket_id;
    WITH gone AS (
      DELETE FROM public.bucket_items AS bi
       USING public.buckets AS b
       WHERE b.id = bi.bucket_id
         AND b.owner_profile_id = v_owner
         AND bi.thing_id = p_thing_id
         AND bi.bucket_id <> p_bucket_id
      RETURNING bi.bucket_id
    )
    SELECT array_agg(bucket_id) INTO v_moved_from FROM gone;
  END IF;

  SELECT bi.*
    INTO v_item
    FROM public.bucket_items AS bi
   WHERE bi.bucket_id = p_bucket_id
     AND bi.thing_id IS NOT DISTINCT FROM p_thing_id
     AND bi.list_id IS NOT DISTINCT FROM p_list_id;

  IF FOUND THEN
    RETURN v_item;
  END IF;

  BEGIN
    INSERT INTO public.bucket_items (bucket_id, thing_id, list_id)
    VALUES (p_bucket_id, p_thing_id, p_list_id)
    RETURNING * INTO v_item;
  EXCEPTION WHEN unique_violation THEN
    SELECT bi.*
      INTO v_item
      FROM public.bucket_items AS bi
     WHERE bi.bucket_id = p_bucket_id
       AND bi.thing_id IS NOT DISTINCT FROM p_thing_id
       AND bi.list_id IS NOT DISTINCT FROM p_list_id;
    IF FOUND THEN
      RETURN v_item;
    END IF;
    RAISE;
  END;

  PERFORM katalist_priv.log_private(
    auth.uid(),
    'bucket_ref_added',
    CASE WHEN p_thing_id IS NOT NULL THEN 'thing' ELSE 'list' END::public.object_type,
    COALESCE(p_thing_id, p_list_id),
    jsonb_build_object('bucket_id', p_bucket_id, 'moved_from', to_jsonb(COALESCE(v_moved_from, '{}'::uuid[])))
  );

  RETURN v_item;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_to_bucket(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_to_bucket(uuid, uuid, uuid) TO authenticated;
