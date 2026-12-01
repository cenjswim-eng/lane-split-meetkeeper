-- 0048_hytek_athlete_sheet_fields.sql
-- Campos adicionales requeridos en la ficha del atleta y clubes para 100% compatibilidad Hy-Tek MM/TM

ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS lsc_code text NOT NULL DEFAULT 'LA',
  ADD COLUMN IF NOT EXISTS country_code text NOT NULL DEFAULT 'VEN',
  ADD COLUMN IF NOT EXISTS attached_status text NOT NULL DEFAULT 'A';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'athletes_attached_status_check'
  ) THEN
    ALTER TABLE public.athletes
      ADD CONSTRAINT athletes_attached_status_check
      CHECK (attached_status IN ('A', 'U'));
  END IF;
END $$;

UPDATE public.athletes
SET attached_status = CASE WHEN is_unattached THEN 'U' ELSE 'A' END
WHERE is_unattached = true AND attached_status = 'A';

ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS lsc_code text NOT NULL DEFAULT 'LA';
