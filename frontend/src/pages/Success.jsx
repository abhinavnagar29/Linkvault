import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import toast from 'react-hot-toast';
import { Check, Copy, Trash2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { deleteLink, errorMessage } from '../utils/api';
import { forgetAnonymousLink, getAnonymousLinks } from '../utils/anonymousLinks';
import { copyToClipboard, shareUrl } from '../utils/helpers';

export default function Success() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { isAuthenticated } = useAuth();
    const [copied, setCopied] = useState(false);
    const url = shareUrl(id);
    const token = getAnonymousLinks().find((l) => l.id === id)?.token;

    const copy = async () => {
        try {
            await copyToClipboard(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error('Could not copy. Select the link and copy it yourself.');
        }
    };
    const remove = async () => {
        if (!window.confirm('Delete this link? This cannot be undone.')) return;
        try {
            await deleteLink(id, token);
            forgetAnonymousLink(id);
            toast.success('Link deleted');
            navigate('/');
        } catch (error) {
            toast.error(errorMessage(error));
        }
    };

    return (
        <div className="max-w-xl mx-auto p-4 py-10 animate-fade-in">
            <div className="text-center mb-8">
                <div className="w-16 h-16 bg-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4"><Check className="w-8 h-8 text-white" /></div>
                <h1 className="text-3xl font-bold text-white">Your link is ready</h1>
            </div>
            <div className="glass rounded-2xl p-6 sm:p-8 space-y-6">
                <div className="flex gap-2">
                    <input value={url} readOnly aria-label="Shareable link" onFocus={(e) => e.target.select()} className="flex-1 min-w-0 px-4 py-3 input-field rounded-lg" />
                    <button type="button" onClick={copy} className="flex items-center gap-2 px-5 py-3 btn-primary text-white font-medium rounded-lg">
                        {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}{copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
                <div className="w-fit mx-auto p-4 bg-white rounded-lg"><QRCodeSVG value={url} size={180} /></div>
                <p className="text-sm text-gray-400 text-center">
                    {isAuthenticated
                        ? <>You can find this link again in <Link to="/my-links" className="text-primary-300 hover:underline">My links</Link>.</>
                        : <>Save this link now. <Link to="/register" className="text-primary-300 hover:underline">Create an account</Link> in this browser to manage it later.</>}
                    {' '}If you set a password, send it separately.
                </p>
                <div className="flex justify-center gap-3">
                    <Link to="/" className="px-5 py-2.5 glass-hover text-gray-200 rounded-lg">Create another</Link>
                    {token && <button type="button" onClick={remove} className="flex items-center gap-2 px-5 py-2.5 glass-hover text-red-400 rounded-lg"><Trash2 className="w-4 h-4" /> Delete link</button>}
                </div>
            </div>
        </div>
    );
}
