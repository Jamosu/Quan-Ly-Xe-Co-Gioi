import { BadRequestException, CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { headerViewScope } from '../utils/header-view-scope';

@Injectable()
export class HeaderViewScopeInterceptor implements NestInterceptor {
  constructor(private readonly db: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest();
    const path = request.path || request.url.split('?')[0];
    const scopedPost = request.method === 'POST' && ['/dashboard/dispatch-report/exports', '/alerts/read-all'].some(route => path.endsWith(route));
    if (!request.user || request.method !== 'GET' && !scopedPost || /\/(auth|permission-groups)(\/|$)/.test(path)) return next.handle();
    const complexCode = request.headers['x-fleet-complex'] || undefined;
    const regionCode = request.headers['x-fleet-region'] || undefined;
    const unit = request.headers['x-fleet-unit'] || undefined;
    if (unit !== undefined && (typeof unit !== 'string' || !/^[1-9]\d*$/.test(unit) || !Number.isSafeInteger(Number(unit)))) throw new BadRequestException('Phạm vi Xí nghiệp/Đơn vị không hợp lệ.');
    if (complexCode && (typeof complexCode !== 'string' || !/^[\w-]{1,100}$/.test(complexCode)) ||
      regionCode && (typeof regionCode !== 'string' || !/^[\w-]{1,100}$/.test(regionCode))) throw new BadRequestException('Phạm vi lọc KLH/khu vực không hợp lệ.');
    if (!complexCode && !regionCode && !unit) return next.handle();
    const subscribe = (observer: import('rxjs').Subscriber<unknown>) =>
      headerViewScope.run({ complexCode, regionCode, unitId: unit ? Number(unit) : undefined }, () => next.handle().subscribe(observer));
    return new Observable(subscriber => {
      if (!complexCode) return subscribe(subscriber);
      void this.db.catalogItem.findFirst({
        where: { type: 'COMPLEX', code: complexCode, status: 'HOAT_DONG' },
        select: { id: true },
      }).then(complex => {
        if (subscriber.closed) return;
        if (!complex) subscriber.error(new BadRequestException('Khu liên hợp không có trong danh mục đang hoạt động.'));
        else subscribe(subscriber);
      }, error => subscriber.error(error));
    });
  }
}
