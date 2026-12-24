import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ChevronDown, FileText, Lock, Upload } from 'lucide-react';
import RecipientList from '../components/RecipientList';
import { emptyRecipient } from '../utils/recipients';
import { useConfig } from '../hooks/useConfig';
import { rememberAnonymousLink } from '../utils/anonymousLinks';
import { errorMessage, uploadContent } from '../utils/api';
import { fromLocalInput, inOneMonth, toLocalInput } from '../utils/dates';
import { formatFileSize } from '../utils/helpers';
import { detectLanguage, LANGUAGES } from '../utils/language';
import { useAuth } from '../hooks/useAuth';

function Toggle({ label, hint, checked, onChange }) {
    return (
        <label className="flex items-center justify-between gap-4 p-4 bg-slate-700/30 rounded-xl cursor-pointer">
            <span>
                <span className="block text-gray-200 text-sm font-medium">{label}</span>
                {hint && <span className="block text-gray-400 text-xs mt-1">{hint}</span>}
            </span>
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-5 h-5 shrink-0 accent-cyan-500" />
        </label>
    );
}

const PRESETS = { '10min': 10 * 60_000, '1hour': 60 * 60_000, '1day': 24 * 60 * 60_000, '1week': 7 * 24 * 60 * 60_000 };

export default function Home() {
    const navigate = useNavigate();
    const { isAuthenticated } = useAuth();
    const config = useConfig();
    const [uploadType, setUploadType] = useState('text');
    const [content, setContent] = useState('');
    const [file, setFile] = useState(null);
    const [password, setPassword] = useState('');
    const [expiryPreset, setExpiryPreset] = useState('1hour');
    const [customExpiry, setCustomExpiry] = useState('');
    const [maxViews, setMaxViews] = useState('');
    const [countBy, setCountBy] = useState('browsers');
    const [showCustomViews, setShowCustomViews] = useState(false);
    const [linkName, setLinkName] = useState('');
    const [isOneTime, setIsOneTime] = useState(false);
    const [searchable, setSearchable] = useState(false);
    const [restricted, setRestricted] = useState(false);
    const [people, setPeople] = useState(() => [emptyRecipient()]);
    const [loading, setLoading] = useState(false);
    const [dragActive, setDragActive] = useState(false);

    // Shown while typing, so people know their code will be highlighted.
    const language = useMemo(() => detectLanguage(content), [content]);

    const canRestrict = Boolean(config?.recipients) && isAuthenticated;
    const onlyPeople = canRestrict && restricted;

    // Invited people are logged in, so they are always counted by account.
    const countChoices = [
        ...(onlyPeople ? [] : [['browsers', 'Each person once', 'Reopening is free. No login needed. Someone using a second browser or a private window counts as another person.']]),
        ...(config?.recipients ? [['accounts', onlyPeople ? 'Each person once' : 'Each person once, login required', 'Reopening is free, on any device. The strictest way to count people, because each one needs a confirmed email.']] : []),
        ['opens', 'Every open', 'Reopening or reloading counts again, even by the same person.'],
    ];
    const counting = countChoices.find(([value]) => value === countBy) ?? countChoices[0];
    const countsPeople = counting[0] !== 'opens';

    // Protected links never go to the AI service, so the option disappears for them.
    const canIndexFile = uploadType === 'text' || /\.(pdf|docx|txt|md|csv|json|log)$/i.test(file?.name ?? '');
    const canSearch = Boolean(config?.documentSearch) && isAuthenticated && !password && !isOneTime && canIndexFile;

    const chooseFile = (chosen) => {
        if (!chosen) return;
        if (config && chosen.size > config.maxFileSize) {
            toast.error(`That file is ${formatFileSize(chosen.size)}. The limit is ${formatFileSize(config.maxFileSize)}.`);
            return;
        }
        setFile(chosen);
    };

    const handleDrag = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'dragenter' || e.type === 'dragover') {
            setDragActive(true);
        } else if (e.type === 'dragleave') {
            setDragActive(false);
        }
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(false);

        chooseFile(e.dataTransfer.files?.[0]);
    };

    const handleFileChange = (e) => {
        chooseFile(e.target.files?.[0]);
    };

    const expiry = () => (expiryPreset === 'custom' ? fromLocalInput(customExpiry) : new Date(Date.now() + PRESETS[expiryPreset]).toISOString());

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (uploadType === 'text' && !content.trim()) {
            toast.error('Please enter some text');
            return;
        }

        if (uploadType === 'file' && !file) {
            toast.error('Please select a file');
            return;
        }

        setLoading(true);

        try {
            const data = {
                type: uploadType,
                content: uploadType === 'text' ? content : undefined,
                file: uploadType === 'file' ? file : undefined,
                password: password || undefined,
                expiresAt: expiry(),
                maxViews: !isOneTime && maxViews ? maxViews : undefined,
                countBy: counting[0],
                isOneTime,
                linkName: linkName || undefined,
                searchable: canSearch && searchable,
                restricted: onlyPeople,
                recipients: onlyPeople ? JSON.stringify(people.map((p) => ({ email: p.email, maxViews: p.maxViews || null, expiresAt: fromLocalInput(p.until) }))) : undefined,
            };

            const result = await uploadContent(data);

            if (result.manageToken) rememberAnonymousLink(result.uniqueId, result.manageToken);
            navigate(`/success/${result.uniqueId}`);
        } catch (error) {
            toast.error(errorMessage(error));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex justify-center p-4 sm:p-6">
            <div className="w-full max-w-4xl mx-auto animate-fade-in">
                {/* Main Card */}
                <div className="card-main rounded-3xl shadow-2xl overflow-hidden relative">
                    {/* Content */}
                    <div className="px-5 py-8 sm:px-12 sm:py-10">
                        {/* Title Section */}
                        <div className="mb-8">
                            <h1 className="text-3xl sm:text-5xl font-bold text-white mb-3">Share it, then let it go.</h1>
                            <p className="text-gray-300 text-lg">Text and files behind links that expire, with optional passwords and view limits.</p>
                        </div>


                        <form onSubmit={handleSubmit} className="space-y-6">
                            {/* Type Toggle with Gradient */}
                            <div className="flex justify-center mb-6">
                                <div className="flex gap-0 rounded-full overflow-hidden border-2 border-slate-600/50">
                                    <button
                                        type="button"
                                        onClick={() => setUploadType('text')}
                                        className={`px-12 py-3 font-semibold transition-all ${uploadType === 'text'
                                            ? 'toggle-active-text text-white'
                                            : 'toggle-inactive'
                                            }`}
                                    >
                                        Text
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setUploadType('file')}
                                        className={`px-12 py-3 font-semibold transition-all ${uploadType === 'file'
                                            ? 'toggle-active-file text-white'
                                            : 'toggle-inactive'
                                            }`}
                                    >
                                        File
                                    </button>
                                </div>
                            </div>

                            {/* Content Input */}
                            {uploadType === 'text' ? (
                                <div className="relative">
                                    <textarea
                                        value={content}
                                        onChange={(e) => setContent(e.target.value)}
                                        placeholder="Paste your text here..."
                                        className="w-full h-40 px-5 pt-4 pb-10 input-field rounded-2xl transition-all resize-none text-base font-medium"
                                        required={uploadType === 'text'}
                                    />
                                    <div className="absolute bottom-4 right-5 text-gray-600 text-sm">{language && `${LANGUAGES[language]} · `}{content.length} characters</div>
                                </div>
                            ) : (
                                <div
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                    className={`border-2 border-dashed rounded-2xl p-10 text-center transition-all ${dragActive ? 'border-blue-500 bg-blue-500/10' : 'border-gray-500'
                                        }`}
                                >
                                    <input
                                        type="file"
                                        onChange={handleFileChange}
                                        className="hidden"
                                        id="file-upload"
                                        required={uploadType === 'file'}
                                    />
                                    <label htmlFor="file-upload" className="cursor-pointer">
                                        <Upload className="w-12 h-12 mx-auto mb-3 text-gray-400" />
                                        {file ? (
                                            <p className="text-white font-medium">{file.name}</p>
                                        ) : (
                                            <p className="text-gray-300">Drop a file or click to browse{config && ` (up to ${formatFileSize(config.maxFileSize)})`}</p>
                                        )}
                                    </label>
                                </div>
                            )}

                            {/* Expiry Time */}
                            <div>
                                <div className="flex flex-wrap items-center gap-3 mb-4">
                                    <span className="text-white font-semibold mr-2">Expires after</span>
                                    {[
                                        { value: '10min', label: '10 mins' },
                                        { value: '1hour', label: '1 hour' },
                                        { value: '1day', label: '1 day' },
                                        { value: '1week', label: '1 week' },
                                        { value: 'custom', label: 'Custom' },
                                    ].map((preset, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => setExpiryPreset(preset.value)}
                                            className={`px-6 py-2.5 rounded-full font-medium text-sm transition-all ${expiryPreset === preset.value
                                                ? 'pill-button-active'
                                                : 'pill-button'
                                                }`}
                                        >
                                            {preset.label}
                                        </button>
                                    ))}
                                </div>
                                {expiryPreset === 'custom' && (
                                    <input
                                        type="datetime-local"
                                        value={customExpiry}
                                        min={toLocalInput(new Date())}
                                        max={toLocalInput(inOneMonth())}
                                        aria-label="Expiry date, at most one month away"
                                        onChange={(e) => setCustomExpiry(e.target.value)}
                                        className="w-full px-4 py-3 input-field rounded-xl mb-4 text-sm font-medium"
                                        required
                                    />
                                )}
                            </div>

                            {/* Divider */}
                            <div className="border-t border-white/10 my-6"></div>

                            {/* Optional Settings */}
                            <div>
                                <h2 className="text-white font-semibold mb-4">Optional settings</h2>
                                <div className="space-y-4">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="relative">
                                            <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                                            <input
                                                type="password"
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="Password"
                                                aria-label="Password"
                                                autoComplete="new-password"
                                                className="w-full pl-11 pr-4 py-3 input-field rounded-xl text-sm font-medium"
                                            />
                                        </div>
                                        <div className="relative">
                                            <FileText className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                                            <input
                                                type="text"
                                                value={linkName}
                                                onChange={(e) => setLinkName(e.target.value)}
                                                placeholder="Link name"
                                                aria-label="Link name"
                                                className="w-full pl-11 pr-4 py-3 input-field rounded-xl text-sm font-medium"
                                            />
                                        </div>
                                    </div>
                                    <fieldset className={`p-4 bg-slate-700/30 rounded-xl ${isOneTime ? 'hidden' : ''}`}>
                                        <legend className="sr-only">What counts as a view</legend>
                                        <p className="text-gray-200 text-sm font-medium mb-3" aria-hidden="true">What counts as a view</p>
                                        <div className="flex flex-wrap gap-2">
                                            {countChoices.map(([value, label]) => (
                                                <label key={value} className={`px-4 py-2 rounded-full text-sm font-medium cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-primary-400 ${counting[0] === value ? 'pill-button-active' : 'pill-button'}`}>
                                                    <input type="radio" name="countBy" value={value} checked={counting[0] === value} onChange={() => setCountBy(value)} className="sr-only" />{label}
                                                </label>
                                            ))}
                                        </div>
                                        <p className="text-gray-400 text-xs mt-3">{counting[2]}</p>
                                    </fieldset>
                                    <div className={`relative ${isOneTime ? 'hidden' : ''}`}>
                                        <select
                                            aria-label={countsPeople ? 'Maximum people' : 'Maximum views'}
                                            value={showCustomViews ? 'custom' : (maxViews || 'unlimited')}
                                            onChange={(e) => {
                                                const value = e.target.value;
                                                if (value === 'unlimited') {
                                                    setMaxViews('');
                                                    setShowCustomViews(false);
                                                } else if (value === 'custom') {
                                                    setShowCustomViews(true);
                                                } else {
                                                    setMaxViews(value);
                                                    setShowCustomViews(false);
                                                }
                                            }}
                                            className="w-full px-4 py-3 dropdown-field rounded-xl text-sm font-medium pr-10"
                                        >
                                            <option value="unlimited">{countsPeople ? 'Unlimited people' : 'Unlimited views'}</option>
                                            <option value="1">{countsPeople ? '1 person' : '1 view'}</option>
                                            <option value="5">{countsPeople ? '5 people' : '5 views'}</option>
                                            <option value="10">{countsPeople ? '10 people' : '10 views'}</option>
                                            <option value="custom">Custom...</option>
                                        </select>
                                        <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
                                    </div>
                                    {showCustomViews && !isOneTime && (
                                        <input
                                            type="number"
                                            value={maxViews}
                                            onChange={(e) => setMaxViews(e.target.value)}
                                            placeholder={countsPeople ? 'Maximum number of people' : 'Maximum number of views'}
                                            aria-label={countsPeople ? 'Maximum number of people' : 'Maximum number of views'}
                                            required
                                            className="w-full px-4 py-3 input-field rounded-xl text-sm font-medium"
                                            min="1"
                                        />
                                    )}
                                    {canRestrict && <Toggle label="Only specific people" hint="Choose who can open it by email, with optional limits for each person." checked={restricted} onChange={setRestricted} />}
                                    {onlyPeople && <RecipientList people={people} onChange={setPeople} maxDate={expiryPreset === 'custom' && customExpiry ? customExpiry : null} />}
                                    <Toggle label="Erase after the first view" hint={onlyPeople ? 'The first person to open it is the only one who sees it. For one view each, set Views to 1 instead.' : undefined} checked={isOneTime} onChange={setIsOneTime} />
                                    {canSearch && (
                                        <Toggle
                                            label="Let me ask questions about this"
                                            hint="Its text is sent to Google Gemini. Only you can search it, and it is erased with the link."
                                            checked={searchable}
                                            onChange={setSearchable}
                                        />
                                    )}
                                </div>
                            </div>

                            {/* Submit Button */}
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full py-4 btn-primary text-white font-bold rounded-2xl disabled:opacity-50 text-lg mt-6"
                            >
                                {loading ? (
                                    <span className="flex items-center justify-center gap-2">
                                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                        Creating…
                                    </span>
                                ) : (
                                    'Create link'
                                )}
                            </button>
                        </form>
                    </div>


                </div>
            </div>
        </div>
    );
}
