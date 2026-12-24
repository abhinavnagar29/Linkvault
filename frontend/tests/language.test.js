import assert from 'node:assert/strict';
import { it } from 'node:test';
import { detectLanguage, LANGUAGES } from '../src/utils/language.js';

const samples = {
    javascript: ['let x = 5;', 'console.log("hi")', 'function add(a, b) { return a + b }', 'const { a, b } = require("x");', 'arr.map(x => x * 2)', "import axios from 'axios';\nawait axios.get(url)",
        'for (let i = 0; i < 5; i++) {\n  total += i;\n}', 'async function main() {\n  const res = await fetch("/api");\n  if (res.status === 200) console.log(res);\n}'],
    typescript: ['interface User {\n  id: number;\n}', 'const name: string = "a";', 'function f(a: number): string { return `${a}` }'],
    jsx: ['export default function App() {\n  const [n, setN] = useState(0);\n  return <button className="a" onClick={() => setN(n + 1)}>{n}</button>;\n}'],
    python: ['print("hello")\nfor i in range(3):\n    print(i)', 'def f(x):\n    return x', 'import numpy as np', 'from os import path', 'class A(B):\n    pass', 'x = [1, 2]\nif len(x) > 1:\n    print(x)'],
    java: ['public class Main {\n  public static void main(String[] args) {\n    System.out.println("hi");\n  }\n}', 'private int count;'],
    cpp: ['#include <iostream>\nusing namespace std;\nint main() { cout << "hi"; }', '#include <bits/stdc++.h>\nint main() {}', 'vector<int> v;\nstd::sort(v.begin(), v.end());'],
    c: ['#include <stdio.h>\nint main() { printf("hi"); return 0; }', '#include <stdlib.h>\nint *p = malloc(4);'],
    csharp: ['using System;\nclass A { static void Main() { Console.WriteLine("x"); } }'],
    go: ['package main\nimport "fmt"\nfunc main() {\n  x := 1\n  fmt.Println(x)\n}'],
    rust: ['fn main() {\n    let mut x = 1;\n    println!("{}", x);\n}'],
    kotlin: ['fun main() {\n    val x = 1\n    println(x)\n}'],
    ruby: ['def hi(name)\n  puts "hi #{name}"\nend'],
    php: ['<?php echo "hi"; ?>'],
    sql: ['SELECT * FROM users WHERE id = 1;', 'select name\nfrom people p\njoin x on x.id = p.id', 'INSERT INTO users (a) VALUES (1)', 'create table t (id int)', 'UPDATE users SET a = 1'],
    markup: ['<!DOCTYPE html><html></html>', '<div class="a"><p>hi</p></div>', '<?xml version="1.0"?><a/>'],
    css: ['.a {\n  color: red;\n}', ':root { --x: 1px; }', 'body { margin: 0; padding: 0; }'],
    json: ['{"a": 1}', '[1, 2, {"b": null}]'],
    yaml: ['services:\n  web:\n    image: nginx\n', 'name: CI\non:\n  push:\n    branches: main\n'],
    bash: ['#!/bin/bash\necho hi', 'npm install\nnpm run dev', 'sudo apt-get update', 'git clone https://x.com/a.git\ncd a'],
    docker: ['FROM node:20\nWORKDIR /app\nCOPY . .\nRUN npm ci'],
    markdown: ['# Title\n\nSome **bold** text and a [link](https://x.com)'],
};
const writing = ['', 'hello', 'Hi Asha, please select a seat from the list and update me. Thanks!', 'Let me know if this works: I will import the data from the class tomorrow.',
    'WiFi password: abc123', 'Username: raj\nPassword: x!y', 'Meeting at 5pm.\n- bring laptop\n- bring notes', 'https://example.com/a?b=c', 'If you can, call me: 98765', 'Create a table for the function, then return it.',
    'Select the best option from\nthe list below', 'नमस्ते, यह एक संदेश है', '{ not json at all }', 'Dear team,\n\nThe public interface is private until Monday; delete from your calendar.\n\nRegards', 'a < b and c > d', 'I <3 you'];

for (const [language, texts] of Object.entries(samples)) {
    it(`recognises ${LANGUAGES[language]}`, () => { for (const text of texts) assert.equal(detectLanguage(text), language, text); });
}
it('leaves ordinary writing alone', () => { for (const text of writing) assert.equal(detectLanguage(text), null, text); });
it('stays fast on large and awkward texts', () => {
    const start = Date.now();
    for (const text of ['a'.repeat(1e6), 'select '.repeat(1e5), '<a '.repeat(3e5), `${'x: y\n'.repeat(2e5)}`, '{'.repeat(1e6), ' '.repeat(1e6), 'a{b:c;'.repeat(1e5), 'update a set '.repeat(5e4)]) detectLanguage(text);
    assert.ok(Date.now() - start < 1500, `took ${Date.now() - start} ms`);
});
