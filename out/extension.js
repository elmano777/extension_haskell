"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = require("vscode");
const child_process_1 = require("child_process");
const os = require("os");
const path = require("path");
const fs = require("fs");
function runChecker(filePath) {
    const cfg = vscode.workspace.getConfiguration('musugar');
    const projectPath = cfg.get('haskellProjectPath', '');
    const useExt = cfg.get('useExtendedGrammar', true);
    const args = ['exec', '--', 'APEGLitleToy-exe'];
    if (!useExt) {
        args.push('--base');
    }
    args.push(filePath);
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)('stack', args, { cwd: projectPath }, (err, stdout, stderr) => {
            const out = stdout || '';
            if (!out.trim() && err) {
                reject(new Error(stderr || err.message));
                return;
            }
            resolve(parseOutput(out));
        });
    });
}
function parseOutput(out) {
    const result = { accepted: false, offset: 0, errors: [], tree: '' };
    const lines = out.split('\n');
    let inTree = false;
    const treeLines = [];
    for (const line of lines) {
        if (inTree) {
            treeLines.push(line);
            continue;
        }
        if (line === 'STATUS ACCEPTED') {
            result.accepted = true;
        }
        else if (line === 'STATUS REJECTED') {
            result.accepted = false;
        }
        else if (line === 'TREE') {
            inTree = true;
        }
        else if (line.startsWith('OFFSET ')) {
            result.offset = parseInt(line.slice(7), 10) || 0;
        }
        else if (line.startsWith('ERROR ')) {
            result.errors.push(line.slice(6).trim());
        }
    }
    result.tree = treeLines.join('\n').replace(/\s+$/, '');
    return result;
}
const MUSUGAR_KEYWORDS = new Set([
    'define', 'newSyn', 'syntax', 'block', 'extBlock',
    'if', 'else', 'while', 'loop', 'for', 'foreach', 'return',
    'repeat', 'until', 'unless', 'to', 'true', 'false',
    'print', 'read', 'pair', 'fst', 'snd',
]);
function blankOut(s) {
    return s.replace(/[^\n]/g, ' ');
}
function maskComments(text) {
    let t = text.replace(/--[^\n]*/g, m => blankOut(m));
    t = t.replace(/\{-[\s\S]*?-\}/g, m => blankOut(m));
    return t;
}
function maskDefineBlocks(text) {
    const chars = text.split('');
    const re = /\bdefine\b/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        let i = m.index;
        while (i < text.length && text[i] !== '{') {
            i++;
        }
        if (i >= text.length) {
            break;
        }
        let depth = 0;
        let j = i;
        for (; j < text.length; j++) {
            if (text[j] === '{') {
                depth++;
            }
            else if (text[j] === '}') {
                depth--;
                if (depth === 0) {
                    j++;
                    break;
                }
            }
        }
        for (let k = m.index; k < j; k++) {
            if (chars[k] !== '\n') {
                chars[k] = ' ';
            }
        }
    }
    return chars.join('');
}
function declaredVariables(doc) {
    const masked = maskDefineBlocks(maskComments(doc.getText()));
    const declared = new Set();
    for (const m of masked.matchAll(/([A-Za-z_]\w*)\s*:=/g)) {
        declared.add(m[1]);
    }
    for (const m of masked.matchAll(/\bread\s*\(\s*([A-Za-z_]\w*)/g)) {
        declared.add(m[1]);
    }
    for (const m of masked.matchAll(/\bforeach\s*\(\s*([A-Za-z_]\w*)\s*:/g)) {
        declared.add(m[1]);
    }
    return declared;
}
function semanticErrors(doc) {
    const masked = maskDefineBlocks(maskComments(doc.getText()));
    const declared = declaredVariables(doc);
    const diags = [];
    for (const m of masked.matchAll(/[A-Za-z_]\w*/g)) {
        const name = m[0];
        const idx = m.index;
        if (MUSUGAR_KEYWORDS.has(name)) {
            continue;
        }
        const after = masked.slice(idx + name.length);
        if (/^\s*:=/.test(after)) {
            continue;
        }
        if (/^\s*\(/.test(after)) {
            continue;
        }
        if (declared.has(name)) {
            continue;
        }
        const range = new vscode.Range(doc.positionAt(idx), doc.positionAt(idx + name.length));
        diags.push(new vscode.Diagnostic(range, `Variable '${name}' usada pero no declarada.`, vscode.DiagnosticSeverity.Error));
    }
    return diags;
}
function activate(context) {
    const keywords = [
        { label: 'define', detail: 'Define a new syntax extension', kind: vscode.CompletionItemKind.Keyword },
        { label: 'newSyn', detail: 'Declare a new syntax rule', kind: vscode.CompletionItemKind.Keyword },
        { label: 'syntax', detail: 'Open an extended syntax block', kind: vscode.CompletionItemKind.Keyword },
        { label: 'block', detail: 'Open a base language block', kind: vscode.CompletionItemKind.Keyword },
        { label: 'extBlock', detail: 'Open an extended block', kind: vscode.CompletionItemKind.Keyword },
        { label: 'if', detail: 'If statement', kind: vscode.CompletionItemKind.Keyword },
        { label: 'loop', detail: 'Loop while condition is true', kind: vscode.CompletionItemKind.Keyword },
        { label: 'repeat', detail: 'Do-while loop (repeat...until extension)', kind: vscode.CompletionItemKind.Keyword },
        { label: 'until', detail: 'Closes a repeat block', kind: vscode.CompletionItemKind.Keyword },
        { label: 'unless', detail: 'Negated if (unless extension)', kind: vscode.CompletionItemKind.Keyword },
        { label: 'for', detail: 'For loop (requires sfor extension)', kind: vscode.CompletionItemKind.Keyword },
        { label: 'foreach', detail: 'Foreach loop (requires sforeach ext)', kind: vscode.CompletionItemKind.Keyword },
        { label: 'print', detail: 'Print a value to output', kind: vscode.CompletionItemKind.Function },
        { label: 'read', detail: 'Read a value from input', kind: vscode.CompletionItemKind.Function },
        { label: 'pair', detail: 'Create a pair (requires pair ext)', kind: vscode.CompletionItemKind.Function },
        { label: 'fst', detail: 'First element of a pair', kind: vscode.CompletionItemKind.Function },
        { label: 'snd', detail: 'Second element of a pair', kind: vscode.CompletionItemKind.Function },
    ];
    const completionProvider = vscode.languages.registerCompletionItemProvider('musugar', {
        provideCompletionItems() {
            return keywords.map(k => {
                const item = new vscode.CompletionItem(k.label, k.kind);
                item.detail = k.detail;
                return item;
            });
        }
    });
    const snippetProvider = vscode.languages.registerCompletionItemProvider('musugar', {
        provideCompletionItems() {
            const defineSnippet = new vscode.CompletionItem('define block', vscode.CompletionItemKind.Snippet);
            defineSnippet.insertText = new vscode.SnippetString('define ${1:extensionName} {\n\t${2:-- rules here}\n}');
            defineSnippet.detail = 'Define a new syntax extension';
            const syntaxSnippet = new vscode.CompletionItem('syntax block', vscode.CompletionItemKind.Snippet);
            syntaxSnippet.insertText = new vscode.SnippetString('syntax ${1:extensionName} {\n\t${2:-- code here}\n}');
            syntaxSnippet.detail = 'Open an extended syntax block';
            const loopSnippet = new vscode.CompletionItem('loop', vscode.CompletionItemKind.Snippet);
            loopSnippet.insertText = new vscode.SnippetString('loop(${1:condition}) {\n\t${2:print(x);}\n}');
            loopSnippet.detail = 'Loop statement';
            const ifSnippet = new vscode.CompletionItem('if', vscode.CompletionItemKind.Snippet);
            ifSnippet.insertText = new vscode.SnippetString('if(${1:condition}) {\n\t${2:print(x);}\n}');
            ifSnippet.detail = 'If statement';
            const repeatSnippet = new vscode.CompletionItem('repeat until', vscode.CompletionItemKind.Snippet);
            repeatSnippet.insertText = new vscode.SnippetString('repeat {\n\t${1:print(x);}\n} until ( ${2:condition} );');
            repeatSnippet.detail = 'Do-while loop (repeat...until extension)';
            const unlessSnippet = new vscode.CompletionItem('unless', vscode.CompletionItemKind.Snippet);
            unlessSnippet.insertText = new vscode.SnippetString('unless ( ${1:condition} ) {\n\t${2:print(x);}\n}');
            unlessSnippet.detail = 'Negated conditional (unless extension)';
            return [defineSnippet, syntaxSnippet, loopSnippet, ifSnippet, repeatSnippet, unlessSnippet];
        }
    });
    const variableProvider = vscode.languages.registerCompletionItemProvider('musugar', {
        provideCompletionItems(document) {
            const vars = declaredVariables(document);
            return Array.from(vars).map(name => {
                const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Variable);
                item.detail = 'Variable declarada en este archivo';
                return item;
            });
        }
    });
    const hoverProvider = vscode.languages.registerHoverProvider('musugar', {
        provideHover(document, position) {
            const word = document.getText(document.getWordRangeAtPosition(position));
            const info = {
                'define': '**define** — Declares a new syntax extension rule.\n\n`define ruleName { ... }`',
                'syntax': '**syntax** — Activates an extension inside this block only.\n\n`syntax ruleName { ... }`',
                'block': '**block** — A block using only base language rules.',
                'extBlock': '**extBlock** — A block with extended syntax activated.',
                'loop': '**loop** — Repeats while condition is true.\n\n`loop(cond) { ... }`',
                'if': '**if** — Conditional statement.\n\n`if(cond) { ... }`',
                'repeat': '**repeat** — Runs the block once, then repeats until condition is true (do-while).\n\n`repeat { ... } until (cond);`',
                'until': '**until** — Closes a `repeat` block and gives its stop condition.\n\n`repeat { ... } until (cond);`',
                'unless': '**unless** — Runs the block only if condition is false (negated `if`).\n\n`unless (cond) { ... }`',
                'print': '**print** — Prints a value.\n\n`print(expr);`',
                'read': '**read** — Reads a value from input.\n\n`read(x);`',
                'for': '**for** — For loop (needs `sfor` extension activated).',
                'foreach': '**foreach** — Foreach loop (needs `sforeach` extension activated).',
                'pair': '**pair** — Creates a pair of values (needs `pair` extension).',
                'fst': '**fst** — Returns first element of a pair.',
                'snd': '**snd** — Returns second element of a pair.',
            };
            if (info[word]) {
                return new vscode.Hover(new vscode.MarkdownString(info[word]));
            }
        }
    });
    const diagnostics = vscode.languages.createDiagnosticCollection('musugar');
    async function checkDocument(doc) {
        if (doc.languageId !== 'musugar') {
            return;
        }
        const tmp = path.join(os.tmpdir(), `musugar-check-${process.pid}.sugar`);
        fs.writeFileSync(tmp, doc.getText());
        let res;
        try {
            res = await runChecker(tmp);
        }
        catch (e) {
            diagnostics.set(doc.uri, [new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), `No se pudo ejecutar el parser Haskell: ${e.message}. Revisa la configuración 'musugar.haskellProjectPath' y que hayas corrido 'stack build'.`, vscode.DiagnosticSeverity.Warning)]);
            return;
        }
        if (res.accepted) {
            diagnostics.set(doc.uri, semanticErrors(doc));
            return;
        }
        const start = doc.positionAt(res.offset);
        const lineEnd = doc.lineAt(start.line).range.end;
        const realErrors = res.errors.filter(e => e.trim().length > 0);
        const msg = realErrors.length > 0
            ? realErrors.join('; ')
            : 'El programa no es válido según la gramática μSugar (REJECTED).';
        diagnostics.set(doc.uri, [new vscode.Diagnostic(new vscode.Range(start, lineEnd), msg, vscode.DiagnosticSeverity.Error)]);
    }
    let debounce;
    context.subscriptions.push(vscode.workspace.onDidOpenTextDocument(checkDocument), vscode.workspace.onDidSaveTextDocument(checkDocument), vscode.window.onDidChangeActiveTextEditor(editor => {
        if (editor) {
            checkDocument(editor.document);
        }
    }), vscode.workspace.onDidChangeTextDocument(e => {
        if (debounce) {
            clearTimeout(debounce);
        }
        debounce = setTimeout(() => checkDocument(e.document), 400);
    }));
    vscode.workspace.textDocuments.forEach(checkDocument);
    const astCommand = vscode.commands.registerCommand('musugar.showAST', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.languageId !== 'musugar') {
            vscode.window.showWarningMessage('Abre un archivo .sugar primero.');
            return;
        }
        const tmp = path.join(os.tmpdir(), `musugar-ast-${process.pid}.sugar`);
        fs.writeFileSync(tmp, editor.document.getText());
        let res;
        try {
            res = await runChecker(tmp);
        }
        catch (e) {
            vscode.window.showErrorMessage(`Error al ejecutar el parser: ${e.message}`);
            return;
        }
        const panel = vscode.window.createWebviewPanel('musugarAST', 'μSugar AST', vscode.ViewColumn.Beside, {});
        const body = res.accepted
            ? `<h2 style="color:#4ec9b0">✓ ACCEPTED</h2><pre>${escapeHtml(res.tree)}</pre>`
            : `<h2 style="color:#f48771">✗ REJECTED</h2><p>${escapeHtml(res.errors.join('; ') || 'El programa no parsea con la gramática μSugar.')}</p>`;
        panel.webview.html = `<!DOCTYPE html><html><body style="font-family:monospace">
      <pre style="font-family:inherit">${''}</pre>${body}</body></html>`;
    });
    context.subscriptions.push(completionProvider, snippetProvider, variableProvider, hoverProvider, diagnostics, astCommand);
}
function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function deactivate() { }
//# sourceMappingURL=extension.js.map