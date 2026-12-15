CREATE TABLE public.ranking_swims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  meet_key text NOT NULL,
  meet_name text NOT NULL,
  meet_date date,
  season_year integer NOT NULL,
  swimmer_key text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  gender text,
  birth_year integer,
  team_code text,
  team_name text,
  association text,
  distance integer NOT NULL,
  stroke smallint NOT NULL,
  course text NOT NULL,
  round text NOT NULL DEFAULT 'F',
  time_ms integer NOT NULL CHECK (time_ms > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ranking_swims_identity UNIQUE (owner_id, meet_key, swimmer_key, distance, stroke, course, round)
);
CREATE INDEX ranking_swims_board_idx ON public.ranking_swims (owner_id, season_year, course, distance, stroke, time_ms);
CREATE INDEX ranking_swims_team_idx ON public.ranking_swims (owner_id, team_code);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ranking_swims TO authenticated;
GRANT ALL ON public.ranking_swims TO service_role;
ALTER TABLE public.ranking_swims ENABLE ROW LEVEL SECURITY;
CREATE POLICY ranking_swims_owner ON public.ranking_swims FOR ALL TO authenticated
  USING (owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  WITH CHECK (owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin'::public.app_role)));

CREATE FUNCTION public.ranking_board(
  p_season integer, p_course text, p_distance integer, p_stroke integer,
  p_gender text DEFAULT NULL, p_association text DEFAULT NULL,
  p_age_min integer DEFAULT NULL, p_age_max integer DEFAULT NULL,
  p_meet_key text DEFAULT NULL, p_limit integer DEFAULT 200
) RETURNS TABLE(place bigint, swimmer_key text, first_name text, last_name text, gender text, age integer, team_code text, team_name text, association text, time_ms integer, meet_name text, meet_date date, swims bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH f AS (
    SELECT s.*, (s.season_year - s.birth_year) AS age_dec31
    FROM public.ranking_swims s
    WHERE s.owner_id = auth.uid() AND s.season_year = p_season AND s.course = p_course
      AND s.distance = p_distance AND s.stroke = p_stroke
      AND (p_gender IS NULL OR s.gender = p_gender)
      AND (p_association IS NULL OR coalesce(s.association, '') = p_association)
      AND (p_meet_key IS NULL OR s.meet_key = p_meet_key)
      AND (p_age_min IS NULL OR (s.season_year - s.birth_year) >= p_age_min)
      AND (p_age_max IS NULL OR (s.season_year - s.birth_year) <= p_age_max)
  ), best AS (
    SELECT DISTINCT ON (f.swimmer_key) f.*, count(*) OVER (PARTITION BY f.swimmer_key) AS swims
    FROM f ORDER BY f.swimmer_key, f.time_ms, f.meet_date DESC NULLS LAST
  )
  SELECT rank() OVER (ORDER BY b.time_ms), b.swimmer_key, b.first_name, b.last_name, b.gender, b.age_dec31,
         b.team_code, b.team_name, b.association, b.time_ms, b.meet_name, b.meet_date, b.swims
  FROM best b ORDER BY b.time_ms, b.last_name, b.first_name
  LIMIT least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

CREATE FUNCTION public.ranking_options() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM public.ranking_swims WHERE owner_id = auth.uid()),
    'meets', coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.meet_date DESC NULLS LAST, m.meet_name) FROM (
        SELECT meet_key, max(meet_name) AS meet_name, max(meet_date) AS meet_date, season_year, count(*) AS swims, count(DISTINCT swimmer_key) AS swimmers
        FROM public.ranking_swims WHERE owner_id = auth.uid() GROUP BY meet_key, season_year) m), '[]'::jsonb),
    'events', coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.season_year DESC, e.course, e.stroke, e.distance) FROM (
        SELECT season_year, course, distance, stroke, count(*) AS swims
        FROM public.ranking_swims WHERE owner_id = auth.uid() GROUP BY season_year, course, distance, stroke) e), '[]'::jsonb),
    'teams', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.team_code) FROM (
        SELECT coalesce(team_code, '') AS team_code, max(team_name) AS team_name, coalesce(association, '') AS association, count(DISTINCT swimmer_key) AS swimmers
        FROM public.ranking_swims WHERE owner_id = auth.uid() GROUP BY coalesce(team_code, ''), coalesce(association, '')) t), '[]'::jsonb)
  )
$$;

REVOKE EXECUTE ON FUNCTION public.ranking_board(integer, text, integer, integer, text, text, integer, integer, text, integer) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.ranking_options() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ranking_board(integer, text, integer, integer, text, text, integer, integer, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ranking_options() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reset_management_data(p_confirmation text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
 IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Solo administradores'; END IF;
 IF p_confirmation IS DISTINCT FROM 'BORRAR TODO' THEN RAISE EXCEPTION 'Confirmación requerida'; END IF;
 LOCK TABLE public.clubs, public.club_documents, public.club_members, public.teams, public.groups, public.athletes, public.meets, public.events, public.results, public.splits, public.time_standards, public.import_logs, public.standard_versions IN EXCLUSIVE MODE;
 DELETE FROM public.ranking_swims WHERE owner_id = auth.uid();
 DELETE FROM public.meet_seeding_sessions WHERE owner_id = auth.uid(); DELETE FROM public.splits WHERE owner_id = auth.uid();
 DELETE FROM public.results WHERE owner_id = auth.uid();
 DELETE FROM public.events WHERE owner_id = auth.uid();
 DELETE FROM public.training_attendance WHERE owner_id=auth.uid(); DELETE FROM public.athletes WHERE owner_id = auth.uid();
 DELETE FROM public.meets WHERE owner_id = auth.uid();
 DELETE FROM public.teams WHERE owner_id = auth.uid();
 DELETE FROM public.groups WHERE owner_id = auth.uid();
 DELETE FROM public.time_standards WHERE owner_id = auth.uid();
 DELETE FROM public.standard_versions WHERE owner_id = auth.uid();
 DELETE FROM public.import_logs WHERE owner_id = auth.uid();
 DELETE FROM public.club_members WHERE owner_id = auth.uid();
 DELETE FROM public.club_documents WHERE owner_id = auth.uid();
 DELETE FROM public.clubs WHERE owner_id = auth.uid();
END $function$;