-- All three policies duplicate own_rows for the same role and commands.
-- Keep own_rows (including DELETE) and the restrictive MFA policy.
DO $guard$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='profiles' AND policyname='own_rows' AND permissive='PERMISSIVE' AND roles=ARRAY['authenticated']::name[] AND cmd='ALL' AND qual='(( SELECT auth.uid() AS uid) = user_id)' AND with_check=qual) THEN
  RAISE EXCEPTION 'Unexpected own_rows policy; stop consolidation';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='profiles' AND policyname='scholark_mfa_opt_in_guard' AND permissive='RESTRICTIVE' AND cmd='ALL') THEN
  RAISE EXCEPTION 'MFA policy missing; stop consolidation';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='profiles' AND policyname IN ('profiles_owner_insert','profiles_owner_select','profiles_owner_update') AND NOT (permissive='PERMISSIVE' AND roles=ARRAY['authenticated']::name[] AND ((policyname='profiles_owner_insert' AND cmd='INSERT' AND qual IS NULL AND with_check='(( SELECT auth.uid() AS uid) = user_id)') OR (policyname='profiles_owner_select' AND cmd='SELECT' AND with_check IS NULL AND qual='(( SELECT auth.uid() AS uid) = user_id)') OR (policyname='profiles_owner_update' AND cmd='UPDATE' AND qual='(( SELECT auth.uid() AS uid) = user_id)' AND with_check=qual)))) THEN
 RAISE EXCEPTION 'Unexpected duplicate policy; stop consolidation';
 END IF;
END
$guard$;
DROP POLICY IF EXISTS profiles_owner_insert ON public.profiles;
DROP POLICY IF EXISTS profiles_owner_select ON public.profiles;
DROP POLICY IF EXISTS profiles_owner_update ON public.profiles;
