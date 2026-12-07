import {
  Body,
  Delete,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CatalogWrite } from '../common/guards/catalog-write.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  CreateVehicleTypeDto,
  ImportVehicleTypesDto,
  UpdateVehicleTypeDto,
  VehicleTypeFilterDto,
} from './dto/vehicle-type.dto';
import { VehicleTypesService } from './vehicle-types.service';

@ApiTags('Vehicle Types - Danh mục chủng loại MMTB')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('vehicle-types')
export class VehicleTypesController {
  constructor(private readonly service: VehicleTypesService) {}

  @Get()
  @ApiOperation({ summary: 'Danh mục chủng loại xe lấy từ MySQL kèm số lượng thực tế' })
  findAll(@Query() filter: VehicleTypeFilterDto) {
    return this.service.findAll(filter);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết một chủng loại xe' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @CatalogWrite('edit', { allowPermissionGroup: true })
  @ApiOperation({ summary: 'Tạo chủng loại xe mới' })
  create(@Body() dto: CreateVehicleTypeDto, @CurrentUser() actor: any) {
    return this.service.create(dto, actor.username);
  }

  @Post('import')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @CatalogWrite('edit', { allowPermissionGroup: true })
  import(@Body() dto: ImportVehicleTypesDto, @CurrentUser() actor: any) {
    return this.service.importMany(dto.items, actor.username);
  }

  @Post(':id/deactivate')
  @CatalogWrite('deactivate', { allowPermissionGroup: true })
  deactivate(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: any) { return this.service.update(id, { active: false }, actor.username); }

  @Delete(':id')
  @CatalogWrite('delete')
  remove(@Param('id', ParseIntPipe) id: number) { return this.service.remove(id); }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @CatalogWrite('edit', { allowPermissionGroup: true })
  @ApiOperation({ summary: 'Cập nhật chủng loại xe' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVehicleTypeDto,
    @CurrentUser() actor: any,
  ) {
    return this.service.update(id, dto, actor.username);
  }
}
