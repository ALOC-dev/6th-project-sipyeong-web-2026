import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GraduationModule } from '../graduation/graduation.module';
import { CoursesModule } from '../courses/courses.module';
import { RoadmapController } from './roadmap.controller';
import { RoadmapService } from './roadmap.service';

@Module({
  imports: [AuthModule, GraduationModule, CoursesModule],
  controllers: [RoadmapController],
  providers: [RoadmapService],
  exports: [],
})
export class RoadmapModule {}
