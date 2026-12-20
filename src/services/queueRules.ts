import type { Order } from '../types';

/**
 * One rule for "may this order still be called?" shared by the queue, the sidebar counters,
 * the "call next customer" button and the distribution screen.
 * An order whose shift file was closed (or whose file is unknown) is never part of live work.
 */
export const buildOpenFileIdSet = (files: Array<{ id: string; status?: string }>): Set<string> =>
  new Set(files.filter((f) => f.status !== 'closed').map((f) => f.id));

export const isOrderInOpenShift = (order: Pick<Order, 'importedFileId'>, openFileIds: Set<string>): boolean =>
  !order.importedFileId || openFileIds.has(order.importedFileId);

const ACTIONABLE = new Set(['pending', 'in_progress', 'callback_requested']);

/** Needs a call and is neither void, blocked, a wrong number, nor part of a closed shift. */
export const isOrderCallable = (
  order: Pick<Order, 'importedFileId' | 'status' | 'isVoid' | 'phoneInvalid' | 'feedbackBlocked'>,
  openFileIds: Set<string>
): boolean =>
  !order.isVoid &&
  !order.phoneInvalid &&
  !order.feedbackBlocked &&
  isOrderInOpenShift(order, openFileIds) &&
  ACTIONABLE.has(order.status);
