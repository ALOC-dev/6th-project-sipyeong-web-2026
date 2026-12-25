import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GraduationController } from './graduation.controller';
import { GraduationService } from './graduation.service';
import { GraduationStore } from './graduation.store';

@Module({
  imports: [AuthModule],
  controllers: [GraduationController],
  providers: [GraduationService, GraduationStore],
  exports: [GraduationService],
})
export class GraduationModule {}
