import { Injectable } from '@nestjs/common';
import { GraduationService } from '../graduation/graduation.service';
import { CoursesStore } from '../courses/courses.store';
import { currentSubmissionTerm } from '../common/academic-term';
import { summarizeGradeTotals } from '../grades/grade-calculator';

@Injectable()
export class RoadmapService {
  constructor(private readonly graduation: GraduationService, private readonly courses: CoursesStore) {}
  async roadmap(userId: string) {
    const term = currentSubmissionTerm();
    const input = await this.graduation.load(userId);
    const overview = this.graduation.evaluate(input, term);
    const termRank: Record<string, number> = { '10': 1, SUMMER: 2, '20': 3, WINTER: 4 };
    const enrolled = input.records.filter(row => row.status === 'enrolled' && row.year === term.year && row.term_code === term.termCode);
    const completed = input.records.filter(row => {
      if (row.status !== 'completed' || !(row.term_code in termRank) || row.year > term.year ||
          (row.year === term.year && termRank[row.term_code] > termRank[term.termCode])) return false;
      // A passed zero-credit course can still be a prerequisite.
      return (summarizeGradeTotals([{
        recordId: row.record_id, credits: 1, grade: row.grade, gradeValid: row.grade_valid, status: row.status,
      }]).earnedCredits ?? 0) > 0;
    });
    const catalog = input.profile ? await this.courses.roadmapCatalog(
      input.profile.department_id, input.profile.admission_year, term,
      [...new Set(input.requirements.flatMap(rule => rule.courses.map(course => course.course_id)))],
    ) : [];
    return {
      currentTerm: term, gpa: overview.gpa, semesterGpas: overview.semesterGpas,
      earnedCredits: overview.credits.earned, projectedCredits: overview.credits.projected,
      currentCredits: overview.currentSemester.credits, graduation: overview.graduation, catalog,
      recognition: overview.credits.recognition,
      completed: completed.map(row => row.catalog_course_number ?? row.course_number_snapshot),
      enrolled: enrolled.map(row => ({
        code: row.catalog_course_number ?? row.course_number_snapshot, name: row.course_name_snapshot,
        category: row.category_snapshot, credits: Number(row.credits),
      })),
      hasRecords: input.records.length > 0,
    };
  }
}
