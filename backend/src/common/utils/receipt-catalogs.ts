import { createHash, randomUUID } from 'node:crypto';
import { CatalogType, Prisma } from '@prisma/client';
import { matchCatalog } from './catalog-code';
import { FLEET_ATTRIBUTE_KEYS } from '../dto/fleet-catalog-attributes.dto';
import { OperationalActor } from './operational-access';

/** Called inside the profile transaction: a failed receipt must not leave new catalog records behind. */
export async function receiptCatalogs(tx: Prisma.TransactionClient, source: Record<string, unknown>, actor: OperationalActor) {
  const username = (actor as OperationalActor & { username?: string }).username || String(actor.id);
  const text = (key: string) => typeof source[key] === 'string' || typeof source[key] === 'number' ? String(source[key]).normalize('NFC').trim() : '';
  const added: { type: string; name: string; id: string | number }[] = [];
  const catalog = async (type: CatalogType, name: string) => {
    if (!name) return undefined;
    const records = await tx.catalogItem.findMany({ where: { type, deletedUser: null } });
    const existing = matchCatalog(name, records, type);
    // Existing inactive references remain inactive; receipt does not change catalog status.
    if (existing) return existing.name;
    const key = name.toLocaleLowerCase('vi-VN');
    const item = await tx.catalogItem.create({ data: { id: randomUUID(), type,
      code: 'R' + createHash('sha256').update(type + ':' + key).digest('hex').slice(0, 7).toUpperCase(), name,
      normalizedKey: key, status: 'HOAT_DONG', createdUser: username, updatedUser: username,
    } });
    added.push({ type, name, id: item.id }); return item.name;
  };
  const references: Record<string, string | number | undefined> = {};
  for (const [field, type] of Object.entries({ origin: 'VEHICLE_ORIGIN', purchaseCondition: 'PURCHASE_CONDITION', supplier: 'SUPPLIER', companyOwner: 'COMPANY_OWNER', rentalContractor: 'RENTAL_CONTRACTOR' })) {
    references[field] = await catalog(type as CatalogType, text(field));
  }
  if (text('manufacturer') || text('brand')) {
    const name = text('manufacturer') || text('brand');
    const records = await tx.vehicleManufacturer.findMany();
    let manufacturer = matchCatalog(name, records, 'MANUFACTURER');
    if (!manufacturer) { manufacturer = await tx.vehicleManufacturer.create({ data: { name } }); added.push({ type: 'MANUFACTURER', name, id: manufacturer.id }); }
    references.manufacturer = manufacturer.name; references.manufacturerRefId = manufacturer.id;
    const modelName = text('modelName') || text('model');
    if (modelName) {
      const models = await tx.vehicleModel.findMany({ where: { manufacturerId: manufacturer.id } });
      let model = matchCatalog(modelName, models, 'MODEL');
      if (!model) { model = await tx.vehicleModel.create({ data: { name: modelName, manufacturerId: manufacturer.id } }); added.push({ type: 'MODEL', name: modelName, id: model.id }); }
      references.modelName = model.name; references.modelRefId = model.id;
    }
  }
  const attributes: Record<string, string> = {};
  for (const [type, field] of Object.entries(FLEET_ATTRIBUTE_KEYS)) {
    const name = text(field);
    if (name && field !== 'ownership') attributes[field] = (await catalog(type as CatalogType, name))!;
  }
  return { references, attributes, added };
}
