import { it, expect } from 'vitest';
import request from 'supertest';
import QRCode from 'qrcode';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/configs/env.js';
import { checkInSchema } from '@diaspora/shared';
it('accepts form details and rejects a supplied empty detail', () => {
  const value = {
    firstName: 'Synthetic',
    lastName: 'Visitor',
    phone: '+447700900987',
    email: 'test@example.invalid',
    purpose: 'Meeting',
    purposeDetails: 'Synthetic meeting',
    contactConsent: true,
  };
  expect(checkInSchema.safeParse(value).success).toBe(true);
  expect(
    checkInSchema.safeParse({ ...value, purposeDetails: '' }).success,
  ).toBe(false);
});
it('returns deterministic public print QR images and preserves the existing endpoint', async () => {
  const url = 'https://diaspora-insurance.vercel.app/check-in?source=qr';
  const app = createApp(
    loadConfig({ NODE_ENV: 'test', VISITOR_CHECK_IN_URL: url }),
  );
  const first = await request(app)
    .get('/api/qr/visitor-check-in')
    .expect(200)
    .expect('Content-Type', /svg/);
  const again = await request(app).get('/api/qr/visitor-check-in').expect(200);
  expect(first.body.toString()).toBe(again.body.toString());
  expect(first.body.toString()).toBe(
    await QRCode.toString(url, {
      margin: 4,
      errorCorrectionLevel: 'M',
      maskPattern: 0,
      width: 2400,
      color: { dark: '#000000', light: '#ffffff' },
      type: 'svg',
    }),
  );
  const png = await request(app)
    .get('/api/qr/visitor-check-in?format=png')
    .expect(200)
    .expect('Content-Type', /png/);
  expect(png.body.readUInt32BE(16)).toBe(2400);
  expect(png.body.readUInt32BE(20)).toBe(2400);
  const other = await request(app)
    .get('/api/qr/visitor-check-in?format=png')
    .expect(200);
  expect(png.body.equals(other.body)).toBe(true);
  await request(app).get('/api/qr').expect(200);
  await request(app).get('/api/qr/visitor-check-in?format=pdf').expect(400);
  await request(createApp(loadConfig({ NODE_ENV: 'test' })))
    .get('/api/qr/visitor-check-in')
    .expect(503);
});
