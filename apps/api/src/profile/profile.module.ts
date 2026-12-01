import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StudentInfoController } from './student-info.controller';
import { ProfileController } from './profile.controller';
import { ProfileStore } from './profile.store';

@Module({
  imports: [AuthModule],
  controllers: [ProfileController, StudentInfoController],
  providers: [ProfileStore],
})
export class ProfileModule {}
