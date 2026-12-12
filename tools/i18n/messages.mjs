// Finds every user-visible message outside markup: menu items, toasts, command
// names, errors and presets. These reach the screen through tx(). Used by the
// catalog test (tests/unit/ui/i18n.test.ts) so a new one cannot go untranslated.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const PROPS = new Set([
  'label',
  'title',
  'text',
  'description',
  'hint',
  'message',
  'name',
  'body',
  'reason',
  'what',
  'tip',
]);
/** Calls whose string arguments are shown, with the argument positions. */
const CALLS = new Map(
  Object.entries({
    'toasts.show': [0],
    show: [0],
    'doc.transaction': [0],
    transaction: [0],
    'store.transaction': [0],
    CommandError: [1, 2],
    ExportError: [1],
    CbpmError: [1],
    Error: [],
    def: [1, 2],
    announce: [0],
    setHint: [0],
    bundled: [2],
  }),
);
const SKIP = [/[\\/](dev|perf|i18n|sample|api|bridge)[\\/]/, /shaders\.ts$/, /perf[\\/]/];

const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
  );
const wordy = (s) => /[A-Za-z]{2}/.test(s.replace(/\{\d+\}/g, ''));

export function scriptMessages(root = 'src') {
  const found = new Map();
  for (const file of ['ui', 'core', 'services', 'canvas'].flatMap((d) => walk(join(root, d)))) {
    if (!/\.(ts|svelte)$/.test(file) || SKIP.some((r) => r.test(file))) continue;
    let code = readFileSync(file, 'utf8');
    if (file.endsWith('.svelte'))
      code = [...code.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const add = (s, why) => {
      const t = s.trim();
      if (wordy(t) && !found.has(t)) found.set(t, `${file.replace(/\\/g, '/')} ${why}`);
    };
    /** Message literals of an expression: branches, templates (as {0} patterns) and arrow bodies. */
    const take = (n, why) => {
      if (!n) return;
      if (ts.isStringLiteralLike(n)) add(n.text, why);
      else if (ts.isTemplateExpression(n)) {
        let key = n.head.text;
        n.templateSpans.forEach((s, i) => {
          key += `{${i}}${s.literal.text}`;
          take(s.expression, why);
        });
        add(key, why);
      } else if (ts.isConditionalExpression(n)) [n.whenTrue, n.whenFalse].forEach((x) => take(x, why));
      else if (ts.isBinaryExpression(n) && /^(\|\||\?\?|\+)$/.test(n.operatorToken.getText()))
        [n.left, n.right].forEach((x) => take(x, why));
      else if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) take(n.expression, why);
      else if (ts.isArrowFunction(n)) {
        if (ts.isBlock(n.body)) {
          const ret = (x) => (ts.isReturnStatement(x) ? take(x.expression, why) : ts.forEachChild(x, ret));
          ret(n.body);
        } else take(n.body, why);
      }
    };
    const visit = (n) => {
      if (ts.isPropertyAssignment(n) && PROPS.has(n.name.getText().replace(/'/g, '')))
        take(n.initializer, n.name.getText());
      else if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
        const callee = n.expression.getText().split('.').slice(-2).join('.');
        const at = CALLS.get(callee) ?? CALLS.get(callee.split('.').pop());
        at?.forEach((i) => n.arguments?.[i] && take(n.arguments[i], callee));
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return found;
}

if (process.argv[1]?.endsWith('messages.mjs'))
  for (const [s, w] of scriptMessages()) console.log(`${JSON.stringify(s)}\t${w}`);
