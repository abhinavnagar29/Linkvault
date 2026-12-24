export const MAX_DAYS = 31;

// datetime-local inputs use the visitor's own time zone, without an offset.
export function toLocalInput(date) {
    const d = new Date(date);
    return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);
export const inOneMonth = () => new Date(Date.now() + MAX_DAYS * 864e5);
export const formatDate = (date) => new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
