import { useMemo } from 'react';
import { useApp } from '../../context/AppContext';

/** Branches the current user may see: employees = their assigned branches, manager/admin = every known branch. */
export const useBranchOptions = (): { branches: string[]; isManager: boolean } => {
  const { currentUser, allOrders, users } = useApp();
  const isManager = currentUser?.role === 'admin' || currentUser?.role === 'manager';
  const branches = useMemo(() => {
    const own = (currentUser?.assignedBranches || []).map((b) => b.trim()).filter(Boolean);
    if (!isManager) return Array.from(new Set(own)).sort((a, b) => a.localeCompare(b, 'ar'));
    const set = new Set<string>(own);
    allOrders.forEach((o) => o.branchName && set.add(o.branchName.trim()));
    users.forEach((u) => (u.assignedBranches || []).forEach((b) => set.add(b.trim())));
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [currentUser, allOrders, users, isManager]);
  return { branches, isManager };
};
