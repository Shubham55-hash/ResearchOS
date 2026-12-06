import React from 'react';
import ReactDOM from 'react-dom';
import { MousePointer2 } from 'lucide-react';

interface VirtualCursorProps {
  x: number;
  y: number;
  clicking: boolean;
  hovering: boolean;
  visible: boolean;
}

export const VirtualCursor: React.FC<VirtualCursorProps> = ({
  x,
  y,
  clicking,
  hovering,
  visible,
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
      <div className="relative">
        <MousePointer2 className="h-6 w-6 text-teal-600 fill-teal-500 drop-shadow-md" />
        {hovering && !clicking && (
          <span className="absolute -left-1.5 -top-1.5 h-7 w-7 rounded-full border border-teal-400/70 bg-teal-400/15" />
        )}
        {clicking && (
          <span className="absolute -left-2.5 -top-2.5 h-9 w-9 rounded-full border-2 border-teal-500 animate-ping opacity-80" />
        )}
      </div>
    </div>,
    document.body
  );
};
