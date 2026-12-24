import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Link as LinkIcon, LogOut, MessageSquareText, User } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useConfig } from '../hooks/useConfig';
import Logo from './Logo';

const item = 'flex items-center gap-2 px-3 py-2 glass-hover text-gray-200 rounded-lg text-sm font-medium';

export default function Header() {
    const { user, logout, isAuthenticated } = useAuth();
    const config = useConfig();
    const navigate = useNavigate();
    const link = (to, Icon, label) => (
        <NavLink to={to} aria-label={label} className={({ isActive }) => `${item} ${isActive ? 'bg-white/10 text-white' : ''}`}>
            <Icon className="w-4 h-4" /><span className="hidden sm:inline">{label}</span>
        </NavLink>
    );

    return (
        <header className="fixed top-0 inset-x-0 z-50 glass">
            <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
                <Link to="/" className="flex items-center gap-3">
                    <Logo /><span className="text-xl font-bold text-white">LinkVault</span>
                </Link>
                <nav className="flex items-center gap-1 sm:gap-2">
                    {isAuthenticated ? (
                        <>
                            {link('/my-links', LinkIcon, 'My links')}
                            {config?.documentSearch && link('/ask', MessageSquareText, 'Ask')}
                            <NavLink to="/profile" aria-label="Profile" title={user.email} className={item}>
                                <User className="w-4 h-4" /><span className="hidden md:inline max-w-[160px] truncate">{user.email}</span>
                            </NavLink>
                            <button type="button" aria-label="Log out" onClick={async () => { await logout(); navigate('/'); }} className={`${item} hover:text-red-400`}>
                                <LogOut className="w-4 h-4" /><span className="hidden sm:inline">Log out</span>
                            </button>
                        </>
                    ) : (
                        <>
                            <Link to="/login" className={item}>Log in</Link>
                            <Link to="/register" className="px-4 py-2 btn-primary text-white text-sm font-semibold rounded-lg">Register</Link>
                        </>
                    )}
                </nav>
            </div>
        </header>
    );
}
