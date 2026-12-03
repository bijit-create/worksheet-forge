'use strict';

const get = id => document.getElementById(id);
const status = get('status');
const report = document.querySelector('.report');
let selection = 0;
let diagramJob;
const previewUrls = [];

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
  if (row.diagramUrl) card.append(diagramPreview(row));
  return card;
}

function diagramPreview(row) {
  const image = element('img', '', 'diagram-preview');
  image.src = row.diagramUrl;
  image.alt = 'Embedded diagram for question ' + row.question.id;
  return image;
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
    if (row.diagramUrl && !row.findings.length) item.append(diagramPreview(row));
    return item;
  }));
  get('coverage').hidden = !rows.length;
  get('results').hidden = false;
}

get('file').addEventListener('change', async event => {
  const file = event.target.files[0];
  const current = ++selection;
  diagramJob = undefined;
  for (const url of previewUrls.splice(0)) URL.revokeObjectURL(url);
  get('error').hidden = true;
  get('results').hidden = true;
  get('coverage').open = false;
  get('vision').hidden = true;
  if (!file) {
    report.setAttribute('aria-busy', 'false');
    status.textContent = 'Choose a Word file to see findings by question.';
    return;
  }
  report.setAttribute('aria-busy', 'true');
  status.textContent = 'Reading ' + file.name + '…';
  try {
    const { lines, readImage } = await WordWorksheet.read(file);
    if (current !== selection) return;
    const audit = WorksheetChecker.audit(lines);
    const candidates = audit.rows.map(row => ({ row, label: TriangleVision.target(row) })).filter(item => item.label);
    for (const row of audit.rows) {
      if (row.question.figures.length) row.reason = 'Needs visual review. This item has an embedded diagram.';
    }
    if (candidates.length && ['https:', 'http:'].includes(location.protocol)) {
      diagramJob = { current, file, audit, readImage, candidates };
      get('vision').hidden = false;
      get('scan-diagrams').disabled = false;
      get('vision-status').textContent = candidates.length + ' triangle ' +
        (candidates.length === 1 ? 'question' : 'questions') +
        ' found. The first check loads about 6 MB of OCR files. Diagrams stay on this device.';
    }
    render(file, audit);
  } catch (error) {
    if (current !== selection) return;
    status.textContent = 'Choose a readable Word worksheet to continue.';
    get('error').textContent = error instanceof Error ? error.message : 'The Word file could not be read.';
    get('error').hidden = false;
  } finally {
    if (current === selection) report.setAttribute('aria-busy', 'false');
  }
});

get('scan-diagrams').addEventListener('click', async () => {
  if (!diagramJob) return;
  const { current, file, audit, readImage, candidates } = diagramJob;
  const button = get('scan-diagrams');
  const message = get('vision-status');
  const batch = candidates.slice(0, 12);
  button.disabled = true;
  message.textContent = 'Loading the on-device OCR model…';
  let vision;
  try {
    vision = await TriangleVision.open();
    let interpreted = 0;
    for (const [index, { row, label }] of batch.entries()) {
      if (current !== selection) return;
      message.textContent = 'Reading diagram ' + (index + 1) + ' of ' + batch.length + '…';
      try {
        const image = await readImage(row.question.figures[0]);
        const reading = await vision.read(image);
        if (current !== selection) return;
        if (TriangleVision.findings(row, label, reading)) interpreted++;
        row.diagramUrl = URL.createObjectURL(image);
        previewUrls.push(row.diagramUrl);
      } catch {
        row.reason = 'Needs visual review. The embedded image could not be read.';
      }
    }
    if (current !== selection) return;
    message.textContent = 'Checked ' + batch.length + ' triangle ' + (batch.length === 1 ? 'diagram' : 'diagrams') +
      '. Read the labels on ' + interpreted + '. Confirm label placement before changing a key.' +
      (candidates.length > batch.length ? ' The remaining diagrams need visual review.' : '');
    render(file, audit);
    diagramJob = undefined;
  } catch {
    if (current === selection) {
      message.textContent = 'The diagram model could not load. The text report is still available. Try again on the live site.';
      button.disabled = false;
    }
  } finally {
    if (vision) await vision.close();
  }
});
