import { Body, Controller, Get, Header, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsUUID } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { EmployeeDirectoryActor, EmployeeHrmService } from './employee-hrm.service';

class ApplyEmployeeHrmDto {
  @IsUUID('4')
  previewId!: string;
}

@Controller('catalogs/employees/hrm')
export class EmployeeHrmController {
  constructor(private readonly hrm: EmployeeHrmService) {}

  @Get('directory')
  @Header('Cache-Control', 'no-store')
  directory(@CurrentUser() actor: EmployeeDirectoryActor) {
    return this.hrm.directory(actor);
  }

  @Post('preview')
  @Roles(Role.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  preview(@CurrentUser() actor: EmployeeDirectoryActor) {
    return this.hrm.preview(actor);
  }

  @Post('apply')
  @Roles(Role.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  apply(@CurrentUser() actor: EmployeeDirectoryActor, @Body() body: ApplyEmployeeHrmDto) {
    return this.hrm.apply(actor, body.previewId);
  }
}
