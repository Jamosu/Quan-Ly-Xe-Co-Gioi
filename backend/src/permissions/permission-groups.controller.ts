import { ScopeActor } from './administration';
import { isFleetAdmin } from './permission-catalog';
type Editor = { id: number; username: string; application: string; role: string; code?: string };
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
  ApproveSsoRequestDto,
  RejectSsoRequestDto,
  AssignPermissionGroupDto,
  AccountPermissionsDto,
  CreateEntryAccountDto,
  CreatePermissionGroupDto,
  UpdatePermissionGroupDto,
  UpdateUnitRegionScopeDto,
} from "./permission-group.dto";

@ApiTags("Nhóm quyền chức năng")
@ApiBearerAuth()
@Controller("permission-groups")
export class PermissionGroupsController {
  constructor(private readonly service: PermissionGroupsService) {}
  @Get("access") @Header('Cache-Control', 'private, no-store') access(@CurrentUser("id") id: number) {
    return this.service.access(id);
  }
  @Get() @CatalogWrite("delete") list(@CurrentUser() actor: ScopeActor) {
    return this.service.list(actor);
  }
  @Get("enterprises") @CatalogWrite("delete") enterprises(@CurrentUser() actor: ScopeActor) { return this.service.enterprises(actor); }
  @Get("accounts") @CatalogWrite("delete") accounts(@CurrentUser() actor: ScopeActor) {
    return this.service.accounts(actor);
  }
  @Get('accounts/:id/permissions') @CatalogWrite('delete')
  personal(@Param('id', ParseIntPipe) id: number) {
    return this.service.personal(id);
  }
  @Patch('accounts/:id/permissions') @CatalogWrite('delete')
  savePersonal(@Param('id', ParseIntPipe) id: number, @Body() dto: AccountPermissionsDto, @CurrentUser() actor: Editor) {
    return this.service.savePersonal(id, dto, actor.id, isFleetAdmin(actor));
  }
  @Get("units/:id/region-scope") @CatalogWrite("delete") regionScope(@Param("id", ParseIntPipe) id: number) {
    return this.service.unitRegionScope(id);
  }
  @Patch("units/:id/region-scope") @CatalogWrite("delete") updateRegionScope(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateUnitRegionScopeDto,
    @CurrentUser("id") actorId: number,
  ) {
    return this.service.updateUnitRegionScope(id, dto, actorId);
  }
  @Post() @CatalogWrite("delete") create(
    @Body() dto: CreatePermissionGroupDto,
    @CurrentUser() actor: Editor,
  ) {
    return this.service.create(dto, actor.username, isFleetAdmin(actor));
  }
  @Patch(":id") @CatalogWrite("delete") update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdatePermissionGroupDto,
    @CurrentUser() actor: Editor,
  ) {
    return this.service.update(id, dto, actor.username, isFleetAdmin(actor));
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
    return this.service.assign(id, dto.groupId, dto.enterpriseId, dto.managementUnitIds, actorId, dto.scopeLevel, dto.complexes, dto);
  }
  @Post("accounts/:id/sso-approve") @CatalogWrite("delete") approveSsoRequest(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ApproveSsoRequestDto,
    @CurrentUser("id") actorId: number,
  ) {
    return this.service.approveSsoRequest(id, dto, actorId);
  }
  @Post("accounts/:id/sso-reject") @CatalogWrite("delete") rejectSsoRequest(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: RejectSsoRequestDto,
    @CurrentUser("id") actorId: number,
  ) {
    return this.service.rejectSsoRequest(id, dto.reason, actorId);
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
