import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { CatalogWrite } from "../common/guards/catalog-write.guard";
import { PermissionGroupsService } from "./permission-groups.service";
import {
  AssignPermissionGroupDto,
  CreateEntryAccountDto,
  CreatePermissionGroupDto,
  UpdatePermissionGroupDto,
} from "./permission-group.dto";

@ApiTags("Nhóm quyền chức năng")
@ApiBearerAuth()
@Controller("permission-groups")
export class PermissionGroupsController {
  constructor(private readonly service: PermissionGroupsService) {}
  @Get("access") @Header('Cache-Control', 'private, no-store') access(@CurrentUser("id") id: number) {
    return this.service.access(id);
  }
  @Get() @CatalogWrite("delete") list() {
    return this.service.list();
  }
  @Get("enterprises") @CatalogWrite("delete") enterprises() { return this.service.enterprises(); }
  @Get("accounts") @CatalogWrite("delete") accounts() {
    return this.service.accounts();
  }
  @Post() @CatalogWrite("delete") create(
    @Body() dto: CreatePermissionGroupDto,
    @CurrentUser("username") actor: string,
  ) {
    return this.service.create(dto, actor);
  }
  @Patch(":id") @CatalogWrite("delete") update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdatePermissionGroupDto,
    @CurrentUser("username") actor: string,
  ) {
    return this.service.update(id, dto, actor);
  }
  @Delete(":id") @CatalogWrite("delete") remove(
    @Param("id", ParseIntPipe) id: number,
  ) {
    return this.service.remove(id);
  }
  @Patch("accounts/:id/group") @CatalogWrite("delete") assign(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: AssignPermissionGroupDto,
    @CurrentUser("id") actorId: number,
  ) {
    return this.service.assign(id, dto.groupId, dto.enterpriseId, dto.managementUnitIds, actorId, dto.scopeLevel, dto.complexes);
  }
  @Post("accounts") @CatalogWrite("delete") createAccount(
    @Body() dto: CreateEntryAccountDto,
    @CurrentUser("id") actorId: number,
  ) {
    return this.service.createAccount(dto, actorId);
  }
}
@Module({
  controllers: [PermissionGroupsController],
  providers: [PermissionGroupsService],
})
export class PermissionGroupsModule {}
