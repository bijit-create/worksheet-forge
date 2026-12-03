'use strict';

const TriangleVision = (() => {
  const angle = /(?<![\d.\-−])(\d{1,3})\s*[°º](?![\w.])/g;
  const minimumConfidence = 75;
  let runtime;

  function target(row) {
    const { stem, figures, options } = row.question;
    if (figures.length !== 1 || options.length || !/\btriangle\b/i.test(stem) ||
        /\b(?:exterior|outside|reflex|algebraic|ratio|similar|congruent|triangles)\b/i.test(stem) ||
        /[\[\]]/.test(stem)) return null;
    const request = /\b(?:find|calculate|determine|work out|what is)\s+(?:(?:the\s+)?(?:value of|angle)\s+)?([a-z])(?=[\s°?.!]|$)/i.exec(stem);
    return request?.[1].toLowerCase() ?? null;
  }

  function analyze(label, reading) {
    if (!/^[a-z]$/.test(label ?? '')) return null;
    const text = reading.text.replace(/[−–—]/g, '-');
    const supported = new Set(reading.words.filter(word => word.confidence >= minimumConfidence)
      .map(word => word.text.toLowerCase().replace(/º/g, '°').replace(/[.,]$/, '')));
    if (!supported.has(label) && !supported.has(label + '°')) return null;

    const pattern = new RegExp('\\b' + label + '\\s*=\\s*' + angle.source, 'gi');
    const printed = [...text.matchAll(pattern)].map(match => Number(match[1]));
    if (printed.length > 1) return null;
    const given = [...text.replace(pattern, ' ').matchAll(angle)].map(match => Number(match[1]));
    if (!given.every(value => supported.has(value + '°')) ||
        !printed.every(value => supported.has(value + '°')) ||
        given.length !== 2 || given.some(value => value <= 0) || given[0] + given[1] >= 180) return null;

    return { given, result: 180 - given[0] - given[1], printed: printed[0] ?? null };
  }

  function findings(row, label, reading) {
    const analysis = analyze(label, reading);
    if (!analysis) {
      row.reason = 'Needs visual review. The model could not read two angle labels and the target letter with enough confidence.';
      return false;
    }
    const { given, result, printed } = analysis;
    const evidence = 'AI read ' + given.join('° and ') + '°. If these are the two other interior angles, ' +
      '180° − ' + given.join('° − ') + '° = ' + result + '°. Confirm the label placement on the diagram.';
    if (printed !== null && printed !== result) {
      row.reason = 'Needs visual review. The printed target angle conflicts with the calculation from the labels the model read.';
      row.findings.push({
        kind: 'review', title: 'Diagram labels need review',
        evidence: 'AI read “' + label + ' = ' + printed + '°”. ' + evidence,
        fix: 'Check the angle labels against the original drawing before changing the key.',
      });
      return true;
    }
    const key = /^(\d{1,3})\s*(?:[°º]|deg\.?|degrees?)?$/.exec(row.answerKey.trim().toLowerCase());
    if (key) {
      row.keyStatus = Number(key[1]) === result ? 'matches' : 'wrong';
      row.reason = (row.keyStatus === 'matches' ? 'The key matches the diagram-based calculation. ' :
        'The key differs from the diagram-based calculation. ') + evidence;
      if (row.keyStatus === 'wrong') {
        row.findings.push({
          kind: 'key', title: 'Likely wrong answer key',
          evidence: 'Key gives ' + key[1] + '°. ' + evidence,
          fix: 'If the labels are correct, change the key to ' + result + '°.',
        });
      }
    } else {
      row.reason = evidence + ' Add a matching numeric answer-key entry to check the key.';
    }
    if (printed !== null) {
      row.findings.push({
        kind: 'leak', title: 'Answer printed in the diagram',
        evidence: 'AI read “' + label + ' = ' + printed + '°” in the learner figure. ' + evidence,
        fix: 'Remove “' + label + ' = ' + printed + '°” and leave the target marked as ' + label + '.',
      });
    }
    return true;
  }

  function loadRuntime() {
    runtime ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('vendor/tesseract/tesseract.min.js', document.baseURI).href;
      script.onload = () => globalThis.Tesseract ? resolve(globalThis.Tesseract) : reject(new Error('The diagram model runtime did not start.'));
      script.onerror = () => reject(new Error('The diagram model runtime could not load.'));
      document.head.append(script);
    }).catch(error => {
      runtime = undefined;
      throw error;
    });
    return runtime;
  }

  async function open() {
    const engine = await loadRuntime();
    const asset = name => new URL('vendor/tesseract/' + name, document.baseURI).href;
    const worker = await engine.createWorker('eng', 1, {
      workerBlobURL: false,
      workerPath: asset('worker.min.js'),
      corePath: asset('tesseract-core-lstm.wasm.js'),
      langPath: asset(''),
    });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
    } catch (error) {
      await worker.terminate();
      throw error;
    }
    return {
      async read(blob) {
        const image = await createImageBitmap(blob);
        try {
          const scale = Math.min(2, 1600 / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const context = canvas.getContext('2d', { alpha: false });
          context.fillStyle = 'white';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
          const words = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph =>
            paragraph.lines.flatMap(line => line.words)));
          return { text: data.text, words };
        } finally {
          image.close();
        }
      },
      close: () => worker.terminate(),
    };
  }

  return { target, analyze, findings, open };
})();

if (typeof module !== 'undefined') module.exports = TriangleVision;
