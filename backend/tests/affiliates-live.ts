/** Explicit opt-in integration check. Uses real Sheets and an injected test identity, never a production auth bypass. */
import { strict as assert } from 'node:assert';
import request from 'supertest';
import { JWT } from 'google-auth-library';
import { loadConfig } from '../src/configs/env.js';
import { createApp } from '../src/app.js';
import { GoogleSheetsClient } from '../src/integrations/sheets-client.js';
const config = loadConfig();
if (!config.AFFILIATES_GOOGLE_SHEET_ID)
  throw new Error('Configure the separate affiliate spreadsheet first.');
const client = new GoogleSheetsClient({
  ...config,
  GOOGLE_SHEET_ID: config.AFFILIATES_GOOGLE_SHEET_ID,
  sheetsConfigured: true,
});
const before = await client.read("'Events'!A1:F30002");
const email = 'synthetic-affiliate-e2e@example.invalid';
let state = '';
const app = createApp(
  { ...config, NODE_ENV: 'test', AFFILIATES_ADMIN_EMAILS: email },
  {
    affiliateIdentity: {
      authorisationUrl(s) {
        state = s;
        return 'https://accounts.google.com/?state=' + s;
      },
      async verifyIdentity() {
        return { subject: 'synthetic-' + Date.now(), email };
      },
    },
  },
);
const agent = request.agent(app);
const prefix = 'SYNTHETIC-AFFILIATE-' + Date.now();
try {
  await agent.get('/auth/affiliates/google').expect(302);
  await agent
    .get('/auth/affiliates/google/callback?code=test&state=' + state)
    .expect(302);
  const session = await agent.get('/api/affiliates/session').expect(200);
  const token = session.body.csrfToken;
  const post = (kind: string, body: object) =>
    agent
      .post('/api/affiliates/' + kind)
      .set('X-CSRF-Token', token)
      .send(body);
  const a = await post('affiliates', {
    name: prefix,
    profile: 'Synthetic integration verification',
  }).expect(201);
  await agent
    .patch('/api/affiliates/affiliates/' + a.body.id)
    .set('X-CSRF-Token', token)
    .send({ status: 'active' })
    .expect(200);
  const campaign = await post('campaigns', {
    name: prefix,
    destination: config.origin + '/check-in',
    status: 'active',
  }).expect(201);
  const link = await post('links', {
    campaignId: campaign.body.id,
    label: prefix,
  }).expect(201);
  const redirect = await agent.get('/r/' + link.body.code).expect(302);
  const url = new URL(redirect.headers.location!);
  assert.equal(url.searchParams.get('utm_medium'), 'referral');
  const clickId = url.searchParams.get('di_click');
  assert.ok(clickId);
  const conversion = await post('conversions', {
    externalId: prefix,
    clickId,
  }).expect(201);
  const duplicate = await post('conversions', {
    externalId: prefix,
    clickId,
  }).expect(201);
  assert.equal(conversion.body.id, duplicate.body.id);
  const commission = await post('commissions', {
    conversionId: conversion.body.id,
    amountMinor: 123,
    currency: 'GBP',
    note: prefix,
  }).expect(201);
  for (const status of ['approved', 'paid', 'reversed'])
    await agent
      .patch('/api/affiliates/commissions/' + commission.body.id)
      .set('X-CSRF-Token', token)
      .send({ status, note: prefix + ' ' + status })
      .expect(200);
  const overview = await agent.get('/api/affiliates/overview').expect(200);
  assert.ok(
    overview.body.commissions.some(
      (c: { id: string; status: string }) =>
        c.id === commission.body.id && c.status === 'reversed',
    ),
  );
  await agent.post('/api/affiliates/campaigns').send({}).expect(403);
  const after = await client.read("'Events'!A1:F30002");
  assert.ok(after.length > before.length);
  console.log(
    'PASS: real Sheets registration, approval, campaign, link, redirect, UTM, click, conversion deduplication, commission transitions, readback and CSRF. Google identity was injected.',
  );
} finally {
  const after = await client.read("'Events'!A1:F30002");
  const start = Math.max(before.length, 1);
  assert.deepEqual(
    after.slice(0, before.length),
    before,
    'Existing records changed; cleanup stopped.',
  );
  if (
    after.slice(start).some((r) => r[3] !== email && r[3] !== 'public redirect')
  )
    throw new Error('Unexpected concurrent records; cleanup stopped.');
  if (after.length > start) {
    const auth = new JWT({
      email: config.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: config.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    await auth.request({
      url: `https://sheets.googleapis.com/v4/spreadsheets/${config.AFFILIATES_GOOGLE_SHEET_ID}/values/${encodeURIComponent(`'Events'!A${start + 1}:F${after.length}`)}:clear`,
      method: 'POST',
      data: {},
      retry: false,
    });
  }
  console.log(
    'Synthetic records cleaned; existing rows and Events headers preserved.',
  );
}
