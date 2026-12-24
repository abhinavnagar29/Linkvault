import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import GoogleButton from '../components/GoogleButton';
import { useAuth } from '../hooks/useAuth';
import { LogIn, Mail, Lock, Home, Sparkles } from 'lucide-react';

const GOOGLE_ERRORS = {
    google_expired: 'That sign-in took too long or was opened in another browser. Please try again.',
    google_cancelled: 'Google sign-in was cancelled.',
    google_unverified: 'Google has not confirmed the email on that account.',
    google_mismatch: 'This email is already connected to a different Google account.',
    use_password: 'An account with this email already exists. Log in with your password.',
};

export default function Login() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();
    const from = useLocation().state?.from || '/';
    const [params] = useSearchParams();
    const problem = params.get('error');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        const ok = await login(email, password);
        setLoading(false);
        if (ok) navigate(from);
    };

    return (
        <div className="min-h-screen flex items-center justify-center p-4 pt-24 relative z-10">
            <div className="w-full max-w-md animate-fade-in">
                <div className="glass rounded-3xl p-10 shadow-2xl border border-white/10 relative overflow-hidden">
                    {/* Decorative gradient */}
                    <div className="absolute top-0 right-0 w-48 h-48 bg-gradient-to-br from-primary-500/20 to-accent-500/20 blur-3xl" />

                    <div className="relative z-10">
                        <div className="text-center mb-8">
                            <div className="relative inline-block mb-4">
                                <div className="absolute inset-0 bg-gradient-to-r from-primary-500 to-accent-500 blur-xl opacity-50 animate-pulse-slow" />
                                <LogIn className="relative w-16 h-16 mx-auto text-primary-400" strokeWidth={1.5} />
                            </div>
                            <h1 className="text-3xl font-bold text-white mb-2">
                                Welcome Back
                            </h1>
                            <p className="text-gray-400 flex items-center justify-center gap-2">
                                <Sparkles className="w-4 h-4" />
                                Login to manage your links
                            </p>
                        </div>

                        {problem && <p role="alert" className="mb-5 p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300 text-sm">{GOOGLE_ERRORS[problem] ?? 'Google sign-in did not work. Please try again.'}</p>}
                        <form onSubmit={handleSubmit} className="space-y-5">
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-2">
                                    Email
                                </label>
                                <div className="relative">
                                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
                                    <input
                                        type="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className="w-full pl-11 pr-4 py-3.5 glass rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500 transition-all border border-white/5 focus:border-primary-500/50"
                                        placeholder="you@example.com"
                                        required
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-2">
                                    Password
                                </label>
                                <div className="relative">
                                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
                                    <input
                                        type="password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        className="w-full pl-11 pr-4 py-3.5 glass rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500 transition-all border border-white/5 focus:border-primary-500/50"
                                        placeholder="••••••••"
                                        required
                                        autoComplete="current-password"
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end">
                                <Link
                                    to="/forgot-password"
                                    className="text-sm text-primary-400 hover:text-primary-300 transition-colors"
                                >
                                    Forgot Password?
                                </Link>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full py-4 bg-gradient-to-r from-primary-600 to-accent-600 hover:from-primary-500 hover:to-accent-500 text-white font-bold rounded-xl shadow-lg shadow-primary-600/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-primary-600/50 hover:scale-[1.02]"
                            >
                                {loading ? (
                                    <span className="flex items-center justify-center gap-2">
                                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                        Logging in...
                                    </span>
                                ) : (
                                    'Login'
                                )}
                            </button>
                        </form>
                        <GoogleButton returnTo={from} />

                        <div className="mt-8 text-center space-y-4">
                            <p className="text-gray-400">
                                Don&apos;t have an account?{' '}
                                <Link to="/register" state={{ from }} className="text-primary-400 hover:text-primary-300 font-semibold transition-colors">
                                    Register
                                </Link>
                            </p>
                            <Link
                                to="/"
                                className="inline-flex items-center gap-2 text-gray-500 hover:text-gray-300 transition-colors text-sm"
                            >
                                <Home className="w-4 h-4" />
                                Back to Home
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
