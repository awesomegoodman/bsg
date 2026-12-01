import { Router } from 'express';
import { z } from 'zod';
import cookieSession from 'cookie-session';
import { randomBytes, createHash } from 'node:crypto';
import type { Config } from '../../configs/env.js';
import { GoogleIdentity } from '../../integrations/google-identity.js';
import { GoogleSheetsClient } from '../../integrations/sheets-client.js';
import {
  originProtection,
  csrfProtection,
} from '../../middlewares/security.js';
import { AppError } from '../../utils/errors.js';
import { SheetsAffiliateRepository } from '../repositories/sheets-repository.js';
import type { AffiliateRepository } from '../repositories/repository.js';
import {
  AffiliateService,
  type Principal,
} from '../services/affiliate-service.js';
export function affiliateRouter(
  config: Config,
  repository?: AffiliateRepository,
  identityOverride?: Pick<
    GoogleIdentity,
    'authorisationUrl' | 'verifyIdentity'
  >,
) {
  const router = Router();
  const admins = new Set(
    config.AFFILIATES_ADMIN_EMAILS.split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  const service = new AffiliateService(
    repository ??
      new SheetsAffiliateRepository(
        new GoogleSheetsClient({
          ...config,
          GOOGLE_SHEET_ID: config.AFFILIATES_GOOGLE_SHEET_ID,
          sheetsConfigured: Boolean(
            config.AFFILIATES_GOOGLE_SHEET_ID &&
            config.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
            config.GOOGLE_PRIVATE_KEY,
          ),
        }),
      ),
    new Set([
      config.origin,
      ...config.AFFILIATES_DESTINATION_ORIGINS.split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ]),
    config.AFFILIATES_ATTRIBUTION_DAYS,
    undefined,
    config.NODE_ENV !== 'production' ||
      config.AFFILIATES_SINGLE_WRITER === 'true',
  );
  const identity =
    identityOverride ??
    new GoogleIdentity({
      ...config,
      GOOGLE_OAUTH_CALLBACK_URL:
        config.origin + '/auth/affiliates/google/callback',
    });
  router.use(
    cookieSession({
      name: 'diaspora_affiliates',
      keys: config.sessionKeys,
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      maxAge: 8 * 3600000,
      path: '/',
    }),
  );
  router.use(originProtection(config));
  router.get('/auth/affiliates/google', (req, res) => {
    const state = randomBytes(24).toString('hex'),
      nonce = randomBytes(24).toString('hex'),
      verifier = randomBytes(48).toString('base64url');
    req.session = { state, nonce, verifier, started: Date.now() };
    res.redirect(
      identity.authorisationUrl(
        state,
        nonce,
        createHash('sha256').update(verifier).digest('base64url'),
      ),
    );
  });
  router.get('/auth/affiliates/google/callback', async (req, res) => {
    const s = req.session;
    req.session = null;
    if (
      !s ||
      typeof req.query.code !== 'string' ||
      typeof req.query.state !== 'string' ||
      typeof s.state !== 'string' ||
      typeof s.nonce !== 'string' ||
      typeof s.verifier !== 'string' ||
      typeof s.started !== 'number' ||
      s.started > Date.now() ||
      req.query.state !== s.state ||
      Date.now() - Number(s.started) > 600000
    ) {
      res.redirect('/affiliates?authError=invalid');
      return;
    }
    try {
      const user = await identity.verifyIdentity(
        req.query.code,
        String(s.verifier),
        String(s.nonce),
      );
      req.session = {
        ...user,
        csrfToken: randomBytes(24).toString('hex'),
        expiresAt: Date.now() + 8 * 3600000,
      };
      res.redirect('/affiliates');
    } catch {
      res.redirect('/affiliates?authError=denied');
    }
  });
  router.get('/r/:code', async (req, res) => {
    const result = await service.redirect(String(req.params.code));
    res.redirect(302, result.url);
  });
  router.use('/api/affiliates', (req, res, next) => {
    const s = req.session;
    if (
      !s ||
      typeof s.subject !== 'string' ||
      typeof s.email !== 'string' ||
      typeof s.expiresAt !== 'number' ||
      s.expiresAt < Date.now()
    )
      throw new AppError(401, 'AFFILIATE_AUTH', 'Sign in to affiliate access.');
    res.locals.principal = {
      subject: s.subject,
      email: s.email,
      admin: admins.has(s.email),
    } satisfies Principal;
    next();
  });
  router.get('/api/affiliates/session', async (req, res) => {
    const user = res.locals.principal as Principal;
    const data = await service.overview(user);
    res.json({
      email: user.email,
      admin: user.admin,
      csrfToken: req.session!.csrfToken,
      affiliate: data.affiliates.find((x) => x.subject === user.subject),
    });
  });
  router.get('/api/affiliates/overview', async (_req, res) =>
    res.json(
      await service.overview(
        res.locals.principal as Principal,
        z
          .object({
            page: z.coerce.number().int().min(1).max(300).default(1),
            limit: z.coerce.number().int().min(1).max(500).default(100),
            campaignId: z.string().max(120).optional(),
            from: z.iso.date().optional(),
            to: z.iso.date().optional(),
          })
          .strict()
          .parse(_req.query),
      ),
    ),
  );
  router.post('/api/affiliates/logout', csrfProtection, (req, res) => {
    req.session = null;
    res.status(204).end();
  });
  router.post('/api/affiliates/:kind', csrfProtection, async (req, res) => {
    if (
      config.NODE_ENV === 'production' &&
      config.AFFILIATES_SINGLE_WRITER !== 'true'
    )
      throw new AppError(
        503,
        'WRITER_REQUIRED',
        'Affiliate writes require a configured single writer.',
      );
    res
      .status(201)
      .json(
        await service.mutate(
          res.locals.principal as Principal,
          String(req.params.kind),
          req.body,
          undefined,
          typeof req.get('Idempotency-Key') === 'string'
            ? req.get('Idempotency-Key')
            : undefined,
        ),
      );
  });
  router.patch(
    '/api/affiliates/:kind/:id',
    csrfProtection,
    async (req, res) => {
      if (
        config.NODE_ENV === 'production' &&
        config.AFFILIATES_SINGLE_WRITER !== 'true'
      )
        throw new AppError(
          503,
          'WRITER_REQUIRED',
          'Affiliate writes require a configured single writer.',
        );
      res.json(
        await service.mutate(
          res.locals.principal as Principal,
          String(req.params.kind),
          req.body,
          String(req.params.id),
        ),
      );
    },
  );
  return router;
}
