import { BadRequestException } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsOptional, IsUrl, MaxLength } from 'class-validator';

export class FleetDocumentLinksDto {
  @IsOptional() @IsArray() @ArrayMaxSize(5) @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { each: true }) documentUrls?: string[];
}
// Stored links open in the user's browser. Server-side downloads have a separate host allowlist.
export function httpsDocumentUrl(value: unknown): string {
  const url = new URL(documentUrl(value));
  if (!/^https:\/\/[^/?#\\]/i.test(String(value).trim()) || url.protocol !== 'https:' ||
      /^(?:drive|docs)\.google\.com\./i.test(url.hostname)) {
    throw new BadRequestException('Nhập liên kết HTTPS hợp lệ của tài liệu.');
  }
  return url.href;
}

export function driveDocumentUrl(value: unknown): string {
  const url = new URL(documentUrl(value));
  if (url.protocol !== 'https:' || !['drive.google.com', 'docs.google.com'].includes(url.host) || url.pathname === '/') {
    throw new BadRequestException('Nhập liên kết HTTPS của tài liệu trên Google Drive.');
  }
  return url.href;
}

export function documentUrl(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length > 2048 || /[\u0000-\u0020\u007f]/.test(value.trim())) throw new BadRequestException('Đường dẫn tài liệu không hợp lệ (tối đa 2048 ký tự).');
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error();
    return url.href;
  } catch { throw new BadRequestException('Nhập đường dẫn tài liệu bắt đầu bằng https:// hoặc http://, không chứa tài khoản/mật khẩu.'); }
}
