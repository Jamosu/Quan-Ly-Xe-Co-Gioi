import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { DispatchSheetImportDto } from './dto/dispatch-sheet-import.dto';
import { DispatchSheetImportService } from './dispatch-sheet-import.service';
import { DispatchExportDto } from '../dashboard/dto/dispatch-export.dto';
@Controller('unit-dispatch/sheet-import')
export class DispatchSheetImportController {
  constructor(private readonly service: DispatchSheetImportService) {}
  @Post('preview') preview(@Body() dto: DispatchSheetImportDto, @CurrentUser() actor: OperationalActor) { return this.service.preview(dto, actor); }
  @Post('commit') commit(@Body() dto: DispatchSheetImportDto, @CurrentUser() actor: OperationalActor) { return this.service.commit(dto, actor); }
  @Get('report') report(@Query() query: DispatchExportDto, @CurrentUser() actor: OperationalActor) { return this.service.report(query, actor, true); }
}

// Fleet exposes the existing report without mounting dispatch/import mutations.
@Controller('unit-dispatch/sheet-import')
export class DispatchSheetReportController {
  constructor(private readonly service: DispatchSheetImportService) {}
  @Get('report') report(@Query() query: DispatchExportDto, @CurrentUser() actor: OperationalActor) { return this.service.report(query, actor, true); }
}
