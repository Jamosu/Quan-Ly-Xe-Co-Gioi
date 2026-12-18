import { Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, IsUUID, Length } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { EmployeeDirectoryActor, EmployeeHrmService } from './employee-hrm.service';

class ApplyEmployeeHrmDto {
  @IsUUID('4')
  previewId!: string;
}

class HrmTitleDto {
  @IsString()
  @Length(1, 191)
  title!: string;
}

class SetHrmTitleDto extends HrmTitleDto {
  @Transform(({ obj }) => obj.enabled)
  @IsBoolean()
  enabled!: boolean;
}

class SetHrmEnabledDto {
  @Transform(({ obj }) => obj.enabled)
  @IsBoolean()
  enabled!: boolean;
}

@Controller('catalogs/employees/hrm')
export class EmployeeHrmController {
  constructor(private readonly hrm: EmployeeHrmService) {}

  @Get('directory')
  @Header('Cache-Control', 'no-store')
  directory(@CurrentUser() actor: EmployeeDirectoryActor) {
    return this.hrm.directory(actor);
  }

  @Get('titles')
  @Roles(Role.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  titles(@CurrentUser() actor: EmployeeDirectoryActor) {
    return this.hrm.titles(actor);
  }

  @Get('title-employees')
  @Roles(Role.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  titleEmployees(@CurrentUser() actor: EmployeeDirectoryActor, @Query() query: HrmTitleDto) {
    return this.hrm.titleEmployees(actor, query.title);
  }

  @Patch('titles')
  @Roles(Role.SUPER_ADMIN)
  setTitle(@CurrentUser() actor: EmployeeDirectoryActor, @Body() body: SetHrmTitleDto) {
    return this.hrm.setTitle(actor, body.title, body.enabled);
  }

  @Patch('departments/:id/enabled')
  @Roles(Role.SUPER_ADMIN)
  setDepartment(@CurrentUser() actor: EmployeeDirectoryActor, @Param('id') id: string, @Body() body: SetHrmEnabledDto) {
    return this.hrm.setDepartment(actor, id, body.enabled);
  }

  @Patch('companies/:code/enabled')
  @Roles(Role.SUPER_ADMIN)
  setCompany(@CurrentUser() actor: EmployeeDirectoryActor, @Param('code') code: string, @Body() body: SetHrmEnabledDto) {
    return this.hrm.setCompany(actor, code, body.enabled);
  }

  @Patch('employees/:id/enabled')
  @Roles(Role.SUPER_ADMIN)
  setEmployee(@CurrentUser() actor: EmployeeDirectoryActor, @Param('id', ParseIntPipe) id: number, @Body() body: SetHrmEnabledDto) {
    return this.hrm.setEmployee(actor, id, body.enabled);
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
