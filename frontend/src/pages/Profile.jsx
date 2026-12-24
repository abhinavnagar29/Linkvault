import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import Loading from '../components/Loading';
import { useConfig } from '../hooks/useConfig';
import { endOtherSessions, errorMessage, getProfile, sendVerification, updateEmail, updatePassword } from '../utils/api';
import { formatDate } from '../utils/dates';

const field = 'w-full px-4 py-3 input-field rounded-xl';
const button = 'px-5 py-2.5 btn-primary text-white font-semibold rounded-lg disabled:opacity-50';
const Section = ({ title, children }) => <section className="glass rounded-2xl p-6"><h2 className="text-lg font-semibold text-white mb-4">{title}</h2>{children}</section>;

function device(userAgent) {
    const browser = [['Edg', 'Edge'], ['OPR', 'Opera'], ['Firefox', 'Firefox'], ['Chrome', 'Chrome'], ['Safari', 'Safari']].find(([k]) => userAgent?.includes(k))?.[1] ?? 'Unknown browser';
    const system = ['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux'].find((k) => userAgent?.includes(k));
    return system ? `${browser} on ${system}` : browser;
}

export default function Profile() {
    const config = useConfig();
    const [params] = useSearchParams();
    const [profile, setProfile] = useState(null);
    const [failed, setFailed] = useState('');
    const [email, setEmail] = useState('');
    const [emailPassword, setEmailPassword] = useState('');
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => getProfile().then(setProfile).catch((error) => setFailed(errorMessage(error))), []);
    useEffect(() => { load(); }, [load]);

    const run = async (action, message, done) => {
        setBusy(true);
        try {
            const result = await action();
            toast.success(message ?? result.message);
            done?.();
            await load();
        } catch (error) {
            toast.error(errorMessage(error));
        } finally {
            setBusy(false);
        }
    };

    if (failed) return <p role="alert" className="p-10 text-center text-red-300">{failed}</p>;
    if (!profile || !config) return <Loading />;

    return (
        <div className="max-w-2xl mx-auto p-4 py-10 space-y-6">
            <div>
                <h1 className="text-3xl font-bold text-white mb-1">Profile</h1>
                <p className="text-gray-400 break-words">{profile.email}, member since {new Date(profile.createdAt).toLocaleDateString()}</p>
            </div>
            {params.get('notice') === 'password_removed' && (
                <p role="status" className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-200 text-sm">
                    This account had a password, but nobody had confirmed the email. For your safety the old password was removed when you used Google. You can set a new one below.
                </p>
            )}

            <Section title="Email">
                {profile.emailVerified ? <p className="text-emerald-300 text-sm mb-4">Confirmed</p> : (
                    <div className="mb-4">
                        <p className="text-amber-300 text-sm mb-3">Not confirmed. You need this to open links shared with you by email.</p>
                        {config.emails && <button type="button" disabled={busy} onClick={() => run(sendVerification)} className={button}>Send confirmation email</button>}
                    </div>
                )}
                {config.emails && (
                    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => updateEmail(email, emailPassword), undefined, () => { setEmail(''); setEmailPassword(''); }); }}>
                        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="New email" placeholder="New email address" className={field} />
                        {profile.hasPassword && email && <input type="password" required value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} aria-label="Current password" placeholder="Current password" autoComplete="current-password" className={field} />}
                        <button type="submit" disabled={busy || !email} className={button}>Change email</button>
                    </form>
                )}
            </Section>

            <Section title={profile.hasPassword ? 'Change password' : 'Set a password'}>
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => updatePassword(current, next), 'Password saved. Other devices were logged out.', () => { setCurrent(''); setNext(''); }); }}>
                    {profile.hasPassword && <input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} aria-label="Current password" placeholder="Current password" autoComplete="current-password" className={field} />}
                    <input type="password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} aria-label="New password" placeholder="New password (8 characters or more)" autoComplete="new-password" className={field} />
                    <button type="submit" disabled={busy} className={button}>Save password</button>
                </form>
            </Section>

            <Section title="Where you are logged in">
                <ul className="space-y-3 mb-4">
                    {profile.sessions.map((s) => (
                        <li key={s.id} className="flex justify-between gap-4 text-sm">
                            <span className="text-gray-200">{device(s.userAgent)}</span>
                            <span className="text-gray-400 text-right">{s.current ? 'This device' : `Last used ${formatDate(s.lastSeenAt)}`}</span>
                        </li>
                    ))}
                </ul>
                {profile.sessions.length > 1 && <button type="button" disabled={busy} onClick={() => run(endOtherSessions, 'Other devices were logged out')} className={button}>Log out other devices</button>}
            </Section>
        </div>
    );
}
