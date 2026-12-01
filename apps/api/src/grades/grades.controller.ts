import { Controller, Get, Header, Param, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import type { SessionRequest } from '../auth/session.guard';
import { GradesService } from './grades.service';

@Controller('grades')
@UseGuards(SessionGuard)
export class GradesController {
  constructor(private readonly service: GradesService) {}

  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  summary(@Req() request: SessionRequest, @Query('category') category: unknown) {
    return this.service.summary(request.academicSession!.userId, category);
  }

  @Get('semesters')
  @Header('Cache-Control', 'private, no-store')
  semesters(
    @Req() request: SessionRequest, @Query('category') category: unknown,
    @Query('limit') limit: unknown, @Query('cursor') cursor: unknown,
  ) {
    return this.service.semesters(request.academicSession!.userId, category, limit, cursor);
  }

  @Get('semesters/:semesterId')
  @Header('Cache-Control', 'private, no-store')
  semester(
    @Req() request: SessionRequest, @Param('semesterId') semesterId: string,
    @Query('category') category: unknown, @Query('limit') limit: unknown, @Query('cursor') cursor: unknown,
  ) {
    return this.service.semester(request.academicSession!.userId, semesterId, category, limit, cursor);
  }
}
