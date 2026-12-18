import { CallHandler, ExecutionContext, mixin, PayloadTooLargeException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

export const excelMaxBytes = 10 * 1024 * 1024;
export const excelSizeMessage = 'Tệp Excel vượt giới hạn dung lượng. Mỗi tệp tối đa 10 MB. Hãy giảm dung lượng hoặc chia nhỏ dữ liệu rồi thử lại.';

export function checkExcelSize(bytes: number) {
  if (bytes > excelMaxBytes) throw new PayloadTooLargeException(excelSizeMessage);
}

export function ExcelImportInterceptor(fields?: number) {
  // Busboy emits "limit" as soon as it reaches fileSize. Accept exactly 10 MiB.
  class ExcelUpload extends FileInterceptor('file', { limits: { fileSize: excelMaxBytes + 1, files: 1, fields } }) {
    async intercept(context: ExecutionContext, next: CallHandler) {
      try {
        return await super.intercept(context, next);
      } catch (error) {
        if (error instanceof PayloadTooLargeException) throw new PayloadTooLargeException(excelSizeMessage);
        throw error;
      }
    }
  }
  return mixin(ExcelUpload);
}
