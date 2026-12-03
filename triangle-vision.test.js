'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { audit } = require('./checker');
const vision = require('./triangle-vision');
const rowFor = (key, prompt = 'Find x in the triangle shown.') =>
  audit(['1. ' + prompt, '\u00020\u0003', 'Answer Key', '1. ' + key]).rows[0];
const reading = (text, words = text.split(/\s+/)) => ({
  text,
  words: words.map(word => typeof word === 'string' ? { text: word, confidence: 90 } : word),
});

test('read a figure reference, then check the wrong key from OCR labels', () => {
  const row = rowFor('80°');
  assert.deepEqual(row.question.figures, [0]);
  assert.equal(row.keyStatus, 'unchecked');
  assert.equal(vision.target(row), 'x');
  assert.equal(vision.findings(row, 'x', reading('X\n58° 52°')), true);
  assert.equal(row.keyStatus, 'wrong');
  assert.match(row.findings[0].fix, /70°/);
});

test('show the printed answer while accepting the corresponding key', () => {
  const row = rowFor('70');
  vision.findings(row, 'x', reading('x = 70°\nX\n58° 52°'));
  assert.equal(row.keyStatus, 'matches');
  assert.equal(row.findings[0].kind, 'leak');
  assert.match(row.findings[0].evidence, /x = 70°/);
});

test('a contradictory printed label needs review before judging the key', () => {
  const row = rowFor('65°');
  vision.findings(row, 'x', reading('x = 65°\nX\n58° 52°'));
  assert.equal(row.keyStatus, 'unchecked');
  assert.deepEqual(row.findings.map(finding => finding.kind), ['review']);
});

test('low-confidence, missing, extra, and impossible labels stay unchecked', () => {
  assert.equal(vision.analyze('x', reading('X 58° 52°', ['X', '58°', { text: '52°', confidence: 65 }])), null);
  assert.equal(vision.analyze('x', reading('58° 52°')), null);
  assert.equal(vision.analyze('x', reading('X 58° 52° 70°')), null);
  assert.equal(vision.analyze('x', reading('X 90° 95°')), null);
});

test('the targeted check leaves exterior angles and non-triangle items for review', () => {
  assert.equal(vision.target(rowFor('120°', 'Find x, the exterior angle of the triangle.')), null);
  assert.equal(vision.target(rowFor('3', 'Find x on the coordinate plot.')), null);
});
