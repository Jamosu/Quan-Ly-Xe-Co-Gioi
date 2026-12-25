import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { mergeMap, tap } from 'rxjs/operators';
import { OperationalEntityType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { auditActor, auditDescription, auditScreen, AUDIT_VISIT_PATH, AUDIT_WRITE_METHODS } from '../../audit/audit-activity';

export const AUDIT_STARTED_AT = Symbol('auditStartedAt');

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');
  constructor(private readonly prisma: PrismaService) {}

  async record(request: any, status: number, result?: any) {
    const method = request.method;
    const actual = String(request.path || request.url || '').split('?')[0].replace(/\/$/, '');
    const route = actual.replace(/^\/api(?=\/)/, '');
    const exportRequest = method === 'GET' && (/(?:^|\/)(?:export|download)(?:\/[^/]+)?$/.test(route)
      || /^\/dashboard\/dispatch-report\/exports\/[^/]+\/file$/.test(route));
    if ((!AUDIT_WRITE_METHODS.includes(method) && !exportRequest) || route === AUDIT_VISIT_PATH ||
      /^\/auth\/(?:refresh|presence|heartbeat|mobile-refresh)$/.test(route)) return;

    const payload = result?.data ?? result;
    const login = method === 'POST' && /^\/auth\/(?:login|mobile-login|remembered)$/.test(route);
    const person = login ? (status < 400 ? payload?.user : undefined) : request.user;
    if (!Number.isSafeInteger(person?.id) || person.id <= 0) return;

    // Prefer the router template so text identifiers from the request URL are never copied into an audit.
    const path = request.route?.path || actual;
    const action = login ? 'LOGIN' : route === '/auth/logout' ? 'LOGOUT' : exportRequest ? 'EXPORT' : method;
    const target = request.params?.id ?? (login ? null : payload?.id);
    const numericId = Number(target);
    const entityId = Number.isSafeInteger(numericId) && numericId > 0 ? numericId : null;
    const reference = !entityId && route.startsWith('/catalogs') && typeof target === 'string' && /^[a-z0-9_.:-]{1,100}$/i.test(target) ? target : null;
    const { operation, resource } = auditDescription(action, path, request.body);
    const screen = auditScreen(request.headers?.['x-fleet-screen']);
    try {
      // Public login returns the group ID. Other requests already carry the group from the JWT strategy.
      const group = login && person.permissionGroupId && !person.permissionGroup
        ? await this.prisma.fleetPermissionGroup.findUnique({ where: { id: person.permissionGroupId }, select: { code: true } })
        : person.permissionGroup;
      const actor = auditActor({ ...person, permissionGroup: group });
      await this.prisma.operationalAuditLog.create({ data: {
        entityType: OperationalEntityType.HTTP_REQUEST,
        entityId, actorId: actor.id, action,
        reason: `${operation} · ${[screen?.screenName, resource].filter(Boolean).join(' · ')}${entityId || reference ? ` #${entityId || reference}` : ''} · HTTP ${status} · Người thực hiện: ${actor.fullName} (${actor.username})`,
        newValue: { method, path, status, durationMs: request[AUDIT_STARTED_AT] === undefined ? null : Date.now() - request[AUDIT_STARTED_AT], actor, operation, resource, reference, ...screen },
      } });
    } catch {
      // Keep the operation result intact so callers do not retry a completed mutation.
      this.logger.error(`Không lưu được nhật ký ${method} ${path}`);
    }
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const now = Date.now();
    request[AUDIT_STARTED_AT] = now;

    return next.handle().pipe(
      mergeMap(async result => {
        await this.record(request, response.statusCode, result);
        return result;
      }),
      tap({
        next: () => {
          if (process.env.HTTP_VERBOSE_LOG === 'true') {
            this.logger.log(`[${request.method}] ${request.path} ${response.statusCode} - ${Date.now() - now}ms`);
          }
        },
        error: err => {
          this.logger.error(`[${request.method}] ${request.path} ${err?.status || err?.statusCode || 500} - ${Date.now() - now}ms`);
        },
      }),
    );
  }
}
