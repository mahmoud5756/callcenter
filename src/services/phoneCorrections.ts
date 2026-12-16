import type { Order, PhoneCorrection, PhoneErrorReason, Problem } from '../types';
import { normalizePhoneNumber } from './algorithms';
import { phoneKey } from './customerHistory';
import { isDenialProblem } from './problemLabels';

/** Arabic-insensitive name key: no diacritics, alef/ya/ta-marbuta variants unified. */
const nameTokens = (name?: string): string[] =>
  (name || '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/**
 * Same person? "احمد محمد" ~ "احمد محمد علي" (2 shared words) and "احمد" ~ "احمد علي" (the single word is shared),
 * but "احمد علي" is NOT "احمد حسن". Empty names never match.
 */
export const namesMatch = (a?: string, b?: string): boolean => {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  const setB = new Set(tb);
  const shared = ta.filter((t) => setB.has(t)).length;
  return shared >= Math.min(2, ta.length, tb.length);
};

export const isValidEgyptianMobile = (raw: string): boolean => /^01[0125]\d{8}$/.test(normalizePhoneNumber(raw));

/**
 * Applies the saved corrections on top of the raw orders (never touches the database rows).
 *  - the order the correction was made on always follows it;
 *  - any other order with the SAME wrong number AND the same customer name follows it too, so the
 *    same mistake does not come back in later orders;
 *  - the same wrong number under a different name is a different (innocent) person and is left alone.
 * With a correct number the order gets it (and the customer card shows it); without one the order is
 * flagged phoneInvalid and stays out of the call queue.
 */
export const applyPhoneCorrections = (orders: Order[], corrections: PhoneCorrection[]): Order[] => {
  if (corrections.length === 0) return orders;
  const sorted = [...corrections].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  return orders.map((order) => {
    let next = order;
    for (const c of sorted) {
      const wrong = phoneKey(c.wrongPhone);
      if (wrong.length < 8) continue;
      const matches = (phone?: string) => phoneKey(phone) === wrong;
      const sameOrder = Boolean(c.orderId) && c.orderId === order.id;
      const appliesHere = sameOrder || namesMatch(order.customerName, c.customerName);
      if (!appliesHere) continue;
      const primaryHit = matches(next.customerPhone);
      const altHit = matches(next.altPhone);
      if (!primaryHit && !altHit) continue;
      if (c.correctPhone) {
        next = {
          ...next,
          customerPhone: primaryHit ? c.correctPhone : next.customerPhone,
          altPhone: altHit ? c.correctPhone : next.altPhone,
          originalPhone: next.originalPhone || (primaryHit ? next.customerPhone : next.altPhone),
          phoneCorrected: true,
          phoneInvalid: false,
        };
      } else if (primaryHit) {
        next = { ...next, phoneInvalid: true };
      } else {
        next = { ...next, altPhone: undefined };
      }
    }
    return next;
  });
};

export const transformPhoneCorrectionFromDb = (row: any, profilesMap: Map<string, string>): PhoneCorrection => ({
  id: row.id,
  orderId: row.order_id || undefined,
  orderNumber: row.order_number || undefined,
  branchName: row.branch_name || undefined,
  customerName: row.customer_name || '',
  wrongPhone: row.wrong_phone || '',
  correctPhone: row.correct_phone || undefined,
  reason: (row.reason as PhoneErrorReason) || 'phone_wrong',
  takerName: row.taker_name || undefined,
  reportedByUserName: (row.reported_by && profilesMap.get(row.reported_by)) || undefined,
  createdAt: row.created_at || new Date().toISOString(),
});

/** Cashier -> how many times customers said "ماطلبتش" on the orders he took. */
export interface TakerDenialStat {
  taker: string;
  total: number;
  wrong: number;
  stale: number;
  branches: string[];
  share: number; // % of all denials
}

export const NO_TAKER_LABEL = 'غير معروف';

export const denialStatsByTaker = (problems: Problem[]): TakerDenialStat[] => {
  const denials = problems.filter(isDenialProblem);
  const map = new Map<string, { total: number; wrong: number; stale: number; branches: Set<string> }>();
  denials.forEach((p) => {
    const taker = (p.takerName || '').trim() || NO_TAKER_LABEL;
    const s = map.get(taker) || { total: 0, wrong: 0, stale: 0, branches: new Set<string>() };
    s.total++;
    if (p.type === 'phone_stale') s.stale++; else s.wrong++;
    if (p.branchName) s.branches.add(p.branchName.replace(/[\[\]]/g, '').trim());
    map.set(taker, s);
  });
  return Array.from(map.entries())
    .map(([taker, s]) => ({
      taker, total: s.total, wrong: s.wrong, stale: s.stale, branches: Array.from(s.branches),
      share: denials.length ? Math.round((s.total / denials.length) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total || a.taker.localeCompare(b.taker, 'ar'));
};
