export type UserRole = 'admin' | 'manager' | 'customer_service';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  assignedBranches?: string[];
}

export interface Branch {
  id: string;
  name: string;
  code?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  altPhone?: string;
  createdAt: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  itemName: string;
  quantity: number;
  price: number;
}

export type OrderStatus =
  | 'pending'
  | 'in_progress'
  | 'contacted_tamam'
  | 'contacted_problem'
  | 'no_answer'
  | 'unavailable'
  | 'callback_requested'
  | 'not_reached';

export type VoidFollowUpStatus =
  | 'pending'
  | 'recovered'
  | 'resolved'
  | 'compensated'
  | 'no_answer'
  | 'escalated';

export interface Order {
  id: string;
  orderNumber: string;
  branchName: string;
  customerName: string;
  customerPhone: string;
  altPhone?: string;
  orderDate: string; // YYYY-MM-DD
  orderTime: string; // HH:MM
  totalAmount: number;
  subTotalAmount?: number;
  takerName?: string; // Cashier / POS order taker (NEVER customer name)
  /** Set when a saved phone correction replaced the number the cashier typed (customerPhone is then the corrected one). */
  originalPhone?: string;
  phoneCorrected?: boolean;
  /** The typed number was marked "not valid for this customer" and no correct number is known: never call it. */
  phoneInvalid?: boolean;
  /** The customer is on the feedback blocklist: never call him for feedback, even on new orders. */
  feedbackBlocked?: boolean;
  status: OrderStatus;
  isVoid: boolean; // SHORT VOID or VOID
  voidReason?: string;
  voidResponsible?: 'restaurant' | 'call_center' | 'courier' | 'customer';
  voidFollowUpStatus?: VoidFollowUpStatus;
  voidNotes?: string;
  voidFollowedUpAt?: string;
  voidFollowedUpByUserName?: string;
  replacementForOrderId?: string; // Linked void order if this is a Re-order
  replacementForOrderNumber?: string; // Human-readable number resolved from the linked void order
  assignedToUserId?: string;
  assignedToUserName?: string;
  assignedAt?: string;
  items: OrderItem[];
  importedFileId?: string;
  uploadId?: string;
  createdAt: string;
  
  // Algorithmic smart fields
  priorityScore?: number; // 0 - 100
  priorityLevel?: 'critical' | 'high' | 'medium' | 'normal';
  priorityReasons?: string[];
  customerRating?: number; // 1 to 5 stars
  
  // Agent conflict locking
  lockedByUserId?: string;
  lockedByUserName?: string;
  lockedAt?: string;
}

export interface BranchAnomaly {
  id: string;
  branchName: string;
  severity: 'critical' | 'warning' | 'info';
  anomalyType: 'high_void_rate' | 'cold_food_cluster' | 'missing_items_cluster' | 'delay_cluster' | 'high_complaint_rate';
  title: string;
  description: string;
  affectedOrdersCount: number;
  ratePercentage: number;
  recommendedAction: string;
  detectedAt: string;
}

export interface CallClick {
  id: string;
  orderId: string;
  customerPhone: string;
  userId: string;
  userName: string;
  protocol: 'tel' | 'sip';
  clickedAt: string;
}

export type CallResult =
  | 'tamam'
  | 'problem'
  | 'no_answer'
  | 'unavailable'
  | 'callback_requested';

export type ProblemSource = 'call_center' | 'restaurant';

export type CallCenterProblemType =
  | 'order_wrong'
  | 'item_wrong'
  | 'quantity_wrong'
  | 'address_wrong'
  | 'phone_wrong'
  | 'phone_stale'
  | 'note_missed'
  | 'unavailable_confirmed'
  | 'communication_issue'
  | 'other';

export type RestaurantProblemType =
  | 'item_missing'
  | 'item_wrong'
  | 'addon_missed'
  | 'removal_missed'
  | 'mismatched_order'
  | 'food_quality'
  | 'food_cold'
  | 'insufficient_quantity'
  | 'packaging_issue'
  | 'preparation_delay'
  | 'bill_issue'
  | 'other';

export type CompensationType =
  | 'free_item_next_order'
  | 'instant_replacement_delivery'
  | 'discount_percentage'
  | 'cash_refund'
  | 'wallet_credit'
  | 'verbal_apology'
  | 'custom'; // any admin-defined compensation (e.g. free delivery)

export type CompensationStatus =
  | 'pending_compensation'
  | 'compensated';

export interface CustomerCall {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  userId: string;
  userName: string;
  callResult: CallResult;
  notes?: string;
  problemSource?: ProblemSource;
  problemType?: string;
  problemDetails?: string;
  problemResolution?: 'resolved_on_call' | 'escalated_to_management';
  callDurationSeconds?: number;
  // Compensation
  hasCompensation?: boolean;
  compensationType?: CompensationType;
  compensationDetails?: string;
  compensationStatus?: CompensationStatus;
  createdAt: string;
}

export type ProblemStatus =
  | 'open'
  | 'escalated'
  | 'in_progress'
  | 'resolved_on_call'
  | 'pending_compensation'
  | 'compensated'
  | 'resolved'
  | 'closed';

/** Positive feedback from a caller who has no order in the system (guest). */
export interface InboundFeedback {
  id: string;
  phone: string;
  customerName: string;
  branchName: string;
  notes: string;
  agentName: string;
  createdAt: string;
}

/** A customer we never take feedback from (matched by normalized phone number). */
export interface FeedbackBlockEntry {
  id: string;
  phone: string;
  customerName: string;
  reason: string;
  addedByUserName: string;
  createdAt: string;
}

export interface Problem {
  id: string;
  callId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  branchName: string;
  source: ProblemSource;
  type: string;
  details: string;
  /** Cashier who took the order (resolved from the order / phone correction snapshot). */
  takerName?: string;
  /** The phone on this row belongs to somebody who never ordered; keep it out of phone-keyed customer histories. */
  customerPhoneInvalid?: boolean;
  status: ProblemStatus;
  isEscalated?: boolean;
  resolutionType?: 'resolved_on_call' | 'escalated_to_management';
  reportedByUserId: string;
  reportedByUserName: string;
  resolvedByUserId?: string;
  resolvedByUserName?: string;
  resolutionNotes?: string;
  resolvedAt?: string;
  createdAt: string;
  oldOrderNumber?: string;
  newOrderNumber?: string;

  // Customer Compensation Cycle Fields
  hasCompensation?: boolean;
  compensationType?: CompensationType;
  compensationDetails?: string;
  compensationStatus?: CompensationStatus;
  compensationPromisedAt?: string;
  compensationPromisedByUserId?: string;
  compensationPromisedByUserName?: string;
  compensationExecutedAt?: string;
  compensationExecutedByUserId?: string;
  compensationExecutedByUserName?: string;
  compensationAppliedOrderNumber?: string;
  compensationExecutionNotes?: string;
}

export type PhoneErrorReason = 'phone_wrong' | 'phone_stale';

/** A saved "customer says he never ordered" decision: wrong number -> (optional) correct number. */
export interface PhoneCorrection {
  id: string;
  orderId?: string;
  orderNumber?: string;
  branchName?: string;
  customerName: string;
  /** normalized number that was typed by mistake (belongs to someone else) */
  wrongPhone: string;
  /** normalized number the real customer gave; empty when he did not mention one */
  correctPhone?: string;
  reason: PhoneErrorReason;
  takerName?: string;
  reportedByUserName?: string;
  createdAt: string;
}

export interface ImportedFile {
  id: string;
  fileName: string;
  /** POS WORKING DATE; remains stable even when the file is uploaded later. */
  shiftDate?: string;
  /** Actual calendar date/time on which the file was uploaded. */
  uploadDate?: string;
  status?: 'open' | 'closed';
  closedAt?: string;
  closedByUserId?: string;
  importedByUserId: string;
  importedByUserName: string;
  totalRecords: number;
  validRecords: number;
  voidRecords: number;
  reorderRecords: number;
  importedAt: string;
}

export type QueueActivationMode = 'auto' | 'manual' | 'stopped';

export interface QueueFileActivation {
  id: string;
  importedFileId: string;
  branchName?: string;
  mode: QueueActivationMode;
  startedAt: string;
  endedAt?: string;
  activatedBy?: string;
  allowedStatuses: OrderStatus[];
  allowedUserIds: string[];
  priority: number;
  durationMinutes?: number;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  entity: string;
  entityId?: string;
  details: string;
  createdAt: string;
}

export interface AppSettings {
  callProtocol: 'tel' | 'sip';
  sipServerUrl?: string;
  agentLockTimeoutMinutes: number;
  /** Number of days of report delay accepted by the live call queue. */
  callCenterDelayDays: number;
  restaurantName: string;
}

export interface ClosingBucket {
  key: string;
  label: string;
  count: number;
  amount?: number;
}

/** Numbers frozen at month-closing time (used to compare months without reloading old rows). */
export interface MonthSnapshot {
  month: string; // YYYY-MM
  orders: { total: number; valid: number; voids: number; totalSales: number; voidAmount: number; avgOrderValue: number };
  calls: { total: number; ok: number; problem: number; noAnswer: number; unavailable: number; callback: number };
  contactedRate: number; // % of valid orders that got a call result
  problems: {
    total: number;
    open: number;
    resolved: number;
    escalated: number;
    callCenter: number;
    restaurant: number;
    avgResolutionHours: number;
    byType: ClosingBucket[];
  };
  compensation: { total: number; pending: number; applied: number; byType: ClosingBucket[] };
  voids: {
    total: number;
    resolved: number;
    pending: number;
    recovered: number;
    recoveryRate: number;
    byResponsible: ClosingBucket[];
    byReason: ClosingBucket[];
  };
  byBranch: Array<{ branch: string; orders: number; voids: number; problems: number; sales: number }>;
  byAgent: Array<{ agent: string; calls: number; problemsLogged: number }>;
}

export interface MonthlyClosing {
  id: string;
  month: string;
  status: 'closed';
  snapshot: MonthSnapshot;
  carriedOver: { openProblems: number; pendingVoids: number; pendingCompensations: number };
  notes?: string;
  closedByName: string;
  closedAt: string;
}
