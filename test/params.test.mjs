import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  checkValue, escapeBraces, expand, expandSegments, extractParams, fillDefaults, findPlaceholders, MAX_DEFAULT, MAX_PARAMS, MAX_VALUE, NAME_RE, parseTemplate, stepPlaceholder, templateIssues, toEditorText, valueMessage,
} from '../src/core/params.ts';

const names = (t) => extractParams(t).map((p) => p.name);

test('params: names, order, duplicates, defaults', () => {
  assert.deepEqual(extractParams('ssh {{user}}@{{host}} -p {{port=22}} {{user}}'), [
    { name: 'user', def: null }, { name: 'host', def: null }, { name: 'port', def: '22' },
  ]);
  assert.deepEqual(names('no params here'), []);
  assert.deepEqual(extractParams('{{a}} {{a=x}} {{a=y}}'), [{ name: 'a', def: 'x' }], 'first default that was given wins');
  assert.deepEqual(extractParams('{{a=}}'), [{ name: 'a', def: '' }], 'an empty default is a default');
  assert.deepEqual(extractParams('{{a=b=c}}'), [{ name: 'a', def: 'b=c' }], 'the default runs to the first }}; = is allowed in it');
  assert.deepEqual(extractParams('{{_x-1}}'), [{ name: '_x-1', def: null }]);
});

test('params: what is NOT a parameter stays as written (Go templates, spaces, bad names, unbalanced)', () => {
  for (const t of ['{{ name }}', '{{.Names}}', '{{json .}}', '{{a b}}', '{{1abc}}', '{{-x}}', '{{}}', '{{x', 'x}}', '{ {x} }', '}}{{', '{{a.b}}']) {
    const e = expand(t, { Names: 'zzz', x: 'v', name: 'v', json: 'v' });
    assert.equal(e.text, t, `unchanged: ${t}`);
  }
  assert.deepEqual(names('{{{x}}}'), ['x'], 'extra braces around a parameter: the inner {{x}} is the parameter');
  assert.equal(expand('{{{x}}}', { x: 'V' }).text, '{V}');
  assert.equal(expand('{{a {{b}}', { b: 'B' }).text, '{{a B', 'unbalanced: the second {{ still gets its chance');
  assert.equal(expand('{{a {{b}} }}', { b: 'B' }).text, '{{a B }}');
  assert.equal(expand('{{a={{b}}}}', { b: 'B' }).text, '{{a=B}}', 'a default cannot hold {{: it is not a parameter, the inner one is');
  assert.deepEqual(templateIssues('docker ps --format {{.Names}} {{x}}').map((i) => i.kind), ['not-a-parameter']);
  assert.equal(NAME_RE.test('a'.repeat(32)), true);
  assert.equal(NAME_RE.test('a'.repeat(33)), false);
  assert.equal(parseTemplate(`{{${'a'.repeat(33)}}}`).tokens.some((t) => t.t === 'param'), false, 'a 33-character name is not a parameter');
});

test('params: escape \\{{ gives a literal {{; only ONE backslash is consumed', () => {
  assert.equal(expand('echo \\{{x}}', { x: 'V' }).text, 'echo {{x}}');
  assert.deepEqual(names('echo \\{{x}}'), []);
  assert.equal(expand('\\{{x}} {{x}}', { x: 'V' }).text, '{{x}} V');
  assert.equal(expand('\\\\{{x}}', { x: 'V' }).text, '\\{{x}}', 'two backslashes: one is eaten, the other stays, and {{x}} stays text');
  assert.equal(expand('\\{{x}}\\{{y}}', {}).text, '{{x}}{{y}}');
  assert.equal(expand('{{a}}\\{{b}}', { a: 'A' }).text, 'A{{b}}');
  assert.equal(expand('a\\b {{x}}', { x: '1' }).text, 'a\\b 1', 'a backslash not before {{ is untouched');
  assert.equal(escapeBraces('x {{a}} y'), 'x \\{{a}} y');
  assert.equal(expand(escapeBraces('{{a}} {{b=1}}'), { a: 'zz' }).text, '{{a}} {{b=1}}', 'escapeBraces round-trips');
});

test('params: expansion: value, default, missing; an empty value counts as not given', () => {
  assert.deepEqual(expand('a {{x}} b {{y=dflt}} c {{z}}', { x: '1' }), { text: 'a 1 b dflt c {{z}}', unresolved: ['z'] });
  assert.deepEqual(expand('{{x=d}}', { x: '' }), { text: 'd', unresolved: [] });
  assert.deepEqual(expand('{{x}}{{x}}{{y}}{{y}}', {}), { text: '{{x}}{{x}}{{y}}{{y}}', unresolved: ['x', 'y'] }, 'listed once each, in order');
  assert.equal(expand('{{x}} {{x}}', { x: 'v' }).text, 'v v', 'a duplicate is filled everywhere');
  assert.equal(expand('{{x}}', Object.create({ x: 'inherited' })).text, '{{x}}', 'inherited properties are not values');
  assert.equal(expand('{{constructor}} {{__proto__}} {{toString}}', {}).text, '{{constructor}} {{__proto__}} {{toString}}', 'prototype names are plain parameters');
  assert.deepEqual(expand('', {}), { text: '', unresolved: [] });
});

test('params: a value is used as text and never searched again (no re-expansion, no injection of placeholders)', () => {
  assert.equal(expand('{{a}} {{b}}', { a: '{{b}}', b: 'B' }).text, '{{b}} B');
  assert.equal(expand('{{a}}', { a: '\\{{x}}' }).text, '\\{{x}}');
  assert.equal(expand('{{a}}', { a: '$(rm -rf ~); `x` && y | z' }).text, '$(rm -rf ~); `x` && y | z', 'no shell quoting: the value is plain text (the editor shows it before anything runs)');
  assert.equal(expand('{{a}}', { a: '$&$1$`' }).text, '$&$1$`', 'no String.replace special patterns');
});

test('params: checkValue refuses line breaks and control characters (a pasted value cannot run a second command)', () => {
  assert.equal(checkValue('plain value with spaces; and ; semicolons'), null);
  assert.equal(checkValue('héllo 日本語 🎉'), null);
  assert.equal(checkValue(''), null);
  assert.equal(checkValue('a\nb'), 'line-break');
  assert.equal(checkValue('a\rb'), 'line-break');
  assert.equal(checkValue('a b'), 'line-break');
  assert.equal(checkValue('a b'), 'line-break');
  assert.equal(checkValue('a\tb'), 'control');
  assert.equal(checkValue('a\u001bb'), 'control');
  assert.equal(checkValue('a\u0000b'), 'control');
  assert.equal(checkValue('a\u007fb'), 'control');
  assert.equal(checkValue('x'.repeat(MAX_VALUE)), null);
  assert.equal(checkValue('x'.repeat(MAX_VALUE + 1)), 'too-long');
  for (const p of ['line-break', 'control', 'too-long']) assert.ok(valueMessage(p).length > 10);
});

test('params: defaults cannot hold control characters, {{ or more than 200 characters (then it is not a parameter)', () => {
  assert.deepEqual(names('{{a=x\ny}}'), []);
  assert.deepEqual(names('{{a=x\ty}}'), []);
  assert.deepEqual(names(`{{a=${'d'.repeat(MAX_DEFAULT)}}}`), ['a']);
  assert.deepEqual(names(`{{a=${'d'.repeat(MAX_DEFAULT + 1)}}}`), []);
  assert.equal(expand('{{a=x\ny}}', {}).text, '{{a=x\ny}}');
});

test('params: templateIssues: too many parameters, conflicting defaults, look-alikes', () => {
  assert.deepEqual(templateIssues('{{a}} {{b=1}}'), []);
  assert.deepEqual(templateIssues('{{a=1}} {{a=2}}'), [{ kind: 'conflicting-defaults', name: 'a' }]);
  assert.deepEqual(templateIssues('{{a}} {{a=2}}'), [], 'one with, one without a default is fine');
  const many = Array.from({ length: MAX_PARAMS + 1 }, (_, i) => `{{p${i}}}`).join(' ');
  assert.deepEqual(templateIssues(many), [{ kind: 'too-many', count: MAX_PARAMS + 1 }]);
  assert.deepEqual(templateIssues(Array.from({ length: MAX_PARAMS }, (_, i) => `{{p${i}}}`).join(' ')), []);
  assert.deepEqual(templateIssues('{{ x }} {{.a}}').map((i) => i.text), ['{{ x }}', '{{.a}}']);
});

test('params: segments say where each part came from (for the highlighted view)', () => {
  assert.deepEqual(expandSegments('a {{x}} {{y=d}} {{z}} b', { x: 'X' }), [
    { text: 'a ', kind: 'text' }, { text: 'X', kind: 'value' }, { text: ' ', kind: 'text' }, { text: 'd', kind: 'default' }, { text: ' ', kind: 'text' },
    { text: '{{z}}', kind: 'missing' }, { text: ' b', kind: 'text' },
  ]);
  assert.deepEqual(expandSegments('', {}), []);
});

test('params: findPlaceholders gives offsets into the text that is still unfilled', () => {
  const t = 'scp {{src}} host:{{dst=/tmp}} {{src}}';
  const out = findPlaceholders(t, new Set(['src']));
  assert.deepEqual(out, [{ name: 'src', start: 4, end: 11 }, { name: 'src', start: 30, end: 37 }]);
  for (const p of out) assert.equal(t.slice(p.start, p.end), '{{src}}');
});

test('params: hostile and huge input: nesting, 1 MB without a closing brace, a million {{, giant names, in linear time', () => {
  const t0 = Date.now();
  const cases = [
    '{{'.repeat(500_000),                      // a million braces, never closed
    '{{a'.repeat(300_000),                     // each one open
    '{{' + 'a'.repeat(1_000_000),              // one giant open name
    '{{' + 'a'.repeat(1_000_000) + '}}',       // one giant closed name
    '{{x=' + 'd'.repeat(1_000_000) + '}}',     // one giant default
    '{{a}}'.repeat(200_000),                   // 1 MB of parameters
    '{{a {{b {{c '.repeat(80_000),             // nested and unbalanced
    '}}'.repeat(500_000),
    '\\{{'.repeat(300_000),
    '{{a=1}}{{'.repeat(100_000),
  ];
  for (const c of cases) {
    const e = expand(c, { a: 'v' });
    assert.equal(typeof e.text, 'string');
    extractParams(c);
    templateIssues(c);
  }
  const ms = Date.now() - t0;
  assert.ok(ms < 8000, `took ${ms} ms`);
  assert.equal(expand('{{a}}'.repeat(200_000), { a: 'v' }).text, 'v'.repeat(200_000));
  assert.equal(expand('\\{{'.repeat(1000), {}).text, '{{'.repeat(1000));
  assert.deepEqual(names('{{' + 'a'.repeat(1_000_000) + '}}'), []);
});

test('params: many distinct names: counted, never quadratic', () => {
  const t = Array.from({ length: 50_000 }, (_, i) => `{{n${i}}}`).join(' ');
  const t0 = Date.now();
  const e = expand(t, {});
  assert.equal(e.unresolved.length, 50_000);
  assert.equal(extractParams(t).length, 50_000);
  assert.ok(Date.now() - t0 < 3000);
});

test('params: values are not trimmed and defaults keep spaces', () => {
  assert.equal(expand('a{{x}}b', { x: ' v ' }).text, 'a v b');
  assert.equal(expand('a{{x= d }}b', {}).text, 'a d b');
});

test('params: toEditorText leaves the parameters as written, resolves escapes, expands nothing', () => {
  const e = toEditorText('ssh {{user}}@{{host=h1}} -p {{port}} \\{{lit}} {{user}}');
  assert.equal(e.text, 'ssh {{user}}@{{host=h1}} -p {{port}} {{lit}} {{user}}');
  assert.deepEqual([...e.names], ['user', 'host', 'port']);
  assert.deepEqual(toEditorText('plain'), { text: 'plain', names: new Set() });
  assert.equal(toEditorText('docker ps --format {{.Names}}').text, 'docker ps --format {{.Names}}');
  assert.equal(toEditorText('$(rm -rf ~) {{x}}').text, '$(rm -rf ~) {{x}}', 'it is text; nothing is run or quoted');
});

test('params: stepPlaceholder: next / previous, going round, from any selection', () => {
  const t = 'a {{x}} b {{y}} c {{z}}';
  const l = findPlaceholders(t, new Set(['x', 'y', 'z']));
  assert.deepEqual(l.map((p) => p.name), ['x', 'y', 'z']);
  assert.equal(stepPlaceholder(l, 0, 0, 1).name, 'x');
  assert.equal(stepPlaceholder(l, l[0].start, l[0].end, 1).name, 'y', 'from a selected placeholder, the next one');
  assert.equal(stepPlaceholder(l, l[2].start, l[2].end, 1).name, 'x', 'wraps');
  assert.equal(stepPlaceholder(l, l[1].end, l[1].end, 1).name, 'z');
  assert.equal(stepPlaceholder(l, l[2].end, l[2].end, 1).name, 'x');
  assert.equal(stepPlaceholder(l, l[1].start, l[1].end, -1).name, 'x');
  assert.equal(stepPlaceholder(l, l[0].start, l[0].end, -1).name, 'z', 'wraps backwards');
  assert.equal(stepPlaceholder(l, t.length, t.length, -1).name, 'z');
  assert.equal(stepPlaceholder([], 0, 0, 1), null);
  assert.equal(stepPlaceholder(l.slice(0, 1), l[0].start, l[0].end, 1).name, 'x', 'a single one stays');
});

test('params: fillDefaults: defaults are used, the ones without stay and are reported; other {{ }} are not touched', () => {
  const r = fillDefaults('a {{x=1}} {{y}} {{y}} {{z=}} {{.Names}} {{q=9}}', new Set(['x', 'y', 'z']));
  assert.deepEqual(r, { text: 'a 1 {{y}} {{y}}  {{.Names}} {{q=9}}', open: ['y'], filled: 2 });
  assert.deepEqual(fillDefaults('nothing', new Set(['x'])), { text: 'nothing', open: [], filled: 0 });
  assert.equal(fillDefaults('{{a=1}}', new Set()).text, '{{a=1}}', 'names that are not pending are left alone');
});
