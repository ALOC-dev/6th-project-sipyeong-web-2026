BEGIN;
UPDATE academic_imports SET file_name = CASE WHEN document_type = 'transcript'
  THEN 'transcript.xlsx' ELSE 'enrollment-confirmation.pdf' END, error_details = NULL;
-- Historic location metadata may contain identifying sheet names. No original data is needed.
UPDATE student_course_records r SET source_row = jsonb_build_object('documentType', i.document_type)::text
  FROM academic_imports i WHERE i.import_id = r.source_import_id AND i.user_id = r.user_id;
COMMIT;
