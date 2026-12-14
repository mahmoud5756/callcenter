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
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    className={fullScreen ? 'loading-screen' : compact ? 'loading-inline loading-inline-compact' : 'loading-inline'}
  >
    <span className="loading-orbit" aria-hidden="true">
      <span className="loading-orbit-core" />
      <span className="loading-orbit-dot" />
    </span>
    <span className="loading-copy">
      <span className="loading-label">{label}</span>
      {detail && <span className="loading-detail">{detail}</span>}
    </span>
    {fullScreen && <span className="loading-brand">BOBWICH <i>·</i> خدمة العملاء</span>}
  </div>
);
