import { Body, Controller, Get, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { CatalogsService } from './catalogs.service';
import { AssignMechanicalPersonnelRoleDto } from './dto/assign-mechanical-personnel-role.dto';

@Controller('mechanical-personnel/roles')
@Roles(Role.FARM_MANAGER)
export class MechanicalPersonnelRoleController {
  constructor(private readonly catalogs: CatalogsService) {}

  @Get()
  list(@CurrentUser() actor: OperationalActor) {
    return this.catalogs.listMechanicalRoleEmployees(actor);
  }

  @Patch(':id')
  assign(@Param('id', ParseIntPipe) id: number, @Body() dto: AssignMechanicalPersonnelRoleDto, @CurrentUser() actor: OperationalActor) {
    return this.catalogs.assignMechanicalPersonnelRole(id, dto, actor);
  }
}
