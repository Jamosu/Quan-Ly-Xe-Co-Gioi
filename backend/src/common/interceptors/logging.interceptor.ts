import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { catchError, mergeMap, tap } from 'rxjs/operators';
import { OperationalEntityType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const { method, url } = request;
    const now = Date.now();

    const record = async (result: any, status: number) => {
      const path = String(request.path || url.split('?')[0]);
      const payload = result?.data ?? result;
      const login = method === 'POST' && /\/auth\/login$/.test(path) && status < 400;
      const actorId = request.user?.id ?? (login ? payload?.user?.id : undefined);
      if (!actorId || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || /\/auth\/(refresh|presence|heartbeat|mobile-refresh)/.test(path)) return;
      const person = request.user ?? payload.user;
      const actor = { id: actorId, username: person.username || '', fullName: person.fullName || '', groupCode: person.permissionGroup?.code || null, role: person.role || null };
      const target = Number(request.params?.id ?? payload?.id);
      const operation = login ? 'Đăng nhập' : request.body?.password && method === 'PATCH' ? 'Đổi mật khẩu' :
        typeof request.body?.isActive === 'boolean' && method === 'PATCH' ? (request.body.isActive ? 'Kích hoạt' : 'Ngưng hoạt động') :
        ({ POST: 'Tạo / thực hiện', PATCH: 'Cập nhật', PUT: 'Cập nhật', DELETE: 'Xóa' }[method] || method);
      const resource = /\/auth\//.test(path) ? 'phiên đăng nhập' : /\/users(?:\/|$)/.test(path) ? 'tài khoản' :
        /\/catalogs\/employees/.test(path) ? 'hồ sơ nhân sự' : /\/driver-management\//.test(path) ? 'cơ cấu / phân công nhân sự' :
        /\/catalogs\//.test(path) ? 'danh mục' : /\/vehicles(?:\/|$)/.test(path) ? 'xe/MMTB' :
        /\/dispatch-orders/.test(path) ? 'lệnh điều xe' : /\/maintenance/.test(path) ? 'bảo dưỡng' : /\/repairs/.test(path) ? 'sửa chữa' : 'nghiệp vụ';
      try {
        await this.prisma.operationalAuditLog.create({ data: {
          entityType: OperationalEntityType.HTTP_REQUEST,
          entityId: Number.isInteger(target) && target > 0 ? target : null,
          actorId, action: login ? 'LOGIN' : method,
          reason: `${operation} ${resource}${Number.isInteger(target) && target > 0 ? ` #${target}` : ''} · ${method} ${path} · HTTP ${status} · Người thực hiện: ${actor.fullName} (${actor.username})`,
          newValue: { method, path, status, durationMs: Date.now() - now, actor },
        } });
      } catch (error) {
        // A completed mutation must not become a failure that prompts a duplicate retry.
        this.logger.error(`Không lưu được nhật ký ${method} ${path}: ${error?.message}`);
      }
    };

    return next.handle().pipe(
      mergeMap(async (result) => {
        await record(result, context.switchToHttp().getResponse().statusCode);
        return result;
      }),
      catchError(async (error) => {
        await record(undefined, error?.status || error?.statusCode || 500);
        throw error;
      }),
      tap({
        next: () => {
          // Chỉ in log khi bật HTTP_VERBOSE_LOG=true để tránh tràn terminal khi chạy bình thường
          if (process.env.HTTP_VERBOSE_LOG === 'true') {
            const response = context.switchToHttp().getResponse();
            const { statusCode } = response;
            const delay = Date.now() - now;
            this.logger.log(`[${method}] ${url} ${statusCode} - ${delay}ms`);
          }
        },
        error: (err) => {
          // Luôn ghi log rõ ràng khi có lỗi xảy ra
          const delay = Date.now() - now;
          const status = err?.status || err?.statusCode || 500;
          this.logger.error(`[${method}] ${url} ${status} - ${delay}ms: ${err?.message || 'Lỗi xử lý request'}`);
        },
      }),
    );
  }
}
