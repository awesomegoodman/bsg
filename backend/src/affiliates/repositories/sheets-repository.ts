import type { AffiliateData, AffiliateEvent } from '@diaspora/shared';
import type { SheetsClient } from '../../integrations/sheets-client.js';
import { Mutex } from '../../utils/mutex.js';
import { AppError } from '../../utils/errors.js';
import { emptyData, type AffiliateRepository } from './repository.js';
const headers = ['Event ID', 'Kind', 'Payload', 'Actor', 'Time', 'Action'];
export class SheetsAffiliateRepository implements AffiliateRepository {
  private mutex = new Mutex();
  private cache?: { at: number; data: AffiliateData };
  constructor(private client: SheetsClient) {}
  exclusive<T>(work: () => Promise<T>) {
    return this.mutex.run(async () => {
      this.cache = undefined;
      return work();
    });
  }
  private async rows() {
    const rows = await this.client.read("'Events'!A1:F30002");
    if (!rows.length) {
      await this.client.update("'Events'!A1:F1", [headers]);
      return [headers];
    }
    if (headers.some((h, i) => rows[0]?.[i] !== h))
      throw new AppError(
        503,
        'AFFILIATE_LAYOUT',
        'Affiliate storage headers need attention.',
      );
    if (rows.length > 30001)
      throw new AppError(
        503,
        'AFFILIATE_CAPACITY',
        'Affiliate storage requires archiving.',
      );
    return rows;
  }
  async read() {
    if (this.cache && Date.now() - this.cache.at < 3000)
      return structuredClone(this.cache.data);
    const data = emptyData();
    const materialised = new Map<
      keyof AffiliateData,
      Map<string, { id: string }>
    >();
    for (const row of (await this.rows()).slice(1)) {
      if (!row[0]) continue;
      try {
        const kind = row[1] as keyof AffiliateData;
        if (!Object.hasOwn(data, kind)) throw new Error();
        const entity = JSON.parse(row[2]!) as { id: string };
        if (typeof entity.id !== 'string') throw new Error();
        const list =
          materialised.get(kind) ?? new Map<string, { id: string }>();
        list.set(entity.id, entity);
        materialised.set(kind, list);
      } catch {
        throw new AppError(
          503,
          'AFFILIATE_DATA',
          'Affiliate storage contains an invalid event.',
        );
      }
    }
    for (const [kind, entries] of materialised)
      (data[kind] as { id: string }[]) = Array.from(entries.values());
    this.cache = { at: Date.now(), data };
    return structuredClone(data);
  }
  async append(event: AffiliateEvent) {
    if ((await this.rows()).length >= 30001)
      throw new AppError(
        503,
        'AFFILIATE_CAPACITY',
        'Affiliate storage requires archiving.',
      );
    try {
      await this.client.append("'Events'!A:F", [
        [
          event.id,
          event.kind,
          JSON.stringify(event.entity),
          event.actor,
          event.at,
          event.action,
        ],
      ]);
    } catch {
      if (!(await this.rows()).some((row) => row[0] === event.id))
        throw new AppError(
          503,
          'SAVE_UNCERTAIN',
          'Could not confirm the affiliate update. Refresh before trying again.',
        );
    } finally {
      this.cache = undefined;
    }
  }
}
