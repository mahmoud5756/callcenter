import { Problem } from '../types';
import { ParsedOrderDraft } from './pdfParser';

/** Arabic-Indic digits -> latin, digits only, compared by the last 10 digits. */
export const phoneKey = (phone?: string): string => {
  const digits = (phone || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

/** All previous problems matching any supplied primary or alternate phone. */
export const findCustomerProblems = (
  problems: Problem[],
  phones: Array<string | undefined>,
  excludeProblemIds: string[] = []
): Problem[] => {
  const keys = new Set(phones.map(phoneKey).filter((key) => key.length >= 8));
  if (keys.size === 0) return [];
  return problems
    .filter((problem) => !problem.customerPhoneInvalid && keys.has(phoneKey(problem.customerPhone)) && !excludeProblemIds.includes(problem.id))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
};

export interface ReturningCustomer {
  key: string;
  name: string;
  phone: string;
  orderNumbers: string[];
  problems: Problem[];
}

export const countUniqueCustomersByPhones = (
  records: Array<{ customerPhone?: string | null; altPhone?: string | null }>
): number => {
  const parent = records.map((_, index) => index);
  const find = (index: number): number => {
    if (parent[index] !== index) parent[index] = find(parent[index]);
    return parent[index];
  };
  const owners = new Map<string, number>();
  const hasPhone = records.map((record, index) => {
    const keys = [phoneKey(record.customerPhone || ''), phoneKey(record.altPhone || '')].filter((key) => key.length >= 8);
    keys.forEach((key) => {
      const owner = owners.get(key);
      if (owner === undefined) owners.set(key, index);
      else parent[find(index)] = find(owner);
    });
    return keys.length > 0;
  });
  return new Set(records.flatMap((_, index) => hasPhone[index] ? [find(index)] : [])).size;
};

/**
 * Connects rows through either phone field. A customer with A's alternate
 * phone equal to B's primary phone is grouped once. Orders remain distinct;
 * phone reuse is never treated as an order duplicate.
 */
export const findReturningCustomers = (
  drafts: ParsedOrderDraft[],
  problems: Problem[]
): ReturningCustomer[] => {
  const parent = drafts.map((_, index) => index);
  const find = (index: number): number => {
    if (parent[index] !== index) parent[index] = find(parent[index]);
    return parent[index];
  };
  const union = (left: number, right: number) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parent[b] = a;
  };
  const phoneOwner = new Map<string, number>();
  const phonesByDraft = drafts.map((draft) =>
    [...new Set([phoneKey(draft.customerPhone), phoneKey(draft.altPhone)].filter((key) => key.length >= 8))]
  );

  phonesByDraft.forEach((keys, index) => keys.forEach((key) => {
    const existingOwner = phoneOwner.get(key);
    if (existingOwner === undefined) phoneOwner.set(key, index);
    else union(index, existingOwner);
  }));

  const grouped = new Map<number, number[]>();
  phonesByDraft.forEach((keys, index) => {
    if (keys.length === 0) return;
    const root = find(index);
    grouped.set(root, [...(grouped.get(root) || []), index]);
  });

  const returning = [...grouped.entries()].map(([, indices]) => {
    const groupDrafts = indices.map((index) => drafts[index]);
    const groupKeys = new Set(indices.flatMap((index) => phonesByDraft[index]));
    const history = problems
      .filter((problem) => !problem.customerPhoneInvalid && groupKeys.has(phoneKey(problem.customerPhone)))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const first = groupDrafts[0];
    return {
      key: [...groupKeys].sort()[0],
      name: first.customerName,
      phone: first.customerPhone,
      orderNumbers: groupDrafts.map((draft) => `${draft.orderNumber} (${draft.branchName}, ${draft.orderDate})`),
      problems: history,
    };
  });

  return returning.filter((customer) => customer.problems.length > 0)
    .sort((a, b) => b.problems.length - a.problems.length);
};
