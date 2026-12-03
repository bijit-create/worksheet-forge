'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { audit, polynomial } = require('./checker');

const choices = [
  'B1. Which is the correct expansion of (x − 6)²?', 'A. x² − 36', 'B. x² − 12x + 36', 'C. x² + 12x + 36',
  'B2. Which is the correct expansion of (a − 9)²?', 'A. a² − 81', 'B. a² + 18a + 81', 'C. a² − 18a + 81',
  'B3. Which is the correct expansion of (2p − 5)²?', 'A. 4p² − 20p + 25', 'B. 4p² − 25', 'C. 4p² + 20p + 25',
];

test('the answer shortcut is reproducible on all three original questions', () => {
  const { rows } = audit([...choices, 'Answer Key', 'B1. B', 'B2. C', 'B3. A']);
  assert.deepEqual(rows.map(row => row.cue.label), ['B', 'C', 'A']);
  assert.ok(rows.every(row => row.keyStatus === 'matches' && row.findings.some(finding => finding.kind === 'leak')));
  assert.match(rows[1].findings[0].fix, /Expand \(a − 9\)²/);
});

test('the revised written questions do not trigger the option cue', () => {
  const { rows } = audit([
    'B1. Expand (2p − 5)².', 'B2. Expand (y + 7)(y − 7).', 'B3. Expand (y + 7)(y − 9).',
    'Answer Key', 'B1. 4p² − 20p + 25', 'B2. y² − 49', 'B3. y² − 2y − 63',
  ]);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.keyStatus === 'matches' && row.findings.length === 0));
});

test('a planted symbolic error is flagged, while equivalent ordering is accepted', () => {
  const { rows } = audit([
    'A1. Expand (x − 3)².', 'A2. Expand (x − 3)².', 'Answer Key',
    'A1. x² − 6x + 8', 'A2. 9 − 6x + x²',
  ]);
  assert.equal(rows[0].keyStatus, 'wrong');
  assert.match(rows[0].findings[0].fix, /x² − 6x \+ 9/);
  assert.equal(rows[1].keyStatus, 'matches');
});

test('arithmetic choices and inline answer leaks are tied to computed answers', () => {
  const { rows } = audit([
    '1. Calculate 8 × 7. A. 54 B. 56 C. 58', '2. Evaluate (5 + 6) × 3.', 'Answer: 33',
    '3. Evaluate 5 + 6. Answer: _____', 'Answer Key: 1. C; 2. 33; 3. 11',
  ]);
  assert.equal(rows[0].findings[0].fix, 'Change the key to option B (56).');
  assert.equal(rows[1].findings[0].kind, 'leak');
  assert.equal(rows[2].findings.length, 0);
});

test('a missing key, ambiguous IDs, unsupported prompts and unreadable maths stay unchecked', () => {
  const { rows, notices } = audit([
    'Q1. Expand (x − 3)².', 'Q1. Expand (x + 3)².', '2. Explain why the rule works.',
    '3. Find the value of x.', '4. Calculate [image or object].', '5. Calculate 2 + 3.',
    'Answer Key', 'Q1. x² − 6x + 9', '2. It works.', '3. 5', '4. 12',
  ]);
  assert.equal(rows.length, 6);
  assert.ok(rows.every(row => row.keyStatus === 'unchecked'));
  assert.match(notices.join(' '), /repeat/);
  assert.match(notices.join(' '), /images/);
});

test('multiple correct options are reported and a Word heading ends the preceding question', () => {
  const { rows } = audit([
    'Q1. Calculate 4 × 4. A. 16 B. 4² C. 12',
    '\u0001Section 2', 'Q2. Evaluate −2².',
    'Answer Key', 'Q1. C', 'Q2. −4',
  ]);
  assert.deepEqual(rows[0].findings.map(finding => finding.kind), ['key', 'review']);
  assert.equal(rows[1].keyStatus, 'matches');
});

test('expressions outside the supported grammar and magnitude fail closed', () => {
  for (const input of ['2 3', 'x+y', '2/3', '2/2x', '2^2^2', '((9999999999)^12)^12', 'alert(1)']) {
    assert.equal(polynomial(input), null, input);
  }
});
