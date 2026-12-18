import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { excelMaxBytes, excelSizeMessage } from './excel-import';
import { driveDocumentUrl } from './document-url';

export type DriveSource = 'excel' | 'icon' | 'plan';

const downloadHosts = new Set(['drive.google.com', 'docs.google.com', 'drive.usercontent.google.com']);
const isDownloadHost = (host: string) => downloadHosts.has(host) ||
  /^[a-z0-9-]+\.(?:googleusercontent\.com|docs\.google\.com)$/.test(host);

export function driveDownloadTarget(value: unknown, kind: DriveSource): URL {
  const link = new URL(driveDocumentUrl(value));
  const sheet = link.hostname === 'docs.google.com' && link.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
  const fileId = sheet?.[1] || (link.hostname === 'drive.google.com' &&
    (link.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1] ||
      (['/open', '/uc'].includes(link.pathname) ? link.searchParams.get('id') : null)));
  if (!fileId || !/^[A-Za-z0-9_-]+$/.test(fileId) || (sheet && kind === 'icon')) {
    throw new BadRequestException('Dán link đến một tệp Drive hoặc bảng tính Google Sheets.');
  }
  const target = sheet ? new URL('https://docs.google.com/spreadsheets/d/' + fileId + '/export?format=xlsx')
    : new URL('https://drive.usercontent.google.com/download?export=download&id=' + fileId);
  const key = link.searchParams.get('resourcekey');
  if (key && /^[A-Za-z0-9_-]+$/.test(key)) target.searchParams.set('resourcekey', key);
  return target;
}

const limits: Record<DriveSource, number> = { excel: excelMaxBytes, icon: 65536, plan: excelMaxBytes };
const extensions: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls', 'application/pdf': '.pdf',
  'image/png': '.png', 'image/webp': '.webp', 'image/jpeg': '.jpg', 'text/csv': '.csv',
};

export async function downloadDriveFile(value: unknown, kind: DriveSource, maxBytes = limits[kind]) {
  const limit = Math.min(maxBytes, limits[kind]);
  let url = driveDownloadTarget(value, kind);
  const inaccessible = () => new BadRequestException('Fleet chưa đọc được tệp này trên Drive. Kiểm tra liên kết và quyền tải xuống.');
  const signal = AbortSignal.timeout(45000);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const response = await fetch(url, { redirect: 'manual', signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const destination = response.headers.get('location');
        await response.body?.cancel();
        if (!destination) throw inaccessible();
        const next = new URL(destination, url);
        if (next.protocol !== 'https:' || next.port || next.username || next.password || !isDownloadHost(next.hostname)) throw inaccessible();
        url = next;
        continue;
      }
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!response.ok || !response.body || mime === 'text/html' || mime === 'application/json') {
        await response.body?.cancel();
        throw inaccessible();
      }
      const tooLarge = () => new BadRequestException(kind === 'icon' ? 'Ảnh Drive vượt giới hạn dung lượng 64 KB.' : excelSizeMessage);
      if (Number(response.headers.get('content-length') || 0) > limit) {
        await response.body.cancel();
        throw tooLarge();
      }
      const parts: Buffer[] = [];
      let size = 0;
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          size += chunk.byteLength;
          if (size > limit) throw tooLarge();
          parts.push(Buffer.from(chunk));
        }
      } finally { await reader.cancel().catch(() => {}); }
      const buffer = Buffer.concat(parts, size);
      const png = buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
      const webp = buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
      const workbook = buffer.subarray(0, 4).equals(Buffer.from('504b0304', 'hex')) ? '.xlsx'
        : buffer.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex')) ? '.xls' : '';
      if (!size || (kind === 'excel' && !workbook) || (kind === 'icon' && !png && !webp)) {
        throw new BadRequestException(kind === 'icon' ? 'Chọn link Drive của ảnh PNG hoặc WebP.' : 'Tệp trên Drive chưa đúng định dạng.');
      }
      const mimetype = png ? 'image/png' : webp ? 'image/webp' : mime;
      const extension = workbook || extensions[mimetype];
      if (!extension) throw new BadRequestException('Định dạng tệp trên Drive chưa được hỗ trợ.');
      const disposition = response.headers.get('content-disposition') || '';
      const fallback = 'tai-lieu-drive' + extension;
      let originalname = disposition.match(/filename="([^"]+)"/i)?.[1] || fallback;
      const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      if (encoded) {
        try { originalname = decodeURIComponent(encoded); } catch { originalname = fallback; }
      }
      originalname = originalname.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 170);
      if (kind === 'excel' && !/\.(xlsx|xls|xlsm)$/i.test(originalname)) originalname += extension;
      return { buffer, size, mimetype, originalname };
    }
    throw inaccessible();
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new ServiceUnavailableException('Không đọc được tệp trên Google Drive. Vui lòng thử lại.');
  }
}
