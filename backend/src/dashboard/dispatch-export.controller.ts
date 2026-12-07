import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AllowAnonymous } from '../common/decorators/public.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { DispatchExportDto } from './dto/dispatch-export.dto';
import { DispatchExportService } from './dispatch-export.service';

@ApiTags('Báo cáo lệnh điều xe')
@ApiBearerAuth()
@Controller('dashboard/dispatch-report/exports')
export class DispatchExportController {
  constructor(private readonly exports: DispatchExportService) {}
  @Post() create(@Body() filter: DispatchExportDto, @CurrentUser() actor: OperationalActor) { return this.exports.create(filter, actor); }
  @Get(':id') status(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: OperationalActor) { return this.exports.status(id, actor); }
  @Delete(':id') cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: OperationalActor) { return this.exports.cancel(id, actor); }
  // A short-lived, single-use capability issued only after authenticated export creation.
  @AllowAnonymous()
  @Get(':id/file') download(@Param('id', ParseUUIDPipe) id: string, @Query('token') token: string, @Res() response: Response) { return this.exports.download(id, token, response); }
}
