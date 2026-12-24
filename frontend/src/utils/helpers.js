import { formatDistanceToNow } from 'date-fns';

export function formatFileSize(bytes) {
    if (!bytes) return '0 bytes';
    const units = ['bytes', 'KB', 'MB', 'GB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${Math.round((bytes / 1024 ** i) * 100) / 100} ${units[i]}`;
}

export function formatExpiryTime(expiresAt) {
    const date = new Date(expiresAt);
    return date < new Date() ? 'Expired' : `Expires ${formatDistanceToNow(date, { addSuffix: true })}`;
}

export const copyToClipboard = (text) => navigator.clipboard.writeText(text);
export const shareUrl = (id) => `${window.location.origin}/view/${id}`;
