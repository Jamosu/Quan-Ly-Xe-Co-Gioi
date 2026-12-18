import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export async function enterpriseCatalogs(db: PrismaService | Prisma.TransactionClient) {
  const rows = await db.catalogItem.findMany({ where: { type: { in: ['ENTERPRISE', 'COMPLEX'] }, status: 'HOAT_DONG', deletedUser: null }, orderBy: { name: 'asc' } });
  return rows.filter(row => row.type === 'ENTERPRISE').flatMap(row => {
    const parentId = (row.metadataJson as Prisma.JsonObject)?.organizationParentId;
    const parents = rows.filter(parent => parent.type === 'COMPLEX' && (parentId ? parent.id === parentId : parent.code === row.parentCode));
    return parents.length === 1 ? [{ id: row.id, code: row.code, name: row.name, complexCode: parents[0].code }] : [];
  });
}
