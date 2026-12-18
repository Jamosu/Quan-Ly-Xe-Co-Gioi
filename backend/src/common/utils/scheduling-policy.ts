import { Prisma, Unit } from '@prisma/client';

export function schedulingPolicyForUnit(db: Prisma.TransactionClient, code?: string) {
  const unit = Object.values(Unit).find(value => value === code);
  return unit ? db.schedulingPolicy?.findUnique?.({ where: { unit } }) : undefined;
}
