import { useEffect, useState } from 'react';
import { getConfig } from '../utils/api';

// What this server supports. Features that are not set up stay hidden.
export function useConfig() {
    const [config, setConfig] = useState(null);
    useEffect(() => {
        let active = true;
        getConfig().then((c) => active && setConfig(c)).catch(() => {});
        return () => { active = false; };
    }, []);
    return config;
}
