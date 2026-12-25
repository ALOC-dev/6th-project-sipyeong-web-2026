-- Source: supplied 별표1 / 별표2, revised 2024-02-28.
-- Apply explicitly after migrations. Updates existing requirement sets only.
-- Service scope: students admitted in 2010 or later.
-- exam_type must match the frontend/API values exactly.
-- G-TELP scores below are for Level 2 only. OPIc values refer to English.
BEGIN;

CREATE TEMP TABLE basic_language_departments (
  department_name text PRIMARY KEY,
  policy_group text NOT NULL
) ON COMMIT DROP;

INSERT INTO basic_language_departments
SELECT unnest(names), policy_group
FROM (VALUES
  ('english', ARRAY['영어영문학과']),
  ('social', ARRAY['행정학과','국제관계학과','경영학부','경제학부',
    '도시행정학과','사회복지학과','도시사회학과','세무학과']),
  ('humanities', ARRAY['국어국문학과','국사학과','철학과','중국어문화학과']),
  ('science', ARRAY['전자전기컴퓨터공학부','화학공학과','기계정보공학과',
    '신소재공학과','토목공학과','컴퓨터과학부','수학과','통계학과',
    '물리학과','생명과학과','환경원예학과','융합응용화학과',
    '건축학부','도시공학과','교통공학과','조경학과',
    '환경공학부','공간정보공학과','첨단융합학부'])
) AS groups(policy_group, names);

CREATE TEMP TABLE basic_language_targets ON COMMIT DROP AS
SELECT s.requirement_set_id, m.policy_group,
       m.policy_group IN ('english', 'humanities') AS needs_additional
FROM graduation_requirement_sets s
JOIN departments d USING (department_id)
JOIN basic_language_departments m USING (department_name)
WHERE s.admission_year_from >= 2010;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM graduation_requirements r
    JOIN basic_language_targets t USING (requirement_set_id)
    WHERE (r.rule_type = 'language_certification' AND r.rule_code <> 'language')
       OR (r.rule_code = 'language' AND r.rule_type <> 'language_certification')
  ) THEN
    RAISE EXCEPTION 'Existing language rule codes differ; reconcile before applying';
  END IF;
END $$;

INSERT INTO graduation_requirements (
  requirement_set_id, rule_code, rule_type, title, description
)
SELECT requirement_set_id, 'language', 'language_certification',
       CASE WHEN needs_additional THEN '기본 영어 인증' ELSE '어학 졸업자격 인증' END,
       CASE WHEN needs_additional
         THEN '별표2 기본 영어 기준. 추가 인증 또는 강화 기준 경로는 별도 확인 필요.'
         ELSE '별표1 공인어학시험 중 하나의 인증기준 충족.'
       END
FROM basic_language_targets
ON CONFLICT (requirement_set_id, rule_code) DO UPDATE
SET title = EXCLUDED.title, description = EXCLUDED.description;

-- Replace the official option list, including any obsolete thresholds.
DELETE FROM graduation_language_options o
USING graduation_requirements r, basic_language_targets t
WHERE o.requirement_id = r.requirement_id
  AND r.requirement_set_id = t.requirement_set_id AND r.rule_code = 'language';


INSERT INTO graduation_language_options (requirement_id, exam_type, min_score)
SELECT r.requirement_id, thresholds.exam_type,
       CASE
         WHEN t.policy_group = 'english' THEN thresholds.english
         WHEN t.policy_group IN ('social', 'humanities') THEN thresholds.social
         ELSE thresholds.science
       END
FROM basic_language_targets t
JOIN graduation_requirements r USING (requirement_set_id)
CROSS JOIN (VALUES
  ('TOEIC', 800, 750, 650),
  ('TOEFL IBT', 91, 85, 74),
  ('New TEPS', 309, 285, 245),
  ('IELTS', 7.0, 6.5, 6.0),
  ('TOEIC Speaking', NULL, 140, 120),
  ('G-TELP', 76, 69, 57)
) AS thresholds(exam_type, english, social, science)
WHERE r.rule_code = 'language'
  AND (NOT t.needs_additional OR thresholds.exam_type <> 'TOEIC Speaking');

-- The current evaluator compares grades by equality, so enumerate passing grades.
INSERT INTO graduation_language_options (requirement_id, exam_type, accepted_grade)
SELECT r.requirement_id, g.exam_type, g.grade
FROM basic_language_targets t
JOIN graduation_requirements r USING (requirement_set_id)
CROSS JOIN (VALUES
  ('TEPS Speaking', '1+', 1), ('TEPS Speaking', '1', 2),
  ('TEPS Speaking', '2+', 3), ('TEPS Speaking', '2', 4),
  ('TEPS Speaking', '3+', 5), ('TEPS Speaking', '3', 6),
  ('OPIc', 'AL', 1), ('OPIc', 'IH', 2),
  ('OPIc', 'IM3', 3), ('OPIc', 'IM2', 3), ('OPIc', 'IM1', 3),
  ('OPIc', 'IM', 3), ('OPIc', 'IL', 4)
) AS g(exam_type, grade, grade_order)
WHERE r.rule_code = 'language' AND NOT t.needs_additional
  AND g.grade_order <= CASE
    WHEN g.exam_type = 'OPIc' THEN CASE WHEN t.policy_group = 'science' THEN 4 ELSE 3 END
    WHEN t.policy_group = 'science' THEN 6
    ELSE 5
  END;

-- Keep the complete humanities certification unresolved until route evaluation exists.
INSERT INTO graduation_requirements (
  requirement_set_id, rule_code, rule_type, title, description
)
SELECT requirement_set_id, 'language_additional_pending', 'manual',
       '인문대학 추가 어학 인증 확인',
       '별표2의 기본 영어+말하기·쓰기, 기본 영어+제2외국어, 강화 공인시험 중 인정 경로 확인 필요. 기본 영어만으로 전체 충족 판정 불가.'
FROM basic_language_targets WHERE needs_additional
ON CONFLICT (requirement_set_id, rule_code) DO UPDATE
SET title = EXCLUDED.title, description = EXCLUDED.description;

-- Report actual targets. No requirement set or admission-year range is created here.
SELECT d.department_name, s.admission_year_from, s.admission_year_to,
       r.rule_code, r.title, count(o.option_id) AS option_count
FROM basic_language_targets t
JOIN graduation_requirement_sets s USING (requirement_set_id)
JOIN departments d USING (department_id)
JOIN graduation_requirements r USING (requirement_set_id)
LEFT JOIN graduation_language_options o USING (requirement_id)
WHERE r.rule_code IN ('language', 'language_additional_pending')
GROUP BY d.department_name, s.admission_year_from, s.admission_year_to, r.rule_code, r.title
ORDER BY d.department_name, s.admission_year_from, r.rule_code;

COMMIT;
