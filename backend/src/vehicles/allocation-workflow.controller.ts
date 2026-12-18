import { BadRequestException, Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { OperationalActor } from '../common/utils/operational-access';
import { AllocationWorkflowService } from './allocation-workflow.service';
import { AllocationActionDto, AllocationBaselineDto, DirectAllocationDto, CreateVehicleRequestDto, PlanVehicleRequestDto, ProposeAllocationDto } from './dto/allocation-workflow.dto';
import { fleetUploadLimits, FleetUploadPayload, downloadFleetDocument } from './fleet-documents';

@Controller('allocation-workflow')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
export class AllocationWorkflowController {
  constructor(private readonly service: AllocationWorkflowService) {}
  @Get() context(@CurrentUser() actor: OperationalActor) { return this.service.context(actor); }
  @Get('decisions') decisions(@CurrentUser() actor: OperationalActor) { return this.service.decisions(actor); }
  @Get('notifications') notifications(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string) { return this.service.notifications(actor, complexCode); }
  @Post() propose(@Body() dto: ProposeAllocationDto, @CurrentUser() actor: OperationalActor) { return this.service.propose(dto, actor); }
  @Post('decisions/direct')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  direct(@Body() dto: DirectAllocationDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) {
    return this.service.direct(dto, actor, files);
  }
  @Get('baselines') @Roles(Role.SUPER_ADMIN)
  baselines(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string) { return this.service.baselines(actor, complexCode); }
  @Get('baselines/review') @Roles(Role.SUPER_ADMIN)
  diaryAllocationReview(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string, @Query('managementUnitId', new ParseIntPipe({ optional: true })) managementUnitId?: number) {
    return this.service.diaryAllocationReview(actor, complexCode, managementUnitId);
  }
  @Post('baselines') @Roles(Role.SUPER_ADMIN)
  issueBaselines(@Body() dto: AllocationBaselineDto, @CurrentUser() actor: OperationalActor) { return this.service.issueBaselines(dto.assets, actor); }
  @Post('requests')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  request(@Body() dto: CreateVehicleRequestDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) { return this.service.createRequest(dto, actor, files); }
  @Get('requests/:id/documents/:documentId')
  @Header('Cache-Control', 'private, no-store')
  async requestDocument(@Param('id', ParseIntPipe) id: number, @Param('documentId', ParseIntPipe) documentId: number, @CurrentUser() actor: OperationalActor) { return downloadFleetDocument(await this.service.requestDocument(id, documentId, actor)); }
  @Patch('requests/:id') plan(@Param('id', ParseIntPipe) id: number, @Body() dto: PlanVehicleRequestDto, @CurrentUser() actor: OperationalActor) { return this.service.planRequest(id, dto, actor); }
  @Patch(':id/:action')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  advance(@Param('id', ParseIntPipe) id: number, @Param('action') action: string, @Body() dto: AllocationActionDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) { if (action !== dto.action) throw new BadRequestException('Thao tác trên đường dẫn không khớp hồ sơ.'); return this.service.advance(id, dto, actor, files); }
}
