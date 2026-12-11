import React from 'react';
import ReactDOM from 'react-dom';
import { MousePointer2 } from 'lucide-react';

interface VirtualCursorProps {
  x: number;
  y: number;
  clicking: boolean;
  hovering: boolean;
  visible: boolean;
  typingText?: string | null;
}

export const VirtualCursor: React.FC<VirtualCursorProps> = ({
  x,
  y,
  clicking,
  hovering,
  visible,
  typingText,
}) => {
  if (!visible || typeof document === 'undefined') return null;

  return ReactDOM.createPortal(
    <div
      data-testid="virtual-cursor"
      aria-hidden="true"
      className="fixed z-[9999] pointer-events-none transition-all duration-500 ease-out"
      style={{
        left: `${x}px`,
        top: `${y}px`,
        transform: `translate(-3px, -3px) scale(${hovering ? 1.12 : 1})`,
      }}
    >
      <div className="relative flex items-start gap-2">
        <div className="relative">
          <MousePointer2 className="h-6 w-6 text-teal-600 fill-teal-500 drop-shadow-md" />
          {hovering && !clicking && (
            <span className="absolute -left-1.5 -top-1.5 h-7 w-7 rounded-full border border-teal-400/70 bg-teal-400/15" />
          )}
          {clicking && (
            <span className="absolute -left-2.5 -top-2.5 h-9 w-9 rounded-full border-2 border-teal-500 animate-ping opacity-80" />
          )}
        </div>
        {typingText && (
          <div className="mt-4 px-2.5 py-1 rounded-lg bg-slate-900/90 text-white font-mono text-[11px] shadow-lg border border-teal-400/40 max-w-xs truncate">
            {typingText}
            <span className="inline-block w-1.5 h-3.5 bg-teal-400 ml-1 align-middle animate-pulse" />
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
