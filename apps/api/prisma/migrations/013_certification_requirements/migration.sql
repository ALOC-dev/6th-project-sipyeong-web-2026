BEGIN;

ALTER TABLE student_profiles
  ADD COLUMN certification_participating boolean;

COMMENT ON COLUMN student_profiles.certification_participating IS
  '주전공 학과의 인증 프로그램 참여 여부. TRUE 참여, FALSE 미참여, NULL 미확인.';

ALTER TABLE graduation_requirements
  ADD COLUMN requirement_scope text NOT NULL DEFAULT 'graduation'
    CHECK (requirement_scope IN ('graduation', 'certification'));

COMMENT ON COLUMN graduation_requirements.requirement_scope IS
  'graduation은 모든 학생의 기본 졸업요건, certification은 주전공 학과 인증 프로그램 참여자의 추가 요건.';

COMMIT;
