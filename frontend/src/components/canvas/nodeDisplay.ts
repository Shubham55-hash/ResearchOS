export function nodeStatusLabel(status?: string): string | undefined {
  const value = status?.trim().toLowerCase();
  if (!value || ['active', 'confirmed', 'verified'].includes(value)) return undefined;
  if (value === 'proposed') return 'Awaiting approval';
  if (value === 'approved') return 'Ready to run';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function nodeSource(type: string, source?: string): string | undefined {
  if (type === 'result' && source?.startsWith('CPU Run (')) return undefined;
  return source?.trim() || undefined;
}

export function nodeRunId(metadata?: Record<string, unknown>): string | undefined {
  return typeof metadata?.run_id === 'string' && metadata.run_id ? metadata.run_id : undefined;
}
