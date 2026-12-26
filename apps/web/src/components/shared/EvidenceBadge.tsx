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
 * PRD Section 10: Facts, inferences, AI interpretation, and unknowns
 * are visually distinct by LABEL AND ICON, never color alone.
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
      style: 'border-[#2DD4BF]/40 bg-[#2DD4BF]/10 text-[#2DD4BF]',
    },
    inferred: {
      text: 'Inferred',
      icon: GitBranch,
      style: 'border-[#4F8CFF]/40 bg-[#4F8CFF]/10 text-[#4F8CFF]',
    },
    ai_interpretation: {
      text: 'AI interpretation',
      icon: Sparkles,
      style: 'border-[#FACC15]/40 bg-[#FACC15]/10 text-[#FACC15]',
    },
    unknown: {
      text: 'Unknown',
      icon: HelpCircle,
      style: 'border-[#2A344D] bg-[#1A2236] text-[#9AA6BF]',
    },
  }[label];

  const Icon = config.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-xs font-medium',
        config.style,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
      style: 'border-[#F87171]/50 bg-[#F87171]/15 text-[#F87171]',
    },
    high: {
      label: 'High',
      icon: ShieldAlert,
      style: 'border-[#FB923C]/50 bg-[#FB923C]/15 text-[#FB923C]',
    },
    medium: {
      label: 'Medium',
      icon: AlertTriangle,
      style: 'border-[#FACC15]/50 bg-[#FACC15]/15 text-[#FACC15]',
    },
    low: {
      label: 'Low',
      icon: Info,
      style: 'border-[#60A5FA]/50 bg-[#60A5FA]/15 text-[#60A5FA]',
    },
  };
  const item = map[norm] ?? map.low!;
  const Icon = item.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide',
        item.style,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{item.label}</span>
    </span>
  );
}
