import { supabase } from './supabase';
import { OrderStatus, QueueActivationMode, QueueFileActivation } from '../types';

const defaultStatuses: OrderStatus[] = ['pending', 'in_progress', 'callback_requested', 'no_answer', 'unavailable', 'not_reached'];

export const transformQueueActivation = (row: any): QueueFileActivation => ({
  id: row.id,
  importedFileId: row.imported_file_id,
  branchName: row.branch_name || undefined,
  mode: row.mode === 'auto' || row.mode === 'stopped' ? row.mode : 'manual',
  startedAt: row.started_at || row.created_at || new Date().toISOString(),
  endedAt: row.ended_at || undefined,
  activatedBy: row.activated_by || undefined,
  allowedStatuses: Array.isArray(row.allowed_statuses) && row.allowed_statuses.length ? row.allowed_statuses : defaultStatuses,
  allowedUserIds: Array.isArray(row.allowed_user_ids) ? row.allowed_user_ids : [],
  priority: Number(row.priority || 0),
  durationMinutes: row.duration_minutes == null ? undefined : Number(row.duration_minutes),
  createdAt: row.created_at || new Date().toISOString(),
});

export const listQueueActivations = async (): Promise<{ data: QueueFileActivation[]; error?: string }> => {
  const { data, error } = await supabase.from('queue_file_activations').select('*').order('priority', { ascending: false }).order('started_at', { ascending: false });
  if (error) return { data: [], error: error.message };
  return { data: (data || []).map(transformQueueActivation) };
};

export const createQueueActivation = async (input: {
  importedFileId: string;
  branchName?: string;
  mode: Exclude<QueueActivationMode, 'stopped'>;
  allowedStatuses?: OrderStatus[];
  allowedUserIds?: string[];
  priority?: number;
  durationMinutes?: number;
  activatedBy?: string;
}) => {
  const { data, error } = await supabase.from('queue_file_activations').insert({
    imported_file_id: input.importedFileId,
    branch_name: input.branchName || null,
    mode: input.mode,
    allowed_statuses: input.allowedStatuses?.length ? input.allowedStatuses : defaultStatuses,
    allowed_user_ids: input.allowedUserIds || [],
    priority: input.priority || 0,
    duration_minutes: input.durationMinutes || null,
    activated_by: input.activatedBy || null,
  }).select().single();
  return error ? { success: false, error: error.message } : { success: true, activation: transformQueueActivation(data) };
};

export const stopQueueActivation = async (id: string, userId?: string) => {
  const { error } = await supabase.from('queue_file_activations').update({ mode: 'stopped', ended_at: new Date().toISOString(), activated_by: userId || null }).eq('id', id);
  return error ? { success: false, error: error.message } : { success: true };
};

export const isActivationLive = (activation: QueueFileActivation, now = Date.now()) => {
  if (activation.mode === 'stopped' || activation.endedAt) return false;
  if (activation.durationMinutes && new Date(activation.startedAt).getTime() + activation.durationMinutes * 60000 <= now) return false;
  return true;
};

export const queueActivationDefaultStatuses = defaultStatuses;
