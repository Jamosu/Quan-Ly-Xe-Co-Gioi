import { Controller, Get, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Unit } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { DashboardService } from './dashboard.service';
import { DashboardAssetsService } from './dashboard-assets.service';
import { FleetReportService } from './fleet-report.service';
import { FleetReportDto } from './dto/fleet-report.dto';

@ApiTags('Dashboard - Báo Cáo Hợp Nhất Ban Lãnh Đạo')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService, private readonly fleetReportService: FleetReportService, private readonly assets: DashboardAssetsService) {}

  @Get('assets')
  @ApiOperation({ summary: 'Tổng quan xe và thiết bị trong phạm vi tài khoản Fleet' })
  getAssets(@CurrentUser() actor: OperationalActor) {
    return this.assets.getAssets(actor);
  }

  @Get('fleet-report')
  @ApiOperation({ summary: 'Tình trạng đội xe hiện tại và phát sinh theo ngày / tuần / tháng / năm' })
  getFleetReport(@Query() filter: FleetReportDto, @CurrentUser() actor: OperationalActor) {
    return this.fleetReportService.getReport(filter, actor);
  }

  @Get('overview')
  @ApiOperation({
    summary:
      'Tổng quan điều hành toàn KLH (5 Thẻ KPI: Đội xe, Năng suất làm đất, Nhiên liệu, Nông cụ & Cảnh báo khẩn)',
  })
  @ApiQuery({ name: 'unit', enum: Unit, required: false })
  @ApiQuery({ name: 'complexCode', type: String, required: false })
  @ApiQuery({ name: 'startDate', type: String, required: false })
  @ApiQuery({ name: 'endDate', type: String, required: false })
  @ApiQuery({ name: 'year', type: Number, required: false })
  @ApiQuery({ name: 'weekNumber', type: Number, required: false })
  @ApiQuery({ name: 'month', type: Number, required: false })
  async getOverview(
    @Query('unit') unit: Unit | undefined,
    @Query('complexCode') complexCode: string | undefined,
    @Query('managementUnitId') managementUnitId: string | undefined,
    @Query('startDate') startDate: string | undefined,
    @Query('endDate') endDate: string | undefined,
    @Query('year') year: string | undefined,
    @Query('weekNumber') weekNumber: string | undefined,
    @Query('month') month: string | undefined,
    @CurrentUser() actor: OperationalActor,
  ) {
    return this.dashboardService.getExecutiveOverview(
      unit,
      complexCode,
      managementUnitId ? Number(managementUnitId) : undefined,
      actor,
      {
        startDate,
        endDate,
        year: year ? Number(year) : undefined,
        weekNumber: weekNumber ? Number(weekNumber) : undefined,
        month: month ? Number(month) : undefined,
      },
    );
  }

  @Get('live-fleet')
  @ApiOperation({ summary: 'Vị trí trực tuyến toàn bộ thiết bị trên không ảnh vệ tinh GPS' })
  @ApiQuery({ name: 'unit', enum: Unit, required: false })
  @ApiQuery({ name: 'complexCode', type: String, required: false })
  async getLiveFleet(@Query('unit') unit: Unit | undefined, @Query('complexCode') complexCode: string | undefined, @Query('managementUnitId') managementUnitId: string | undefined, @CurrentUser() actor: OperationalActor) {
    return this.dashboardService.getLiveFleetMap(unit, complexCode, managementUnitId ? Number(managementUnitId) : undefined, actor);
  }

  @Get('manager')
  @ApiOperation({ summary: 'Dashboard đội trưởng cơ giới theo đúng một khu vực quản lý' })
  async getManagerDashboard(
    @Query('managementUnitId', ParseIntPipe) managementUnitId: number,
    @Query('date') date: string | undefined,
    @CurrentUser() actor: OperationalActor,
  ) {
    return this.dashboardService.getManagerDashboard(managementUnitId, date, actor);
  }
}
