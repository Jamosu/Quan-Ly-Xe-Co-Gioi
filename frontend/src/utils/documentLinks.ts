export const splitDocumentLinks = (text: string) => text.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
export function httpsLinkError(value: string) {
  const invalid = documentLinkError(value.trim());
  if (invalid) return invalid;
  const url = new URL(value.trim());
  return /^https:\/\/[^/?#\\]/i.test(value.trim()) && url.protocol === 'https:' &&
    !/^(?:drive|docs)\.google\.com\./i.test(url.hostname)
    ? '' : 'Nhập liên kết HTTPS hợp lệ của tài liệu.';
}

export function driveLinkError(value: string) {
  const invalid = documentLinkError(value.trim());
  if (invalid) return invalid;
  const url = new URL(value.trim());
  return url.protocol === 'https:' && ['drive.google.com', 'docs.google.com'].includes(url.host) && url.pathname !== '/'
    ? '' : 'Nhập liên kết HTTPS của tài liệu trên Google Drive.';
}

export function documentLinkError(value: string) {
  if (value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return 'Đường dẫn tài liệu không hợp lệ (tối đa 2048 ký tự).';
  try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error(); return ''; }
  catch { return 'Nhập đường dẫn tài liệu bắt đầu bằng https:// hoặc http://, không chứa tài khoản/mật khẩu.'; }
}
