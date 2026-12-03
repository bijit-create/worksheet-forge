'use strict';

const get = id => document.getElementById(id);
const status = get('status');
const report = document.querySelector('.report');
let selection = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function findingsCard(row, finding) {
  const card = element('article', '', 'finding ' + finding.kind);
  const fix = element('p');
  fix.append(element('strong', 'Suggested fix. '), document.createTextNode(finding.fix));
  card.append(
    element('h3', row.question.id + ' · ' + finding.title),
    element('p', row.question.stem || 'Question text needs review.', 'stem'),
    element('p', finding.evidence),
    fix
  );
  return card;
}

function render(file, audit) {
  const { rows, notices } = audit;
  status.textContent = file.name + ' · ' + rows.length + (rows.length === 1 ? ' question recognized' : ' questions recognized');
  const has = (row, kind) => row.findings.some(finding => finding.kind === kind);
  get('leak-count').textContent = rows.filter(row => has(row, 'leak')).length;
  get('key-count').textContent = rows.filter(row => has(row, 'key')).length;
  get('unchecked-count').textContent = rows.filter(row => row.keyStatus === 'unchecked').length;
  const noticesBox = get('notices');
  const list = element('ul');
  for (const message of notices) list.append(element('li', message));
  noticesBox.replaceChildren(list);
  noticesBox.hidden = !notices.length;

  const cards = rows.flatMap(row => row.findings.map(finding => findingsCard(row, finding)));
  const empty = rows.length
    ? 'These checks found no supported findings. Open the question list to see which keys still need review.'
    : 'No numbered questions were recognized. Add IDs like “1.” or “B1.” before the editable question text.';
  get('findings').replaceChildren(...(cards.length ? cards : [element('p', empty, 'empty')]));
  get('items').replaceChildren(...rows.map(row => {
    const item = element('li');
    item.append(
      element('p', row.question.id + ' · ' + row.question.stem),
      element('p', (row.keyStatus === 'unchecked' ? 'Key unchecked. ' : '') + row.reason)
    );
    if (row.question.options.length) {
      item.append(element('p', row.question.options.map(choice => choice.label + '. ' + choice.text).join(' · ')));
    }
    return item;
  }));
  get('coverage').hidden = !rows.length;
  get('results').hidden = false;
}

get('file').addEventListener('change', async event => {
  const file = event.target.files[0];
  const current = ++selection;
  get('error').hidden = true;
  get('results').hidden = true;
  get('coverage').open = false;
  if (!file) {
    report.setAttribute('aria-busy', 'false');
    status.textContent = 'Choose a Word file to see findings by question.';
    return;
  }
  report.setAttribute('aria-busy', 'true');
  status.textContent = 'Reading ' + file.name + '…';
  try {
    const lines = await WordWorksheet.read(file);
    if (current === selection) render(file, WorksheetChecker.audit(lines));
  } catch (error) {
    if (current !== selection) return;
    status.textContent = 'Choose a readable Word worksheet to continue.';
    get('error').textContent = error instanceof Error ? error.message : 'The Word file could not be read.';
    get('error').hidden = false;
  } finally {
    if (current === selection) report.setAttribute('aria-busy', 'false');
  }
});
