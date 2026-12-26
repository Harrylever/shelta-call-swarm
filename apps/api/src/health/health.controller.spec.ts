import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController } from './health.controller';

const start = async ($queryRaw: () => Promise<unknown>) => {
  const module = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: PrismaService, useValue: { $queryRaw } }],
  }).compile();
  const app: INestApplication<App> = module.createNestApplication();
  await app.init();
  return app;
};

describe('GET /health', () => {
  it('answers ok when the database does', async () => {
    const app = await start(() => Promise.resolve([1]));
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' });
    await app.close();
  });

  it('answers 503 when the database does not', async () => {
    const app = await start(() => Promise.reject(new Error('down')));
    await request(app.getHttpServer()).get('/health').expect(503);
    await app.close();
  });
});
