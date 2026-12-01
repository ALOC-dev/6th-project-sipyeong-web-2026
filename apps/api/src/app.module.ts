import { DatabaseModule } from './database/database.module';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ApiExceptionFilter } from './api-exception.filter';
import { AuthModule } from './auth/auth.module';
import { AcademicsModule } from './academics/academics.module';
import { ProfileModule } from './profile/profile.module';
import { OverviewModule } from './overview/overview.module';
import { GradesModule } from './grades/grades.module';
import { RoadmapModule } from './roadmap/roadmap.module';

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [DatabaseModule, AuthModule, AcademicsModule, ProfileModule, OverviewModule, GradesModule, RoadmapModule],
  controllers: [HealthController],
  providers: [ApiExceptionFilter, { provide: APP_FILTER, useExisting: ApiExceptionFilter }],
})
export class AppModule {}
