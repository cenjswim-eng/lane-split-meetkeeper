ALTER TABLE public.results ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_results_club_id ON public.results (club_id);