-- Private conversations are not shared with recipients of a resulting Thing.
CREATE TABLE IF NOT EXISTS public.coey_conversations (
 id uuid PRIMARY KEY,
 owner_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 context text NOT NULL CHECK (context IN ('work','home')),
 revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
 state jsonb NOT NULL CHECK (jsonb_typeof(state)='object' AND octet_length(state::text)<=131072),
 updated_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days'
);
ALTER TABLE public.coey_conversations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coey_conversations FROM PUBLIC,anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.coey_conversations TO authenticated;
DROP POLICY IF EXISTS coey_conversations_read ON public.coey_conversations;
CREATE POLICY coey_conversations_read ON public.coey_conversations FOR SELECT TO authenticated USING (owner_profile_id=auth.uid() AND expires_at>now());
DROP POLICY IF EXISTS coey_conversations_insert ON public.coey_conversations;
CREATE POLICY coey_conversations_insert ON public.coey_conversations FOR INSERT TO authenticated WITH CHECK (owner_profile_id=auth.uid());
DROP POLICY IF EXISTS coey_conversations_update ON public.coey_conversations;
CREATE POLICY coey_conversations_update ON public.coey_conversations FOR UPDATE TO authenticated USING (owner_profile_id=auth.uid() AND expires_at>now()) WITH CHECK (owner_profile_id=auth.uid());
DROP POLICY IF EXISTS coey_conversations_delete ON public.coey_conversations;
CREATE POLICY coey_conversations_delete ON public.coey_conversations FOR DELETE TO authenticated USING (owner_profile_id=auth.uid());
CREATE INDEX IF NOT EXISTS coey_conversations_expiry ON public.coey_conversations(expires_at);
CREATE OR REPLACE FUNCTION public.coey_save_conversation(p_id uuid,p_context text,p_expected_revision integer,p_state jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE v public.coey_conversations;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE='42501'; END IF;
 IF p_context NOT IN ('work','home') OR jsonb_typeof(p_state)<>'object' OR octet_length(p_state::text)>131072 THEN RAISE EXCEPTION 'invalid conversation' USING ERRCODE='22023'; END IF;
 IF p_expected_revision=0 THEN
  INSERT INTO public.coey_conversations(id,owner_profile_id,context,state) VALUES (p_id,auth.uid(),p_context,p_state) ON CONFLICT DO NOTHING RETURNING * INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'conversation revision conflict' USING ERRCODE='40001'; END IF;
 ELSE
  UPDATE public.coey_conversations SET state=p_state,revision=revision+1,updated_at=now(),expires_at=now()+interval '30 days'
  WHERE id=p_id AND owner_profile_id=auth.uid() AND context=p_context AND revision=p_expected_revision AND expires_at>now() RETURNING * INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'conversation revision conflict' USING ERRCODE='40001'; END IF;
 END IF;
 RETURN jsonb_build_object('id',v.id,'revision',v.revision,'updatedAt',v.updated_at,'expiresAt',v.expires_at);
END; $$;
REVOKE ALL ON FUNCTION public.coey_save_conversation(uuid,text,integer,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.coey_save_conversation(uuid,text,integer,jsonb) TO authenticated;
-- Activation requires a retention notice and the application's scheduled private
-- cleanup job: delete expired conversation rows using a privileged maintenance
-- connection. Do not activate durable-history UI until that job is configured.
