export interface SemesterRow {
  semesterId: string;
  year: number;
  termCode: string;
}

export interface GradeRow {
  recordId: string;
  semester: SemesterRow;
  courseId: string | null;
  courseCode: string;
  courseName: string;
  categoryLabel: string | null;
  credits: number;
  grade: string | null;
  gradePoint: number | null;
  gradeValid: boolean | null;
  retake: boolean | null;
  status: 'completed' | 'enrolled' | 'withdrawn';
  documentType: 'transcript' | 'enrollment_confirmation';
}
