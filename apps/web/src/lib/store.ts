import { create } from 'zustand';
import type { SessionState } from './api';

interface WorkspaceStore {
  session: SessionState | null;
  setSession: (session: SessionState | null) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  activeEvidence: { analysisId: string; evidenceId: string } | null;
  openEvidence: (analysisId: string, evidenceId: string) => void;
  closeEvidence: () => void;
}

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  session: null,
  setSession: (session) => set({ session }),
  sidebarOpen: true,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  activeEvidence: null,
  openEvidence: (analysisId, evidenceId) => set({ activeEvidence: { analysisId, evidenceId } }),
  closeEvidence: () => set({ activeEvidence: null }),
}));
