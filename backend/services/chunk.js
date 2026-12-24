const SIZE = 1000;
const OVERLAP = 150;

// Splits at the last paragraph, sentence or word break in the window. The overlap keeps a fact that
// straddles a boundary whole in at least one chunk. Chunks never cross pages, so citations stay exact.
export function chunkPages(pages) {
    const chunks = [];
    for (const { page, text: raw } of pages) {
        const text = raw.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        let start = 0;
        while (start < text.length) {
            let end = Math.min(start + SIZE, text.length);
            if (end < text.length) {
                const window = text.slice(start, end);
                const cut = ['\n\n', '. ', '\n', ' '].map((s) => window.lastIndexOf(s) + s.length).find((i) => i > SIZE / 2);
                if (cut) end = start + cut;
            }
            const content = text.slice(start, end).trim();
            if (content) chunks.push({ page, content });
            if (end >= text.length) break;
            start = end - OVERLAP;
            const space = text.indexOf(' ', start);
            if (space !== -1 && space < end) start = space + 1;
        }
    }
    return chunks;
}
