import { Module } from '@nestjs/common';
import { CoursesStore } from './courses.store';

@Module({
  imports: [],
  controllers: [],
  providers: [CoursesStore],
  exports: [CoursesStore],
})
export class CoursesModule {}
