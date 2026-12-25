import { DatabaseService } from '../database/database.service';
import { Injectable } from '@nestjs/common';
import type { AcademicTerm } from '../common/academic-term';

interface RoadmapCatalogRow {
  id: number; code: string; name: string; categoryCode: string | null; category: string | null; area: string | null; credits: number;
  offerings: { year: number; termCode: AcademicTerm['termCode']; credits: number }[];
  prerequisites: {
    relation: 'required' | 'recommended'; rule: 'all' | 'any';
    courses: { code: string; name: string }[];
  }[];
}

@Injectable()
export class CoursesStore  {
  constructor(private readonly database: DatabaseService) {}
async roadmapCatalog(departmentId: number, admissionYear: number, term: AcademicTerm, requiredCourseIds: number[]) {
    const { rows } = await this.database.query<RoadmapCatalogRow>(`
      WITH sections AS (
        SELECT DISTINCT ON (s.course_id, t.year, t.term_code)
          s.course_id, t.year, t.term_code, s.credits, s.category_name, s.category_code
        FROM course_sections s JOIN semesters t USING (semester_id)
        WHERE t.term_code IN ('10', '20') AND t.year >= $3 - 2 AND
          (s.department_id = $1 OR s.category_name IN ('교양필수', '교양선택') OR
            s.course_id = ANY($4::integer[]) OR EXISTS (
              SELECT 1 FROM course_classifications cc WHERE cc.course_id = s.course_id
                AND cc.department_id = $1 AND cc.admission_year = $2
            ))
        ORDER BY s.course_id, t.year, t.term_code, (s.department_id = $1) DESC NULLS LAST, s.section_id
      ), offerings AS (
        SELECT course_id, (array_agg(category_name ORDER BY year DESC, term_code DESC))[1] AS category,
          (array_agg(category_code ORDER BY year DESC, term_code DESC))[1] AS area,
          (array_agg(credits ORDER BY year DESC, term_code DESC))[1]::float8 AS credits,
          jsonb_agg(jsonb_build_object('year', year, 'termCode', term_code, 'credits', credits)
            ORDER BY year DESC, term_code DESC) AS terms
        FROM sections GROUP BY course_id
      ), prerequisite_groups AS (
        SELECT g.course_id, g.prerequisite_group_id, g.relation_type, g.rule_type,
          coalesce(jsonb_agg(jsonb_build_object('code', c.course_number, 'name', c.course_name)
            ORDER BY c.course_number) FILTER (WHERE c.course_id IS NOT NULL), '[]') AS courses
        FROM course_prerequisite_groups g
        LEFT JOIN course_prerequisites p USING (prerequisite_group_id, course_id)
        LEFT JOIN courses c ON c.course_id = p.prerequisite_course_id
        WHERE g.department_id = $1 GROUP BY g.prerequisite_group_id
      ), prerequisites AS (
        SELECT course_id, jsonb_agg(jsonb_build_object('relation', relation_type, 'rule', rule_type, 'courses', courses)
          ORDER BY prerequisite_group_id) AS groups
        FROM prerequisite_groups GROUP BY course_id
      )
      SELECT c.course_id AS id, c.course_number AS code, c.course_name AS name, o.category, o.area, o.credits,
        cc.category_code AS "categoryCode", o.terms AS offerings, coalesce(p.groups, '[]') AS prerequisites
      FROM offerings o JOIN courses c USING (course_id)
      LEFT JOIN course_classifications cc ON cc.course_id = c.course_id AND cc.department_id = $1 AND cc.admission_year = $2
      LEFT JOIN prerequisites p ON p.course_id = c.course_id
      ORDER BY c.course_name, c.course_number
    `, [departmentId, admissionYear, term.year, requiredCourseIds]);
    return rows;
  }

}
