import { hasAdministrationGrant } from '../../permissions/administration';
import { applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { permits, requestPermission, permitsFleetProfileDelete } from '../../permissions/permission-catalog';

const KEY = 'catalog-write';
const DELEGATED = 'catalog-write-group';
@Injectable()
export class CatalogWriteGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    if (hasAdministrationGrant(request)) return true;
    const actor = request.user;
    const mode = this.reflector.getAllAndOverride<string>(KEY, [context.getHandler(), context.getClass()]);
    const delegated = this.reflector.getAllAndOverride<boolean>(DELEGATED, [context.getHandler(), context.getClass()]);
    if (delegated && mode === 'delete' && permitsFleetProfileDelete(actor, request.originalUrl || request.url || '', request.method)) return true;
    if (delegated && mode !== 'delete' && actor?.role === Role.FARM_MANAGER && actor.application !== 'UNIT_DISPATCH'
      && actor.permissionGroupId && actor.permissionGroup?.isActive) {
      const path = String(request.originalUrl || request.url || '').split('?')[0].replace(/^\/api(?=\/)/, '');
      const required = requestPermission(path, request.method, request.body || {}, request.query || {});
      if (permits(actor.permissionGroup.permissions, 'ownLandCatalogs', request.method === 'POST' && path === '/catalogs' ? 'create' : 'edit') && /^\/catalogs(?:\/[^/]+|\/organization\/(?:preview|apply))?$/.test(path)) return true;
      if (required.action === 'import' && !['create', 'edit'].every(action => permits(actor.permissionGroup.permissions, 'catalogs', action as 'create' | 'edit') || permits(actor.permissionGroup.permissions, 'menuCatalogVehicles', action as 'create' | 'edit'))) throw new ForbiddenException('Nhập danh mục cần quyền Tạo mới và Chỉnh sửa.');
      if (required.screens.includes('menuCatalogVehicles') && required.action === 'import'
        && permits(actor.permissionGroup.permissions, 'menuCatalogVehicles', 'import')) return true;
      if (required.screens.includes('catalogs') && permits(actor.permissionGroup.permissions, 'catalogs', required.action)) return true;
    }
    if (!actor || actor.role !== Role.SUPER_ADMIN || (mode === 'delete' && String(actor.code || '').startsWith('QLTH-'))) {
      throw new ForbiddenException('Admin được thêm, sửa, xóa danh mục. Nhân sự điều hành được thêm, sửa và ngưng hoạt động; không được xóa.');
    }
    return true;
  }
}
export const CatalogWrite = (mode: 'edit' | 'deactivate' | 'delete' = 'edit', options?: { allowPermissionGroup: boolean }) => applyDecorators(SetMetadata(KEY, mode), SetMetadata(DELEGATED, options?.allowPermissionGroup ?? false), UseGuards(CatalogWriteGuard));
