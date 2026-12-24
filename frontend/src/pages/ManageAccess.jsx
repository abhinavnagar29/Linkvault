import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, Copy } from 'lucide-react';
import Loading from '../components/Loading';
import { RecipientFields } from '../components/RecipientList';
import { emptyRecipient } from '../utils/recipients';
import { useConfig } from '../hooks/useConfig';
import { errorMessage, getAccess, removeRecipient, saveRecipient, setRestricted } from '../utils/api';
import { formatDate, fromLocalInput, toLocalInput } from '../utils/dates';
import { copyToClipboard, shareUrl } from '../utils/helpers';
import { viewSummary } from '../utils/views';

function status(person) {
    if (person.maxViews && person.viewCount >= person.maxViews) return 'No views left';
    if (person.expiresAt && new Date(person.expiresAt) <= new Date()) return 'Access ended';
    return null;
}

export default function ManageAccess() {
    const { id } = useParams();
    const config = useConfig();
    const [link, setLink] = useState(null);
    const [error, setError] = useState('');
    const [adding, setAdding] = useState(emptyRecipient);
    const [editing, setEditing] = useState(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => getAccess(id).then(setLink).catch((err) => setError(errorMessage(err))), [id]);
    useEffect(() => { load(); }, [load]);

    const run = async (action, message) => {
        setBusy(true);
        try {
            await action();
            await load();
            toast.success(message);
            return true;
        } catch (err) {
            toast.error(errorMessage(err));
            return false;
        } finally {
            setBusy(false);
        }
    };
    const save = (p) => saveRecipient(id, { email: p.email, maxViews: p.maxViews || null, expiresAt: fromLocalInput(p.until) });
    const add = async (e) => {
        e.preventDefault();
        if (link.recipients.some((r) => r.email === adding.email.trim().toLowerCase())) return toast.error('That person is already listed. Edit them below.');
        if (await run(() => save(adding), 'Person added')) setAdding(emptyRecipient());
    };
    const update = async (e) => {
        e.preventDefault();
        if (await run(() => save(editing), 'Access updated')) setEditing(null);
    };
    const toggle = (restricted) => {
        if (restricted === link.restricted) return;
        if (!restricted && !window.confirm('Anyone who has the link will be able to open it. Continue?')) return;
        run(() => setRestricted(id, restricted), restricted ? 'Only the people you list can open it' : 'Anyone with the link can open it');
    };

    if (error) return <p role="alert" className="p-10 text-center text-red-300">{error}</p>;
    if (!link || !config) return <Loading />;

    const button = 'px-3 py-2 glass-hover text-sm text-gray-200 rounded-lg';
    const choice = (value, label, hint) => (
        <label className={`flex gap-3 p-4 rounded-xl cursor-pointer border ${link.restricted === value ? 'border-primary-400 bg-primary-500/10' : 'border-white/10'}`}>
            <input type="radio" name="who" checked={link.restricted === value} disabled={busy || (value && !config.recipients)} onChange={() => toggle(value)} className="mt-1 accent-cyan-500" />
            <span><span className="block text-white font-medium">{label}</span><span className="block text-sm text-gray-400">{hint}</span></span>
        </label>
    );

    return (
        <div className="max-w-4xl mx-auto p-4 py-10">
            <Link to="/my-links" className="inline-flex items-center gap-2 text-gray-400 hover:text-white mb-4"><ArrowLeft className="w-4 h-4" /> My links</Link>
            <h1 className="text-3xl font-bold text-white mb-2 break-words">{link.name}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-400 mb-6">
                <span>Expires {formatDate(link.expiresAt)}</span>
                <span>{viewSummary(link)}</span>
                {link.isOneTime && <span className="text-amber-300">Erased as soon as the first person opens it</span>}
                <button type="button" onClick={() => copyToClipboard(shareUrl(id)).then(() => toast.success('Link copied'), () => toast.error('Could not copy'))} className="flex items-center gap-1 text-primary-300 hover:underline cursor-pointer"><Copy className="w-4 h-4" /> Copy link</button>
            </div>

            <h2 className="text-white font-semibold mb-3">Who can open it</h2>
            <div className="grid sm:grid-cols-2 gap-3 mb-6">
                {choice(false, 'Anyone with the link', 'No login needed')}
                {choice(true, 'Only people you list', config.recipients ? 'They log in with a confirmed email' : 'Not set up on this server')}
            </div>

            {link.restricted && (
                <div className="glass rounded-2xl p-5 sm:p-6">
                    <form onSubmit={add} className="mb-6">
                        <RecipientFields value={adding} onChange={setAdding} maxDate={link.expiresAt}>
                            <button type="submit" disabled={busy} className="px-4 py-2.5 btn-primary text-white text-sm font-semibold rounded-lg disabled:opacity-50">Add</button>
                        </RecipientFields>
                    </form>
                    {link.recipients.length === 0 && <p className="text-gray-400">Nobody is listed, so only you can open this link.</p>}
                    <ul className="divide-y divide-white/10">
                        {link.recipients.map((r) => (
                            <li key={r.id} className="py-4">
                                {editing?.key === r.id ? (
                                    <form onSubmit={update}>
                                        <RecipientFields value={editing} onChange={(next) => setEditing({ ...next, email: r.email })} maxDate={link.expiresAt}>
                                            <span className="flex gap-1">
                                                <button type="submit" disabled={busy} className="px-3 py-2.5 btn-primary text-white text-sm font-semibold rounded-lg">Save</button>
                                                <button type="button" onClick={() => setEditing(null)} className={button}>Cancel</button>
                                            </span>
                                        </RecipientFields>
                                    </form>
                                ) : (
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-white font-medium break-words">{r.email}</p>
                                            <p className="text-sm text-gray-400">
                                                {r.viewCount}{r.maxViews ? ` of ${r.maxViews}` : ''} views
                                                {r.expiresAt && `, until ${formatDate(r.expiresAt)}`}
                                                {r.lastViewedAt ? `, last opened ${formatDate(r.lastViewedAt)}` : ', not opened yet'}
                                                {status(r) && <span className="text-amber-300"> · {status(r)}</span>}
                                            </p>
                                        </div>
                                        <div className="flex gap-1">
                                            <button type="button" className={button} onClick={() => setEditing({ key: r.id, email: r.email, maxViews: r.maxViews ?? '', until: r.expiresAt ? toLocalInput(r.expiresAt) : '' })}>Change limits</button>
                                            <button type="button" disabled={busy} className={`${button} text-red-400`} onClick={() => run(() => removeRecipient(id, r.id), 'Access removed')}>Remove</button>
                                        </div>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
