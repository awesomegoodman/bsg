import { z } from 'zod';
const text = z.string().trim().min(1).max(120);
export const registrationSchema = z
  .object({ name: text, profile: z.string().trim().max(1000).default('') })
  .strict();
export const campaignSchema = z
  .object({
    name: text,
    destination: z.url().max(2000),
    status: z.enum(['active', 'paused', 'archived']),
    startsAt: z.iso.datetime().optional(),
    endsAt: z.iso.datetime().optional(),
  })
  .strict()
  .refine(
    (v) => !v.startsAt || !v.endsAt || v.startsAt < v.endsAt,
    'End date must follow start date.',
  );
export const linkSchema = z
  .object({
    campaignId: text,
    affiliateId: text.optional(),
    label: text,
    utmSource: text.default('affiliate'),
    utmMedium: text.default('referral'),
  })
  .strict();
export const conversionSchema = z
  .object({ externalId: text, clickId: text })
  .strict();
export const commissionSchema = z
  .object({
    conversionId: text,
    amountMinor: z.number().int().positive().max(1e12),
    currency: z.string().regex(/^[A-Z]{3}$/),
    note: text,
  })
  .strict();
export const transitionSchema = z
  .object({ status: z.enum(['approved', 'reversed', 'paid']), note: text })
  .strict();
export interface Affiliate {
  id: string;
  subject: string;
  email: string;
  name: string;
  profile: string;
  status: 'pending' | 'active' | 'suspended';
}
export type Campaign = z.infer<typeof campaignSchema> & { id: string };
export type ReferralLink = z.infer<typeof linkSchema> & {
  id: string;
  affiliateId: string;
  code: string;
  status: 'active' | 'paused';
};
export interface Click {
  id: string;
  linkId: string;
  affiliateId: string;
  campaignId: string;
  at: string;
}
export interface Conversion {
  id: string;
  externalId: string;
  clickId: string;
  affiliateId: string;
  campaignId: string;
  at: string;
  source: 'manual';
}
export interface Commission {
  id: string;
  conversionId: string;
  affiliateId: string;
  amountMinor: number;
  currency: string;
  note: string;
  status: 'pending' | 'approved' | 'reversed' | 'paid';
}
export interface AffiliateData {
  affiliates: Affiliate[];
  campaigns: Campaign[];
  links: ReferralLink[];
  clicks: Click[];
  conversions: Conversion[];
  commissions: Commission[];
}
export interface AffiliateSession {
  email: string;
  csrfToken: string;
  admin: boolean;
  affiliate?: Affiliate;
}
export interface AffiliateOverview extends AffiliateData {
  pageInfo?: {
    page: number;
    limit: number;
    counts: Record<keyof AffiliateData, number>;
  };
  analytics: {
    clicks: number;
    clicksByLink: Record<string, number>;
    conversions: number;
    commissionTotals: Record<string, number>;
  };
}
export type AffiliateEntity =
  Affiliate | Campaign | ReferralLink | Click | Conversion | Commission;
export interface AffiliateEvent {
  id: string;
  kind: keyof AffiliateData;
  entity: AffiliateEntity;
  actor: string;
  at: string;
  action: string;
}
