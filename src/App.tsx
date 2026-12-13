import { useEffect, useState, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import type { AppRoute, EventCategory } from './types/index.ts';
import { parseCategoryParam } from './config/categoryTheme.ts';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { FavoritesProvider } from './context/FavoritesContext.tsx';
import { Navbar } from './components/Navbar.tsx';
import { ToastBanner, type ToastMessage } from './components/ToastBanner.tsx';
import { VoiceAssistantDrawer } from './components/VoiceAssistantDrawer.tsx';
import { ChatAssistantDrawer } from './components/ChatAssistantDrawer.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { EventsPage } from './pages/EventsPage.tsx';
import { EventDetailPage } from './pages/EventDetailPage.tsx';
import { StudentDashboard } from './pages/StudentDashboard.tsx';
import { AdminDashboard } from './pages/AdminDashboard.tsx';
import { AdminPortalPage } from './pages/AdminPortalPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';

function getInitialCategory(): EventCategory | 'All' {
  if (typeof window === 'undefined') return 'All';
  const params = new URLSearchParams(window.location.search);
  return parseCategoryParam(params.get('category'));
}

function getInitialRoute(): AppRoute {
  if (typeof window !== 'undefined') {
    if (window.location.hash.startsWith('#/admin')) {
      return { name: 'admin-portal' };
    }
    if (window.location.pathname === '/events') {
      return { name: 'events', category: getInitialCategory() };
    }
  }
  return { name: 'home' };
}

function CampusPulseApp() {
  const { user, isAuthReady, logout } = useAuth();
  const [route, setRoute] = useState<AppRoute>(getInitialRoute);
  const [selectedCategory, setSelectedCategory] = useState<EventCategory | 'All'>(getInitialCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [activeAssistant, setActiveAssistant] = useState<'none' | 'chat' | 'voice'>('none');

  const showToast = useCallback((nextToast: ToastMessage) => {
    setToast(nextToast);
  }, []);

  const handleVoiceDataUpdated = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  // Auto-dismiss notifications after 4.5 seconds
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    if (nextRoute.name === 'events' && nextRoute.category) {
      setSelectedCategory(nextRoute.category);
    }
    if (typeof window !== 'undefined') {
      if (nextRoute.name === 'admin-portal') {
        window.history.pushState(null, '', '/#/admin');
      } else if (nextRoute.name === 'events') {
        const cat = nextRoute.category ?? 'All';
        const nextUrl =
          cat !== 'All' ? `/events?category=${cat.toLowerCase()}` : '/events';
        if (window.location.pathname + window.location.search !== nextUrl) {
          window.history.pushState(null, '', nextUrl);
        }
      } else if (nextRoute.name === 'home') {
        if (window.location.pathname !== '/' || window.location.hash) {
          window.history.pushState(null, '', '/');
        }
      } else if (window.location.hash) {
        window.history.replaceState(null, '', '/');
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Support browser back/forward navigation with ?category= synced
  useEffect(() => {
    const handlePopState = () => {
      const nextCat = getInitialCategory();
      setSelectedCategory(nextCat);
      setRoute(getInitialRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleEventsCategoryChange = useCallback((nextCategory: EventCategory | 'All') => {
    setSelectedCategory(nextCategory);
    if (typeof window !== 'undefined' && window.location.pathname === '/events') {
      const nextUrl =
        nextCategory !== 'All'
          ? `/events?category=${nextCategory.toLowerCase()}`
          : '/events';
      window.history.replaceState(null, '', nextUrl);
    }
  }, []);

  const handleLogout = useCallback(() => {
    void logout();
    setRoute({ name: 'home' });
    showToast({ type: 'success', text: 'You have been logged out.' });
  }, [logout, showToast]);

  const renderPage = () => {
    if (!isAuthReady) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
          Loading CampusPulse...
        </div>
      );
    }

    switch (route.name) {
      case 'home':
        return (
          <HomePage
            key={`home-${dataVersion}`}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onNavigate={navigate}
          />
        );

      case 'events':
        return (
          <EventsPage
            key={`events-${dataVersion}`}
            initialCategory={route.category || selectedCategory || 'All'}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onCategoryChange={handleEventsCategoryChange}
            onNavigate={navigate}
          />
        );

      case 'event-detail':
        return (
          <EventDetailPage
            key={`detail-${route.eventId}-${dataVersion}`}
            eventId={route.eventId}
            onNavigate={navigate}
            onToast={showToast}
          />
        );

      case 'dashboard':
        if (!user) {
          return (
            <AuthPage
              initialMode="login"
              onNavigate={navigate}
              onToast={showToast}
            />
          );
        }
        return user.role === 'admin' ? (
          <AdminDashboard
            key={`admin-${dataVersion}`}
            onNavigate={navigate}
            onToast={showToast}
          />
        ) : (
          <StudentDashboard
            key={`student-${dataVersion}`}
            onNavigate={navigate}
            onToast={showToast}
          />
        );

      case 'admin-portal':
        return (
          <AdminPortalPage
            key={`admin-portal-${dataVersion}`}
            onNavigate={navigate}
            onToast={showToast}
          />
        );

      case 'auth':
        return (
          <AuthPage
            initialMode={route.mode || 'login'}
            redirectEventId={route.redirectEventId}
            onNavigate={navigate}
            onToast={showToast}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Navbar
        currentRoute={route}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        dataVersion={dataVersion}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
      <main className="flex-1">{renderPage()}</main>
      <ChatAssistantDrawer
        isOpen={activeAssistant === 'chat'}
        hideLauncher={activeAssistant !== 'none'}
        onOpen={() => setActiveAssistant('chat')}
        onClose={() => setActiveAssistant('none')}
        onNavigate={navigate}
      />
      <VoiceAssistantDrawer
        isOpen={activeAssistant === 'voice'}
        hideLauncher={activeAssistant !== 'none'}
        onOpen={() => setActiveAssistant('voice')}
        onClose={() => setActiveAssistant('none')}
        onDataUpdated={handleVoiceDataUpdated}
      />
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <FavoritesProvider>
        <CampusPulseApp />
      </FavoritesProvider>
    </AuthProvider>
  );
}
