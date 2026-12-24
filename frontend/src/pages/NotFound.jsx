import { Link } from 'react-router-dom';

export default function NotFound() {
    return (
        <div className="min-h-[70vh] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <h1 className="text-3xl font-bold text-white">Page not found</h1>
            <p className="text-gray-400">Check that the whole address was copied.</p>
            <Link to="/" className="px-6 py-3 btn-primary text-white font-semibold rounded-lg">Go home</Link>
        </div>
    );
}
