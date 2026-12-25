import type { ParsedCourseRecord } from '../academics/parsers/parsed-course-record';
import type { PoolClient } from 'pg';
interface CourseMatchInput {
  courseNumber: string;
  courseName: string;
  sectionNumber: string | null;
}

export async function matchCourse(client: PoolClient, semesterId: number, record: CourseMatchInput) {
  const exact = await client.query<{ course_id: number; section_id: number | null }>(
    `SELECT c.course_id, s.section_id
     FROM courses c LEFT JOIN course_sections s
       ON s.course_id = c.course_id AND s.semester_id = $1 AND s.section_number = $2
     WHERE c.course_number = $3`,
    [semesterId, record.sectionNumber, record.courseNumber],
  );
  const match = exact.rows[0];
  if (match) {
    return {
      courseId: match.course_id, sectionId: match.section_id,
      status: match.section_id === null ? 'course_only' : 'matched',
    };
  }

  const candidates = await client.query(
    `SELECT DISTINCT course_id FROM course_sections
     WHERE semester_id = $1 AND btrim(course_name_snapshot) = $2
       AND ($3::text IS NULL OR section_number = $3)
     LIMIT 2`,
    [semesterId, record.courseName, record.sectionNumber],
  );
  return { courseId: null, sectionId: null, status: candidates.rows.length > 1 ? 'ambiguous' : 'unmatched' };
}


export interface CourseMatch { courseId: number | null; sectionId: number | null; status: string }

// One round trip per document, preserving the exact-code-only matching rule.
export async function matchCourses(client: PoolClient, records: ParsedCourseRecord[]) {
  const { rows } = await client.query<{
    position: number; semesterId: number | null; courseId: number | null; sectionId: number | null; status: string;
  }>(`
    WITH input AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb)
      AS r(position int, year int, "termCode" text, "courseNumber" text, "sectionNumber" text, "courseName" text)
    )
    SELECT r.position, t.semester_id AS "semesterId", c.course_id AS "courseId", s.section_id AS "sectionId",
      CASE WHEN s.section_id IS NOT NULL THEN 'matched'
           WHEN c.course_id IS NOT NULL THEN 'course_only'
           WHEN (SELECT count(*) FROM (
             SELECT DISTINCT course_id FROM course_sections
             WHERE semester_id = t.semester_id AND btrim(course_name_snapshot) = r."courseName"
               AND (r."sectionNumber" IS NULL OR section_number = r."sectionNumber") LIMIT 2
           ) candidates) > 1 THEN 'ambiguous' ELSE 'unmatched' END AS status
    FROM input r LEFT JOIN semesters t ON t.year = r.year AND t.term_code = r."termCode"
    LEFT JOIN courses c ON c.course_number = r."courseNumber"
    LEFT JOIN course_sections s ON s.course_id = c.course_id AND s.semester_id = t.semester_id
      AND s.section_number = r."sectionNumber"
    ORDER BY r.position
  `, [JSON.stringify(records.map((row, position) => ({ position, year: row.year, termCode: row.termCode,
    courseNumber: row.courseNumber, courseName: row.courseName, sectionNumber: row.sectionNumber })))]);
  return rows;
}
