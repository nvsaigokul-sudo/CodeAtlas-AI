import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface HistoryItem {
  analysisId: string;
  title: string;
  repoFullName: string;
  status: string;
  commitSha: string;
  createdAt: string;
}

export function HistorySidebar() {
  const { analysisId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useWorkspaceStore((s) => s.session);
  const sidebarOpen = useWorkspaceStore((s) => s.sidebarOpen);
  const setSidebarOpen = useWorkspaceStore((s) => s.setSidebarOpen);

  const [q, setQ] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setSidebarOpen]);

  const isUser = session?.kind === 'user';

  const { data } = useQuery({
    queryKey: ['history', q],
    enabled: isUser,
    queryFn: () =>
      apiRequest<{ items: HistoryItem[] }>(
        `/history${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`,
      ),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiRequest(`/history/${id}`, { method: 'PATCH', body: { title } }),
    onSuccess: () => {
      setEditingId(null);
      void queryClient.invalidateQueries({ queryKey: ['history'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/history/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, deletedId) => {
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      if (deletedId === analysisId) navigate('/');
    },
  });

  if (!sidebarOpen) return null;

  return (
    <aside
      aria-label="Analysis history"
      className="fixed inset-y-0 left-0 z-40 flex w-68 flex-col border-r border-[#E5E3DC] bg-[#F5F4EF] md:static md:z-auto md:w-64 md:shrink-0"
    >
      <div className="flex h-12 items-center justify-between border-b border-[#E5E3DC] px-3.5">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#525B65]">
          History
        </span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="New analysis">
            <Link to="/" aria-label="New analysis">
              <Plus className="h-4 w-4" />
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 md:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close history sidebar"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {!isUser ? (
        <div className="p-4 text-xs text-[#525B65]">
          <div className="rounded-[8px] border border-[#E5E3DC] bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
            <div className="flex items-center gap-1.5 font-semibold text-[#14171A]">
              <Clock className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>Guest Session</span>
            </div>
            <p className="mt-2 leading-relaxed text-[#525B65]">
              Guest analyses include all four views and PDF export, and expire automatically after
              24 hours. Sign in to save analyses permanently.
            </p>
            <div className="mt-3 flex gap-2">
              <Button variant="primary" size="sm" asChild>
                <Link to="/login">Log in</Link>
              </Button>
              <Button variant="secondary" size="sm" asChild>
                <Link to="/register">Sign up</Link>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="border-b border-[#E5E3DC] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#707A84]" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search history…"
                aria-label="Search analysis history"
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {(data?.items ?? []).length === 0 ? (
              <p className="px-2 py-8 text-center text-xs text-[#707A84]">No saved analyses yet.</p>
            ) : (
              data?.items.map((item) => {
                const active = item.analysisId === analysisId;
                return (
                  <div
                    key={item.analysisId}
                    className={`group rounded-[7px] border px-2.5 py-2 text-xs transition-colors ${
                      active
                        ? 'border-[#99F6E4] bg-white text-[#14171A] shadow-[0_1px_2px_rgba(17,24,39,0.04)]'
                        : 'border-transparent text-[#525B65] hover:bg-white/75 hover:text-[#14171A]'
                    }`}
                  >
                    {editingId === item.analysisId ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="h-7 text-xs"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={() =>
                            renameMutation.mutate({ id: item.analysisId, title: editTitle })
                          }
                          aria-label="Save title"
                        >
                          <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/a/${item.analysisId}/report`}
                          className="min-w-0 flex-1"
                          onClick={() => {
                            if (window.innerWidth < 768) setSidebarOpen(false);
                          }}
                        >
                          <div className="truncate font-medium text-[#14171A]">{item.title}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#707A84]">
                            <span className="uppercase">{item.status}</span>
                            <span>·</span>
                            <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                          </div>
                        </Link>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.analysisId);
                              setEditTitle(item.title);
                            }}
                            aria-label={`Rename ${item.title}`}
                            className="rounded p-1 text-[#707A84] hover:bg-[#F3F2EC] hover:text-[#14171A]"
                          >
                            <Edit3 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate(item.analysisId)}
                            aria-label={`Delete ${item.title}`}
                            className="rounded p-1 text-[#707A84] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </aside>
  );
}
