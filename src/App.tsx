import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { StatsBar } from './components/StatsBar';
import { WhyUs } from './components/WhyUs';
import { CollegeTemplateFeature } from './components/CollegeTemplateFeature';
import { HowItWorks } from './components/HowItWorks';
import { ServicesSection } from './components/ServicesSection';
import { ReferralBanner } from './components/ReferralBanner';
import { PortfolioSection } from './components/PortfolioSection';
import { FAQSection } from './components/FAQSection';
import { Footer } from './components/Footer';
import { OrderFormModal } from './components/OrderFormModal';
import { CustomerAuthModal } from './components/CustomerAuthModal';
import { WhatsAppFloatingButton } from './components/WhatsAppFloatingButton';
import { BuildWebsiteSection } from './components/BuildWebsiteSection';
import { NfcStorefront } from './components/NfcStorefront';
import { GoldSparkCursor } from './components/GoldSparkCursor';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CamporaOrder, OrderFileUploadPayload } from './types';
import { api } from './services/api';
import { CheckCircle2, MessageCircle, Mail } from 'lucide-react';

// Screens that most visitors never open are loaded on demand to keep the first page fast.
const OrderTrackingView = lazy(() => import('./components/OrderTrackingView').then((m) => ({ default: m.OrderTrackingView })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminLogin = lazy(() => import('./components/AdminLogin').then((m) => ({ default: m.AdminLogin })));
const CustomerPortal = lazy(() => import('./components/CustomerPortal').then((m) => ({ default: m.CustomerPortal })));

declare global {
  interface Window {
    posthog?: {
      capture: (event: string, properties?: Record<string, unknown>) => void;
    };
  }
}

function AppContent() {
  const { user, isAdmin, isCustomer } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('home');
  const [isOrderModalOpen, setIsOrderModalOpen] = useState<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [selectedServiceForOrder, setSelectedServiceForOrder] = useState<string | undefined>(undefined);
  const [orders, setOrders] = useState<CamporaOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Record virtual page views without sending query strings or customer data.
  useEffect(() => {
    window.posthog?.capture('$pageview', {
      $current_url: `${window.location.origin}${window.location.pathname}`,
      page_name: currentTab,
    });
  }, [currentTab]);

  // Handle URL path routing and protect customer/admin pages
  useEffect(() => {
    const handleLocationRoute = () => {
      const path = (window.location.pathname || '').toLowerCase();
      const hash = (window.location.hash || '').toLowerCase();
      const combined = `${path} ${hash}`;

      // Admin route handling
      if (combined.includes('/admin') || combined.includes('admin-panel')) {
        setCurrentTab('admin');
        return;
      }

      // Protected customer pages
      const isProtectedCustomerRoute =
        combined.includes('/dashboard') ||
        combined.includes('/my-orders') ||
        combined.includes('/orders') ||
        combined.includes('/my-files') ||
        combined.includes('/files') ||
        combined.includes('/profile') ||
        combined.includes('/account') ||
        combined.includes('/customer-portal');

      if (isProtectedCustomerRoute) {
        if (isCustomer || isAdmin) {
          setCurrentTab('customer-portal');
        } else {
          // Unauthenticated visitor trying to access customer dashboard
          setCurrentTab('home');
          setIsAuthModalOpen(true);
        }
        return;
      }

      if (combined.includes('/nfc') || combined.includes('nfc-products')) {
        setCurrentTab('nfc');
      } else if (combined.includes('/services') || combined.includes('services')) {
        setCurrentTab('services');
      } else if (combined.includes('/build-website') || combined.includes('build-website')) {
        setCurrentTab('build-website');
      } else if (combined.includes('/pricing') || combined.includes('pricing')) {
        setCurrentTab('pricing');
      } else if (combined.includes('/how-it-works')) {
        setCurrentTab('how-it-works');
      } else if (combined.includes('/portfolio')) {
        setCurrentTab('portfolio');
      } else if (combined.includes('/faq')) {
        setCurrentTab('faq');
      } else if (combined.includes('/contact')) {
        setCurrentTab('contact');
      } else if (combined.includes('/tracking')) {
        setCurrentTab('tracking');
      }
    };

    handleLocationRoute();
    window.addEventListener('popstate', handleLocationRoute);
    window.addEventListener('hashchange', handleLocationRoute);
    return () => {
      window.removeEventListener('popstate', handleLocationRoute);
      window.removeEventListener('hashchange', handleLocationRoute);
    };
  }, [isCustomer, isAdmin]);

  // Sync orders from API when user logs in or on load
  const loadOrders = async () => {
    try {
      if (isAdmin) {
        const res = await api.getAdminOrders();
        if (res.orders) setOrders(res.orders);
      } else if (isCustomer) {
        const res = await api.getCustomerOrders();
        if (res.orders) setOrders(res.orders);
      }
    } catch {
      // Keep existing memory orders as fallback
    }
  };

  useEffect(() => {
    loadOrders();
  }, [isAdmin, isCustomer]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleOpenOrderModal = (serviceId?: string) => {
    if (!isCustomer && !isAdmin) {
      setSelectedServiceForOrder(serviceId);
      setIsAuthModalOpen(true);
      showToast('Please sign in before placing an order.');
      return;
    }
    setSelectedServiceForOrder(serviceId);
    setIsOrderModalOpen(true);
  };

  const handleNavigateTab = (tab: string) => {
    if (tab === 'login') {
      setIsAuthModalOpen(true);
      return;
    }

    if (tab === 'customer-portal' && !isCustomer && !isAdmin) {
      // Prompt customer authentication modal immediately
      setIsAuthModalOpen(true);
      return;
    }

    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOrderCreated = async (newOrder: CamporaOrder, uploadFiles: OrderFileUploadPayload[] = []): Promise<CamporaOrder> => {
    const res = await api.createOrder({
      ...newOrder,
      customerId: user?.id,
      customerEmail: user?.email,
    }, uploadFiles);
    setOrders((previous) => [res.order, ...previous]);
    setSelectedOrderId(res.order.id);
    setCurrentTab('customer-portal');
    showToast(`Order #${res.order.id} successfully saved.`);
    return res.order;
  };

  const handleUpdateOrderStatus = (orderId: string, updates: Partial<CamporaOrder>) => {
    setOrders((prev) =>
      prev.map((ord) => (ord.id === orderId ? { ...ord, ...updates } : ord))
    );
    showToast(`Order #${orderId} updated!`);
  };

  const activeOrdersCount = orders.filter((o) => o.status !== 'completed').length;

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Global Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-4 z-50 bg-[#171717] border border-[#D4A72C] text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 animate-bounce backdrop-blur-md">
          <CheckCircle2 className="w-4 h-4 text-[#35C759]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Bar */}
      <Header
        currentTab={currentTab}
        onSelectTab={handleNavigateTab}
        onOpenOrderModal={() => handleOpenOrderModal()}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        activeOrderCount={activeOrdersCount}
      />

      {/* Main Content Area */}
      <main className="flex-1">
        {currentTab === 'home' && (
          <>
            <Hero
              onExploreServices={() => setCurrentTab('services')}
              onOrderNow={() => handleOpenOrderModal()}
            />
            <StatsBar />
            <CollegeTemplateFeature onOrderWithTemplate={() => handleOpenOrderModal()} />
            <WhyUs />
            <ServicesSection
              onSelectService={(serviceId) => handleOpenOrderModal(serviceId)}
              onSelectCategory={(category) => category === 'website' ? handleNavigateTab('build-website') : undefined}
            />
            <HowItWorks onStartOrder={() => handleOpenOrderModal()} />
            <ReferralBanner
              onApplyCode={(code) => {
                showToast(`Referral code ${code} copied!`);
              }}
            />
            <PortfolioSection
              onOrderSimilar={() => {
                setCurrentTab('services');
              }}
            />
            <FAQSection />
          </>
        )}

        {currentTab === 'nfc' && <NfcStorefront user={user} onRequireLogin={() => setIsAuthModalOpen(true)} />}

        {(currentTab === 'services' || currentTab === 'pricing') && (
          <div className="pt-4">
            <ServicesSection
              onSelectService={(serviceId) => handleOpenOrderModal(serviceId)}
              onSelectCategory={(category) => category === 'website' ? handleNavigateTab('build-website') : undefined}
            />
            <CollegeTemplateFeature onOrderWithTemplate={() => handleOpenOrderModal()} />
            <ReferralBanner
              onApplyCode={(code) => {
                showToast(`Referral code ${code} copied!`);
              }}
            />
          </div>
        )}

        {currentTab === 'build-website' && (
          <BuildWebsiteSection
            onRequireLogin={() => setIsAuthModalOpen(true)}
            onSubmitted={(order) => {
              setOrders((previous) => [order, ...previous]);
              showToast(`Website quote request ${order.id} saved. Continue on WhatsApp.`);
            }}
          />
        )}

        {currentTab === 'how-it-works' && (
          <div className="pt-4">
            <HowItWorks onStartOrder={() => handleOpenOrderModal()} />
            <CollegeTemplateFeature onOrderWithTemplate={() => handleOpenOrderModal()} />
            <WhyUs />
          </div>
        )}

        {currentTab === 'portfolio' && (
          <div className="pt-4">
            <PortfolioSection
              onOrderSimilar={() => handleOpenOrderModal()}
            />
          </div>
        )}

        {currentTab === 'faq' && (
          <div className="pt-4">
            <FAQSection />
          </div>
        )}

        {currentTab === 'contact' && (
          <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-8">
            <div className="space-y-3">
              <span className="px-3 py-1 rounded-full bg-[#D4A72C]/10 text-[#D4A72C] text-xs font-bold uppercase tracking-wider border border-[#D4A72C]/20">
                Direct Contact Desk
              </span>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-white">Get in Touch with CAMPORA</h1>
              <p className="text-zinc-400 text-sm max-w-xl mx-auto">
                Have a rush assignment, presentation emergency, or custom college project requirement? Reach our 6 AM – 12 AM support team immediately.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
              <a
                href="https://wa.me/917559225529?text=Hi%20CAMPORA%20Team%2C%20I%20need%20help%20with%20my%20college%20project"
                target="_blank"
                rel="noopener noreferrer"
                className="p-6 rounded-2xl bg-[#171717] border border-[#2A2A2A] hover:border-[#D4A72C] transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-white text-base">WhatsApp Support Desk</h3>
                <p className="text-xs text-zinc-400 mt-1">+91 75592 25529 (18 hrs daily: 6 AM – 12 AM)</p>
                <span className="inline-block mt-3 text-xs font-semibold text-[#D4A72C]">Chat with Us &rarr;</span>
              </a>

              <div className="p-6 rounded-2xl bg-[#171717] border border-[#2A2A2A]">
                <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center mb-4">
                  <Mail className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-white text-base">Official Email</h3>
                <a href="mailto:camporasupport@gmail.com" className="text-xs text-zinc-400 mt-1 inline-block hover:text-[#D4A72C] transition-colors">camporasupport@gmail.com</a>
                <span className="inline-block mt-3 text-xs text-zinc-500">Response within 30 minutes</span>
              </div>
            </div>
          </div>
        )}

        <Suspense fallback={<div className="py-24 text-center text-xs text-zinc-500" role="status">Loading…</div>}>
        {/* Customer Portal (Protected Route) */}
        {currentTab === 'customer-portal' && (
          isCustomer ? (
            <CustomerPortal
              onBackToHome={() => setCurrentTab('home')}
              onNewOrder={() => handleOpenOrderModal()}
            />
          ) : (
            <div className="py-20 text-center space-y-4">
              <h2 className="text-2xl font-bold text-white">Student Account Login Required</h2>
              <p className="text-xs text-zinc-400">Please sign in to view your orders, deliverables, and payment receipts.</p>
              <button
                onClick={() => setIsAuthModalOpen(true)}
                className="px-6 py-2.5 rounded-full bg-[#D4A72C] hover:bg-[#E5B93F] text-black font-bold text-xs shadow-lg"
              >
                Sign In / Register
              </button>
            </div>
          )
        )}

        {/* Admin Desk (Protected Route) */}
        {currentTab === 'admin' && (
          isAdmin ? (
            <AdminDashboard
              onCloseAdmin={() => setCurrentTab('home')}
            />
          ) : (
            <AdminLogin
              onSuccess={() => {
                setCurrentTab('admin');
                loadOrders();
              }}
              onBackToHome={() => setCurrentTab('home')}
            />
          )
        )}

        {/* Public Tracker */}
        {currentTab === 'tracking' && (
          <OrderTrackingView
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelectOrder={(id) => setSelectedOrderId(id)}
            onOpenNewOrderModal={() => handleOpenOrderModal()}
            onUpdateOrderStatus={handleUpdateOrderStatus}
          />
        )}
        </Suspense>
      </main>

      {/* Footer */}
      <Footer
        onSelectTab={handleNavigateTab}
        onOpenOrderModal={() => handleOpenOrderModal()}
        onOpenAdmin={() => {
          setCurrentTab('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {/* Subtle decorative gold spark cursor trail (desktop only) */}
      <GoldSparkCursor />

      {/* Floating WhatsApp Quick Action Button */}
      <WhatsAppFloatingButton />

      {/* Multi-Step Order Form Modal */}
      <OrderFormModal
        isOpen={isOrderModalOpen}
        onClose={() => setIsOrderModalOpen(false)}
        initialServiceId={selectedServiceForOrder}
        onOrderCreated={handleOrderCreated}
      />

      {/* Customer Authentication Modal */}
      <CustomerAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onNavigateToAdmin={() => {
          setIsAuthModalOpen(false);
          setCurrentTab('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onSuccess={() => {
          setCurrentTab('customer-portal');
          loadOrders();
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
