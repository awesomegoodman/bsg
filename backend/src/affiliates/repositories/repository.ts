import type { AffiliateData, AffiliateEvent } from '@diaspora/shared';
export interface AffiliateRepository {
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  read(): Promise<AffiliateData>;
  append(event: AffiliateEvent): Promise<void>;
}
export const emptyData = (): AffiliateData => ({
  affiliates: [],
  campaigns: [],
  links: [],
  clicks: [],
  conversions: [],
  commissions: [],
});
