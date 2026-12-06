import React from 'react';

export interface StatusDotProps {
  status: 'online' | 'busy' | 'offline' | 'error' | 'idle';
  pulse?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const StatusDot: React.FC<StatusDotProps> = ({
  status,
  pulse = false,
  size = 'md',
  className = '',
}) => {
  const colorMap = {
    online: 'bg-teal-500',
    busy: 'bg-amber-500',
    offline: 'bg-slate-400',
    error: 'bg-rose-500',
    idle: 'bg-indigo-400',
  };

  const sizeMap = {
    sm: 'h-1.5 w-1.5',
    md: 'h-2 w-2',
    lg: 'h-2.5 w-2.5',
  };

  return (
    <span className={`relative flex items-center justify-center shrink-0 ${sizeMap[size]} ${className}`}>
      {pulse && (
        <span
          className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping ${colorMap[status]}`}
        />
      )}
      <span className={`relative inline-flex rounded-full ${sizeMap[size]} ${colorMap[status]}`} />
    </span>
  );
};
