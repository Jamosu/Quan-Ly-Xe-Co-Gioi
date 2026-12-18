import express = require('express');
import request = require('supertest');
import { jsonCompression } from './json-compression';

const data = { items: Array.from({ length: 500 }, (_, id) => ({ id, name: 'Xe cơ giới', notes: 'Nội dung gốc', quantity: 0 })) };
function app() {
  const server = express(); server.use(jsonCompression);
  server.get('/list', (_request, response) => response.json(data));
  server.get('/small', (_request, response) => response.json({ count: 0 }));
  server.get('/events', (_request, response) => response.type('text/event-stream').end('data: {}\n\n'));
  server.get('/file', (_request, response) => response.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(Buffer.alloc(5000)));
  return server;
}
it('compresses large JSON without changing Unicode, numbers or the response envelope', async () => {
  const response = await request(app()).get('/list').set('Accept-Encoding', 'gzip').expect(200);
  expect(response.headers['content-encoding']).toBe('gzip');
  expect(response.headers.vary).toContain('Accept-Encoding');
  expect(response.body).toEqual(data);
});
it.each(['/small', '/events', '/file'])('does not compress %s', async route => {
  const response = await request(app()).get(route).set('Accept-Encoding', 'gzip').expect(200);
  expect(response.headers['content-encoding']).toBeUndefined();
});
it('supports clients requesting the original uncompressed body', async () => {
  const response = await request(app()).get('/list').set('Accept-Encoding', 'identity').expect(200);
  expect(response.headers['content-encoding']).toBeUndefined(); expect(response.body).toEqual(data);
});
