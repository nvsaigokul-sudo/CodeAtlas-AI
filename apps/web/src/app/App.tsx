import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { bootstrapSession, fetchAuthConfig } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/store';
import { LandingPage } from '@/features/landing/LandingPage';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  SettingsPage,
  VerifyEmailPage,
} from '@/features/auth/AuthPages';

// Route-level lazy loading keeps Landing initial JS bundle lean (PRD Section 22 <= 200 KB gzip)
const WorkspaceLayout = lazy(() =>
  import('@/features/workspace/WorkspaceLayout').then((m) => ({ default: m.WorkspaceLayout })),
);
const ReportTab = lazy(() =>
  import('@/features/report/ReportTab').then((m) => ({ default: m.ReportTab })),
);
const FlowchartTab = lazy(() =>
  import('@/features/flow/FlowchartTab').then((m) => ({ default: m.FlowchartTab })),
);
const RelationsTab = lazy(() =>
  import('@/features/relations/RelationsTab').then((m) => ({ default: m.RelationsTab })),
);
const ImprovementsTab = lazy(() =>
  import('@/features/improvements/ImprovementsTab').then((m) => ({ default: m.ImprovementsTab })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

function SessionInitializer() {
  const setSession = useWorkspaceStore((s) => s.setSession);
  const setSessionReady = useWorkspaceStore((s) => s.setSessionReady);
  const setGoogleClientId = useWorkspaceStore((s) => s.setGoogleClientId);

  useEffect(() => {
    bootstrapSession()
      .then((sess) => {
        setSession(sess);
        if (sess.googleClientId) {
          setGoogleClientId(sess.googleClientId);
        }
      })
      .catch(() => {
        setSessionReady(true);
        fetchAuthConfig()
          .then((cfg) => {
            if (cfg.googleClientId) setGoogleClientId(cfg.googleClientId);
          })
          .catch(() => {});
      });
  }, [setSession, setSessionReady, setGoogleClientId]);
  return null;
}

function RouteFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B1020] text-sm text-[#9AA6BF]">
      Loading workspace…
    </div>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <SessionInitializer />
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/settings" element={<SettingsPage />} />

              <Route path="/a/:analysisId" element={<WorkspaceLayout />}>
                <Route index element={<Navigate to="report" replace />} />
                <Route path="report" element={<ReportTab />} />
                <Route path="flow" element={<FlowchartTab />} />
                <Route path="relations" element={<RelationsTab />} />
                <Route path="improvements" element={<ImprovementsTab />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </MotionConfig>
  );
}
