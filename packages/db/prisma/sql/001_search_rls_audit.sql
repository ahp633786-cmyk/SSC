-- Applied after the Prisma-generated initial migration (copy into the migration folder).

-- Full-text search on question translations (English stemming, 'simple' for Hindi/others)
ALTER TABLE question_translations
  ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
    CASE WHEN "languageCode" = 'en'
      THEN to_tsvector('english', coalesce("questionText",'') || ' ' || coalesce("optionA",'') || ' ' || coalesce("optionB",'') || ' ' || coalesce("optionC",'') || ' ' || coalesce("optionD",''))
      ELSE to_tsvector('simple',  coalesce("questionText",'') || ' ' || coalesce("optionA",'') || ' ' || coalesce("optionB",'') || ' ' || coalesce("optionC",'') || ' ' || coalesce("optionD",''))
    END) STORED;
CREATE INDEX question_translations_search_gin ON question_translations USING GIN (search_vector);
CREATE INDEX question_translations_text_trgm ON question_translations USING GIN ("questionText" gin_trgm_ops);

-- Duplicate detection
CREATE INDEX questions_embedding_hnsw ON questions USING hnsw (embedding vector_cosine_ops);

-- Partial indexes
CREATE INDEX sessions_active ON sessions ("userId") WHERE "revokedAt" IS NULL;
CREATE INDEX attempts_in_progress ON attempts ("deadlineAt") WHERE status = 'IN_PROGRESS';
CREATE INDEX audit_logs_created_brin ON audit_logs USING BRIN ("createdAt");

-- Row-level security: the API sets app.user_id per transaction; admins/workers set app.bypass_rls
ALTER TABLE attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE responses ENABLE ROW LEVEL SECURITY;
CREATE POLICY attempts_owner ON attempts
  USING (current_setting('app.bypass_rls', true) = 'on' OR "userId"::text = current_setting('app.user_id', true));
CREATE POLICY responses_owner ON responses
  USING (current_setting('app.bypass_rls', true) = 'on' OR EXISTS (
    SELECT 1 FROM attempts a WHERE a.id = responses."attemptId" AND a."userId"::text = current_setting('app.user_id', true)));

-- Audit log is append-only for the application role
REVOKE UPDATE, DELETE ON audit_logs FROM PUBLIC;
