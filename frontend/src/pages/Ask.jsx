import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Search } from 'lucide-react';
import Loading from '../components/Loading';
import { useConfig } from '../hooks/useConfig';
import { askDocuments, errorMessage, getMyLinks } from '../utils/api';

export default function Ask() {
    const config = useConfig();
    const [ready, setReady] = useState(null);
    const [question, setQuestion] = useState('');
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const [asking, setAsking] = useState(false);

    useEffect(() => {
        getMyLinks()
            .then(({ links }) => setReady(links.filter((l) => l.indexStatus === 'ready')))
            .catch((err) => { setReady([]); setError(errorMessage(err)); });
    }, []);

    const submit = async (e) => {
        e.preventDefault();
        setAsking(true);
        setError('');
        setResult(null);
        try {
            setResult(await askDocuments(question));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setAsking(false);
        }
    };

    if (!config || !ready) return <Loading />;

    return (
        <div className="max-w-3xl mx-auto p-4 py-10 animate-fade-in">
            <h1 className="text-3xl font-bold text-white mb-2">Ask your documents</h1>
            {!config.documentSearch ? (
                <p className="text-gray-400">Document search is not set up on this server.</p>
            ) : ready.length === 0 && !error ? (
                <div className="glass rounded-2xl p-8 mt-6 text-gray-300">
                    <p className="mb-4">None of your links are searchable yet. Turn on search for a text, PDF or Word link and its contents can be found here.</p>
                    <Link to="/my-links" className="inline-block px-5 py-2.5 btn-primary text-white font-semibold rounded-lg">Go to my links</Link>
                </div>
            ) : (
                <>
                    <p className="text-gray-400 mb-6">Searching {ready.length} {ready.length === 1 ? 'document' : 'documents'} you made searchable. Only you can ask about them.</p>
                    <form onSubmit={submit} className="flex flex-col sm:flex-row gap-3">
                        <input
                            value={question} onChange={(e) => setQuestion(e.target.value)} required minLength={3} maxLength={500} autoFocus
                            aria-label="Question" placeholder="What is the refund period?"
                            className="flex-1 px-4 py-3 input-field rounded-xl font-medium"
                        />
                        <button type="submit" disabled={asking} className="flex items-center justify-center gap-2 px-6 py-3 btn-primary text-white font-semibold rounded-xl disabled:opacity-50">
                            <Search className="w-4 h-4" /> {asking ? 'Searching…' : 'Ask'}
                        </button>
                    </form>
                    {error && <p role="alert" className="mt-6 p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300">{error}</p>}
                    {result && (
                        <section aria-live="polite" className="glass rounded-2xl p-6 mt-6">
                            {result.found ? (
                                <>
                                    <p className="text-gray-100 whitespace-pre-wrap leading-relaxed">{result.answer}</p>
                                    <h2 className="text-sm font-semibold text-gray-400 mt-6 mb-3">Sources</h2>
                                    <ul className="space-y-3">
                                        {result.sources.map((s) => (
                                            <li key={s.number} className="bg-black/20 rounded-xl p-4">
                                                <Link to={`/view/${s.linkId}`} className="flex items-center gap-2 text-primary-300 hover:underline font-medium">
                                                    <FileText className="w-4 h-4 shrink-0" /> <span className="break-words min-w-0">{s.title}{s.page && `, page ${s.page}`}</span>
                                                </Link>
                                                <p className="text-sm text-gray-400 mt-2 break-words">{s.excerpt}</p>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            ) : (
                                <p className="text-gray-300">Your documents do not contain an answer to that.</p>
                            )}
                        </section>
                    )}
                </>
            )}
        </div>
    );
}
