import { create } from 'zustand';
import type { SessionState } from './api';

interface WorkspaceStore {
  session: SessionState | null;
  sessionReady: boolean;
  googleClientId: string | null;
  setSession: (session: SessionState | null) => void;
  setSessionReady: (ready: boolean) => void;
  setGoogleClientId: (clientId: string | null) => void;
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
  sessionReady: false,
  googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || null,
  setSession: (session) =>
    set((prev) => ({
      session,
      sessionReady: true,
      googleClientId: session?.googleClientId || prev.googleClientId,
    })),
  setSessionReady: (sessionReady) => set({ sessionReady }),
  setGoogleClientId: (googleClientId) => set({ googleClientId }),
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 1280 : true,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  activeEvidence: null,
  openEvidence: (analysisId, evidenceId) => set({ activeEvidence: { analysisId, evidenceId } }),
  closeEvidence: () => set({ activeEvidence: null }),
}));
