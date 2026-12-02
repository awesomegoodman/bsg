'use client';
import { ChangeEvent, useState, type FormEvent } from 'react';
import {
  checkInSchema,
  VISIT_REASONS,
  type VisitReceipt,
} from '@diaspora/shared';
import { ChevronRight } from 'lucide-react';
import { api, RequestError } from '@/lib/api';
import { ErrorNotice, PrimaryButton } from '@/components/ui';

export function VisitorForm({
  onSuccess,
  csrfToken,
}: {
  onSuccess: (receipt: VisitReceipt) => void;
  csrfToken?: string;
}) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [phone, setPhone] = useState('+44 ');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const rawPhone = String(data.get('phone') ?? '')
      .trim()
      .replace(/[\s()-]/g, '');

    const phone = rawPhone.startsWith('+44')
      ? rawPhone
      : `+44${rawPhone.replace(/^0/, '')}`;

    if (!/^\+44[1-9]\d{9}$/.test(phone)) {
      setError('');
      setFields({
        phone: 'Enter a valid UK phone number.',
      });
      form.querySelector<HTMLInputElement>('[name="phone"]')?.focus();
      return;
    }

    const result = checkInSchema.safeParse({
      firstName: data.get('firstName'),
      lastName: data.get('lastName'),
      phone,
      email: String(data.get('email') ?? '').trim(),
      purpose: data.get('purpose'),
      purposeDetails: String(data.get('purposeDetails') ?? '').trim(),
      contactConsent: data.get('contactConsent') === 'on',
    });
    setError('');
    setFields({});
    if (!result.success) {
      const nextFields = Object.fromEntries(
        result.error.issues.map((issue) => [
          String(issue.path[0]),
          issue.message,
        ]),
      );
      setFields(nextFields);
      if (result.error.issues.some((issue) => issue.path.length === 0))
        setError('Please check the form details and try again.');
      (
        form.querySelector(
          `[name="${Object.keys(nextFields)[0]}"]`,
        ) as HTMLElement | null
      )?.focus();
      return;
    }
    setPending(true);
    try {
      onSuccess(
        await api<VisitReceipt>(
          csrfToken ? '/api/staff/visits' : '/api/visits/check-in',
          {
            method: 'POST',
            headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : {},
            body: JSON.stringify(result.data),
          },
        ),
      );
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not save this visit.',
      );
      if (error instanceof RequestError && error.fields)
        setFields(error.fields);
    } finally {
      setPending(false);
    }
  }

  function handlePhoneChange(event: ChangeEvent<HTMLInputElement>) {
    let digits = event.target.value.replace(/\D/g, '');

    if (digits.startsWith('44')) {
      digits = digits.slice(2);
    }

    digits = digits.replace(/^0/, '').slice(0, 10);

    const formatted = ['+44', digits.slice(0, 4), digits.slice(4, 10)]
      .filter(Boolean)
      .join(' ');

    setPhone(digits ? formatted : '+44 ');

    setFields((prev) => ({
      ...prev,
      phone: '',
    }));
  }
  return (
    <form
      onSubmit={submit}
      noValidate
      className="visitor-form"
      aria-label={csrfToken ? 'Register a visitor' : 'Visitor check-in'}
    >
      <div className="form-grid">
        {(['firstName', 'lastName'] as const).map((name) => (
          <div key={name}>
            <label htmlFor={name}>
              {name === 'firstName' ? 'First Name' : 'Last Name'}
              <span className="required" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={name}
              name={name}
              type="text"
              autoComplete={name === 'firstName' ? 'given-name' : 'family-name'}
              placeholder={
                name === 'firstName' ? 'Enter first name' : 'Enter last name'
              }
              maxLength={80}
              required
              aria-invalid={Boolean(fields[name])}
              aria-describedby={fields[name] ? `${name}-error` : undefined}
              disabled={pending}
            />
            {fields[name] && (
              <p className="field-error" id={`${name}-error`}>
                {fields[name]}
              </p>
            )}
          </div>
        ))}
        <div>
          <label htmlFor="phone">
            Phone Number
            <span className="required" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="+44 7700 900123"
            value={phone}
            onChange={handlePhoneChange}
            maxLength={15}
            required
            aria-invalid={Boolean(fields.phone)}
            aria-describedby={fields.phone ? 'phone-error' : undefined}
            disabled={pending}
          />
          {fields.phone && (
            <p className="field-error" id="phone-error">
              {fields.phone}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="email">
            Email Address
            <span className="required" aria-hidden="true">
              *
            </span>
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="Enter your email address"
            maxLength={120}
            required
            aria-invalid={Boolean(fields.email)}
            aria-describedby={fields.email ? 'email-error' : undefined}
            disabled={pending}
          />
          {fields.email && (
            <p className="field-error" id="email-error">
              {fields.email}
            </p>
          )}
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="purpose">
            Reason for visit
            <span className="required" aria-hidden="true">
              *
            </span>
          </label>

          <select
            id="purpose"
            name="purpose"
            value={purpose}
            onChange={(event) => {
              setPurpose(event.target.value);
              setFields((prev) => ({
                ...prev,
                purpose: '',
                purposeDetails: '',
              }));
            }}
            required
            disabled={pending}
            aria-invalid={Boolean(fields.purpose)}
            aria-describedby={fields.purpose ? 'purpose-error' : undefined}
          >
            <option value="" disabled>
              Select a reason
            </option>

            {VISIT_REASONS.map((reason) => (
              <option value={reason} key={reason}>
                {reason}
              </option>
            ))}
          </select>

          {fields.purpose && (
            <p className="field-error" id="purpose-error">
              {fields.purpose}
            </p>
          )}
        </div>

        {(purpose === 'Meeting' || purpose === 'Event') && (
          <div className="sm:col-span-2">
            <label htmlFor="purposeDetails">
              {purpose === 'Meeting'
                ? 'Who are you meeting?'
                : 'What event are you attending?'}
              <span className="required" aria-hidden="true">
                *
              </span>
            </label>

            <input
              key={purpose}
              id="purposeDetails"
              name="purposeDetails"
              type="text"
              placeholder={
                purpose === 'Meeting'
                  ? 'Enter the name of the person'
                  : 'Enter the name of the event'
              }
              maxLength={150}
              required
              disabled={pending}
              aria-invalid={Boolean(fields.purposeDetails)}
              aria-describedby={
                fields.purposeDetails ? 'purposeDetails-error' : undefined
              }
            />

            {fields.purposeDetails && (
              <p className="field-error" id="purposeDetails-error">
                {fields.purposeDetails}
              </p>
            )}
          </div>
        )}
      </div>
      <div>
        <label className="consent-label">
          <input
            type="checkbox"
            name="contactConsent"
            value="on"
            required
            disabled={pending}
            aria-invalid={Boolean(fields.contactConsent)}
            aria-describedby={
              fields.contactConsent ? 'contactConsent-error' : undefined
            }
          />
          <span>I consent to be contacted by Diaspora Insurance</span>
        </label>
        {fields.contactConsent && (
          <p className="field-error" id="contactConsent-error">
            {fields.contactConsent}
          </p>
        )}
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <PrimaryButton type="submit" pending={pending}>
        {pending
          ? 'Recording your visit…'
          : csrfToken
            ? 'Register Visitor'
            : 'Complete Check-In'}
        {!pending && <ChevronRight size={18} aria-hidden="true" />}
      </PrimaryButton>
      <p className="sr-only">
        Your details are used to administer your visit.{' '}
        <span>
          Required fields are marked <span aria-hidden="true">*</span>
          <span className="sr-only">with an asterisk</span>.
        </span>
      </p>
    </form>
  );
}
