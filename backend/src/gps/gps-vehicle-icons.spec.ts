import 'reflect-metadata';
import { Role, Unit, CatalogType } from '@prisma/client';
import { validate } from 'class-validator';
import { GpsVehicleIconDto } from './dto/gps-vehicle-icon.dto';
import { GpsVehicleIconsService, validateGpsIconImage } from './gps-vehicle-icons.service';
import { CatalogsService } from '../catalogs/catalogs.service';
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvlkAAAAASUVORK5CYII=';
const row = { id: 'gps-icon-truck', code: 'truck', name: 'Tên trong DB', type: CatalogType.GPS_VEHICLE_ICON, status: 'HOAT_DONG', metadataJson: { imageDataUrl: png }, updatedAt: new Date() };
function fixture() {
  const db = { catalogItem: { findMany: jest.fn().mockResolvedValue([row]), findFirst: jest.fn().mockResolvedValue(row), findUnique: jest.fn().mockResolvedValue(row), create: jest.fn(), update: jest.fn() }, vehicle: { count: jest.fn().mockResolvedValue(0) }, operationalAuditLog: { create: jest.fn() }, $transaction: jest.fn() };
  db.$transaction.mockImplementation(async callback => callback(db));
  return { db, service: new GpsVehicleIconsService(db as never) };
}
it('reads image/name from DB without creating or updating records', async () => {
  const { db, service } = fixture();
  expect((await service.read())[0]).toMatchObject({code:'truck', name:row.name, imageDataUrl:png, enabled:true});
  expect(db.catalogItem.update).not.toHaveBeenCalled();
});
it('validates raster image formats and size and rejects scripts/external URLs', async () => {
  expect(()=>validateGpsIconImage(png)).not.toThrow();
  expect(()=>validateGpsIconImage(null)).not.toThrow();
  for (const image of ['https://example.com/image.png','data:image/svg+xml;base64,PHN2Zy8+','data:image/png;base64,PHNjcmlwdD4=','data:image/webp;base64,aGVsbG8=']) expect(()=>validateGpsIconImage(image)).toThrow();
  const oversized = Buffer.alloc(65537); Buffer.from(png.split(',')[1],'base64').copy(oversized);
  expect(()=>validateGpsIconImage('data:image/png;base64,'+oversized.toString('base64'))).toThrow('64 KB');
  expect((await validate(Object.assign(new GpsVehicleIconDto(),{name:'',enabled:'yes'}))).length).toBeGreaterThan(0);
});
it('only permits admins, keeps an unchanged image and audits atomically', async () => {
  const { db, service }=fixture();
  await expect(service.save('truck',{name:'Mới',enabled:true},{...actor,role:Role.DISPATCHER})).rejects.toThrow('Admin');
  expect(db.$transaction).not.toHaveBeenCalled();
  await service.save('truck',{name:'Mới',enabled:false},actor);
  expect(db.catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({name:'Mới',status:'TAM_DUNG',metadataJson:{imageDataUrl:png}})}));
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'GPS_VEHICLE_ICON_UPDATED',actorId:1})}));
  expect(JSON.stringify(db.operationalAuditLog.create.mock.calls)).not.toContain(png);
  await service.save('truck',{name:'Mới',enabled:true,imageDataUrl:null},actor);
  expect(db.catalogItem.update).toHaveBeenLastCalledWith(expect.objectContaining({data:expect.objectContaining({metadataJson:{imageDataUrl:null}})}));
});
it('reports missing/concurrently changed rows and blocks generic catalog bypass', async () => {
  const {db,service}=fixture(); db.catalogItem.findFirst.mockResolvedValueOnce(null);
  await expect(service.save('missing',{name:'Mới',enabled:true},actor)).rejects.toThrow('Không tìm thấy');
  db.$transaction.mockRejectedValueOnce({code:'P2034'});
  await expect(service.save('truck',{name:'Mới',enabled:true},actor)).rejects.toThrow('Tải lại');
  const generic=new CatalogsService(db as never);
  await expect(generic.findAll(CatalogType.GPS_VEHICLE_ICON)).rejects.toThrow('chuyên biệt');
  await expect(generic.findOne(row.id)).rejects.toThrow('chuyên biệt');
  await expect(generic.create({id:row.id,type:CatalogType.GPS_VEHICLE_ICON,name:'Bypass',code:'truck'})).rejects.toThrow('chuyên biệt');
});

it('creates new stable icon codes with an uploaded image and audit, without embedding images in the audit', async () => {
  const {db,service}=fixture();
  await expect(service.create({name:'Mới',enabled:true,imageDataUrl:png},{...actor,role:Role.DISPATCHER})).rejects.toThrow('Admin');
  await expect(service.create({name:'Mới',enabled:true},actor)).rejects.toThrow('tải ảnh');
  await service.create({name:'Icon thêm',enabled:true,imageDataUrl:png},actor);
  const saved=db.catalogItem.create.mock.calls[0][0].data;
  expect(saved).toMatchObject({name:'Icon thêm',type:CatalogType.GPS_VEHICLE_ICON,status:'HOAT_DONG',metadataJson:{imageDataUrl:png}});
  expect(saved.code).toMatch(/^icon-[a-f0-9]{26}$/);expect(saved.code.length).toBeLessThanOrEqual(32);
  expect(db.operationalAuditLog.create.mock.calls[0][0].data.action).toBe('GPS_VEHICLE_ICON_CREATED');
  expect(JSON.stringify(db.operationalAuditLog.create.mock.calls)).not.toContain(png);
});
it('deletes unused icons with history intact and rejects deletion of assigned or missing icons', async () => {
  const {db,service}=fixture();
  await expect(service.remove('truck',{...actor,role:Role.FARM_MANAGER})).rejects.toThrow('Admin');
  db.vehicle.count.mockResolvedValueOnce(2);
  await expect(service.remove('truck',actor)).rejects.toThrow('đang được xe sử dụng');expect(db.catalogItem.update).not.toHaveBeenCalled();
  await service.remove('truck',actor);
  expect(db.catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({deletedUser:'User #1',status:'TAM_DUNG'})}));
  expect(db.catalogItem.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:{type:CatalogType.GPS_VEHICLE_ICON,deletedUser:null}}));
  expect(db.operationalAuditLog.create).toHaveBeenLastCalledWith(expect.objectContaining({data:expect.objectContaining({action:'GPS_VEHICLE_ICON_DELETED'})}));
  db.catalogItem.findFirst.mockResolvedValueOnce(null);await expect(service.remove('missing',actor)).rejects.toThrow('Không tìm thấy');
});
it('keeps an image required for custom icons and never edits deleted catalog records', async () => {
  const {db,service}=fixture();
  await expect(service.save('icon-custom',{name:'Mới',enabled:true,imageDataUrl:null},actor)).rejects.toThrow('phải có ảnh');
  expect(db.catalogItem.update).not.toHaveBeenCalled();
  db.catalogItem.findFirst.mockResolvedValueOnce(null);await expect(service.save('icon-custom',{name:'Mới',enabled:true,imageDataUrl:png},actor)).rejects.toThrow('Không tìm thấy');
  expect(db.catalogItem.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({deletedUser:null})}));
});
