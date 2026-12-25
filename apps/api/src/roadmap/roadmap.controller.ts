import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SessionGuard } from '../auth/session.guard';
import type { SessionRequest } from '../auth/session.guard';
import { RoadmapService } from './roadmap.service';

@Controller('me')
@UseGuards(SessionGuard)
export class RoadmapController {
  constructor(private readonly service: RoadmapService) {}
  @Get('roadmap')
  @Header('Cache-Control', 'private, no-store')
  async get(@Req() request: SessionRequest) {
    return { data: await this.service.roadmap(request.academicSession!.userId), meta: { requestId: randomUUID() } };
  }
}
