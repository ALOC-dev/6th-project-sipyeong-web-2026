import { GradesService } from './grades.service';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GradesController } from './grades.controller';
import { GradesStore } from './grades.store';

@Module({
  imports: [AuthModule],
  controllers: [GradesController],
  providers: [GradesStore, GradesService],
  exports: [],
})
export class GradesModule {}
