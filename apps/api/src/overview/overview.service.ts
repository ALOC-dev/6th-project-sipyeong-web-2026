import { Injectable } from '@nestjs/common';
import { GraduationService } from '../graduation/graduation.service';
import { AcademicCalendarStore } from '../common/academic-calendar.store';
import { currentAcademicTerm, currentSubmissionTerm } from '../common/academic-term';

@Injectable()
export class OverviewService {
  constructor(private readonly graduation: GraduationService, private readonly calendar: AcademicCalendarStore) {}
  async summary(userId: string) {
    const now = new Date();
    const academicTerm = currentAcademicTerm(now);
    const [input, termCalendar] = await Promise.all([this.graduation.load(userId), this.calendar.calendar(academicTerm)]);
    return { ...this.graduation.evaluate(input, currentSubmissionTerm(now)), calendar: { academicTerm, ...termCalendar } };
  }
}
