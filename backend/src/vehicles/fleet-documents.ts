import { documentUrl } from '../common/utils/document-url';
import { BadRequestException, CallHandler, ExecutionContext, NestInterceptor, StreamableFile } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export const fleetUploadLimits = { fileSize: 10 * 1024 * 1024, fields: 1, fieldSize: 128 * 1024, files: 5 };
const maxBatchSize = 25 * 1024 * 1024;
// Keep each statement below the local MySQL 1 MB packet limit.
const chunkSize = 256 * 1024;
export const fleetDocumentMetadata = {
  select: { id: true, filename: true, externalUrl: true, size: true, uploaderId: true, uploaderName: true, uploaderCode: true, createdAt: true, note: true },
  orderBy: { id: 'asc' },
} satisfies Prisma.FleetDocumentFindManyArgs;
export const fleetDocumentContent = {
  filename: true, externalUrl: true, content: true,
  chunks: { select: { content: true }, orderBy: { position: 'asc' } },
} satisfies Prisma.FleetDocumentSelect;

export function assembleFleetDocument(document: Prisma.FleetDocumentGetPayload<{ select: typeof fleetDocumentContent }>) {
  return {
    filename: document.filename, externalUrl: document.externalUrl,
    content: document.chunks.length ? Buffer.concat(document.chunks.map(chunk => chunk.content)) : document.content,
  };
}

export class FleetUploadPayload implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest();
    if (request.is('multipart/form-data')) {
      try {
        const body: unknown = JSON.parse(request.body.payload);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        request.body = body;
      } catch {
        throw new BadRequestException('Dữ liệu phiếu đính kèm không hợp lệ.');
      }
    }
    return next.handle();
  }
}

export function requireFleetFiles(files: Express.Multer.File[] = [], urls: string[] = []): asserts files is Express.Multer.File[] {
  if (!Array.isArray(urls)) throw new BadRequestException('Danh sách đường dẫn không hợp lệ.');
  urls.forEach(documentUrl);
  if (!files.length && !urls.length || files.length + urls.length > fleetUploadLimits.files)
    throw new BadRequestException('Vui lòng đính kèm từ 1 đến 5 tệp hoặc đường dẫn.');
  if (files.some(file => !file.buffer?.length || file.buffer.length > fleetUploadLimits.fileSize))
    throw new BadRequestException('Mỗi tệp phải có dung lượng từ 1 byte đến 10 MB.');
  if (files.reduce((total, file) => total + file.buffer.length, 0) > maxBatchSize)
    throw new BadRequestException('Tổng dung lượng mỗi lượt tải tối đa 25 MB.');
}

export async function saveFleetDocuments(tx: Prisma.TransactionClient, files: Express.Multer.File[] = [], actorId: number, note?: string, urls: string[] = []) {
  const uploader = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { code: true, fullName: true } });
  const documents: { id: number }[] = [];
  for (const file of files) documents.push(await saveFleetDocument(tx, file, { uploaderId: actorId, uploaderName: uploader.fullName, uploaderCode: uploader.code }, note));
  for (const value of urls) {
    const externalUrl = documentUrl(value);
    documents.push(await tx.fleetDocument.create({ data: { filename: `Tài liệu · ${new URL(externalUrl).hostname}`, externalUrl, content: Buffer.alloc(0), size: 0, uploaderId: actorId, uploaderName: uploader.fullName, uploaderCode: uploader.code, note }, select: { id: true } }));
  }
  return documents;
}

async function saveFleetDocument(tx: Prisma.TransactionClient, file: Express.Multer.File, uploader: Pick<Prisma.FleetDocumentCreateInput, 'uploaderId' | 'uploaderName' | 'uploaderCode'>, note?: string) {
  const filename = file.originalname.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 180).trim() || 'chung-tu';
  const chunked = file.buffer.length > chunkSize;
  const document = await tx.fleetDocument.create({
    data: { filename, content: chunked ? Buffer.alloc(0) : file.buffer, size: file.buffer.length, ...uploader, note },
    select: { id: true },
  });
  if (chunked) {
    for (let offset = 0; offset < file.buffer.length; offset += chunkSize) {
      await tx.fleetDocumentChunk.create({ data: {
        documentId: document.id,
        position: offset / chunkSize,
        content: file.buffer.subarray(offset, offset + chunkSize),
      } });
    }
  }
  return document;
}

export function downloadFleetDocument(document: { filename: string; content: Buffer; externalUrl?: string | null }) {
  if (document.externalUrl) return new StreamableFile(Buffer.from(documentUrl(document.externalUrl)), { type: 'text/uri-list; charset=utf-8', disposition: 'attachment; filename=document-link.txt' });
  const filename = encodeURIComponent(document.filename).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16));
  return new StreamableFile(document.content, {
    type: 'application/octet-stream',
    disposition: `attachment; filename*=UTF-8''${filename}`,
  });
}
