import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { KakaoClient } from './kakao.client';
import { AuthStore } from './auth.store';
import { SessionGuard } from './session.guard';
import { CsrfGuard } from './csrf.guard';

@Module({
  controllers: [AuthController],
  providers: [KakaoClient, AuthStore, SessionGuard, CsrfGuard],
  exports: [AuthStore, SessionGuard, CsrfGuard],
})
export class AuthModule {}
