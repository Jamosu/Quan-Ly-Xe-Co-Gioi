import { Body, Controller, DefaultValuePipe, Delete, Get, Param, ParseBoolPipe, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { GpsService } from './gps.service';
import { GpsConnectionDto } from './dto/gps-connection.dto';
import { GpsAlarmsDto, GpsFenceDto, GpsPeriodDto, GpsReportAlertSummaryDto, UpdateGpsFenceDto } from './dto/gps-query.dto';
import { GpsMapSettingsService } from './gps-map-settings.service';
import { GpsVehicleIconsService } from './gps-vehicle-icons.service';
import { GpsVehicleIconDto } from './dto/gps-vehicle-icon.dto';
import { GpsMapSettingsDto } from './dto/gps-map-settings.dto';
import { GpsGeofenceSpeedDto } from './dto/gps-geofence-speed.dto';
import { GpsAddressService } from './gps-address.service';
import { GpsPollingDto } from './dto/gps-polling.dto';

@ApiTags('GPS - Tracksolid')
@ApiBearerAuth()
@Controller('gps')
export class GpsController {
  constructor(private readonly gps: GpsService, private readonly mapSettings: GpsMapSettingsService, private readonly icons: GpsVehicleIconsService, private readonly addresses: GpsAddressService) {}

  @Get('vehicle-icons')
  vehicleIcons() { return this.icons.read(); }

  @Post('vehicle-icons')
  @Roles(Role.SUPER_ADMIN)
  createVehicleIcon(@Body() dto: GpsVehicleIconDto, @CurrentUser() actor: OperationalActor) { return this.icons.create(dto, actor); }

  @Delete('vehicle-icons/:code')
  @Roles(Role.SUPER_ADMIN)
  deleteVehicleIcon(@Param('code') code: string, @CurrentUser() actor: OperationalActor) { return this.icons.remove(code, actor); }

  @Put('vehicle-icons/:code')
  @Roles(Role.SUPER_ADMIN)
  saveVehicleIcon(@Param('code') code: string, @Body() dto: GpsVehicleIconDto, @CurrentUser() actor: OperationalActor) { return this.icons.save(code, dto, actor); }

  @Get('map-settings')
  maps() { return this.mapSettings.read(); }

  @Put('map-settings')
  @Roles(Role.SUPER_ADMIN)
  saveMaps(@Body() dto: GpsMapSettingsDto, @CurrentUser() actor: OperationalActor) { return this.mapSettings.save(dto, actor); }

  @Get('live')
  live(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string, @Query('regionCode') regionCode?: string, @Query('linkedOnly', new DefaultValuePipe(false), ParseBoolPipe) linkedOnly = false) { return this.gps.live(actor, complexCode, regionCode, linkedOnly); }

  @Put('polling-settings')
  @Roles(Role.SUPER_ADMIN)
  savePolling(@Body() dto: GpsPollingDto, @CurrentUser() actor: OperationalActor) { return this.gps.savePolling(dto, actor); }

  @Get('vehicles/:id/history')
  history(@Param('id', ParseIntPipe) id: number, @Query() dto: GpsPeriodDto, @CurrentUser() actor: OperationalActor) { return this.gps.history(id, dto, actor); }

  @Get('vehicles/:id/address')
  async address(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string, @Query('regionCode') regionCode?: string) {
    const fix = await this.gps.addressVehicle(id, actor, complexCode, regionCode);
    if (fix.lat === null || fix.lng === null) return { ...fix, address: null, parts: null, source: null };
    if (fix.address) return { ...fix, parts: null, source: 'TRACKSOLID' };
    if (!this.addresses.isConfigured()) return { ...fix, parts: null, source: fix.address ? 'TRACKSOLID' : null, error: 'Chưa kết nối dịch vụ tra cứu địa chỉ.' };
    const result = await this.addresses.reverse(fix.lat, fix.lng);
    return result ? { ...fix, ...result, source: 'GOOGLE' } : { ...fix, parts: null, source: fix.address ? 'TRACKSOLID' : null };
  }

  @Get('alarms')
  alarms(@Query() dto: GpsAlarmsDto, @CurrentUser() actor: OperationalActor) { return this.gps.alarms(dto, actor); }

  @Get('report-alert-summary')
  reportAlertSummary(@Query() dto: GpsReportAlertSummaryDto, @CurrentUser() actor: OperationalActor) {
    return this.gps.reportAlertSummary(dto, actor);
  }

  @Get('geofences')
  fences(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string, @Query('regionCode') regionCode?: string) { return this.gps.fences(actor, complexCode, regionCode); }

  @Post('geofences')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER)
  createFence(@Body() dto: GpsFenceDto, @CurrentUser() actor: OperationalActor) { return this.gps.createFence(dto, actor); }

  @Put('geofences/:id')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER)
  updateFence(@Param('id') id: string, @Body() dto: UpdateGpsFenceDto, @CurrentUser() actor: OperationalActor) { return this.gps.updateFence(id, dto, actor); }

  @Delete('geofences/:id')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER)
  deleteFence(@Param('id') id: string, @CurrentUser() actor: OperationalActor) { return this.gps.deleteFence(id, actor); }

  @Put('geofences/:id/speed-limits')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER)
  saveFenceSpeed(@Param('id') id: string, @Body() dto: GpsGeofenceSpeedDto, @CurrentUser() actor: OperationalActor) { return this.gps.saveFenceSpeed(id, dto, actor); }

  @Get('devices')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  devices(@CurrentUser() actor: OperationalActor) { return this.gps.devices(actor); }

  @Get('speed-alerts/:id')
  speedAlert(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string, @Query('regionCode') regionCode?: string) { return this.gps.speedAlert(id, actor, complexCode, regionCode); }

  @Put('vehicles/:id/connection')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  connect(@Param('id', ParseIntPipe) id: number, @Body() dto: GpsConnectionDto, @CurrentUser() actor: OperationalActor) { return this.gps.connect(id, dto, actor); }

  @Get('vehicles/:id/connection-history')
  connectionHistory(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.gps.connectionHistory(id, actor); }
}
