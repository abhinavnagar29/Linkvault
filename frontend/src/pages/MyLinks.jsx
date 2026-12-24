import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Clock, Copy, Eye, File, FileText, Flame, Lock, QrCode, Trash2, Users } from 'lucide-react';
import Loading from '../components/Loading';
import { deleteLink, errorMessage, getMyLinks, setSearchable } from '../utils/api';
import { copyToClipboard, formatExpiryTime, formatFileSize, shareUrl } from '../utils/helpers';
import { viewSummary } from '../utils/views';

const SORTS = {
    newest: ['Newest', (a, b) => new Date(b.createdAt) - new Date(a.createdAt)],
    oldest: ['Oldest', (a, b) => new Date(a.createdAt) - new Date(b.createdAt)],
    expiring: ['Expiring soon', (a, b) => new Date(a.expiresAt) - new Date(b.expiresAt)],
    views: ['Most viewed', (a, b) => b.viewCount - a.viewCount],
};
const STATUS = { pending: 'Preparing…', processing: 'Preparing…', ready: 'Searchable' };
const title = (l) => l.name || l.fileName || 'Text';
const isWorking = (l) => l.indexStatus === 'pending' || l.indexStatus === 'processing';

export default function MyLinks() {
    const [links, setLinks] = useState(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [type, setType] = useState('all');
    const [sort, setSort] = useState('newest');

    const load = useCallback(() => getMyLinks()
        .then((d) => { setLinks(d.links); setError(''); })
        .catch((err) => setError(errorMessage(err))), []);
    useEffect(() => { load(); }, [load]);

    const working = links?.some(isWorking) ?? false;
    useEffect(() => {
        if (!working) return undefined;
        const timer = setInterval(load, 3000);
        return () => clearInterval(timer);
    }, [working, load]);

    if (error && !links) return <p role="alert" className="p-10 text-center text-red-300">{error}</p>;
    if (!links) return <Loading />;

    const text = query.trim().toLowerCase();
    const shown = links
        .filter((l) => type === 'all' || l.type === type)
        .filter((l) => !text || [l.name, l.fileName, l.preview].some((v) => v?.toLowerCase().includes(text)))
        .sort(SORTS[sort][1]);

    const copy = (l) => copyToClipboard(shareUrl(l.uniqueId)).then(() => toast.success('Link copied'), () => toast.error('Could not copy'));
    const remove = async (l) => {
        if (!window.confirm(`Delete "${title(l)}"? Anyone with the link loses access and this cannot be undone.`)) return;
        try {
            await deleteLink(l.uniqueId);
            setLinks((all) => all.filter((x) => x.uniqueId !== l.uniqueId));
            toast.success('Link deleted');
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };
    const toggleSearch = async (l) => {
        try {
            const change = await setSearchable(l.uniqueId, !l.searchable);
            setLinks((all) => all.map((x) => (x.uniqueId === l.uniqueId ? { ...x, ...change, indexError: null } : x)));
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };

    const field = 'px-4 py-3 input-field rounded-xl text-sm font-medium';
    return (
        <div className="max-w-5xl mx-auto p-4 py-10">
            <div className="flex items-baseline justify-between gap-4 mb-6">
                <h1 className="text-3xl font-bold text-white">My links</h1>
                {links.length > 0 && <span className="text-sm text-gray-400">{shown.length} of {links.length}</span>}
            </div>
            {links.length > 0 && (
                <div className="flex flex-col sm:flex-row gap-3 mb-6">
                    <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter links" placeholder="Filter by name or text" className={`${field} flex-1`} />
                    <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type" className={field}>
                        <option value="all">All types</option><option value="text">Text</option><option value="file">Files</option>
                    </select>
                    <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className={field}>
                        {Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </div>
            )}

            {shown.length === 0 ? (
                <div className="glass rounded-2xl p-12 text-center">
                    <p className="text-lg text-white mb-4">{links.length ? 'No links match' : 'You have no active links'}</p>
                    {links.length === 0 && <Link to="/" className="inline-block px-6 py-3 btn-primary text-white font-semibold rounded-lg">Create a link</Link>}
                </div>
            ) : (
                <ul className="space-y-3">
                    {shown.map((l) => {
                        const Icon = l.type === 'text' ? FileText : File;
                        return (
                            <li key={l.uniqueId} className="glass rounded-xl p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                                <div className="flex-1 min-w-0">
                                    <Link to={`/view/${l.uniqueId}`} className="flex items-center gap-2 text-white font-semibold hover:text-primary-300">
                                        <Icon className="w-5 h-5 text-primary-400 shrink-0" /><span className="truncate">{title(l)}</span>
                                    </Link>
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-400 mt-2">
                                        <span className="flex items-center gap-1"><Clock className="w-4 h-4" />{formatExpiryTime(l.expiresAt)}</span>
                                        <span className="flex items-center gap-1"><Eye className="w-4 h-4" />{viewSummary(l)}</span>
                                        <span>Created {new Date(l.createdAt).toLocaleDateString()}</span>
                                        {l.type === 'file' && <span>{formatFileSize(l.fileSize)}</span>}
                                        {l.hasPassword && <span className="flex items-center gap-1"><Lock className="w-4 h-4" />Password</span>}
                                        {l.isOneTime && <span className="flex items-center gap-1"><Flame className="w-4 h-4" />One-time</span>}
                                        {l.restricted && <span className="flex items-center gap-1"><Users className="w-4 h-4" />{l.recipientCount} {l.recipientCount === 1 ? 'person' : 'people'}</span>}
                                        {STATUS[l.indexStatus] && <span className="text-emerald-300">{STATUS[l.indexStatus]}</span>}
                                    </div>
                                    {l.indexStatus === 'failed' && <p className="text-sm text-amber-300 mt-2">Not searchable: {l.indexError}</p>}
                                </div>
                                <div className="flex flex-wrap items-center gap-1 shrink-0">
                                    <Link to={`/my-links/${l.uniqueId}/access`} className="px-3 py-2 glass-hover text-sm text-gray-200 rounded-lg">Manage access</Link>
                                    {(l.canSearch || l.searchable) && (
                                        <button type="button" onClick={() => toggleSearch(l)} className="px-3 py-2 glass-hover text-sm text-gray-200 rounded-lg">
                                            {l.searchable ? 'Turn off search' : 'Make searchable'}
                                        </button>
                                    )}
                                    <Link to={`/success/${l.uniqueId}`} aria-label="Show QR code" title="Show QR code" className="p-2 glass-hover text-gray-200 rounded-lg"><QrCode className="w-5 h-5" /></Link>
                                    <button type="button" onClick={() => copy(l)} aria-label="Copy link" title="Copy link" className="p-2 glass-hover text-gray-200 rounded-lg"><Copy className="w-5 h-5" /></button>
                                    <button type="button" onClick={() => remove(l)} aria-label="Delete link" title="Delete link" className="p-2 glass-hover text-red-400 rounded-lg"><Trash2 className="w-5 h-5" /></button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
