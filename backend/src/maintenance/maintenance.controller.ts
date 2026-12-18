import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CatalogWrite } from '../common/guards/catalog-write.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { CompleteMaintenanceDto } from './dto/complete-maintenance.dto';
import { CreateMaintenanceDto } from './dto/create-maintenance.dto';
import { CreateMaintenanceStandardDto, UpdateMaintenanceStandardDto } from './dto/maintenance-standard.dto';
import { VehicleMaintenanceStandardsDto } from './dto/vehicle-maintenance-standards.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '@prisma/client';
import { CreateOwedPartDto } from './dto/create-owed-part.dto';
import { MaintenanceFilterDto } from './dto/maintenance-filter.dto';
import { SubmitBdc1Dto } from './dto/submit-bdc1.dto';
import { MaintenanceService } from './maintenance.service';
import { ImplementMaintenanceMeterDto } from './dto/implement-maintenance-meter.dto';

@ApiTags('Maintenance - BDC1, BDC2 đa chu kỳ và nợ phụ tùng')
@Controller('maintenance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MaintenanceController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Get('standard-templates')
  @ApiOperation({ summary: 'Bộ mốc giờ máy/km để tạo quy định dùng chung' })
  templates() { return this.maintenanceService.getStandardTemplates(); }

  @Get('policy-coverage')
  coverage() { return this.maintenanceService.getPolicyCoverage(); }

  @Patch('implements/:id/meters')
  @CatalogWrite()
  updateImplementMeters(@Param('id', ParseIntPipe) id: number, @Body() dto: ImplementMaintenanceMeterDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.updateImplementMeters(id, dto, actor);
  }

  @Get('standards')
  @ApiOperation({ summary: 'Danh sách bộ quy định chung theo giờ máy và km' })
  standards() {
    return this.maintenanceService.listStandards();
  }

  @Post('standards')
  @CatalogWrite()
  @ApiOperation({ summary: 'Tạo phiên bản định mức bảo dưỡng mới' })
  createStandard(@Body() dto: CreateMaintenanceStandardDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.createStandard(dto, actor);
  }

  @Post('standards/bulk')
  @CatalogWrite()
  @ApiOperation({ summary: 'Đã ngưng tạo bộ theo loại xe; dùng danh mục chung' })
  createStandards() {
    throw new BadRequestException('Tạo một bộ dùng chung tại /maintenance/standards; không tạo theo loại xe.');
  }

  @Patch('standards/:id')
  @CatalogWrite()
  @ApiOperation({ summary: 'Cập nhật phiên bản định mức chưa kích hoạt' })
  updateStandard(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateMaintenanceStandardDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.updateStandard(id, dto, actor);
  }

  @Post('standards/:id/activate')
  @CatalogWrite()
  @ApiOperation({ summary: 'Cho phép lựa chọn bộ quy định, không tự thay cấu hình xe' })
  activateStandard(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.activateStandard(id, actor);
  }

  @Post('standards/:id/deactivate')
  @CatalogWrite('deactivate')
  deactivate(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.maintenanceService.deactivateStandard(id, actor); }

  @Delete('standards/:id')
  @CatalogWrite('delete')
  removeStandard(@Param('id', ParseIntPipe) id: number) { return this.maintenanceService.removeStandard(id); }

  @Post('bdc1')
  @ApiOperation({ summary: 'Tài xế nộp checklist BDC1 cho ngày vận hành' })
  submitBdc1(@Body() dto: SubmitBdc1Dto, @CurrentUser('id') driverId: number) {
    return this.maintenanceService.submitBdc1(dto, driverId);
  }

  @Get('vehicles/:id/profile')
  @ApiOperation({ summary: 'Định mức, tiến độ và nhật ký bảo dưỡng trong hồ sơ xe' })
  vehicleProfile(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.getVehicleMaintenanceSummary(id, actor, false);
  }

  @Patch('vehicles/:id/standards')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Gắn tối đa một bộ giờ máy và một bộ km vào xe' })
  vehicleStandards(@Param('id', ParseIntPipe) id: number, @Body() dto: VehicleMaintenanceStandardsDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.setVehicleStandards(id, dto, actor);
  }

  @Post('records')
  @ApiOperation({ summary: 'Tạo phiếu BDC2 từ kỳ đã gắn hoặc tiếp nhận thủ công' })
  createRecord(@Body() dto: CreateMaintenanceDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.createRecord(dto, actor);
  }

  @Get('records')
  @ApiOperation({ summary: 'Danh sách phiếu bảo dưỡng định kỳ' })
  findAllRecords(@Query() filter: MaintenanceFilterDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.findAllRecords(filter, actor);
  }

  @Get('upcoming-schedule')
  @ApiOperation({ summary: 'Lịch nhắc BDC2 đa mốc theo Xanh / Vàng / Đỏ' })
  getUpcomingSchedule(@CurrentUser() actor: OperationalActor) { return this.maintenanceService.getUpcomingSchedule(actor); }

  @Get('records/:id')
  @ApiOperation({ summary: 'Chi tiết phiếu bảo dưỡng và checklist' })
  findOneRecord(@Param('id', ParseIntPipe) id: number) { return this.maintenanceService.findOneRecord(id); }

  @Post('records/:id/complete')
  @ApiOperation({ summary: 'Hoàn tất BDC2 và liên thông sửa chữa khi phát hiện hư hỏng' })
  completeMaintenance(@Param('id', ParseIntPipe) id: number, @Body() dto: CompleteMaintenanceDto, @CurrentUser() actor: OperationalActor) {
    return this.maintenanceService.completeMaintenance(id, dto, actor);
  }

  @Post('owed-parts')
  createOwedPartNote(@Body() dto: CreateOwedPartDto) { return this.maintenanceService.createOwedPartNote(dto); }

  @Get('owed-parts')
  findAllOwedParts(@Query('isResolved') isResolved?: boolean) { return this.maintenanceService.findAllOwedParts(isResolved); }

  @Patch('owed-parts/:id/resolve')
  resolveOwedPart(@Param('id', ParseIntPipe) id: number) { return this.maintenanceService.resolveOwedPart(id); }
}
