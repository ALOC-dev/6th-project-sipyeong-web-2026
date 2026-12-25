import { DatabaseService } from '../database/database.service';
import { Injectable } from '@nestjs/common';
import type { AcademicTerm } from '../common/academic-term';

@Injectable()
export class AcademicCalendarStore  {
  constructor(private readonly database: DatabaseService) {}
async calendar(term: AcademicTerm) {
    const { rows } = await this.database.query<{ opensOn: string; classesEndOn: string; sourceUrl: string }>(
      `SELECT opens_on::text AS "opensOn", classes_end_on::text AS "classesEndOn", source_url AS "sourceUrl"
       FROM academic_term_calendar JOIN semesters USING (semester_id)
       WHERE year = $1 AND term_code = $2`,
      [term.year, term.termCode],
    );
    return rows[0] ?? null;
  }

}
