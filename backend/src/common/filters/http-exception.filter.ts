import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { LoggingInterceptor } from '../interceptors/logging.interceptor';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly audit?: LoggingInterceptor) {}

  async catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | object = 'Lỗi hệ thống máy chủ nội bộ';
    let errorDetail: any = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'object' && res !== null) {
        message = (res as any).message || exception.message;
        errorDetail = res;
      } else {
        message = res;
      }
    } else if (exception instanceof Error) {
      this.logger.error('Unhandled exception', exception.stack);
    }

    await this.audit?.record(request, status);
    response.status(status).json({
      success: false,
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url.split('?')[0],
      method: request.method,
      message: Array.isArray(message) ? message.join(', ') : message,
      error: errorDetail,
    });
  }
}
