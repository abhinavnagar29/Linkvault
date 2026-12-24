import { Link } from 'react-router-dom';

export default function Footer() {
    return (
        <footer className="relative z-10 flex justify-center gap-6 px-4 py-8 text-sm text-gray-400">
            <Link to="/" className="hover:text-white">Create a link</Link>
            <Link to="/privacy" className="hover:text-white">Privacy</Link>
        </footer>
    );
}
