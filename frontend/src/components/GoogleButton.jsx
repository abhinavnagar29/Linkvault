import { useConfig } from '../hooks/useConfig';

// A normal link, not a script: Google sends the browser back to our server, so no token reaches the page.
export default function GoogleButton({ returnTo = '/' }) {
    if (!useConfig()?.google) return null;
    return (
        <div className="mt-6">
            <div className="flex items-center gap-3 text-gray-400 text-sm mb-6"><span className="flex-1 border-t border-white/10" />or<span className="flex-1 border-t border-white/10" /></div>
            <a href={`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`} className="flex items-center justify-center gap-3 w-full py-3 bg-white hover:bg-gray-100 text-gray-800 font-semibold rounded-xl">
                <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6c4.5-4.2 7.2-10.4 7.2-17.6z" />
                    <path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 0 1 9.8 24c0-1.6.3-3.2.8-4.6l-8-6.2A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.2z" />
                    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-5 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
                </svg>
                Continue with Google
            </a>
        </div>
    );
}
