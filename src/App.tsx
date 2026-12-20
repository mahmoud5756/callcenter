import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { AuthScreen } from './components/auth/AuthScreen';
import { ResetPasswordScreen } from './components/auth/ResetPasswordScreen';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { canAccessTab, usePermissionConfig } from './services/permissions';
import { CustomerCallModal } from './components/calls/CustomerCallModal';
import { InboundComplaintModal } from './components/complaints/InboundComplaintModal';
import { DashboardView } from './components/dashboard/DashboardView';
import { ShiftFilesView } from './components/shifts/ShiftFilesView';
import { CallQueueView } from './components/queue/CallQueueView';
import { OrdersListView } from './components/orders/OrdersListView';
import { VoidOrdersView } from './components/voids/VoidOrdersView';
import { ProblemManagementView } from './components/problems/ProblemManagementView';
import { ProblemEditView } from './components/problems/ProblemEditView';
import { CustomersView } from './components/customers/CustomersView';
import { CustomerAssignmentView } from './components/assignment/CustomerAssignmentView';
import { ReportsView } from './components/reports/ReportsView';
import { MonthlyClosingView } from './components/closing/MonthlyClosingView';
import { PosUploadView } from './components/upload/PosUploadView';
import { BranchReportView } from './components/branchreport/BranchReportView';
import { DayArchiveView } from './components/branchreport/DayArchiveView';
import { AuditLogsView } from './components/admin/AuditLogsView';
import { UsersSettingsView } from './components/admin/UsersSettingsView';
import { LoadingState } from './components/common/LoadingState';

const MainLayout: React.FC = () => {
  const { currentUser, activeTab, setActiveTab, authReady, recoveryMode, isLoadingData } = useApp();
  const [complaintOpen, setComplaintOpen] = useState(false);
  const permissionConfig = usePermissionConfig();

  // Route guard: never stay on a tab the current role may not open
  useEffect(() => {
    if (currentUser && !canAccessTab(currentUser, activeTab, permissionConfig)) {
      setActiveTab('dashboard');
    }
  }, [currentUser, activeTab, setActiveTab, permissionConfig]);

  if (!authReady) {
    return <LoadingState fullScreen label="جاري التحقق من الجلسة…" detail="بنجهّز دخولك بأمان" />;
  }

  if (recoveryMode) {
    return <ResetPasswordScreen />;
  }

  if (!currentUser) {
    return <AuthScreen />;
  }

  if (isLoadingData) {
    return <LoadingState fullScreen label="جاري تجهيز مساحة العمل…" detail="بنحمّل الطلبات والمكالمات والإعدادات" />;
  }

  const renderActiveView = () => {
    if (!canAccessTab(currentUser, activeTab, permissionConfig)) {
      return <DashboardView />;
    }
    switch (activeTab) {
      case 'dashboard':
        return <DashboardView />;
      case 'queue':
        return <CallQueueView scope="today" />;
      case 'shifts':
        return <ShiftFilesView />;
      case 'previous_pending':
        return <CallQueueView scope="previous" />;
      case 'orders':
        return <OrdersListView />;
      case 'voids':
        return <VoidOrdersView />;
      case 'problems':
        return <ProblemManagementView />;
      case 'problem_edit':
        return <ProblemEditView />;
      case 'customers':
        return <CustomersView />;
      case 'assignment':
        return <CustomerAssignmentView />;
      case 'reports':
        return <ReportsView />;
      case 'closing':
        return <MonthlyClosingView />;
      case 'import':
        return <PosUploadView />;
      case 'branchreport':
        return <BranchReportView />;
      case 'dayarchive':
        return <DayArchiveView />;
      case 'audit':
        return <AuditLogsView />;
      case 'settings':
        return <UsersSettingsView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-red-500 selection:text-white" dir="rtl">
      {/* Top Navigation */}
      <Navbar onNewComplaint={() => setComplaintOpen(true)} />

      {/* Main Workspace Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex flex-col lg:flex-row">
        {/* Navigation Sidebar */}
        <Sidebar />

        {/* Dynamic Content View Area */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 overflow-hidden">
          <div key={activeTab} className="animate-view-enter">{renderActiveView()}</div>
        </main>
      </div>

      {/* Global Active Call & Follow-up Modal */}
      <CustomerCallModal />

      {/* Inbound complaint (customer called in) */}
      <InboundComplaintModal open={complaintOpen} onClose={() => setComplaintOpen(false)} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <MainLayout />
      </AppProvider>
    </ErrorBoundary>
  );
}
