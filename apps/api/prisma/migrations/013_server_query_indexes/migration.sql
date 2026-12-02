BEGIN;
CREATE INDEX academic_imports_latest_idx
  ON academic_imports(user_id, document_type, committed_at DESC, import_id DESC)
  WHERE status = 'committed';
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX course_sections_name_match_idx ON course_sections(semester_id, btrim(course_name_snapshot), section_number);
COMMIT;
