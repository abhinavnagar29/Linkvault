import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useConfig } from '../hooks/useConfig';
import { errorMessage, forgotPassword } from '../utils/api';

export default function ForgotPassword() {
    const config = useConfig();
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    const submit = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            setMessage((await forgotPassword(email)).message);
        } catch (error) {
            toast.error(errorMessage(error));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-[80vh] flex items-center justify-center p-4">
            <div className="w-full max-w-md card-main rounded-3xl p-8 text-center">
                <h1 className="text-3xl font-bold text-white mb-2">Forgot your password?</h1>
                {config?.emails === false ? (
                    <p className="text-gray-300 my-6">Password reset by email is not set up on this server.</p>
                ) : message ? (
                    <p role="status" className="my-6 p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-200">{message}</p>
                ) : (
                    <form onSubmit={submit} className="space-y-5 my-6">
                        <p className="text-gray-300">Enter your email and we will send you a reset link.</p>
                        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" placeholder="you@example.com" autoComplete="email" className="w-full px-4 py-3 input-field rounded-xl" />
                        <button type="submit" disabled={loading} className="w-full py-3 btn-primary text-white rounded-xl font-semibold disabled:opacity-50">{loading ? 'Sending…' : 'Send reset link'}</button>
                    </form>
                )}
                <Link to="/login" className="text-gray-300 hover:text-white text-sm">Back to log in</Link>
            </div>
        </div>
    );
}
