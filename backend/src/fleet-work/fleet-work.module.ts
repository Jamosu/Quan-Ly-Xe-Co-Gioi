import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { FleetWorkFilterDto, SaveFleetWorkDto, SaveFleetWorkDayDto, SaveFleetWorkBatchDto, FleetWorkBatchFilterDto, CloseFleetWorkBatchDto, RescheduleFleetWorkDto } from './fleet-work.dto';
import { FleetWorkService } from './fleet-work.service';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

@Controller('fleet-work')
@ApiTags('Giao công việc')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
export class FleetWorkController {
  constructor(private readonly service: FleetWorkService, private readonly batches: FleetWorkBatchesService) {}
  @Get('batches') batchList(@Query() query: FleetWorkBatchFilterDto, @CurrentUser() actor: OperationalActor) { return this.batches.list(query, actor); }
  @Get('batches/:id') batchDetail(@Param('id', ParseIntPipe) id: number, @Query() query: FleetWorkBatchFilterDto, @CurrentUser() actor: OperationalActor) { return this.batches.detail(id, actor, query.date); }
  @Post('batches') batchCreate(@Body() dto: SaveFleetWorkBatchDto, @CurrentUser() actor: OperationalActor) { return this.batches.create(dto, actor); }
  @Put('batches/:id/close') batchClose(@Param('id', ParseIntPipe) id: number, @Body() dto: CloseFleetWorkBatchDto, @CurrentUser() actor: OperationalActor) { return this.batches.close(id, dto, actor); }
  @Post('day') day(@Body() dto: SaveFleetWorkDayDto, @CurrentUser() actor: OperationalActor) { return this.service.saveDay(dto, actor); }
  @Post('outside-plan') outsidePlan(@Body() dto: SaveFleetWorkDayDto, @CurrentUser() actor: OperationalActor) { return this.service.saveOutsidePlan(dto, actor); }
  @Post('reschedule') reschedule(@Body() dto: RescheduleFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.batches.reschedule(dto, actor); }
  @Get('pending') pending(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.pending(query, actor); }
  @Get('context') context(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.context(query, actor); }
  @Get('resources') resources(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.resources(query, actor); }
  @Get('continuations') continuations(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.continuations(query, actor); }
  @Get() list(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(query, actor); }
  @Get('plan/:id') plan(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.forPlan(id, actor); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor); }
  @Get(':id/history') history(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.history(id, actor); }
  @Post() create(@Body() dto: SaveFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor); }
  @Put(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor, id); }
}
@Module({ controllers: [FleetWorkController], providers: [FleetWorkService, FleetWorkBatchesService], exports: [FleetWorkService] })
export class FleetWorkModule {}
