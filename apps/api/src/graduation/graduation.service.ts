import { Injectable } from '@nestjs/common';
import { GraduationStore } from './graduation.store';
import { calculateAcademicProgress } from './graduation.calculator';
import type { GraduationInput } from './graduation.types';
import { currentSubmissionTerm } from '../common/academic-term';
import type { AcademicTerm } from '../common/academic-term';

@Injectable()
export class GraduationService {
  constructor(private readonly store: GraduationStore) {}
  load(userId: string) { return this.store.load(userId); }
  evaluate(input: GraduationInput, term: AcademicTerm) { return calculateAcademicProgress(input, term); }
  async progress(userId: string) {
    const overview = this.evaluate(await this.load(userId), currentSubmissionTerm());
    return { profile: overview.profile, currentTerm: overview.currentTerm,
      gpa: overview.gpa, credits: overview.credits, ...overview.graduation };
  }
}
