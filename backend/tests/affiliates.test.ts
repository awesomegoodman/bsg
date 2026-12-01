import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { AffiliateService } from '../src/affiliates/services/affiliate-service.js';
import { SheetsAffiliateRepository } from '../src/affiliates/repositories/sheets-repository.js';
import type { SheetsClient } from '../src/integrations/sheets-client.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/configs/env.js';
class Transport implements SheetsClient {
  rows: string[][] = [];
  ambiguous = false;
  async read() {
    return structuredClone(this.rows);
  }
  async update(_range: string, values: string[][]) {
    this.rows = structuredClone(values);
  }
  async append(_range: string, values: string[][]) {
    this.rows.push(...structuredClone(values));
    if (this.ambiguous) throw new Error('Response lost');
  }
}
const admin = { subject: 'admin', email: 'admin@example.com', admin: true };
const user = {
  subject: 'influencer',
  email: 'person@example.com',
  admin: false,
};
async function fixture() {
  const transport = new Transport();
  const repo = new SheetsAffiliateRepository(transport);
  const service = new AffiliateService(
    repo,
    new Set(['https://example.com']),
    30,
  );
  const a = await service.mutate(user, 'affiliates', {
    name: 'Synthetic affiliate',
    profile: '',
  });
  await service.mutate(admin, 'affiliates', { status: 'active' }, a.id);
  const c = await service.mutate(admin, 'campaigns', {
    name: 'Campaign',
    destination: 'https://example.com/cover?existing=1',
    status: 'active',
  });
  return { transport, repo, service, a, c };
}
describe('affiliate domain and Sheets persistence', () => {
  it('registers, approves and tracks multiple links without inventing commission rates', async () => {
    const { service, c } = await fixture();
    const l = await service.mutate(user, 'links', {
      campaignId: c.id,
      label: 'Instagram',
    });
    await service.mutate(user, 'links', { campaignId: c.id, label: 'Video' });
    const overview = await service.overview(user);
    expect(overview.links).toHaveLength(2);
    expect(overview.commissions).toHaveLength(0);
    const result = await service.redirect('code' in l ? l.code : '');
    const url = new URL(result.url);
    expect(url.searchParams.get('existing')).toBe('1');
    expect(url.searchParams.get('utm_medium')).toBe('referral');
    expect(url.searchParams.get('di_click')).toBeTruthy();
  });
  it('deduplicates concurrent conversion records and enforces commission transitions', async () => {
    const { service, c } = await fixture();
    const l = await service.mutate(user, 'links', {
      campaignId: c.id,
      label: 'Post',
    });
    const click = await service.redirect('code' in l ? l.code : '');
    const conversions = await Promise.all(
      [1, 2].map(() =>
        service.mutate(admin, 'conversions', {
          clickId: click.clickId,
          externalId: 'ORDER-SYNTHETIC',
        }),
      ),
    );
    expect(conversions[0]?.id).toBe(conversions[1]?.id);
    const commission = await service.mutate(admin, 'commissions', {
      conversionId: conversions[0]!.id,
      amountMinor: 250,
      currency: 'GBP',
      note: 'Explicit test agreement',
    });
    await expect(
      service.mutate(
        admin,
        'commissions',
        { status: 'paid', note: 'test' },
        commission.id,
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION' });
    await service.mutate(
      admin,
      'commissions',
      { status: 'approved', note: 'Reviewed' },
      commission.id,
    );
    await service.mutate(
      admin,
      'commissions',
      { status: 'paid', note: 'External payment reference' },
      commission.id,
    );
    expect((await service.overview(user)).commissions[0]?.status).toBe('paid');
  });
  it('keeps complete per-link analytics when click records are paginated', async () => {
    const { service, c } = await fixture();
    const link = await service.mutate(user, 'links', {
      campaignId: c.id,
      label: 'Analytics',
    });
    const code = 'code' in link ? link.code : '';
    await service.redirect(code);
    await service.redirect(code);
    const result = await service.overview(user, {
      page: 1,
      limit: 1,
      campaignId: c.id,
    });
    expect(result.clicks).toHaveLength(1);
    expect(result.analytics.clicks).toBe(2);
    expect(result.analytics.clicksByLink[link.id]).toBe(2);
  });
  it('denies ownership escalation and filters private data', async () => {
    const { service, c } = await fixture();
    await expect(
      service.mutate(user, 'campaigns', {
        name: 'Bad',
        destination: 'https://evil.test',
        status: 'active',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.mutate(user, 'links', {
        campaignId: c.id,
        label: 'Bad',
        affiliateId: 'someone-else',
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (await service.overview({ ...user, subject: 'other' })).affiliates,
    ).toHaveLength(0);
    await expect(
      service.mutate(admin, 'campaigns', {
        name: 'Bad',
        destination: 'https://evil.test',
        status: 'active',
      }),
    ).rejects.toMatchObject({ code: 'DESTINATION' });
  });
  it('reconciles ambiguous appends and replays link creation idempotently', async () => {
    const { service, c, transport } = await fixture();
    transport.ambiguous = true;
    const body = { campaignId: c.id, label: 'Retry' };
    const first = await service.mutate(
      user,
      'links',
      body,
      undefined,
      'same-key',
    );
    const again = await service.mutate(
      user,
      'links',
      body,
      undefined,
      'same-key',
    );
    expect(first.id).toBe(again.id);
    expect((await service.overview(user)).links).toHaveLength(1);
  });
  it('prevents redirects after suspension and rejects malformed headers', async () => {
    const { service, c, a, transport, repo } = await fixture();
    const link = await service.mutate(user, 'links', {
      campaignId: c.id,
      label: 'Test',
    });
    await service.mutate(admin, 'affiliates', { status: 'suspended' }, a.id);
    await expect(
      service.redirect('code' in link ? link.code : ''),
    ).rejects.toMatchObject({ status: 404 });
    transport.rows[0] = ['Wrong'];
    await expect(repo.exclusive(() => repo.read())).rejects.toMatchObject({
      code: 'AFFILIATE_LAYOUT',
    });
  });
});
describe('independent affiliate API access', () => {
  it('validates OAuth state, enforces CSRF, and does not grant reception access', async () => {
    const transport = new Transport();
    let state = '';
    const identity = {
      authorisationUrl(s: string) {
        state = s;
        return 'https://accounts.google.com/?state=' + s;
      },
      async verifyIdentity() {
        return { subject: 'test-subject', email: 'admin@example.com' };
      },
    };
    const app = createApp(
      loadConfig({
        NODE_ENV: 'test',
        AFFILIATES_ADMIN_EMAILS: 'admin@example.com',
      }),
      {
        affiliateRepository: new SheetsAffiliateRepository(transport),
        affiliateIdentity: identity,
      },
    );
    const agent = request.agent(app);
    await agent.get('/api/affiliates/session').expect(401);
    await agent.get('/auth/affiliates/google').expect(302);
    await agent
      .get('/auth/affiliates/google/callback?code=test&state=' + state)
      .expect(302)
      .expect('Location', '/affiliates');
    const session = await agent.get('/api/affiliates/session').expect(200);
    expect(session.body.admin).toBe(true);
    await agent.get('/api/staff/session').expect(401);
    await agent.post('/api/affiliates/campaigns').send({}).expect(403);
    await agent
      .post('/api/affiliates/campaigns')
      .set('X-CSRF-Token', session.body.csrfToken)
      .send({
        name: 'Test',
        destination: 'http://localhost:3000/check-in',
        status: 'active',
      })
      .expect(201);
    await agent
      .post('/api/affiliates/logout')
      .set('X-CSRF-Token', session.body.csrfToken)
      .send({})
      .expect(204);
    await agent.get('/api/affiliates/session').expect(401);
  });
});
