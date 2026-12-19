import { delegatedAdministration, PermissionAction } from '../permissions/permission-catalog';
import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { auditActor, AUDIT_VISIT_PATH } from './audit-activity';
import { Application, Role } from '@prisma/client';
import { Response } from 'express';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditQueryDto } from './audit-query.dto';
import { AuditService } from './audit.service';
import { AuditRecoveryService } from './audit-recovery.service';

type AuditAdmin = { id: number; code?: string; role: Role; application?: Application };

class RestoreAuditDto {
  @IsString() @MaxLength(300) reason: string;
}

@Controller('audit')
@Roles(Role.SUPER_ADMIN)
export class AuditController {
  constructor(private readonly service: AuditService, private readonly recovery: AuditRecoveryService) {}

  @Get()
  list(@Query() query: AuditQueryDto, @CurrentUser() actor: AuditAdmin) {
    this.requireFleetAdmin(actor);
    return this.service.list(query, actor);
  }

  private requireFleetAdmin(actor?: AuditAdmin, action: PermissionAction = 'view') {
    if (delegatedAdministration(actor, 'menuAdminAudit', action)) return;
    if (actor?.role !== Role.SUPER_ADMIN || actor.application === Application.UNIT_DISPATCH || actor.code?.startsWith('QLTH-')) {
      throw new ForbiddenException('Nhật ký hoạt động chỉ dành cho Admin Fleet.');
    }
  }

  @Get(':id/restore')
  previewRestore(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: AuditAdmin) {
    this.requireFleetAdmin(actor, 'restore');
    return this.recovery.preview(id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id', ParseIntPipe) id: number, @Body() dto: RestoreAuditDto, @CurrentUser() actor: AuditAdmin) {
    this.requireFleetAdmin(actor, 'restore');
    return this.recovery.restore(id, actor.id, dto.reason);
  }

  @Get('export')
  async download(@Query() query: AuditQueryDto, @Res() response: Response, @CurrentUser() actor: AuditAdmin) {
    this.requireFleetAdmin(actor, 'export');
    const chunks = this.service.exportCsv(query, actor);
    // Validate the range before sending any headers.
    const first = await chunks.next();
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="nhat-ky-hoat-dong.csv"');
    await pipeline(Readable.from((async function* () { if (!first.done) yield first.value; yield* chunks; })()), response);
  }
}

class AuditScreenDto {
  @IsString() @MaxLength(160) path: string;
}

@Controller()
export class AuditEventsController {
  constructor(private readonly service: AuditService) {}

  @Post(AUDIT_VISIT_PATH)
  @HttpCode(204)
  async visit(@Body() dto: AuditScreenDto, @CurrentUser() user: Parameters<typeof auditActor>[0]) {
    await this.service.recordScreen(user, dto.path);
  }
}
