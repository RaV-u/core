import { describe, expect, it } from 'vitest';
import { buildBatch, type BatchOptions } from '../src/batch.js';
import type { Submission } from '../src/types.js';

const now = new Date('2026-12-01T10:00:00Z');

const opts: BatchOptions = {
  name: 'Dec payout',
  mapping: {
    name: 'name',
    phone: 'phone',
    nationalId: 'nid',
    householdSize: 'hh',
    verification: 'dob',
  },
  validation: { contact: 'PHONE_NUMBER', defaultCountry: 'KE', verification: 'DATE_OF_BIRTH', now },
  amount: { rule: { type: 'per_household', base: '10', perMember: '5' } },
  now,
};

function sub(id: string, minute: number, fields: Record<string, unknown>): Submission {
  return { id, submittedAt: new Date(Date.UTC(2026, 10, 2, 8, minute)), fields };
}

const good = (id: string, minute: number, phone: string, extra: Record<string, unknown> = {}) =>
  sub(id, minute, { name: `Person ${id}`, phone, dob: '1990-04-12', hh: '3', ...extra });

// deliberately out of order
const input: Submission[] = [
  good('s7', 70, '+254712345679', { nid: 'A1234568' }),
  good('s3', 30, '+254712345671'),
  sub('s2', 20, { name: 'Bad Phone', phone: 'call me', dob: '1990-04-12', hh: '2' }),
  good('s1', 10, '+254712345671'),
  sub('s4', 40, { name: 'No Dob', phone: '+254712345672', hh: '2' }),
  sub('s5', 50, { name: 'No Household', phone: '+254712345673', dob: '1990-04-12' }),
  good('s6', 60, '0712 345 678', { nid: 'A1234568', hh: '1' }),
];

describe('buildBatch', () => {
  const batch = buildBatch(input, opts);

  it('stages the people who pass, oldest first, with their amounts', () => {
    expect(batch.transfers.map((t) => [t.beneficiary.submissionId, t.amount])).toEqual([
      ['s1', '25.00'],
      ['s6', '15.00'],
    ]);
    expect(batch.transfers[1]?.beneficiary.phone).toBe('+254712345678');
  });

  it('explains every rejection, in registration order', () => {
    expect(batch.rejections).toEqual([
      { submissionId: 's2', code: 'invalid_phone', detail: 'unparseable' },
      { submissionId: 's3', code: 'duplicate', detail: 'same phone as s1' },
      { submissionId: 's4', code: 'missing_verification' },
      { submissionId: 's5', code: 'invalid_amount', detail: 'household size is missing' },
      { submissionId: 's7', code: 'duplicate', detail: 'same national id as s6' },
    ]);
  });

  it('accounts for every submission exactly once', () => {
    const ids = [
      ...batch.transfers.map((t) => t.beneficiary.submissionId),
      ...batch.rejections.map((r) => r.submissionId),
    ];
    expect(ids.sort()).toEqual(input.map((s) => s.id).sort());
  });

  it('carries the name and time', () => {
    expect(batch.name).toBe('Dec payout');
    expect(batch.createdAt).toEqual(now);
  });
});

describe('ordering', () => {
  it('keeps the earliest registration whatever the input order', () => {
    const a = good('a', 5, '+254712345671');
    const b = good('b', 9, '+254712345671');
    for (const list of [[a, b], [b, a]]) {
      const res = buildBatch(list, opts);
      expect(res.transfers.map((t) => t.beneficiary.submissionId)).toEqual(['a']);
      expect(res.rejections).toEqual([
        { submissionId: 'b', code: 'duplicate', detail: 'same phone as a' },
      ]);
    }
  });

  it('breaks a time tie by numeric id', () => {
    const nine = good('9', 5, '+254712345671');
    const ten = good('10', 5, '+254712345671');
    const res = buildBatch([ten, nine], opts);
    expect(res.transfers.map((t) => t.beneficiary.submissionId)).toEqual(['9']);
  });

  it('does not change the list it was given', () => {
    const copy = [...input];
    buildBatch(input, opts);
    expect(input.map((s) => s.id)).toEqual(copy.map((s) => s.id));
  });
});

describe('edge cases', () => {
  it('returns an empty batch for no submissions', () => {
    const res = buildBatch([], opts);
    expect(res.transfers).toEqual([]);
    expect(res.rejections).toEqual([]);
  });

  it('refuses a repeated submission id', () => {
    const a = good('a', 5, '+254712345671');
    expect(() => buildBatch([a, a], opts)).toThrow(/appears twice/);
  });

  it('fails early on a bad amount rule', () => {
    expect(() =>
      buildBatch([], { ...opts, amount: { rule: { type: 'flat', amount: 'ten' } } }),
    ).toThrow(/rule\.amount/);
  });
});
