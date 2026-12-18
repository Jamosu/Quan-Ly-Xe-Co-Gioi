import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { json, urlencoded, type RequestHandler } from 'express';

// Multipart files use the per-endpoint Multer limits instead.
const authJson = json({ limit: '64kb' });
const standardJson = json({ limit: '16mb' });
const catalogJson = json({ limit: '64mb' });
const form = urlencoded({ extended: false, limit: '64kb', parameterLimit: 500 });

export const parseRequestBody: RequestHandler = (req, res, next) => {
  const parser = req.is('application/x-www-form-urlencoded') ? form
    : /^\/api\/auth(?:\/|$)/i.test(req.path) ? authJson
    : /^\/api\/catalogs(?:\/|$)/i.test(req.path) ? catalogJson : standardJson;
  parser(req, res, error => {
    if (error?.status === 413) return next(new PayloadTooLargeException('Dữ liệu gửi lên quá lớn. Hãy giảm dung lượng hoặc chia nhỏ dữ liệu rồi thử lại.'));
    if (error?.status >= 400 && error.status < 500) return next(new BadRequestException('Nội dung yêu cầu không hợp lệ.'));
    next(error);
  });
};

export function browserPolicy(origins: string[]): RequestHandler {
  const allowed = new Set(origins);
  return (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const origin = req.headers.origin;
    // CORS alone does not prevent a browser from submitting a cross-site form.
    if (origin && !allowed.has(origin) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
        && (req.headers.cookie || /^\/api\/auth\/(?:login|sso)\/?$/i.test(req.path))) {
      res.status(403).json({ success: false, statusCode: 403, message: 'Nguồn gửi yêu cầu không được phép.' });
      return;
    }
    next();
  };
}
