import path from 'node:path';

const TEXT = new Set(['.txt', '.md', '.csv', '.json', '.log', '.xml', '.yml', '.yaml', '.html', '.css', '.js', '.jsx', '.ts', '.tsx',
    '.py', '.java', '.c', '.h', '.cpp', '.hpp', '.go', '.rs', '.sql', '.sh']);
const extension = (name) => path.extname(name || '').toLowerCase();

export const canIndex = (link) =>
    link.type === 'text' || TEXT.has(extension(link.file_name)) || ['.pdf', '.docx'].includes(extension(link.file_name));

// For documents that will never index, so the queue does not retry them.
export class PermanentError extends Error {}

// Returns [{ page, text }]. Only PDFs have page numbers.
export async function extractPages(name, buffer) {
    const ext = extension(name);
    let pages;
    if (ext === '.pdf') {
        const { extractText, getDocumentProxy } = await import('unpdf');
        try {
            const pdf = await getDocumentProxy(new Uint8Array(buffer));
            const { text } = await extractText(pdf, { mergePages: false });
            pages = text.map((t, i) => ({ page: i + 1, text: t }));
        } catch (error) {
            throw new PermanentError(`This PDF could not be read (${error.message})`);
        }
    } else if (ext === '.docx') {
        const { default: mammoth } = await import('mammoth');
        try {
            pages = [{ page: null, text: (await mammoth.extractRawText({ buffer: Buffer.from(buffer) })).value }];
        } catch {
            throw new PermanentError('This Word file could not be read');
        }
    } else if (TEXT.has(ext)) {
        pages = [{ page: null, text: Buffer.from(buffer).toString('utf8') }];
    } else {
        throw new PermanentError('This file type cannot be searched');
    }
    // Postgres text cannot hold NUL bytes.
    return pages.map((p) => ({ ...p, text: p.text.replaceAll('\u0000', '') }));
}
