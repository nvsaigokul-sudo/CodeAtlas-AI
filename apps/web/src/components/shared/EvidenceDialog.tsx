import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileCode2, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface EvidencePayload {
  id: string;
  type: string;
  path: string;
  startLine: number;
  endLine: number;
  excerpt: string;
  parserFact: Record<string, unknown>;
  contentHash: string;
  permalink: string | null;
}

export function EvidenceDialog() {
  const activeEvidence = useWorkspaceStore((s) => s.activeEvidence);
  const closeEvidence = useWorkspaceStore((s) => s.closeEvidence);

  const { data, isLoading, error } = useQuery({
    queryKey: ['evidence', activeEvidence?.analysisId, activeEvidence?.evidenceId],
    enabled: Boolean(activeEvidence),
    queryFn: () =>
      apiRequest<EvidencePayload>(
        `/analyses/${activeEvidence!.analysisId}/evidence/${encodeURIComponent(activeEvidence!.evidenceId)}`,
      ),
  });

  return (
    <Dialog.Root open={Boolean(activeEvidence)} onOpenChange={(open) => !open && closeEvidence()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[#2A344D] bg-[#121829] p-5 text-[#E7ECF5] shadow-xl">
          <div className="flex items-start justify-between gap-4 border-b border-[#2A344D] pb-3">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
                <FileCode2 className="h-4 w-4 text-[#4F8CFF]" />
                <span>Verified Evidence</span>
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[#9AA6BF]">
                Source excerpt and parser metadata at the pinned commit SHA (secrets redacted).
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close evidence dialog">
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="mt-4 space-y-3">
            {isLoading && (
              <div className="space-y-2">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-32 w-full" />
              </div>
            )}

            {error && (
              <p className="rounded-[6px] border border-[#F87171]/40 bg-[#F87171]/10 p-3 text-sm text-[#F87171]">
                Could not load evidence record.
              </p>
            )}

            {data && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-mono text-[#E7ECF5]">
                    {data.path}:{data.startLine}-{data.endLine}
                  </div>
                  <span className="rounded-[6px] border border-[#2A344D] bg-[#1A2236] px-2 py-0.5 uppercase text-[#9AA6BF]">
                    {data.type} · {data.id}
                  </span>
                </div>

                <pre className="max-h-72 overflow-auto rounded-[6px] border border-[#2A344D] bg-[#0B1020] p-3 font-mono text-xs leading-relaxed text-[#E7ECF5] whitespace-pre-wrap break-words">
                  {data.excerpt}
                </pre>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[11px] text-[#9AA6BF]">
                    SHA-256: {data.contentHash.slice(0, 16)}
                  </span>
                  {data.permalink && (
                    <a
                      href={data.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F8CFF] hover:underline"
                    >
                      <span>Open on GitHub</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
