DO $$ BEGIN
 ALTER TABLE collector_metrics ADD CONSTRAINT score_range CHECK(total_score BETWEEN 0 AND 1000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
 ALTER TABLE collector_metrics ADD CONSTRAINT score_status_valid CHECK(score_status IN ('provisional','complete','stale','degraded','excluded','identity_conflict'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
