import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  HelpCircle,
  Info,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Facts, inferences, AI interpretation, and unknowns are visually distinct
 * by both label and icon (never color alone) with WCAG AA light-surface contrast.
 */
export function EvidenceOriginBadge({
  label,
  className,
}: {
  label: 'detected' | 'inferred' | 'ai_interpretation' | 'unknown';
  className?: string;
}) {
  const config = {
    detected: {
      text: 'Detected',
      icon: CheckCircle2,
      style: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
    },
    inferred: {
      text: 'Inferred',
      icon: GitBranch,
      style: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
    },
    ai_interpretation: {
      text: 'AI interpretation',
      icon: Sparkles,
      style: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
    },
    unknown: {
      text: 'Unknown',
      icon: HelpCircle,
      style: 'border-[#E5E3DC] bg-[#F3F2EC] text-[#525B65]',
    },
  }[label];

  const Icon = config.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-medium',
        config.style,
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{config.text}</span>
    </span>
  );
}

export function SeverityBadge({
  severity,
  className,
}: {
  severity: 'critical' | 'high' | 'medium' | 'low' | string;
  className?: string;
}) {
  const norm = severity.toLowerCase();
  const map: Record<string, { label: string; icon: typeof AlertOctagon; style: string }> = {
    critical: {
      label: 'Critical',
      icon: AlertOctagon,
      style: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
    },
    high: {
      label: 'High',
      icon: ShieldAlert,
      style: 'border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]',
    },
    medium: {
      label: 'Medium',
      icon: AlertTriangle,
      style: 'border-[#FDE68A] bg-[#FEFCE8] text-[#A16207]',
    },
    low: {
      label: 'Low',
      icon: Info,
      style: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
    },
  };
  const item = map[norm] ?? map.low!;
  const Icon = item.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
        item.style,
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{item.label}</span>
    </span>
  );
}
