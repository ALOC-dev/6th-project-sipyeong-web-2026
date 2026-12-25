import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GraduationModule } from '../graduation/graduation.module';
import { OverviewController } from './overview.controller';
import { OverviewService } from './overview.service';
import { AcademicCalendarStore } from '../common/academic-calendar.store';

@Module({
  imports: [AuthModule, GraduationModule],
  controllers: [OverviewController],
  providers: [OverviewService, AcademicCalendarStore],
  exports: [],
})
export class OverviewModule {}
