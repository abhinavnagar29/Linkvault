import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import { errorMessage, verifyEmail } from '../utils/api';

// Waits for a click, so an email scanner that opens links does not use up the token.
export default function VerifyEmail() {
    const { token } = useParams();
    const navigate = useNavigate();
    const { user, refresh } = useAuth();
    const [busy, setBusy] = useState(false);

    const confirm = async () => {
        setBusy(true);
        try {
            await verifyEmail(token);
            await refresh();
            toast.success('Email confirmed');
            navigate('/', { replace: true });
        } catch (error) {
            toast.error(errorMessage(error));
            setBusy(false);
        }
    };
    return (
        <div className="min-h-[70vh] flex items-center justify-center p-4">
            <div className="w-full max-w-md card-main rounded-3xl p-8 text-center">
                <h1 className="text-2xl font-bold text-white mb-3">Confirm your email</h1>
                <p className="text-gray-300 mb-6">You are logged in as <span className="break-all">{user.email}</span>. Continue only if this is your account.</p>
                <button type="button" onClick={confirm} disabled={busy} className="w-full py-3 btn-primary text-white rounded-xl font-semibold disabled:opacity-50">{busy ? 'Confirming…' : 'Confirm email'}</button>
            </div>
        </div>
    );
}
