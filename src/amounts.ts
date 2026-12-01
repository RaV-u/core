import type { Beneficiary, Rejection } from './types.js';

// stellar assets carry 7 decimals and the platform keeps amounts as int64 stroops
const DECIMALS = 7;
const UNIT = 10n ** BigInt(DECIMALS);
const MAX_STROOPS = 9_223_372_036_854_775_807n;

const AMOUNT = /^(\d+)(?:\.(\d{1,7}))?$/;

export function parseAmount(text: string): bigint {
  const m = AMOUNT.exec(text);
  if (!m) throw new RangeError(`"${text}" is not a decimal amount with at most ${DECIMALS} places`);

  const stroops = BigInt(m[1] as string) * UNIT + BigInt((m[2] ?? '').padEnd(DECIMALS, '0'));
  if (stroops > MAX_STROOPS) throw new RangeError(`"${text}" is larger than the platform allows`);
  return stroops;
}

function checkPrecision(precision: number): void {
  if (!Number.isInteger(precision) || precision < 0 || precision > DECIMALS) {
    throw new RangeError(`precision must be a whole number from 0 to ${DECIMALS}`);
  }
}

// rounds half up to the given number of decimals
export function formatAmount(stroops: bigint, precision = 2): string {
  checkPrecision(precision);
  const step = 10n ** BigInt(DECIMALS - precision);
  const scaled = (stroops + step / 2n) / step;
  if (precision === 0) return scaled.toString();

  const divisor = 10n ** BigInt(precision);
  const whole = scaled / divisor;
  const fraction = (scaled % divisor).toString().padStart(precision, '0');
  return `${whole}.${fraction}`;
}

export function sumAmounts(values: readonly string[], precision = 2): string {
  const total = values.reduce((sum, v) => sum + parseAmount(v), 0n);
  return formatAmount(total, precision);
}

export type AmountRule =
  | { type: 'flat'; amount: string }
  | { type: 'per_household'; base?: string; perMember: string };

export interface AmountConfig {
  rule: AmountRule;
  cap?: string;
  precision?: number;
}

export type AmountResult =
  | { ok: true; amount: string }
  | { ok: false; rejection: Rejection };

function positive(name: string, text: string): bigint {
  let value: bigint;
  try {
    value = parseAmount(text);
  } catch (err) {
    throw new RangeError(`${name}: ${(err as Error).message}`);
  }
  if (value <= 0n) throw new RangeError(`${name} must be greater than zero`);
  return value;
}

function reject(b: Beneficiary, detail: string): AmountResult {
  return { ok: false, rejection: { submissionId: b.submissionId, code: 'invalid_amount', detail } };
}

export function createAmountCalculator(config: AmountConfig): (b: Beneficiary) => AmountResult {
  const precision = config.precision ?? 2;
  checkPrecision(precision);
  const step = 10n ** BigInt(DECIMALS - precision);

  const cap = config.cap === undefined ? undefined : positive('cap', config.cap);
  if (cap !== undefined && cap % step !== 0n) {
    throw new RangeError(`cap has more than ${precision} decimal places`);
  }

  const rule = config.rule;
  const flat = rule.type === 'flat' ? positive('rule.amount', rule.amount) : 0n;
  const perMember = rule.type === 'per_household' ? positive('rule.perMember', rule.perMember) : 0n;
  const base =
    rule.type === 'per_household' && rule.base !== undefined ? parseAmount(rule.base) : 0n;

  return (b) => {
    let value = flat;
    if (rule.type === 'per_household') {
      if (b.householdSize === undefined) return reject(b, 'household size is missing');
      value = base + perMember * BigInt(b.householdSize);
    }

    value = ((value + step / 2n) / step) * step;
    if (cap !== undefined && value > cap) value = cap;
    if (value <= 0n) return reject(b, 'amount rounds to zero');
    if (value > MAX_STROOPS) return reject(b, 'amount is larger than the platform allows');

    return { ok: true, amount: formatAmount(value, precision) };
  };
}
