import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { lazy, Suspense, useEffect, useState } from 'react';
import { getCurrentUser, syncProfileFromApi } from '@/services/authService';
import { fetchServerTime } from '@/utils/authoritativeTime';
import { syncStreakWithServer } from '@/utils/storage';
import { syncFriendProfilesFromApi } from '@/utils/friends';

// Lazy load pages for better performance
const HomePage = lazy(() => import('@/pages/HomePage'));
const SavedWordsPage = lazy(() => import('@/pages/SavedWordsPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/RegisterPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const ProfilePage = lazy(() => import('@/pages/ProfilePage'));
const ExplorePage = lazy(() => import('@/pages/ExplorePage'));
const AdminPage = lazy(() => import('@/pages/AdminPage'));

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState(getCurrentUser());
  const location = useLocation();

  useEffect(() => {
    const handleAuthChange = () => setUser(getCurrentUser());
    window.addEventListener('visulingo_auth_changed', handleAuthChange);
    return () => window.removeEventListener('visulingo_auth_changed', handleAuthChange);
  }, []);

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}

function PublicAuthRoute({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState(getCurrentUser());

  useEffect(() => {
    const handleAuthChange = () => setUser(getCurrentUser());
    window.addEventListener('visulingo_auth_changed', handleAuthChange);
    return () => window.removeEventListener('visulingo_auth_changed', handleAuthChange);
  }, []);

  if (user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/'} replace />;
  }
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState(getCurrentUser());

  useEffect(() => {
    const handleAuthChange = () => setUser(getCurrentUser());
    window.addEventListener('visulingo_auth_changed', handleAuthChange);
    return () => window.removeEventListener('visulingo_auth_changed', handleAuthChange);
  }, []);

  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function App() {
  useEffect(() => {
    let lastUserId=getCurrentUser()?.id;
    const refresh=()=>{
      if(document.visibilityState==='hidden' || !getCurrentUser())return;
      void syncProfileFromApi().catch(()=>{});
      void syncFriendProfilesFromApi().catch(()=>{});
    };
    const authChanged=()=>{
      const id=getCurrentUser()?.id;
      if(id!==lastUserId){lastUserId=id;refresh();}
    };
    refresh();
    const timer=window.setInterval(refresh,30000);
    window.addEventListener('focus',refresh);
    window.addEventListener('visulingo_auth_changed',authChanged);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('visulingo_auth_changed',authChanged);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  useEffect(() => {
    // Initial NTP server time calibration & streak sync
    fetchServerTime().catch(() => {});
    syncStreakWithServer().catch(() => {});

    // Listen for anti-cheat tampering events
    const handleTamper = () => {
      console.warn('[Anti-Cheat Alert] Phát hiện thay đổi giờ bất thường trên thiết bị!');
    };
    window.addEventListener('visulingo_clock_tampered', handleTamper);
    return () => window.removeEventListener('visulingo_clock_tampered', handleTamper);
  }, []);

  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#0B0F17] text-white font-medium">Loading...</div>}>
      <Routes>
        <Route path="/" element={<ProtectedRoute><HomePage /></ProtectedRoute>} />
        <Route path="/saved" element={<ProtectedRoute><SavedWordsPage /></ProtectedRoute>} />
        <Route path="/explore" element={<ProtectedRoute><ExplorePage /></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
        <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />

        <Route path="/login" element={<PublicAuthRoute><LoginPage /></PublicAuthRoute>} />
        <Route path="/register" element={<PublicAuthRoute><RegisterPage /></PublicAuthRoute>} />

        {/* 404 fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default App;
