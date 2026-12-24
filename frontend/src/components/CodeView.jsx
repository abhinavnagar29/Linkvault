import { useMemo, useState } from 'react';
import { Code } from 'lucide-react';
import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-light';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import c from 'react-syntax-highlighter/dist/esm/languages/prism/c';
import cpp from 'react-syntax-highlighter/dist/esm/languages/prism/cpp';
import csharp from 'react-syntax-highlighter/dist/esm/languages/prism/csharp';
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css';
import docker from 'react-syntax-highlighter/dist/esm/languages/prism/docker';
import go from 'react-syntax-highlighter/dist/esm/languages/prism/go';
import java from 'react-syntax-highlighter/dist/esm/languages/prism/java';
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';
import jsx from 'react-syntax-highlighter/dist/esm/languages/prism/jsx';
import kotlin from 'react-syntax-highlighter/dist/esm/languages/prism/kotlin';
import markdown from 'react-syntax-highlighter/dist/esm/languages/prism/markdown';
import markup from 'react-syntax-highlighter/dist/esm/languages/prism/markup';
import php from 'react-syntax-highlighter/dist/esm/languages/prism/php';
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import ruby from 'react-syntax-highlighter/dist/esm/languages/prism/ruby';
import rust from 'react-syntax-highlighter/dist/esm/languages/prism/rust';
import sql from 'react-syntax-highlighter/dist/esm/languages/prism/sql';
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript';
import yaml from 'react-syntax-highlighter/dist/esm/languages/prism/yaml';
import { detectLanguage, LANGUAGES, MAX_HIGHLIGHT } from '../utils/language';

Object.entries({ bash, c, cpp, csharp, css, docker, go, java, javascript, json, jsx, kotlin, markdown, markup, php, python, ruby, rust, sql, typescript, yaml })
    .forEach(([name, grammar]) => SyntaxHighlighter.registerLanguage(name, grammar));

// Code starts highlighted and ordinary writing starts plain. The reader can change both.
export default function CodeView({ text, children }) {
    const detected = useMemo(() => detectLanguage(text), [text]);
    const tooLong = text.length > MAX_HIGHLIGHT;
    const [on, setOn] = useState(detected !== null);
    const [language, setLanguage] = useState(detected ?? 'text');
    const highlight = on && !tooLong;

    return (
        <>
            <div className="flex flex-wrap items-center justify-end gap-2 mb-3">
                {tooLong ? <p className="text-xs text-gray-400 mr-auto">Too long to highlight</p> : (
                    <>
                        {on && (
                            <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language" className="px-3 py-2 input-field rounded-lg text-sm font-medium">
                                <option value="text">Plain, with line numbers</option>
                                {Object.entries(LANGUAGES).map(([key, label]) => <option key={key} value={key}>{label}{key === detected ? ' (detected)' : ''}</option>)}
                            </select>
                        )}
                        <button type="button" aria-pressed={on} onClick={() => setOn(!on)} className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm ${on ? 'bg-primary-600 text-white cursor-pointer' : 'glass-hover text-gray-200'}`}>
                            <Code className="w-4 h-4" /> Syntax {on ? 'on' : 'off'}
                        </button>
                    </>
                )}
                {children}
            </div>
            {highlight ? (
                <SyntaxHighlighter language={language} style={vscDarkPlus} showLineNumbers customStyle={{ margin: 0, borderRadius: '0.75rem', fontSize: '0.875rem', maxHeight: '36rem' }}>
                    {text}
                </SyntaxHighlighter>
            ) : (
                <pre className="bg-black/20 rounded-lg p-5 max-h-[36rem] overflow-y-auto text-gray-200 whitespace-pre-wrap break-words font-mono text-sm">{text}</pre>
            )}
        </>
    );
}
