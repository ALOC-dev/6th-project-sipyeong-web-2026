import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard';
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

  @Get('simulations/options')
  @Header('Cache-Control', 'private, no-store')
  simulationOptions(@Req() request: SessionRequest) {
    return this.service.simulationOptions(request.academicSession!.userId);
  }

  @Post('simulations')
  @HttpCode(200)
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  simulation(@Req() request: SessionRequest, @Body() body: unknown) {
    return this.service.simulation(request.academicSession!.userId, body);
  }

  @Post('predictions')
  @HttpCode(200)
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  prediction(@Body() body: unknown) {
    return this.service.prediction(body);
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
