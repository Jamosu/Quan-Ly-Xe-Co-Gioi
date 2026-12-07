import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { OperationalActor } from '../common/utils/operational-access';
import { EnterpriseHistoryFilterDto } from './dto/enterprise-history-filter.dto';
import { EnterpriseFleetHistoryService } from './enterprise-fleet-history.service';

@ApiTags('Fleet history - Lịch sử biến động xe')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
@Controller('enterprise-fleet-history')
export class EnterpriseFleetHistoryController {
  constructor(private readonly service: EnterpriseFleetHistoryService) { }

  @Get()
  list(@Query() filter: EnterpriseHistoryFilterDto, @CurrentUser() actor: OperationalActor) {
    return this.service.list(filter, actor);
  }

  @Get('transfers/:id')
  transfer(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    return this.service.transfer(id, actor);
  }
}

