import { Controller, Delete, Header, Req, Res, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { AuthStore } from '../auth/auth.store';
import { sessionCookie } from '../auth/auth.controller';
import { SessionGuard, type SessionRequest } from '../auth/session.guard';
import { CsrfGuard } from '../auth/csrf.guard';

@Controller('users/me')
@UseGuards(SessionGuard, CsrfGuard)
export class PrivacyController {
  constructor(private readonly auth: AuthStore) {}

  @Delete('academic-data')
  @Header('Cache-Control', 'private, no-store')
  async academic(@Req() request: SessionRequest) {
    await this.auth.deletePersonalData(request.academicSession!.userId, false);
    return { data: { deleted: true, scope: 'academic' }, meta: { requestId: randomUUID() } };
  }

  @Delete('personal-data')
  @Header('Cache-Control', 'private, no-store')
  async personal(@Req() request: SessionRequest, @Res({ passthrough: true }) response: Response) {
    await this.auth.deletePersonalData(request.academicSession!.userId, true);
    response.clearCookie(sessionCookie, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    return { data: { deleted: true, scope: 'local-account', kakaoConnection: 'manage-separately' }, meta: { requestId: randomUUID() } };
  }
}
