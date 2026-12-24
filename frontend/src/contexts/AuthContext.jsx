import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AuthContext } from '../hooks/useAuth';
import * as api from '../utils/api';
import { clearAnonymousLinks, getAnonymousLinks } from '../utils/anonymousLinks';

async function claimAnonymousLinks() {
    const links = getAnonymousLinks();
    if (links.length === 0) return;
    try {
        const { claimed } = await api.claimLinks(links);
        clearAnonymousLinks();
        if (claimed) toast.success(`Added ${claimed} earlier ${claimed === 1 ? 'link' : 'links'} to your account`);
    } catch {
        // Kept in this browser and tried again at the next login.
    }
}

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        localStorage.removeItem('authToken'); // v1 stored the session where any script could read it
        (async () => {
            try {
                const { user: current } = await api.getCurrentUser();
                if (current) await claimAnonymousLinks(); // after Google sends the browser back here
                setUser(current);
            } catch {
                // Shown as logged out. Pages report their own errors.
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    const signIn = (request, success) => async (email, password) => {
        try {
            const { user: signedIn } = await request(email, password);
            await claimAnonymousLinks();
            setUser(signedIn);
            toast.success(success);
            return true;
        } catch (error) {
            toast.error(api.errorMessage(error));
            return false;
        }
    };

    const refresh = async () => setUser((await api.getCurrentUser()).user);

    const logout = async () => {
        try {
            await api.logout();
            setUser(null);
            toast.success('Logged out');
        } catch (error) {
            toast.error(api.errorMessage(error));
        }
    };

    const value = {
        user, loading, logout, refresh, isAuthenticated: Boolean(user),
        login: signIn(api.login, 'Logged in'),
        register: signIn(api.register, 'Account created'),
    };
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
