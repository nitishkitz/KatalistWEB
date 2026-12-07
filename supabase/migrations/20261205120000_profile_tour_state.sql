-- Product tour progress (src/features/tour). Shape, validated client-side:
-- { "version": 1, "tipsEnabled": true,
--   "tours": { "court": { "status": "completed", "step": 7, "at": "<iso>" } } }
-- Owner-only through the existing profiles RLS and table-level UPDATE grant.
-- The app falls back to localStorage until this column exists.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS tour_state jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_tour_state_object_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_tour_state_object_check
  CHECK (jsonb_typeof(tour_state) = 'object' AND pg_column_size(tour_state) <= 4096);
NOTIFY pgrst, 'reload schema';
