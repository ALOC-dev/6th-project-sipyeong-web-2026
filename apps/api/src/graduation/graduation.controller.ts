import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SessionGuard } from '../auth/session.guard';
import type { SessionRequest } from '../auth/session.guard';
import { GraduationService } from './graduation.service';

@Controller('me')
@UseGuards(SessionGuard)
export class GraduationController {
  constructor(private readonly service: GraduationService) {}
  @Get('graduation')
  @Header('Cache-Control', 'private, no-store')
  async get(@Req() request: SessionRequest) {
    return { data: await this.service.progress(request.academicSession!.userId), meta: { requestId: randomUUID() } };
  }
}
