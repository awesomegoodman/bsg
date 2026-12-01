'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useState,
  useRef,
  type FormEvent,
} from 'react';
import type {
  AffiliateOverview,
  AffiliateSession,
  Campaign,
} from '@diaspora/shared';
import { api, RequestError } from '@/lib/api';
import { Logo } from '@/components/brand';
import { ErrorNotice, PrimaryButton } from '@/components/ui';
const fields = (event: FormEvent<HTMLFormElement>) =>
  Object.fromEntries(new FormData(event.currentTarget));
export function AffiliateDashboard() {
  const filters = useRef(new URLSearchParams());
  const requestKeys = useRef(new Map<string, string>());
  const [session, setSession] = useState<AffiliateSession>();
  const [data, setData] = useState<AffiliateOverview>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [tab, setTab] = useState('Overview');
  const [editing, setEditing] = useState<Campaign>();
  const load = useCallback(async () => {
    try {
      const current = await api<AffiliateSession>('/api/affiliates/session');
      setSession(current);
      setData(await api<AffiliateOverview>('/api/affiliates/overview'));
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) setSession(undefined);
      else
        setError(
          e instanceof Error ? e.message : 'Could not load affiliate access.',
        );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('authError'))
      setError('Google sign-in could not be completed. Please try again.');
    void load();
  }, [load]);
  async function write(kind: string, body: unknown, id?: string) {
    if (pending) return false;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const request = kind + JSON.stringify(body);
      const key = requestKeys.current.get(request) ?? crypto.randomUUID();
      requestKeys.current.set(request, key);
      await api('/api/affiliates/' + kind + (id ? '/' + id : ''), {
        method: id ? 'PATCH' : 'POST',
        headers: { 'X-CSRF-Token': session!.csrfToken, 'Idempotency-Key': key },
        body: JSON.stringify(body),
      });
      requestKeys.current.delete(request);
      setNotice('Changes saved.');
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save changes.');
      return false;
    } finally {
      setPending(false);
    }
  }
  async function submit(
    event: FormEvent<HTMLFormElement>,
    kind: string,
    transform: (v: Record<string, FormDataEntryValue>) => unknown = (v) => v,
    id?: string,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await write(kind, transform(fields(event)), id)) {
      form.reset();
      setEditing(undefined);
    }
  }
  const input = (
    name: string,
    label: string,
    type = 'text',
    value?: string,
  ) => (
    <label className="flex flex-col gap-2 text-sm" key={name}>
      {label}
      <input
        className="rounded-lg border border-brand/25 bg-white px-3 py-3 text-brand"
        name={name}
        type={type}
        required
        defaultValue={value}
        maxLength={type === 'url' ? 2000 : 120}
      />
    </label>
  );
  const select = (
    name: string,
    label: string,
    options: { id: string; name: string }[],
  ) => (
    <label className="flex flex-col gap-2 text-sm">
      {label}
      <select
        name={name}
        required
        className="rounded-lg border border-brand/25 bg-white px-3 py-3"
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  const action = (label: string, kind: string, id: string, status: string) => (
    <button
      disabled={pending}
      className="text-button mr-4"
      onClick={() => void write(kind, { status }, id)}
    >
      {label}
    </button>
  );
  return (
    <div className="affiliate-portal min-h-svh bg-surface text-brand">
      <header className="pattern flex flex-wrap items-center justify-between gap-6 px-6 py-5 text-white sm:px-10">
        <Link href="/" aria-label="Welcome desk">
          <Logo compact />
        </Link>
        <div className="mr-auto">
          <p className="text-xl font-semibold">Affiliate partnerships</p>
          <p className="mt-1 text-sm text-white/75">Diaspora Insurance</p>
        </div>
        <Link className="underline" href="/">
          Welcome desk
        </Link>
        {session && (
          <button
            className="underline"
            disabled={pending}
            onClick={async () => {
              if (await write('logout', {})) {
                setSession(undefined);
                setData(undefined);
              }
            }}
          >
            Sign out
          </button>
        )}
      </header>
      <main id="main" className="mx-auto max-w-6xl px-5 py-8 sm:px-10">
        <h1 className="text-3xl">
          {session?.admin
            ? 'Partnership administration'
            : 'Your affiliate account'}
        </h1>
        {error && (
          <div className="mt-6">
            <ErrorNotice>{error}</ErrorNotice>
            <button
              className="text-button"
              onClick={() => {
                setError('');
                void load();
              }}
            >
              Try again
            </button>
          </div>
        )}
        {notice && (
          <p role="status" className="my-4 rounded-xl bg-white p-4">
            {notice}
          </p>
        )}
        {loading ? (
          <p role="status" className="mt-8">
            Loading affiliate access…
          </p>
        ) : !session ? (
          <section className="mt-8 max-w-xl rounded-2xl bg-white p-7">
            <h2 className="text-xl">Build a partnership with DI</h2>
            <p className="my-5 leading-7">
              Sign in with Google to apply for an affiliate account.
              Applications require administrator approval. Reception access is
              managed separately.
            </p>
            <a href="/auth/affiliates/google" className="primary-button">
              Continue with Google
            </a>
          </section>
        ) : (
          <>
            <p className="mt-3 break-all text-sm text-muted">
              {session.email}
              {session.affiliate ? ' · ' + session.affiliate.status : ''}
            </p>
            {!session.affiliate && !session.admin && (
              <form
                className="mt-8 grid max-w-xl gap-5 rounded-2xl bg-white p-6"
                onSubmit={(e) => void submit(e, 'affiliates')}
              >
                <h2 className="text-xl">Apply to become an affiliate</h2>
                {input('name', 'Name')}
                <label className="grid gap-2 text-sm">
                  Profile and social channels
                  <textarea
                    name="profile"
                    maxLength={1000}
                    className="rounded-lg border border-brand/25 p-3"
                  />
                </label>
                <PrimaryButton pending={pending}>
                  Submit application
                </PrimaryButton>
              </form>
            )}
            {data && (
              <>
                <nav
                  aria-label="Affiliate sections"
                  className="my-8 flex flex-wrap gap-2"
                >
                  {[
                    'Overview',
                    ...(session.affiliate ? ['Profile'] : []),
                    ...(session.admin ? ['Affiliates', 'Campaigns'] : []),
                    'Links',
                    'Conversions',
                    'Commissions',
                  ].map((t) => (
                    <button
                      key={t}
                      aria-current={tab === t ? 'page' : undefined}
                      onClick={() => setTab(t)}
                      className={
                        'rounded-full border border-brand/20 px-5 py-3 text-sm ' +
                        (tab === t ? 'bg-brand text-white' : 'bg-white')
                      }
                    >
                      {t}
                    </button>
                  ))}
                </nav>
                <form
                  className="mb-6 flex flex-wrap items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    filters.current = new URLSearchParams(
                      Object.entries(fields(e))
                        .map(([k, v]) => [k, String(v)])
                        .filter(([, v]) => v),
                    );
                    void load();
                  }}
                >
                  <label className="grid gap-2 text-sm">
                    From (UTC)
                    <input
                      type="date"
                      name="from"
                      className="rounded-lg border bg-white p-2"
                    />
                  </label>
                  <label className="grid gap-2 text-sm">
                    To (UTC)
                    <input
                      type="date"
                      name="to"
                      className="rounded-lg border bg-white p-2"
                    />
                  </label>
                  <label className="grid gap-2 text-sm">
                    Campaign
                    <select
                      name="campaignId"
                      className="rounded-lg border bg-white p-2"
                    >
                      <option value="">All campaigns</option>
                      {data.campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="text-button">Apply reporting dates</button>
                </form>
                {tab === 'Overview' && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-3">
                      {[
                        ['Recorded clicks', data.analytics.clicks],
                        ['Confirmed conversions', data.analytics.conversions],
                        ['Referral links', data.links.length],
                      ].map(([label, count]) => (
                        <section
                          key={label}
                          className="rounded-2xl bg-white p-6"
                        >
                          <h2 className="text-sm text-muted">{label}</h2>
                          <p className="mt-3 text-3xl font-semibold">{count}</p>
                        </section>
                      ))}
                    </div>
                    {Object.entries(data.analytics.commissionTotals).map(
                      ([currency, amount]) => (
                        <p key={currency} className="mt-4 text-sm">
                          {currency}: {amount} minor units recorded, excluding
                          reversals.
                        </p>
                      ),
                    )}
                    <p className="mt-6 text-sm leading-6 text-muted">
                      Clicks include repeat visits and may include link
                      previews. Conversions are manually confirmed from a
                      recorded click; no external sales integration or automatic
                      commission rate is configured.
                    </p>
                  </>
                )}
                {tab === 'Profile' && session.affiliate && (
                  <form
                    className="grid max-w-xl gap-5 rounded-xl bg-white p-6"
                    onSubmit={(e) => void submit(e, 'profile')}
                  >
                    {input('name', 'Name', 'text', session.affiliate.name)}
                    <label className="grid gap-2">
                      Profile
                      <textarea
                        name="profile"
                        defaultValue={session.affiliate.profile}
                        maxLength={1000}
                        className="rounded-lg border p-3"
                      />
                    </label>
                    <PrimaryButton pending={pending}>
                      Save profile
                    </PrimaryButton>
                  </form>
                )}
                {tab === 'Affiliates' && (
                  <section>
                    <h2 className="mb-4 text-xl">Affiliate applications</h2>
                    {!data.affiliates.length && <p>No applications yet.</p>}
                    {data.affiliates.map((a) => (
                      <article
                        key={a.id}
                        className="mb-4 rounded-xl bg-white p-5"
                      >
                        <h3>{a.name}</h3>
                        <p className="break-all text-sm">
                          {a.email} · {a.status}
                        </p>
                        <p className="my-3 whitespace-pre-wrap break-words text-sm">
                          {a.profile}
                        </p>
                        {action('Approve', 'affiliates', a.id, 'active')}
                        {action('Suspend', 'affiliates', a.id, 'suspended')}
                      </article>
                    ))}
                  </section>
                )}
                {tab === 'Campaigns' && (
                  <section>
                    <h2 className="text-xl">Campaigns</h2>
                    <form
                      key={editing?.id ?? 'new'}
                      className="my-5 grid gap-4 rounded-xl bg-white p-6 sm:grid-cols-2"
                      onSubmit={(e) =>
                        void submit(
                          e,
                          'campaigns',
                          (v) => ({
                            ...v,
                            startsAt: v.startsAt
                              ? new Date(String(v.startsAt)).toISOString()
                              : undefined,
                            endsAt: v.endsAt
                              ? new Date(String(v.endsAt)).toISOString()
                              : undefined,
                          }),
                          editing?.id,
                        )
                      }
                    >
                      {input('name', 'Campaign name', 'text', editing?.name)}
                      {input(
                        'destination',
                        'Approved destination URL',
                        'url',
                        editing?.destination,
                      )}
                      <label className="grid gap-2 text-sm">
                        Status
                        <select
                          className="rounded-lg border p-3"
                          name="status"
                          defaultValue={editing?.status ?? 'active'}
                        >
                          <option>active</option>
                          <option>paused</option>
                          <option>archived</option>
                        </select>
                      </label>
                      {['startsAt', 'endsAt'].map((name) => (
                        <label className="grid gap-2 text-sm" key={name}>
                          {name === 'startsAt'
                            ? 'Starts at (optional)'
                            : 'Ends at (optional)'}
                          <input
                            className="rounded-lg border p-3"
                            name={name}
                            type="datetime-local"
                            defaultValue={
                              editing?.[name as 'startsAt' | 'endsAt']
                                ? new Date(
                                    Date.parse(
                                      editing[name as 'startsAt' | 'endsAt']!,
                                    ) -
                                      new Date().getTimezoneOffset() * 60000,
                                  )
                                    .toISOString()
                                    .slice(0, 16)
                                : ''
                            }
                          />
                        </label>
                      ))}
                      <PrimaryButton pending={pending}>
                        {editing ? 'Save campaign' : 'Create campaign'}
                      </PrimaryButton>
                      {editing && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setEditing(undefined)}
                        >
                          Cancel edit
                        </button>
                      )}
                    </form>
                    {data.campaigns.map((c) => (
                      <article
                        key={c.id}
                        className="mb-3 rounded-xl bg-white p-5"
                      >
                        <h3>
                          {c.name} · {c.status}
                        </h3>
                        <p className="my-3 break-all text-sm">
                          {c.destination}
                        </p>
                        <button
                          className="text-button"
                          onClick={() => setEditing(c)}
                        >
                          Edit campaign
                        </button>
                      </article>
                    ))}
                  </section>
                )}
                {tab === 'Links' && (
                  <section>
                    <h2 className="text-xl">Referral links</h2>
                    {(session.admin ||
                      session.affiliate?.status === 'active') && (
                      <form
                        className="my-5 grid gap-4 rounded-xl bg-white p-6 sm:grid-cols-2"
                        onSubmit={(e) =>
                          void submit(e, 'links', (v) => ({
                            ...v,
                            utmSource: 'affiliate',
                            utmMedium: 'referral',
                          }))
                        }
                      >
                        {session.admin &&
                          select(
                            'affiliateId',
                            'Affiliate',
                            data.affiliates.filter(
                              (a) => a.status === 'active',
                            ),
                          )}
                        {select(
                          'campaignId',
                          'Campaign',
                          data.campaigns.filter((c) => c.status === 'active'),
                        )}
                        {input('label', 'Link label')}
                        <PrimaryButton pending={pending}>
                          Create referral link
                        </PrimaryButton>
                      </form>
                    )}
                    {!data.links.length && (
                      <p className="mt-5">
                        No referral links yet. An active affiliate account and
                        campaign are required.
                      </p>
                    )}
                    {data.links.map((l) => (
                      <article
                        className="mb-4 rounded-xl bg-white p-5"
                        key={l.id}
                      >
                        <h3>
                          {l.label} · {l.status}
                        </h3>
                        <p className="mt-2 text-sm text-muted">
                          {data.analytics.clicksByLink[l.id] ?? 0} recorded
                          clicks
                        </p>
                        <p className="my-3 break-all text-sm">
                          {typeof window !== 'undefined'
                            ? window.location.origin
                            : ''}
                          /r/{l.code}
                        </p>
                        <button
                          className="text-button mr-4"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                window.location.origin + '/r/' + l.code,
                              );
                              setNotice('Referral link copied.');
                            } catch {
                              setError(
                                'Copy is unavailable. Select and copy the displayed link.',
                              );
                            }
                          }}
                        >
                          Copy link
                        </button>
                        {action(
                          l.status === 'active' ? 'Pause' : 'Activate',
                          'links',
                          l.id,
                          l.status === 'active' ? 'paused' : 'active',
                        )}
                      </article>
                    ))}
                  </section>
                )}
                {tab === 'Conversions' && (
                  <section>
                    <h2 className="text-xl">Confirmed conversions</h2>
                    {session.admin && (
                      <form
                        className="my-5 grid gap-4 rounded-xl bg-white p-6"
                        onSubmit={(e) => void submit(e, 'conversions')}
                      >
                        {input('externalId', 'Unique source reference')}
                        {select(
                          'clickId',
                          'Recorded click',
                          data.clicks.map((c) => ({
                            id: c.id,
                            name: c.at + ' · ' + c.linkId,
                          })),
                        )}
                        <PrimaryButton pending={pending}>
                          Confirm conversion
                        </PrimaryButton>
                      </form>
                    )}
                    {!data.conversions.length && (
                      <p className="mt-5">No confirmed conversions.</p>
                    )}
                    {data.conversions.map((c) => (
                      <p
                        key={c.id}
                        className="mt-3 break-all rounded-xl bg-white p-5"
                      >
                        {c.externalId} ·{' '}
                        {new Date(c.at).toLocaleString('en-GB')}
                        <span className="block text-sm text-muted">{c.id}</span>
                      </p>
                    ))}
                  </section>
                )}
                {data.pageInfo && (
                  <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
                    <button
                      className="text-button"
                      disabled={data.pageInfo.page === 1 || pending}
                      onClick={() => {
                        filters.current.set(
                          'page',
                          String(data.pageInfo!.page - 1),
                        );
                        void load();
                      }}
                    >
                      Previous page
                    </button>
                    <span>
                      Page {data.pageInfo.page} · up to {data.pageInfo.limit}{' '}
                      records per section
                    </span>
                    <button
                      className="text-button"
                      disabled={
                        pending ||
                        Object.values(data.pageInfo.counts).every(
                          (n) =>
                            n <= data.pageInfo!.page * data.pageInfo!.limit,
                        )
                      }
                      onClick={() => {
                        filters.current.set(
                          'page',
                          String(data.pageInfo!.page + 1),
                        );
                        void load();
                      }}
                    >
                      Next page
                    </button>
                  </div>
                )}
                {tab === 'Commissions' && (
                  <section>
                    <h2 className="text-xl">Commission ledger</h2>
                    {session.admin && (
                      <form
                        className="my-5 grid gap-4 rounded-xl bg-white p-6 sm:grid-cols-2"
                        onSubmit={(e) =>
                          void submit(e, 'commissions', (v) => ({
                            ...v,
                            amountMinor: Number(v.amountMinor),
                          }))
                        }
                      >
                        {select(
                          'conversionId',
                          'Conversion',
                          data.conversions.map((c) => ({
                            id: c.id,
                            name: c.externalId,
                          })),
                        )}
                        {input(
                          'amountMinor',
                          'Explicit amount in minor units (e.g. pence)',
                          'number',
                        )}
                        {input('currency', 'Currency code (e.g. GBP)')}
                        {input('note', 'Approval basis / agreement reference')}
                        <PrimaryButton pending={pending}>
                          Record pending commission
                        </PrimaryButton>
                      </form>
                    )}
                    {!data.commissions.length && (
                      <p className="mt-5">No commission entries.</p>
                    )}
                    {data.commissions.map((c) => (
                      <article
                        key={c.id}
                        className="my-4 rounded-xl bg-white p-5"
                      >
                        <h3>
                          {c.amountMinor} minor units · {c.currency} ·{' '}
                          {c.status}
                        </h3>
                        <p className="my-2 break-words text-sm">{c.note}</p>
                        {session.admin && c.status !== 'reversed' && (
                          <form
                            className="mt-3 flex flex-wrap gap-3"
                            onSubmit={(e) =>
                              void submit(e, 'commissions', (v) => v, c.id)
                            }
                          >
                            <select
                              name="status"
                              aria-label="Commission status"
                              className="rounded-lg border p-3"
                            >
                              {c.status === 'pending' && (
                                <option value="approved">Approve</option>
                              )}
                              {c.status === 'approved' && (
                                <option value="paid">
                                  Record external payment
                                </option>
                              )}
                              <option value="reversed">Reverse</option>
                            </select>
                            <input
                              className="min-w-0 rounded-lg border p-3"
                              name="note"
                              required
                              placeholder="Reason / payment reference"
                              aria-label="Reason or payment reference"
                            />
                            <button className="text-button" disabled={pending}>
                              Save status
                            </button>
                          </form>
                        )}
                      </article>
                    ))}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
