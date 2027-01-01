import { GradesService } from './grades.service';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GradesController } from './grades.controller';
import { GradesStore } from './grades.store';
import { GraduationModule } from '../graduation/graduation.module';

@Module({
  imports: [AuthModule, GraduationModule],
  controllers: [GradesController],
  providers: [GradesStore, GradesService],
  exports: [],
})
export class GradesModule {}
