import { Plus, X } from 'lucide-react';
import { toLocalInput } from '../utils/dates';
import { emptyRecipient } from '../utils/recipients';

const field = 'px-3 py-2.5 input-field rounded-lg text-sm font-medium min-w-0';

export function RecipientFields({ value, onChange, maxDate, children }) {
    const set = (name) => (e) => onChange({ ...value, [name]: e.target.value });
    return (
        <div className="grid grid-cols-1 sm:grid-cols-[7rem_1fr_auto] lg:grid-cols-[1fr_7rem_13rem_auto] gap-2 items-end">
            <label className="text-xs text-gray-400 sm:col-span-3 lg:col-span-1">Email
                <input type="email" required value={value.email} onChange={set('email')} placeholder="friend@gmail.com" autoComplete="off" className={`${field} w-full mt-1`} />
            </label>
            <label className="text-xs text-gray-400">Views (optional)
                <input type="number" min="1" max="1000000" value={value.maxViews} onChange={set('maxViews')} placeholder="No limit" className={`${field} w-full mt-1`} />
            </label>
            <label className="text-xs text-gray-400">Until (optional)
                <input type="datetime-local" min={toLocalInput(new Date())} max={maxDate ? toLocalInput(maxDate) : undefined} value={value.until} onChange={set('until')} className={`${field} w-full mt-1`} />
            </label>
            {children}
        </div>
    );
}

export default function RecipientList({ people, onChange, maxDate }) {
    return (
        <div className="p-4 bg-slate-700/30 rounded-xl space-y-4">
            {people.map((person) => (
                <RecipientFields key={person.key} value={person} maxDate={maxDate} onChange={(next) => onChange(people.map((p) => (p.key === person.key ? next : p)))}>
                    <button type="button" aria-label={`Remove ${person.email || 'person'}`} disabled={people.length === 1} onClick={() => onChange(people.filter((p) => p.key !== person.key))} className="p-2.5 glass-hover text-gray-300 rounded-lg disabled:opacity-30 justify-self-end">
                        <X className="w-4 h-4" />
                    </button>
                </RecipientFields>
            ))}
            <button type="button" disabled={people.length >= 50} onClick={() => onChange([...people, emptyRecipient()])} className="flex items-center gap-2 px-3 py-2 glass-hover text-gray-200 text-sm rounded-lg">
                <Plus className="w-4 h-4" /> Add another person
            </button>
            <p className="text-xs text-gray-400">They must log in with this email, and it must be confirmed. LinkVault does not email them, so send the link yourself.</p>
        </div>
    );
}
