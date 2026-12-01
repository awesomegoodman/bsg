import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import {
  registrationSchema,
  campaignSchema,
  linkSchema,
  conversionSchema,
  commissionSchema,
  transitionSchema,
  type AffiliateData,
  type AffiliateEntity,
  type AffiliateOverview,
} from '@diaspora/shared';
import type { AffiliateRepository } from '../repositories/repository.js';
import { AppError } from '../../utils/errors.js';
export interface Principal {
  email: string;
  subject: string;
  admin: boolean;
}
export class AffiliateService {
  constructor(
    private repository: AffiliateRepository,
    private origins: Set<string>,
    private days: number,
    private code = () => randomBytes(9).toString('base64url'),
    private writable = true,
  ) {}
  async overview(
    user: Principal,
    query?: {
      page: number;
      limit: number;
      from?: string;
      to?: string;
      campaignId?: string;
    },
  ): Promise<AffiliateOverview> {
    const data = await this.repository.read();
    const own = data.affiliates.find((x) => x.subject === user.subject);
    if (!user.admin) {
      data.affiliates = own ? [own] : [];
      data.links = data.links.filter((x) => x.affiliateId === own?.id);
      data.clicks = data.clicks.filter((x) => x.affiliateId === own?.id);
      data.conversions = data.conversions.filter(
        (x) => x.affiliateId === own?.id,
      );
      data.commissions = data.commissions.filter(
        (x) => x.affiliateId === own?.id,
      );
      data.campaigns = data.campaigns.filter((x) => x.status === 'active');
    }
    if (query) {
      const inRange = (at: string) =>
        (!query.from || at.slice(0, 10) >= query.from) &&
        (!query.to || at.slice(0, 10) <= query.to);
      data.clicks = data.clicks.filter((c) => inRange(c.at));
      data.conversions = data.conversions.filter((c) => inRange(c.at));
      if (query.from || query.to)
        data.commissions = data.commissions.filter((c) =>
          data.conversions.some((v) => v.id === c.conversionId),
        );
    }
    if (query?.campaignId) {
      data.links = data.links.filter((l) => l.campaignId === query.campaignId);
      data.clicks = data.clicks.filter(
        (c) => c.campaignId === query.campaignId,
      );
      data.conversions = data.conversions.filter(
        (c) => c.campaignId === query.campaignId,
      );
      data.commissions = data.commissions.filter((c) =>
        data.conversions.some((v) => v.id === c.conversionId),
      );
    }
    const clicksByLink: Record<string, number> = {};
    for (const click of data.clicks)
      clicksByLink[click.linkId] = (clicksByLink[click.linkId] ?? 0) + 1;
    const commissionTotals: Record<string, number> = {};
    for (const c of data.commissions) {
      if (c.status !== 'reversed')
        commissionTotals[c.currency] =
          (commissionTotals[c.currency] ?? 0) + c.amountMinor;
    }
    const result: AffiliateOverview = {
      ...data,
      analytics: {
        clicks: data.clicks.length,
        clicksByLink,
        conversions: data.conversions.length,
        commissionTotals,
      },
    };
    if (query) {
      const counts = {} as Record<keyof AffiliateData, number>;
      for (const kind of Object.keys(data) as (keyof AffiliateData)[]) {
        counts[kind] = data[kind].length;
        (result[kind] as AffiliateEntity[]) = data[kind]
          .slice()
          .reverse()
          .slice((query.page - 1) * query.limit, query.page * query.limit);
      }
      result.pageInfo = { page: query.page, limit: query.limit, counts };
    }
    return result;
  }
  private async save(
    kind: keyof AffiliateData,
    entity: AffiliateEntity,
    user: Principal,
    action: string,
  ) {
    if (!this.writable)
      throw new AppError(
        503,
        'WRITER_REQUIRED',
        'Affiliate writes require a single writer.',
      );
    await this.repository.append({
      id: randomUUID(),
      kind,
      entity,
      actor: user.email,
      at: new Date().toISOString(),
      action,
    });
    return entity;
  }
  async mutate(
    user: Principal,
    kind: string,
    input: unknown,
    id?: string,
    key?: string,
  ) {
    return this.repository.exclusive(async () => {
      const data = await this.repository.read();
      const own = data.affiliates.find((x) => x.subject === user.subject);
      if (!user.admin && !['affiliates', 'profile', 'links'].includes(kind))
        throw new AppError(
          403,
          'ADMIN_REQUIRED',
          'Affiliate administrator access is required.',
        );
      const creationId = key
        ? createHash('sha256')
            .update(user.subject + ':' + kind + ':' + key)
            .digest('hex')
        : randomUUID();
      if (!id && key && (kind === 'links' || kind === 'campaigns')) {
        const previous = data[kind].find((x) => x.id === creationId);
        if (previous) {
          const raw = input as Record<string, unknown>;
          if (
            Object.entries(raw).some(
              ([k, v]) =>
                JSON.stringify(
                  (previous as unknown as Record<string, unknown>)[k],
                ) !== JSON.stringify(v),
            )
          )
            throw new AppError(
              409,
              'IDEMPOTENCY_CONFLICT',
              'This request key was already used with different details.',
            );
          return previous;
        }
      }
      if (kind === 'affiliates' && !id) {
        const value = registrationSchema.parse(input);
        if (own)
          throw new AppError(
            409,
            'ALREADY_REGISTERED',
            'An application already exists for this Google account.',
          );
        return this.save(
          'affiliates',
          {
            ...value,
            id: randomUUID(),
            email: user.email,
            subject: user.subject,
            status: 'pending',
          },
          user,
          'registered',
        );
      }
      if (kind === 'links' && !id) {
        const value = linkSchema.parse(input);
        const owner =
          user.admin && value.affiliateId
            ? data.affiliates.find((x) => x.id === value.affiliateId)
            : own;
        if (value.affiliateId && !user.admin && value.affiliateId !== own?.id)
          throw new AppError(
            403,
            'FORBIDDEN',
            'Cannot create a link for another affiliate.',
          );
        if (!owner || owner.status !== 'active')
          throw new AppError(
            403,
            'APPROVAL_REQUIRED',
            'An active affiliate account is required.',
          );
        const campaign = data.campaigns.find((x) => x.id === value.campaignId);
        if (!campaign || !this.active(campaign))
          throw new AppError(
            400,
            'CAMPAIGN_UNAVAILABLE',
            'Choose an active campaign.',
          );
        let code = this.code();
        for (let i = 0; data.links.some((x) => x.code === code) && i < 5; i++)
          code = this.code();
        if (data.links.some((x) => x.code === code))
          throw new AppError(
            503,
            'CODE_UNAVAILABLE',
            'Could not allocate a referral code.',
          );
        return this.save(
          'links',
          {
            ...value,
            id: creationId,
            affiliateId: owner.id,
            code,
            status: 'active',
          },
          user,
          'created',
        );
      }
      if (kind === 'links' && id) {
        const link = data.links.find((x) => x.id === id);
        if (!link) throw new AppError(404, 'NOT_FOUND', 'Link not found.');
        if (
          !user.admin &&
          (link.affiliateId !== own?.id || own.status !== 'active')
        )
          throw new AppError(
            403,
            'FORBIDDEN',
            'This link is not available to your account.',
          );
        const value = z
          .object({ status: z.enum(['active', 'paused']) })
          .strict()
          .parse(input);
        return this.save(
          'links',
          { ...link, ...value },
          user,
          'status changed',
        );
      }
      if (kind === 'profile' && own) {
        const value = registrationSchema.parse(input);
        return this.save(
          'affiliates',
          { ...own, ...value },
          user,
          'profile updated',
        );
      }
      if (!user.admin)
        throw new AppError(
          403,
          'ADMIN_REQUIRED',
          'Affiliate administrator access is required.',
        );
      if (kind === 'affiliates' && id) {
        const affiliate = data.affiliates.find((x) => x.id === id);
        if (!affiliate)
          throw new AppError(404, 'NOT_FOUND', 'Affiliate not found.');
        const value = z
          .object({ status: z.enum(['active', 'suspended', 'pending']) })
          .strict()
          .parse(input);
        return this.save(
          'affiliates',
          { ...affiliate, ...value },
          user,
          'status changed',
        );
      }
      if (kind === 'campaigns') {
        const value = campaignSchema.parse(input);
        const url = new URL(value.destination);
        if (
          url.protocol !== 'https:' &&
          !(
            url.protocol === 'http:' &&
            this.origins.has(url.origin) &&
            ['localhost', '127.0.0.1'].includes(url.hostname)
          )
        )
          throw new AppError(
            400,
            'DESTINATION',
            'Use an approved HTTPS destination.',
          );
        if (!this.origins.has(url.origin) || url.username || url.password)
          throw new AppError(
            400,
            'DESTINATION',
            'This destination origin is not approved.',
          );
        if (id && !data.campaigns.some((x) => x.id === id))
          throw new AppError(404, 'NOT_FOUND', 'Campaign not found.');
        return this.save(
          'campaigns',
          { ...value, id: id ?? creationId },
          user,
          id ? 'updated' : 'created',
        );
      }
      if (kind === 'conversions') {
        const value = conversionSchema.parse(input);
        const existing = data.conversions.find(
          (x) => x.externalId === value.externalId,
        );
        if (existing) {
          if (existing.clickId !== value.clickId)
            throw new AppError(
              409,
              'CONVERSION_CONFLICT',
              'This external reference belongs to another click.',
            );
          return existing;
        }
        const click = data.clicks.find((x) => x.id === value.clickId);
        if (!click || Date.now() - Date.parse(click.at) > this.days * 86400000)
          throw new AppError(
            400,
            'ATTRIBUTION',
            'Click is missing or outside the attribution window.',
          );
        return this.save(
          'conversions',
          {
            ...value,
            id: randomUUID(),
            affiliateId: click.affiliateId,
            campaignId: click.campaignId,
            at: new Date().toISOString(),
            source: 'manual',
          },
          user,
          'manually confirmed',
        );
      }
      if (kind === 'commissions' && !id) {
        const value = commissionSchema.parse(input);
        const conversion = data.conversions.find(
          (x) => x.id === value.conversionId,
        );
        if (!conversion)
          throw new AppError(
            400,
            'CONVERSION',
            'Choose a confirmed conversion.',
          );
        if (data.commissions.some((x) => x.conversionId === conversion.id))
          throw new AppError(
            409,
            'COMMISSION_EXISTS',
            'This conversion already has a commission entry.',
          );
        return this.save(
          'commissions',
          {
            ...value,
            id: randomUUID(),
            affiliateId: conversion.affiliateId,
            status: 'pending',
          },
          user,
          'amount explicitly recorded',
        );
      }
      if (kind === 'commissions' && id) {
        const value = transitionSchema.parse(input);
        const entry = data.commissions.find((x) => x.id === id);
        if (!entry)
          throw new AppError(404, 'NOT_FOUND', 'Commission not found.');
        const allowed: Record<string, string[]> = {
          pending: ['approved', 'reversed'],
          approved: ['paid', 'reversed'],
          paid: ['reversed'],
          reversed: [],
        };
        if (!allowed[entry.status]?.includes(value.status))
          throw new AppError(
            409,
            'TRANSITION',
            'This commission transition is not permitted.',
          );
        return this.save(
          'commissions',
          { ...entry, ...value },
          user,
          'commission ' + value.status,
        );
      }
      throw new AppError(404, 'NOT_FOUND', 'Unknown affiliate operation.');
    });
  }
  private active(c: { status: string; startsAt?: string; endsAt?: string }) {
    const now = new Date().toISOString();
    return (
      c.status === 'active' &&
      (!c.startsAt || c.startsAt <= now) &&
      (!c.endsAt || c.endsAt > now)
    );
  }
  async redirect(code: string) {
    return this.repository.exclusive(async () => {
      const data = await this.repository.read();
      const link = data.links.find((x) => x.code === code);
      const campaign = data.campaigns.find((x) => x.id === link?.campaignId);
      const affiliate = data.affiliates.find((x) => x.id === link?.affiliateId);
      if (
        !link ||
        link.status !== 'active' ||
        !campaign ||
        !this.active(campaign) ||
        affiliate?.status !== 'active'
      )
        throw new AppError(
          404,
          'LINK_UNAVAILABLE',
          'This referral link is unavailable.',
        );
      const destination = new URL(campaign.destination);
      if (!this.origins.has(destination.origin))
        throw new AppError(
          403,
          'DESTINATION',
          'This destination is no longer approved.',
        );
      const click = {
        id: randomUUID(),
        linkId: link.id,
        affiliateId: link.affiliateId,
        campaignId: campaign.id,
        at: new Date().toISOString(),
      };
      destination.searchParams.set('utm_source', link.utmSource);
      destination.searchParams.set('utm_medium', link.utmMedium);
      destination.searchParams.set('utm_campaign', campaign.id);
      destination.searchParams.set('utm_content', link.id);
      let tracked = true;
      try {
        await this.save(
          'clicks',
          click,
          { email: 'public redirect', subject: '', admin: false },
          'clicked',
        );
      } catch {
        tracked = false;
        console.warn('Affiliate click could not be confirmed');
      }
      if (tracked) destination.searchParams.set('di_click', click.id);
      return {
        url: destination.toString(),
        clickId: tracked ? click.id : undefined,
      };
    });
  }
}
