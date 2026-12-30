import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { I18nProvider, useI18n } from './i18n';
import { AuthProvider } from './lib/auth';
import { ThemeProvider } from './lib/theme';
import { Header } from './components/layout/Header';
import { Footer } from './components/layout/Footer';
import { HomePage } from './pages/HomePage';
import { ProductPage } from './pages/ProductPage';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { AccountPage } from './pages/AccountPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { CourierPwaPage } from './pages/CourierPwaPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { SuperAdminPage } from './pages/SuperAdminPage';

function LocaleRouteSync() {
  const location = useLocation();
  const { locale, setLocale } = useI18n();

  useEffect(() => {
    if (location.pathname === '/ar' || location.pathname.startsWith('/ar/')) {
      if (locale !== 'ar') setLocale('ar');
    } else if (location.pathname === '/en' || location.pathname.startsWith('/en/')) {
      if (locale !== 'en') setLocale('en');
    }
  }, [location.pathname, locale, setLocale]);

  return null;
}

function AppRoutes() {
  return (
    <div className="min-h-screen flex flex-col">
      <LocaleRouteSync />
      <Header />
      <div className="flex-1">
        <Routes>
          {/* Storefront M2 Routes (root + /ar/* + /en/*) */}
          <Route path="/" element={<HomePage />} />
          <Route path="/ar" element={<HomePage />} />
          <Route path="/en" element={<HomePage />} />

          <Route path="/products/:slug" element={<ProductPage />} />
          <Route path="/ar/products/:slug" element={<ProductPage />} />
          <Route path="/en/products/:slug" element={<ProductPage />} />

          <Route path="/login" element={<LoginPage />} />
          <Route path="/ar/login" element={<LoginPage />} />
          <Route path="/en/login" element={<LoginPage />} />

          <Route path="/register" element={<RegisterPage />} />
          <Route path="/ar/register" element={<RegisterPage />} />
          <Route path="/en/register" element={<RegisterPage />} />

          <Route path="/account" element={<AccountPage />} />
          <Route path="/ar/account" element={<AccountPage />} />
          <Route path="/en/account" element={<AccountPage />} />

          {/* M3 Routes: Cart, Checkout & Order Tracking */}
          <Route path="/cart" element={<CartPage />} />
          <Route path="/ar/cart" element={<CartPage />} />
          <Route path="/en/cart" element={<CartPage />} />

          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/ar/checkout" element={<CheckoutPage />} />
          <Route path="/en/checkout" element={<CheckoutPage />} />

          <Route path="/track" element={<TrackOrderPage />} />
          <Route path="/ar/track" element={<TrackOrderPage />} />
          <Route path="/en/track" element={<TrackOrderPage />} />

          {/* M4 Route: Installable Courier PWA */}
          <Route path="/courier" element={<CourierPwaPage />} />
          <Route path="/ar/courier" element={<CourierPwaPage />} />
          <Route path="/en/courier" element={<CourierPwaPage />} />

          {/* M5 Routes: Store Owner Admin & Super Admin Governance */}
          <Route path="/admin" element={<AdminDashboardPage />} />
          <Route path="/ar/admin" element={<AdminDashboardPage />} />
          <Route path="/en/admin" element={<AdminDashboardPage />} />

          <Route path="/super-admin" element={<SuperAdminPage />} />
          <Route path="/ar/super-admin" element={<SuperAdminPage />} />
          <Route path="/en/super-admin" element={<SuperAdminPage />} />

          {/* Fallback */}
          <Route path="*" element={<HomePage />} />
        </Routes>
      </div>
      <Footer />
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <I18nProvider>
        <AuthProvider>
          <ThemeProvider>
            <AppRoutes />
          </ThemeProvider>
        </AuthProvider>
      </I18nProvider>
    </BrowserRouter>
  );
}

export default App;
