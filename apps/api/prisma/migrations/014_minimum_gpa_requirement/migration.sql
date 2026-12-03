BEGIN;

ALTER TABLE graduation_requirements
  ADD COLUMN min_gpa numeric(3,2) CHECK (min_gpa BETWEEN 0 AND 4.50),
  DROP CONSTRAINT graduation_requirements_rule_check,
  ADD CONSTRAINT graduation_requirements_rule_check CHECK (
    (
      min_gpa IS NULL AND (
        (
          min_volunteer_hours IS NULL AND NOT volunteer_course_alternative
          AND (
            (rule_type IN ('total_credits', 'course_credits')
              AND min_credits IS NOT NULL AND min_count IS NULL AND category_code IS NULL)
            OR (rule_type = 'category_credits'
              AND min_credits IS NOT NULL AND min_count IS NULL AND category_code IS NOT NULL)
            OR (rule_type = 'course_count'
              AND min_credits IS NULL AND min_count IS NOT NULL AND category_code IS NULL)
            OR (rule_type = 'manual'
              AND min_credits IS NULL AND min_count IS NULL AND category_code IS NULL
              AND description IS NOT NULL AND btrim(description) <> '')
            OR (rule_type = 'language_certification'
              AND min_credits IS NULL AND min_count IS NULL AND category_code IS NULL)
          )
        )
        OR (rule_type = 'volunteer' AND min_volunteer_hours IS NOT NULL
          AND min_credits IS NULL AND min_count IS NULL AND category_code IS NULL)
      )
    )
    OR (
      rule_type = 'minimum_gpa' AND min_gpa IS NOT NULL
      AND min_credits IS NULL AND min_count IS NULL AND category_code IS NULL
      AND min_volunteer_hours IS NULL AND NOT volunteer_course_alternative
    )
  );

COMMENT ON COLUMN graduation_requirements.min_gpa IS
  '누적 평점평균 최저 기준. 화면 표시 반올림 전의 가중평균으로 충족 여부를 판정한다.';

-- Convert only the existing, explicitly identified 2.0 rule.
UPDATE graduation_requirements
SET rule_type = 'minimum_gpa', min_gpa = 2.00, title = '평점평균 2.00 이상',
    description = '누적 평점평균 2.00 이상. 표시값은 소수 둘째 자리로 반올림하며 판정은 반올림 전 값을 사용한다.'
WHERE rule_code = 'gpa' AND rule_type = 'manual' AND title = '평점평균 2.0 이상';

COMMIT;
