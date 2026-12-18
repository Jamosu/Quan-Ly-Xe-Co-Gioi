import { IsIn, IsISO8601 } from 'class-validator';
import { DELEGATED_MECHANICAL_ROLES } from '../../permissions/permission-catalog';

export class AssignMechanicalPersonnelRoleDto {
  @IsIn([...DELEGATED_MECHANICAL_ROLES, 'EMPLOYEE'])
  softwareRole: (typeof DELEGATED_MECHANICAL_ROLES)[number] | 'EMPLOYEE';

  @IsISO8601({ strict: true })
  expectedUpdatedAt: string;
}
