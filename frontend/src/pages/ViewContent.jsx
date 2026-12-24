import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import GoogleButton from '../components/GoogleButton';
import { useAuth } from '../hooks/useAuth';
import { AlertCircle, Clock, Copy, Download, Eye, Flame, Lock } from 'lucide-react';
import CodeView from '../components/CodeView';
import Loading from '../components/Loading';
import { errorMessage, getLinkInfo, openLink, sendVerification } from '../utils/api';
import { copyToClipboard, formatExpiryTime, formatFileSize } from '../utils/helpers';

const Card = ({ children }) => (
    <div className="min-h-[80vh] flex items-center justify-center p-4">
        <div className="w-full max-w-md glass rounded-2xl p-8 shadow-2xl text-center animate-fade-in">{children}</div>
    </div>
);

export default function ViewContent() {
    const { id } = useParams();
    const { user, loading } = useAuth();
    if (loading) return <Loading />;
    return <Viewer key={`${id}|${user?.id}|${user?.emailVerified}`} id={id} />;
}

// Shown when opening needs a login, a confirmed email or an invitation that this visitor does not have.
function Gate({ id, reason, message, restricted }) {
    const { user, logout } = useAuth();
    const from = `/view/${id}`;
    const resend = () => sendVerification().then((r) => toast.success(r.message), (err) => toast.error(errorMessage(err)));
    const action = 'inline-block w-full py-3 btn-primary text-white font-semibold rounded-lg';
    return (
        <Card>
            <Lock className="w-14 h-14 mx-auto mb-4 text-primary-400" />
            <h1 className="text-2xl font-bold text-white mb-2">{restricted ? 'Shared with specific people' : 'Log in to open this'}</h1>
            <p className="text-gray-400 mb-6 break-words">{message}</p>
            {reason === 'login' && <><Link to="/login" state={{ from }} className={action}>Log in</Link><GoogleButton returnTo={from} /></>}
            {reason === 'verify' && <button type="button" onClick={resend} className={action}>Send confirmation email to {user?.email}</button>}
            {reason === 'not_invited' && <button type="button" onClick={logout} className={action}>Use another account</button>}
        </Card>
    );
}

// Opening uses up a view, so anything limited waits for a click. A reload then costs nothing.
const needsClick = (info) => !info.isOwner && (info.requiresPassword || info.isOneTime || info.viewsLeft !== null || info.placesLeft !== null);

function Viewer({ id }) {
    const [info, setInfo] = useState(null);
    const [content, setContent] = useState(null);
    const [error, setError] = useState(null);
    const [gate, setGate] = useState(null);
    const [password, setPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [opening, setOpening] = useState(false);

    const fail = (err) => (err.response?.data?.reason ? setGate({ ...err.response.data, message: errorMessage(err) }) : setError(errorMessage(err)));

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const link = await getLinkInfo(id);
                if (!active) return;
                setInfo(link);
                if (!needsClick(link)) {
                    const opened = await openLink(id);
                    if (active) setContent(opened);
                }
            } catch (err) {
                if (active) fail(err);
            }
        })();
        return () => { active = false; };
    }, [id]);

    const open = async (e) => {
        e.preventDefault();
        setOpening(true);
        setPasswordError('');
        try {
            setContent(await openLink(id, password || undefined));
        } catch (err) {
            if ([401, 429].includes(err.response?.status)) setPasswordError(errorMessage(err));
            else fail(err);
        } finally {
            setOpening(false);
        }
    };

    if (gate) return <Gate id={id} {...gate} />;
    if (error) {
        return (
            <Card>
                <AlertCircle className="w-14 h-14 mx-auto mb-4 text-red-400" />
                <h1 className="text-2xl font-bold text-white mb-2">Link unavailable</h1>
                <p className="text-gray-400 mb-6">{error}</p>
                <Link to="/" className="inline-block px-6 py-3 btn-primary text-white font-semibold rounded-lg">Create a new link</Link>
            </Card>
        );
    }

    if (info && !content && needsClick(info)) {
        const Icon = info.requiresPassword ? Lock : info.isOneTime ? Flame : Eye;
        return (
            <Card>
                <Icon className="w-14 h-14 mx-auto mb-4 text-primary-400" />
                <h1 className="text-2xl font-bold text-white mb-2">{info.requiresPassword ? 'Password protected' : info.isOneTime ? 'One-time link' : info.placesLeft !== null ? 'Limited places' : 'Limited views'}</h1>
                {!info.isOneTime && info.viewsLeft !== null && <p className="text-gray-400 mb-4">You can open this {info.viewsLeft === 1 ? 'one more time' : `${info.viewsLeft} more times`}.</p>}
                {info.placesLeft !== null && <p className="text-gray-400 mb-4">{info.placesLeft === 1 ? 'One more person can open this' : `${info.placesLeft} more people can open this`}. Opening it takes one place, and you can come back without taking another.</p>}
                {info.isOneTime && <p className="text-gray-400 mb-4">{info.restricted ? 'Whoever opens this first is the only person who sees it.' : 'This can be opened once.'} It is erased as soon as it is opened.</p>}
                <form onSubmit={open} className="space-y-4 mt-6">
                    {info.requiresPassword && (
                        <input
                            type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus
                            aria-label="Password" placeholder="Enter password" autoComplete="off"
                            className="w-full px-4 py-3 glass rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500"
                        />
                    )}
                    {passwordError && <p role="alert" className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm">{passwordError}</p>}
                    <button type="submit" disabled={opening} className="w-full py-3 btn-primary text-white font-semibold rounded-lg disabled:opacity-50">
                        {opening ? 'Opening…' : info.requiresPassword ? 'Unlock' : 'Open it now'}
                    </button>
                </form>
            </Card>
        );
    }

    if (!content) return <Loading />;
    return <Content content={content} />;
}

function Content({ content }) {
    const copy = () => copyToClipboard(content.content).then(() => toast.success('Copied'), () => toast.error('Could not copy'));

    return (
        <div className="max-w-3xl mx-auto p-4 py-10 animate-fade-in">
            <h1 className="text-3xl font-bold text-white mb-2 text-center break-words">
                {content.name || (content.type === 'text' ? 'Shared text' : 'Shared file')}
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-4 text-sm text-gray-400 mb-6">
                <span className="flex items-center gap-1"><Clock className="w-4 h-4" />{formatExpiryTime(content.expiresAt)}</span>
                <span className="flex items-center gap-1"><Eye className="w-4 h-4" />{content.viewerCount === null ? `${content.viewCount} ${content.viewCount === 1 ? 'view' : 'views'}` : `Opened by ${content.viewerCount} ${content.viewerCount === 1 ? 'person' : 'people'}`}</span>
                {content.isOneTime && <span className="flex items-center gap-1 text-amber-300"><Flame className="w-4 h-4" />One-time link</span>}
                {content.isOwner && <span>Your own visits are not counted</span>}
            </div>

            <div className="glass rounded-2xl p-5 sm:p-8 shadow-2xl">
                {content.type === 'text' ? (
                    <CodeView text={content.content}>
                        <button type="button" onClick={copy} className="flex items-center gap-2 px-4 py-2 glass-hover text-gray-200 rounded-lg text-sm">
                            <Copy className="w-4 h-4" /> Copy
                        </button>
                    </CodeView>
                ) : (
                    <div className="text-center">
                        <Download className="w-14 h-14 mx-auto mb-4 text-primary-400" />
                        <p className="text-xl font-semibold text-white mb-1 break-words">{content.fileName}</p>
                        <p className="text-gray-400 mb-6">
                            {formatFileSize(content.fileSize)}, downloaded {content.downloadCount} {content.downloadCount === 1 ? 'time' : 'times'}
                        </p>
                        <a href={content.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-8 py-3 btn-primary text-white font-semibold rounded-lg">
                            <Download className="w-5 h-5" /> Download
                        </a>
                        <p className="text-sm text-gray-400 mt-4">This button works for 5 minutes.</p>
                    </div>
                )}
                {content.isOneTime && !content.isOwner && (
                    <p className="mt-6 p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-300 text-sm text-center">
                        This link has now been used and cannot be opened again. {content.type === 'text' ? 'Copy anything you need before leaving.' : 'Download the file before leaving.'}
                    </p>
                )}
            </div>
        </div>
    );
}
