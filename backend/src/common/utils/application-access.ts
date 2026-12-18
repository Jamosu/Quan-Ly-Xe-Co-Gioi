import { ForbiddenException } from '@nestjs/common';
import { Application, Role } from '@prisma/client';

export interface ApplicationActor { id: number; role: Role; application?: Application }
export const applicationOf = (actor?: { application?: Application }) => actor?.application ?? Application.FLEET;
export const isUnitDispatch = (actor?: { application?: Application }) => applicationOf(actor) === Application.UNIT_DISPATCH;
export const isDispatchAdmin = (actor?: ApplicationActor) => !!actor && isUnitDispatch(actor) && actor.role === Role.SUPER_ADMIN;
export const dispatchCatalogTypes = ['DISPATCH_JOB_GROUP', 'DISPATCH_JOB_ITEM'];

export function assertCatalogApplication(actor: ApplicationActor, type: string) {
  if (isUnitDispatch(actor) !== dispatchCatalogTypes.includes(type)) {
    throw new ForbiddenException('Danh mục này được quản trị tại phần mềm nguồn.');
  }
}
