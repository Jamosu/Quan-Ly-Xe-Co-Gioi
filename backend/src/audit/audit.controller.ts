import { Controller, Get, Query, Res } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Response } from 'express';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditQueryDto } from './audit-query.dto';
import { AuditService } from './audit.service';

@Controller('audit')
@Roles(Role.SUPER_ADMIN)
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get() list(@Query() query: AuditQueryDto) { return this.service.list(query); }

  @Get('export')
  async download(@Query() query: AuditQueryDto, @Res() response: Response) {
    const chunks = this.service.exportCsv(query);
    // Validate the range before sending any headers.
    const first = await chunks.next();
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="nhat-ky-hoat-dong.csv"');
    await pipeline(Readable.from((async function* () { if (!first.done) yield first.value; yield* chunks; })()), response);
  }
}
