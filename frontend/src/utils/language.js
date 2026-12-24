export const LANGUAGES = {
    bash: 'Bash', c: 'C', cpp: 'C++', csharp: 'C#', css: 'CSS', docker: 'Dockerfile', go: 'Go', markup: 'HTML / XML', java: 'Java', javascript: 'JavaScript',
    json: 'JSON', jsx: 'React (JSX)', kotlin: 'Kotlin', markdown: 'Markdown', php: 'PHP', python: 'Python', ruby: 'Ruby', rust: 'Rust', sql: 'SQL', typescript: 'TypeScript', yaml: 'YAML',
};

// Highlighting builds an element per word, so a huge text would freeze the page.
export const MAX_HIGHLIGHT = 200_000;

// Each match adds its weight and the highest total wins. One 3 is proof enough; weaker hints need company.
// Ties go to the earlier language.
const HINTS = {
    php: [[9, /<\?php/]],
    bash: [[9, /^#!.*\b(ba|z)?sh\b/], [3, /^\s*(sudo|apt(-get)?|npm|npx|pip3?|git|docker|curl|cd|mkdir|chmod|export|echo|brew|yarn) [-\w./~"'$:]+/m], [2, /\bfi$|\bdone$|\bthen$/m], [1, /\$\{?\w+/]],
    docker: [[6, /^FROM [\w./:-]+( AS \w+)?$/m], [3, /^(RUN|CMD|ENTRYPOINT|WORKDIR|COPY|EXPOSE) /m]],
    markup: [[5, /^\s*(<!doctype html|<\?xml)/i], [4, /^\s*<([a-z][\w-]*)\b[^>]*>[\s\S]*<\/\1>\s*$/i]],
    cpp: [[4, /#include\s*<(iostream|vector|string|map|algorithm|bits\/stdc\+\+\.h|unordered_map|queue|set)>/], [3, /\bstd::|\busing namespace \w+;|\bcout\s*<<|\bcin\s*>>/], [2, /\btemplate\s*<|\bvector<|\bnullptr\b/], [2, /\bint main\s*\(/]],
    c: [[4, /#include\s*[<"][\w/]+\.h[>"]/], [2, /\bint main\s*\(/], [2, /\b(printf|scanf|malloc)\s*\(/]],
    csharp: [[4, /^\s*using System(\.[\w.]+)?;/m], [4, /\bConsole\.(Write|Read)/], [2, /\bnamespace [\w.]+/], [2, /\{ get; (private |init |)?(set;)?/]],
    java: [[4, /\bpublic static void main\b|\bSystem\.out\.print/], [4, /^\s*import java[\w.]*;/m], [3, /\b(public|private|protected) (static |final |abstract )*((class|interface|enum) \w+[^\n;]*\{|(void|int|long|double|String|boolean) \w+\s*[;(=])/], [2, /@Override\b/]],
    kotlin: [[3, /\bfun \w+\(.*\)[^;]*\{?$/m], [2, /\bval \w+( ?: ?\w+)? = /], [1, /\bprintln\(/]],
    go: [[5, /^package \w+$/m], [3, /\bfunc (\(\w+ \*?\w+\) )?\w+\(/], [2, /\w+ := /], [2, /\bfmt\.\w+\(/]],
    rust: [[3, /\bfn \w+(<.*>)?\(.*\)( -> .+)? \{/], [3, /\blet mut \w+/], [3, /\bprintln!\(/], [2, /\bimpl\b.*\{|\buse \w+::/]],
    sql: [[4, /^\s*(select\s[\s\S]+?\sfrom\s+["\w.]+\s*(;|$|where\b|join\b|left\b|inner\b|group\b|order\b|limit\b|as\b|\w+\s*(;|$|join\b|where\b))|insert\s+into\s+["\w.]+\s*(\(|values\b)|create\s+(table|index|database|view)\s+["\w]+|update\s+["\w.]+\s+set\s+\w+\s*=|delete\s+from\s+["\w.]+\s*(where\b|;)|alter\s+table\s)/im]],
    python: [[4, /^\s*(async )?def \w+\(.*\)( ?-> ?.+)?:/m], [4, /^\s*from [\w.]+ import [\w*, (]+/m], [3, /^\s*class \w+(\(.*\))?:\s*$/m], [3, /^import \w[\w.]*( as \w+)?(, \w+)*\s*$/m], [3, /^\s*(for \w+(, ?\w+)* in .+|if .+|elif .+|while .+|with .+|try|else|except.*):\s*(#.*)?$/m], [2, /\bprint\(|\blen\(|\brange\(/], [1, /\b(None|True|False|self)\b/]],
    ruby: [[3, /^\s*def \w+[?!]?(\(.*\))?\s*$/m], [2, /^\s*end\s*$/m], [2, /\bputs |\.each do \|/], [3, /^\s*require ['"]/m]],
    typescript: [[4, /^\s*(export )?interface \w+( extends \w+)? \{/m], [4, /^\s*(export )?type \w+(<.*>)? = /m], [4, /\b(const|let|function|private|public|readonly) \w+(\(.*?\))?\s*: ?(string|number|boolean|void|unknown|any|Promise|Record|\w+\[\])/], [3, /\(\w+: (string|number|boolean|any|unknown)\b/]],
    jsx: [[4, /return \(?\s*<[A-Za-z]|=> \(?\s*<[A-Za-z]/], [3, /\buse(State|Effect|Ref|Memo)\(/], [2, /className=/]],
    javascript: [[3, /\b(const|let|var)\s+[\w$]+\s*=[^=]/], [3, /\b(const|let|var)\s+[{[][^=]+[}\]]\s*=/], [3, /\bfunction\s*\*?\s*\w*\s*\([^)]*\)\s*\{/], [3, /=>\s*[{(\w'"`[]/], [3, /\bconsole\.(log|error|warn)\(/], [3, /^import .+ from ['"]/m], [3, /\brequire\(['"]|\bmodule\.exports\b/], [2, /\bdocument\.\w+|\bwindow\.\w+|\bawait \w+|===/]],
    css: [[4, /^\s*(@media|@import|@tailwind|:root)\b/m], [4, /^[^\n{}]+\{\s*([\w-]+:\s*[^;{}]+;\s*)+\}/m]],
    yaml: [[4, /^---\s*$[\s\S]*^\w[\w-]*:/m], [3, /^[\w-]+:\s*\n(\s+(- )?[\w-]+:.*\n?)+/m]],
    markdown: [[2, /^#{1,6} \S/m], [2, /^```/m], [2, /\[[^\]]+\]\([^)]+\)/], [1, /^[-*] \S/m], [2, /\*\*\S[^*]*\*\*/]],
};

// Returns null for ordinary writing, which is shown as plain text.
export function detectLanguage(text = '') {
    if (/^\s*[{[]/.test(text) && text.length <= MAX_HIGHLIGHT) {
        try { JSON.parse(text); return 'json'; } catch { /* not JSON */ }
    }
    const sample = text.slice(0, 20_000);
    let best = null;
    let top = 2;
    for (const [language, hints] of Object.entries(HINTS)) {
        const score = hints.reduce((sum, [weight, pattern]) => sum + (pattern.test(sample) ? weight : 0), 0);
        if (score > top) { best = language; top = score; }
    }
    return best;
}
