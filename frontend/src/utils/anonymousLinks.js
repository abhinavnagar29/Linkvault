// Links made without an account. The token proves this browser created them, so it can delete them
// or move them into an account later.
const KEY = 'linkvault.anonymousLinks';

export function getAnonymousLinks() {
    try {
        const links = JSON.parse(localStorage.getItem(KEY));
        return Array.isArray(links) ? links : [];
    } catch {
        return [];
    }
}

const save = (links) => localStorage.setItem(KEY, JSON.stringify(links.slice(-100)));

export const rememberAnonymousLink = (id, token) => save([...getAnonymousLinks(), { id, token }]);
export const forgetAnonymousLink = (id) => save(getAnonymousLinks().filter((l) => l.id !== id));
export const clearAnonymousLinks = () => localStorage.removeItem(KEY);
