import { useEffect, useState } from 'react';

// The free server sleeps when idle, so a slow first load gets an explanation instead of a bare spinner.
export default function Loading() {
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setSlow(true), 4000);
        return () => clearTimeout(timer);
    }, []);
    return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4" role="status">
            <div className="w-12 h-12 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
            <p className="text-gray-400">{slow ? 'Waking the server up. This can take up to a minute.' : 'Loading…'}</p>
        </div>
    );
}
