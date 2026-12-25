import { CallHandler, ExecutionContext, Injectable, NestInterceptor, ServiceUnavailableException } from '@nestjs/common';
import { finalize } from 'rxjs';
import { positiveInteger } from '../common/database';

@Injectable()
export class UploadCapacityInterceptor implements NestInterceptor {
  private active = 0;
  private readonly maximum = positiveInteger('ACADEMIC_UPLOAD_CONCURRENCY', 2, 32);

  intercept(_context: ExecutionContext, next: CallHandler) {
    if (this.active >= this.maximum) {
      throw new ServiceUnavailableException('문서 처리 요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    }
    this.active++;
    try {
      return next.handle().pipe(finalize(() => { this.active--; }));
    } catch (error) {
      this.active--;
      throw error;
    }
  }
}
