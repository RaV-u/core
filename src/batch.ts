import { createAmountCalculator, type AmountConfig } from './amounts.js';
import { dedupe } from './dedupe.js';
import { compareIds } from './ids.js';
import { mapSubmission, type FieldMapping } from './mapping.js';
import type { Batch, Beneficiary, Rejection, Submission, Transfer } from './types.js';
import { validateBeneficiary, type ValidationRules } from './validate.js';

export interface BatchOptions {
  name: string;
  mapping: FieldMapping;
  validation: ValidationRules;
  amount: AmountConfig;
  now?: Date;
}

// every submission ends up as exactly one transfer or one rejection, and the
// oldest registration wins when two people turn out to be the same
export function buildBatch(submissions: readonly Submission[], opts: BatchOptions): Batch {
  const seen = new Set<string>();
  for (const s of submissions) {
    if (seen.has(s.id)) throw new RangeError(`submission id ${s.id} appears twice`);
    seen.add(s.id);
  }

  const ordered = [...submissions].sort(
    (a, b) => a.submittedAt.getTime() - b.submittedAt.getTime() || compareIds(a.id, b.id),
  );
  const position = new Map(ordered.map((s, i) => [s.id, i]));

  const rejections: Rejection[] = [];
  const valid: Beneficiary[] = [];
  for (const submission of ordered) {
    const result = validateBeneficiary(mapSubmission(submission, opts.mapping), opts.validation);
    if (result.ok) valid.push(result.beneficiary);
    else rejections.push(result.rejection);
  }

  const deduped = dedupe(valid, { contact: opts.validation.contact });
  rejections.push(...deduped.rejections);

  const calculate = createAmountCalculator(opts.amount);
  const transfers: Transfer[] = [];
  for (const beneficiary of deduped.unique) {
    const result = calculate(beneficiary);
    if (result.ok) transfers.push({ beneficiary, amount: result.amount });
    else rejections.push(result.rejection);
  }

  rejections.sort(
    (a, b) => (position.get(a.submissionId) ?? 0) - (position.get(b.submissionId) ?? 0),
  );

  return { name: opts.name, createdAt: opts.now ?? new Date(), transfers, rejections };
}
