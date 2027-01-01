-- 0061_minor_parental_consent.sql
-- Registro auditable de autorización parental para atletas menores de 18 años
-- (LOPNNA Venezuela / COPPA / GDPR-K) sin afectar registros históricos existentes.

ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS parental_consent_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS parental_consent_at timestamptz NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'hytek' AND table_name = 'athletes'
  ) THEN
    EXECUTE '
      ALTER TABLE hytek.athletes
        ADD COLUMN IF NOT EXISTS parental_consent_confirmed boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS parental_consent_at timestamptz NULL
    ';
  END IF;
END $$;
