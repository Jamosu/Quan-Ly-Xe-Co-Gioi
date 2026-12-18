import express = require('express');
import request = require('supertest');
import { HttpException, Logger, type ArgumentsHost } from '@nestjs/common';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { browserPolicy, parseRequestBody } from './http-policy';

function server() {
  const app = express();
  app.use(browserPolicy(['https://fleet.test']));
  app.use(parseRequestBody);
  app.post('*', (req, res) => res.json({ parsed: !!req.body?.value }));
  app.use(((error, _req, res, _next) => res.status(error instanceof HttpException ? error.getStatus() : 500).json({ message: error.message })) as express.ErrorRequestHandler);
  return app;
}

it('allows the configured frontend and native clients but denies writes from a different browser origin with cookies', async () => {
  const app = server();
  const post = () => request(app).post('/api/vehicles').set('Cookie', 'access_token=test');
  const response = await post().set('Origin', 'https://fleet.test').send({ value: 1 }).expect(200);
  expect(response.body.parsed).toBe(true);
  expect(response.headers['cache-control']).toContain('no-store');
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  await post().set('Origin', 'https://other.test').expect(403);
  await post().set('Origin', 'null').expect(403);
  await request(app).post('/api/auth/login').set('Origin', 'https://other.test').expect(403);
  await request(app).post('/api/auth/mobile-login').send({ value: 1 }).expect(200);
});
it('bounds authentication payloads without applying that limit to normal JSON or multipart Excel', async () => {
  const app = server();
  const data = { value: 'x'.repeat(65536) };
  await request(app).post('/api/auth/login').send(data).expect(413);
  await request(app).post('/api/auth/login').type('form').send(data).expect(413);
  await request(app).post('/api/vehicles').send(data).expect(200);
  await request(app).post('/api/fleet-work-plans').attach('file', Buffer.alloc(70000), 'test.xlsx').expect(200);
  const invalid = await request(app).post('/api/auth/login').type('json').send('{"password":secret}').expect(400);
  expect(invalid.text).not.toContain('secret');
});
it('does not expose internal exceptions or query strings to the caller', async () => {
  const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  try {
    const json = jest.fn();
    const host = { switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', url: '/api/vehicles?value=secret' }),
      getResponse: () => ({ status: () => ({ json }) }),
    }) } as ArgumentsHost;
    await new HttpExceptionFilter().catch(new Error('private database error'), host);
    expect(json.mock.calls[0][0]).toMatchObject({ statusCode: 500, path: '/api/vehicles', error: null });
    expect(JSON.stringify(json.mock.calls)).not.toMatch(/private|secret/);
  } finally { log.mockRestore(); }
});
