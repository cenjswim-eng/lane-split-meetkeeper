CREATE OR REPLACE FUNCTION public.compute_athlete_achievements(p_owner uuid)
 RETURNS TABLE(owner_id uuid, athlete_id uuid, result_id uuid, meet_id uuid, kind text, distance integer, stroke smallint, course text, time_ms integer, previous_ms integer, improvement_ms integer, achieved_on date, minimum_ms integer, standard_version_id uuid, standard_key text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
WITH valid AS (
 SELECT r.id result_id,r.owner_id,r.athlete_id,r.meet_id,e.distance,e.stroke,r.course,r.final_time_ms time_ms,m.start_date achieved_on,a.birth_date,a.gender,
 row_number() OVER(PARTITION BY r.athlete_id,e.distance,e.stroke,r.course,m.start_date ORDER BY r.final_time_ms,CASE r.round WHEN 'P' THEN 0 WHEN 'S' THEN 1 ELSE 2 END,r.created_at,r.id) day_rank
 FROM public.results r JOIN public.events e ON e.id=r.event_id AND e.owner_id=r.owner_id JOIN public.meets m ON m.id=r.meet_id AND m.owner_id=r.owner_id JOIN public.athletes a ON a.id=r.athlete_id AND a.owner_id=r.owner_id
 WHERE r.owner_id=p_owner AND r.final_time_ms>0 AND NOT r.is_dq AND r.status='OK' AND NOT e.is_relay AND r.course IN ('LCM','SCM') AND m.start_date IS NOT NULL
), daily AS (SELECT * FROM valid WHERE day_rank=1), history AS (
 SELECT d.*,min(d.time_ms) OVER(PARTITION BY d.athlete_id,d.distance,d.stroke,d.course ORDER BY d.achieved_on ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) prior
 FROM daily d
), active_version AS (
 SELECT v.* FROM public.standard_versions v WHERE v.owner_id=p_owner AND v.active ORDER BY v.imported_at DESC NULLS LAST,v.id LIMIT 1
), seasoned AS (
 -- Season whose standards the swim counts toward: its own year, or the version's later season
 -- while the swim is still inside the nine-month validity window. Never carried back.
 SELECT h.*,v.id version_id,v.standards,v.effective_from,
 CASE WHEN v.season_year IS NOT NULL AND v.season_year>extract(year FROM h.achieved_on)::integer
  AND h.achieved_on BETWEEN (current_date - interval '9 months')::date AND current_date
  THEN v.season_year ELSE extract(year FROM h.achieved_on)::integer END season
 FROM history h CROSS JOIN active_version v
), qualified AS (
 SELECT h.*,s.value std,
 concat_ws('|',h.season::text,s.value->>'age_group',s.value->>'age_min',s.value->>'age_max',s.value->>'gender',h.distance::text,h.stroke::text,h.course) scope_key,
 row_number() OVER(PARTITION BY h.athlete_id,h.distance,h.stroke,h.course,h.season,s.value->>'age_group',s.value->>'age_min',s.value->>'age_max',s.value->>'gender' ORDER BY h.achieved_on,h.time_ms,h.result_id) qualification_rank
 FROM seasoned h CROSS JOIN LATERAL jsonb_array_elements(h.standards) s(value)
 WHERE (h.effective_from IS NULL OR h.achieved_on>=h.effective_from OR h.season>extract(year FROM h.achieved_on)::integer)
 AND (s.value->>'season_year' IS NULL OR (s.value->>'season_year')::integer=h.season)
 AND (s.value->>'distance')::integer=h.distance AND (s.value->>'stroke')::smallint=h.stroke AND s.value->>'course'=h.course
 AND (s.value->>'gender' IS NULL OR s.value->>'gender'='' OR s.value->>'gender'=h.gender)
 AND (h.birth_date IS NOT NULL OR (s.value->>'age_min' IS NULL AND s.value->>'age_max' IS NULL AND s.value->>'age_group' IS NULL))
 AND (s.value->>'age_min' IS NULL OR h.season-extract(year FROM h.birth_date)::integer>=(s.value->>'age_min')::integer)
 AND (s.value->>'age_max' IS NULL OR h.season-extract(year FROM h.birth_date)::integer<=(s.value->>'age_max')::integer)
 AND (s.value->>'age_group' IS NULL OR s.value->>'age_min' IS NOT NULL OR s.value->>'age_max' IS NOT NULL)
 AND h.time_ms<=(s.value->>'qualifying_time_ms')::integer AND (s.value->>'qualifying_time_ms')::integer>0
)
SELECT h.owner_id,h.athlete_id,h.result_id,h.meet_id,CASE WHEN h.prior IS NULL THEN 'first' ELSE 'pb' END,h.distance,h.stroke,h.course,h.time_ms,h.prior,CASE WHEN h.prior IS NULL THEN NULL ELSE h.prior-h.time_ms END,h.achieved_on,NULL::integer,NULL::uuid,''::text FROM history h WHERE h.prior IS NULL OR h.time_ms<h.prior
UNION ALL
SELECT q.owner_id,q.athlete_id,q.result_id,q.meet_id,'minimum',q.distance,q.stroke,q.course,q.time_ms,q.prior,CASE WHEN q.prior IS NULL THEN NULL ELSE q.prior-q.time_ms END,q.achieved_on,(q.std->>'qualifying_time_ms')::integer,q.version_id,q.scope_key FROM qualified q WHERE q.qualification_rank=1;
$function$;

DO $$
DECLARE o uuid;
BEGIN
 FOR o IN SELECT DISTINCT v.owner_id FROM public.standard_versions v WHERE v.active LOOP
  INSERT INTO public.athlete_achievements(owner_id,athlete_id,result_id,meet_id,kind,distance,stroke,course,time_ms,previous_ms,improvement_ms,achieved_on,minimum_ms,standard_version_id,standard_key)
  SELECT * FROM public.compute_athlete_achievements(o)
  ON CONFLICT(result_id,kind,standard_key) DO UPDATE SET time_ms=excluded.time_ms,previous_ms=excluded.previous_ms,improvement_ms=excluded.improvement_ms,achieved_on=excluded.achieved_on,minimum_ms=excluded.minimum_ms,standard_version_id=excluded.standard_version_id,meet_id=excluded.meet_id,distance=excluded.distance,stroke=excluded.stroke,course=excluded.course;
  DELETE FROM public.athlete_achievements a WHERE a.owner_id=o AND NOT EXISTS(SELECT 1 FROM public.compute_athlete_achievements(o) c WHERE c.result_id=a.result_id AND c.kind=a.kind AND c.standard_key=a.standard_key);
 END LOOP;
END $$;