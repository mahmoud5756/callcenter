import { supabase } from './supabase';
import { Order, Problem, QueueFileActivation, CustomerCall } from '../types';

export interface QueueActivationDailyReport {
  reportDate: string;
  activationId: string;
  importedFileId: string;
  branchName?: string;
  totalOrders: number;
  contacted: number;
  tamam: number;
  problems: number;
  noAnswer: number;
  unavailable: number;
  callbacks: number;
  notReached: number;
  remaining: number;
  attempts: number;
  employees: number;
}

export interface QueueActivationNotification {
  id?: string;
  activationId?: string;
  importedFileId?: string;
  notificationType: 'backlog' | 'activation_expired' | 'activation_stopped' | 'shift_closed' | 'daily_summary';
  severity: 'info' | 'warning' | 'critical' | 'success';
  title: string;
  message: string;
  createdAt: string;
  readBy?: string[];
}

export const todayIso = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const calculateActivationReport = (activation: QueueFileActivation, orders: Order[], calls: CustomerCall[], problems: Problem[], date = todayIso()): QueueActivationDailyReport => {
  const scopedOrders = orders.filter((order) => order.importedFileId === activation.importedFileId && (!activation.branchName || order.branchName === activation.branchName));
  const ids = new Set(scopedOrders.map((order) => order.id));
  const scopedCalls = calls.filter((call) => ids.has(call.orderId) && call.createdAt.slice(0, 10) === date);
  const scopedProblems = problems.filter((problem) => ids.has(problem.orderId));
  const count = (statuses: string[]) => scopedOrders.filter((order) => statuses.includes(order.status)).length;
  const contacted = count(['contacted_tamam', 'contacted_problem']);
  const remaining = scopedOrders.filter((order) => ['pending', 'in_progress', 'callback_requested', 'no_answer', 'unavailable', 'not_reached'].includes(order.status)).length;
  return {
    reportDate: date,
    activationId: activation.id,
    importedFileId: activation.importedFileId,
    branchName: activation.branchName,
    totalOrders: scopedOrders.length,
    contacted,
    tamam: count(['contacted_tamam']),
    problems: Math.max(scopedProblems.length, count(['contacted_problem'])),
    noAnswer: count(['no_answer']),
    unavailable: count(['unavailable']),
    callbacks: count(['callback_requested']),
    notReached: count(['not_reached']),
    remaining,
    attempts: scopedCalls.length,
    employees: new Set(scopedCalls.map((call) => call.userId).filter(Boolean)).size,
  };
};

export const saveActivationDailyReport = async (report: QueueActivationDailyReport, userId?: string) => {
  let existingQuery = supabase.from('queue_activation_daily_reports').select('id').eq('report_date', report.reportDate).eq('activation_id', report.activationId);
  existingQuery = report.branchName ? existingQuery.eq('branch_name', report.branchName) : existingQuery.is('branch_name', null);
  const { data: existing, error: lookupError } = await existingQuery.maybeSingle();
  if (lookupError) return { success: false, error: lookupError.message };
  const payload = {
    report_date: report.reportDate,
    activation_id: report.activationId,
    imported_file_id: report.importedFileId,
    branch_name: report.branchName || null,
    report,
    generated_by: userId || null,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = existing?.id
    ? await supabase.from('queue_activation_daily_reports').update(payload).eq('id', existing.id).select('updated_at').single()
    : await supabase.from('queue_activation_daily_reports').insert(payload).select('updated_at').single();
  return error ? { success: false, error: error.message } : { success: true, savedAt: data?.updated_at };
};

export const listActivationDailyReports = async (from?: string, to?: string) => {
  let query = supabase.from('queue_activation_daily_reports').select('*').order('report_date', { ascending: false }).limit(100);
  if (from) query = query.gte('report_date', from);
  if (to) query = query.lte('report_date', to);
  const { data, error } = await query;
  return { data: (data || []).map((row: any) => row.report as QueueActivationDailyReport), error: error?.message };
};

export const listActivationNotifications = async () => {
  const { data, error } = await supabase.from('queue_activation_notifications').select('*').order('created_at', { ascending: false }).limit(50);
  return {
    data: (data || []).map((row: any): QueueActivationNotification => ({ id: row.id, activationId: row.activation_id || undefined, importedFileId: row.imported_file_id || undefined, notificationType: row.notification_type, severity: row.severity, title: row.title, message: row.message, createdAt: row.created_at, readBy: row.read_by || [] })),
    error: error?.message,
  };
};

export const createActivationNotification = async (notification: Omit<QueueActivationNotification, 'id' | 'createdAt'>) => {
  const { error } = await supabase.from('queue_activation_notifications').insert({
    activation_id: notification.activationId || null,
    imported_file_id: notification.importedFileId || null,
    notification_type: notification.notificationType,
    severity: notification.severity,
    title: notification.title,
    message: notification.message,
  });
  return error ? { success: false, error: error.message } : { success: true };
};

export const markActivationNotificationRead = async (id: string, userId: string, currentReadBy: string[] = []) => {
  const readBy = Array.from(new Set([...currentReadBy, userId]));
  const { error } = await supabase.from('queue_activation_notifications').update({ read_by: readBy }).eq('id', id);
  return error ? { success: false, error: error.message } : { success: true };
};
