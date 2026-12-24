import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import ErrorBoundary from './components/ErrorBoundary';
import Footer from './components/Footer';
import Header from './components/Header';
import Loading from './components/Loading';
import { useAuth } from './hooks/useAuth';
import Home from './pages/Home';
import Login from './pages/Login';
import NotFound from './pages/NotFound';
import Register from './pages/Register';

const ViewContent = lazy(() => import('./pages/ViewContent'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Success = lazy(() => import('./pages/Success'));
const MyLinks = lazy(() => import('./pages/MyLinks'));
const Ask = lazy(() => import('./pages/Ask'));
const ManageAccess = lazy(() => import('./pages/ManageAccess'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const Profile = lazy(() => import('./pages/Profile'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));

function RequireAuth() {
    const { isAuthenticated, loading } = useAuth();
    const location = useLocation();
    if (loading) return <Loading />;
    return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace state={{ from: location.pathname }} />;
}

export default function App() {
    return (
        <BrowserRouter>
            <Toaster
                position="top-right"
                toastOptions={{ duration: 4000, style: { background: '#1e293b', color: '#fff', border: '1px solid rgba(255, 255, 255, 0.1)' } }}
            />
            <Header />
            <main className="relative z-10 pt-20 min-h-[calc(100vh-5rem)]">
                <ErrorBoundary>
                <Suspense fallback={<Loading />}>
                    <Routes>
                        <Route path="/" element={<Home />} />
                        <Route path="/view/:id" element={<ViewContent />} />
                        <Route path="/success/:id" element={<Success />} />
                        <Route path="/privacy" element={<Privacy />} />
                        <Route path="/login" element={<Login />} />
                        <Route path="/register" element={<Register />} />
                        <Route path="/forgot-password" element={<ForgotPassword />} />
                        <Route path="/reset-password/:token" element={<ResetPassword />} />
                        <Route element={<RequireAuth />}>
                            <Route path="/my-links" element={<MyLinks />} />
                            <Route path="/my-links/:id/access" element={<ManageAccess />} />
                            <Route path="/verify-email/:token" element={<VerifyEmail />} />
                            <Route path="/ask" element={<Ask />} />
                            <Route path="/profile" element={<Profile />} />
                        </Route>
                        <Route path="*" element={<NotFound />} />
                    </Routes>
                </Suspense>
                </ErrorBoundary>
            </main>
            <Footer />
        </BrowserRouter>
    );
}
