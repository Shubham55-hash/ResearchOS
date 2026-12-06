import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { CanvasNodeResponse } from '../../types/api';

interface ResearchProgressBarProps {
  nodes: CanvasNodeResponse[];
}

export const ResearchProgressBar: React.FC<ResearchProgressBarProps> = ({ nodes }) => {
  const types = new Set(nodes.map((n) => n.node_type));

  const stages = [
    {
      id: 'collect',
      label: 'Collect',
      done: types.has('paper') || types.has('webpage') || types.has('dataset'),
    },
    {
      id: 'understand',
      label: 'Understand',
      done: types.has('question') || types.has('evidence') || types.has('note'),
    },
    {
      id: 'hypothesize',
      label: 'Hypothesize',
      done: types.has('hypothesis'),
    },
    {
      id: 'experiment',
      label: 'Experiment',
      done: types.has('experiment'),
    },
    {
      id: 'evaluate',
      label: 'Evaluate',
      done: types.has('result') || types.has('failure') || types.has('fix'),
    },
  ];

  return (
    <div
      aria-label="Research Progress"
      className="flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-2xs text-[11px]"
    >
      {stages.map((stage, idx) => (
        <React.Fragment key={stage.id}>
          <div
            className={`flex items-center gap-1 font-medium ${
              stage.done ? 'text-teal-700' : 'text-slate-400'
            }`}
          >
            {stage.done ? (
              <CheckCircle2 className="h-3 w-3 text-teal-600 shrink-0" />
            ) : (
              <Circle className="h-3 w-3 text-slate-300 shrink-0" />
            )}
            <span>{stage.label}</span>
          </div>
          {idx < stages.length - 1 && <span className="text-slate-300">&rarr;</span>}
        </React.Fragment>
      ))}
    </div>
  );
};
