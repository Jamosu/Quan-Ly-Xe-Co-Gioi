import { Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { ExcelImportInterceptor, excelMaxBytes } from './excel-import';

@Controller()
class UploadController {
  @Post()
  @UseInterceptors(ExcelImportInterceptor())
  read(@UploadedFile() file: Express.Multer.File) {
    return { bytes: file.buffer.length, path: file.path };
  }
}

it('reads exactly 10 MB in memory and rejects the first extra byte before the handler', async () => {
  const module = await Test.createTestingModule({ controllers: [UploadController] }).compile();
  const app = module.createNestApplication();
  await app.init();
  try {
    const upload = (size: number) => request(app.getHttpServer()).post('/').attach('file', Buffer.alloc(size), 'plan.xlsx');
    await upload(excelMaxBytes).expect(201, { bytes: excelMaxBytes });
    const response = await upload(excelMaxBytes + 1).expect(413);
    expect(response.body.message).toContain('tối đa 10 MB');
  } finally {
    await app.close();
  }
});
