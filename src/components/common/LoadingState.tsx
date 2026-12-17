import React from 'react';

interface LoadingStateProps {
  label?: string;
  detail?: string;
  fullScreen?: boolean;
  compact?: boolean;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = 'جاري التحميل…',
  detail,
  fullScreen = false,
  compact = false,
}) => fullScreen ? (
  <div role="status" aria-live="polite" aria-label={label} className="boot-screen">
    <div className="boot-card">
      <span className="boot-logo-wrap" aria-hidden="true">
        <span className="boot-ring" />
        <img src="/logo.png" alt="" className="boot-logo" width={84} height={84} />
      </span>
      <div className="boot-title">{label}</div>
      {detail && <div className="boot-detail">{detail}</div>}
      <span className="boot-bar" aria-hidden="true"><i /></span>
    </div>
    <div className="boot-brand">BOBWICH <i>·</i> خدمة العملاء</div>
  </div>
) : (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    className={compact ? 'loading-inline loading-inline-compact' : 'loading-inline'}
  >
    <span className="loading-orbit" aria-hidden="true">
      <span className="loading-orbit-core" />
      <span className="loading-orbit-dot" />
    </span>
    <span className="loading-copy">
      <span className="loading-label">{label}</span>
      {detail && <span className="loading-detail">{detail}</span>}
    </span>
  </div>
);
