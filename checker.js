'use strict';

const WorksheetChecker = (() => {
  const itemId = '((?:[A-Z]{1,3}-?)?\\d{1,4})';
  const questionLine = new RegExp('^(?:Question\\s+|Q\\s+)?' + itemId + '(?:[.)\\]:]\\s*|\\s+[–—-]\\s+)(.+)$', 'i');
  const keyLine = new RegExp('^(?:Question\\s+|Q\\s+)?' + itemId + '(?:[.)\\]:=]\\s*|\\s+[–—-]\\s+|\\s+)(.+)$', 'i');
  const option = /^([A-H])[.)]\s+(.+)$/i;
  const keyHeading = /^(?:answer\s*key|answers|solutions|mark\s+scheme|teacher(?:'s)?\s+(?:key|copy))\s*:?\s*$/i;
  const inlineAnswer = /(?:^|\s)(?:correct\s+answer|answer(?:\s+is)?|solution)\s*[:=]\s*(.+)$/i;
  const tidyId = id => id.toUpperCase().replace(/^(?:QUESTION|Q)\s+/i, '');

  function parse(lines) {
    const questions = [];
    const keys = new Map();
    const notices = [];
    let inKey = false;
    let current;
    let keyHeadingFound = false;
    let unreadKeyLines = 0;
    const note = message => { if (!notices.includes(message)) notices.push(message); };
    for (const input of lines) {
      const styledHeading = input.startsWith('\u0001');
      const row = styledHeading ? input.slice(1) : input;
      if (/\[(?:image or object|complex equation|embedded document)\]/.test(row)) {
        note('Some images, embedded content or complex Word equations need visual review.');
      }
      const heading = /^(?:answer\s*key|answers|solutions|mark\s+scheme|teacher(?:'s)?\s+(?:key|copy))\s*:\s*(.+)$/i.exec(row);
      if (keyHeading.test(row) || heading) {
        inKey = true;
        keyHeadingFound = true;
        if (!heading) continue;
      }
      if (inKey) {
        for (const line of (heading?.[1] ?? row).split(/\s*[;|]\s*/)) {
          const entry = keyLine.exec(line);
          if (!entry) {
            unreadKeyLines++;
            continue;
          }
          const id = tidyId(entry[1]);
          const answers = keys.get(id) ?? [];
          answers.push(entry[2].trim());
          keys.set(id, answers);
        }
        continue;
      }
      const match = questionLine.exec(row);
      if (match) {
        current = { id: tidyId(match[1]), stem: '', options: [], printed: [], figures: [] };
        questions.push(current);
        readQuestionText(current, match[2]);
      } else if (styledHeading || /^(?:section|part)\s+[A-Z0-9]+\b/i.test(row)) {
        current = undefined;
      } else if (current) {
        readQuestionText(current, row);
      }
    }
    if (unreadKeyLines) note('Some answer-key lines could not be matched. Use one entry per line, such as B1. C.');
    const ids = new Set(questions.map(question => question.id));
    if (ids.size !== questions.length) note('Some question numbers repeat. Give each question a unique ID so its key can be matched.');
    if ([...keys.keys()].some(id => !ids.has(id))) note('Some answer-key IDs have no matching question. Check the numbering.');
    if (!keyHeadingFound) note('Add an Answer Key heading followed by numbered answers to check the stored key.');
    return { questions, keys, notices };
  }

  function readQuestionText(question, text) {
    text = text.replace(/\u0002(\d+)\u0003/g, (_, index) => {
      question.figures.push(Number(index));
      return ' ';
    }).trim();
    const chunks = text.split(/\s+(?=[A-H][.)]\s+)/i);
    for (let chunk of chunks) {
      const printed = inlineAnswer.exec(chunk);
      if (printed) {
        if (!/^[_ .?…–—-]+$/.test(printed[1].trim())) question.printed.push(printed[1].trim());
        chunk = chunk.slice(0, printed.index).trim();
      }
      if (!chunk) continue;
      const choice = option.exec(chunk);
      if (choice) question.options.push({ label: choice[1].toUpperCase(), text: choice[2] });
      else if (question.options.length) question.options.at(-1).text += ' ' + chunk;
      else question.stem += (question.stem ? ' ' : '') + chunk;
    }
  }

  function normalizeMath(text) {
    const superscript = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    return text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, run => '^' + [...run].map(c => superscript.indexOf(c)).join(''))
      .replace(/[\u2212\u2013]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/')
      .replace(/[{}]/g, c => c === '{' ? '(' : ')').replace(/\s+/g, '').replace(/\.$/, '');
  }

  function polynomial(text) {
    if (text.length > 250 || /\d\s+\d/.test(text)) return null;
    const source = normalizeMath(text);
    const tokens = source.match(/\d+|[a-zA-Z]|[()+*/^-]/g) ?? [];
    if (!tokens.length || tokens.join('') !== source || tokens.length > 100) return null;
    let cursor = 0;
    let variable = '';
    const maxDegree = 12;
    const zero = 0n;
    const fail = () => { throw new Error('Expression outside the supported algebra range'); };
    const bound = 10n ** 100n;
    function bounded(coefficients) {
      if (coefficients.some(value => value > bound || value < -bound)) fail();
      return coefficients;
    }
    function add(a, b, sign = 1n) {
      return bounded(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? zero) + sign * (b[i] ?? zero)));
    }
    function multiply(a, b) {
      if (a.length + b.length - 2 > maxDegree) fail();
      const result = Array(a.length + b.length - 1).fill(zero);
      a.forEach((value, i) => b.forEach((other, j) => { result[i + j] += value * other; }));
      return bounded(result);
    }
    function constant(a) {
      if (a.slice(1).some(Boolean)) fail();
      return a[0];
    }
    function atom() {
      const token = tokens[cursor++];
      if (token === '(') {
        const value = sum();
        if (tokens[cursor++] !== ')') fail();
        return value;
      }
      if (/^\d{1,10}$/.test(token ?? '')) return [BigInt(token)];
      if (/^[A-Za-z]$/.test(token ?? '')) {
        if (variable && variable !== token) fail();
        variable = token;
        return [zero, 1n];
      }
      fail();
    }
    function power() {
      let base = atom();
      if (tokens[cursor] === '^') {
        cursor++;
        const parenthesized = tokens[cursor] === '(';
        if (parenthesized) cursor++;
        const exponent = tokens[cursor++];
        if (!/^\d{1,2}$/.test(exponent ?? '') || Number(exponent) > maxDegree || (parenthesized && tokens[cursor++] !== ')')) fail();
        let result = [1n];
        for (let i = 0; i < Number(exponent); i++) result = multiply(result, base);
        base = result;
      }
      return base;
    }
    function signed() {
      if (tokens[cursor] === '+') { cursor++; return signed(); }
      if (tokens[cursor] === '-') { cursor++; return signed().map(value => -value); }
      return power();
    }
    function product() {
      let result = signed();
      while (cursor < tokens.length) {
        const operation = tokens[cursor];
        if (operation === '*' || operation === '/') {
          cursor++;
          const other = signed();
          if (operation === '*') result = multiply(result, other);
          else {
            const divisor = constant(other);
            if (!divisor || result.some(value => value % divisor)) fail();
            result = result.map(value => value / divisor);
          }
        } else if (/^[A-Za-z(]$/.test(operation) || (/^\d/.test(operation) && tokens[cursor - 1] === ')')) {
          if (tokens.slice(0, cursor).includes('/')) fail();
          result = multiply(result, power());
        } else break;
      }
      return result;
    }
    function sum() {
      let result = product();
      while (tokens[cursor] === '+' || tokens[cursor] === '-') {
        const sign = tokens[cursor++] === '+' ? 1n : -1n;
        result = add(result, product(), sign);
      }
      return result;
    }
    try {
      const coefficients = sum();
      if (cursor !== tokens.length) return null;
      while (coefficients.length > 1 && coefficients.at(-1) === zero) coefficients.pop();
      return { variable: coefficients.length > 1 ? variable : '', coefficients };
    } catch {
      return null;
    }
  }

  function display(result) {
    return result.coefficients.map((value, power) => ({ value, power })).reverse().filter(({ value }) => value)
      .map(({ value, power }, index) => {
        const absolute = value < 0n ? -value : value;
        const sign = index ? (value < 0n ? ' − ' : ' + ') : (value < 0n ? '−' : '');
        if (!power) return sign + absolute;
        const exponent = power === 2 ? '²' : power > 2 ? '^' + power : '';
        return sign + (absolute === 1n ? '' : absolute) + result.variable + exponent;
      }).join('') || '0';
  }

  function equal(a, b) {
    return a && b && a.variable === b.variable && a.coefficients.length === b.coefficients.length &&
      a.coefficients.every((value, index) => value === b.coefficients[index]);
  }

  function solve(stem) {
    const match = /^((?:which\s+is|choose|select)\s+the\s+correct\s+(?:expansion|value)\s+of|expand|simplify|evaluate|calculate|find(?:\s+the\s+value\s+of)?|what\s+is)\s+(.+?)[.?!]?\s*$/i.exec(stem);
    if (!match) return null;
    const expression = match[2].replace(/\s*=\s*[_…?]*\s*$/, '');
    if (!/(?:expand|expansion|simplify)/i.test(match[1]) && /[A-Za-z]/.test(expression)) return null;
    return polynomial(expression);
  }

  function keyChoice(raw, options) {
    const letter = /^([A-H])(?:[.)]\s*|\s*[-–—:]\s*|\s*$)/i.exec(raw);
    return letter ? options.find(choice => choice.label === letter[1].toUpperCase()) : null;
  }

  function surfaceCue(text) {
    const source = normalizeMath(text);
    return /\w-\w/.test(source) && /^[+-]?\d*[a-z]?(?:\^\d+)?(?:[+-]\d*[a-z]?(?:\^\d+)?){2}$/i.test(source) &&
      source.replace(/^[+-]/, '').split(/[+-]/).every(Boolean);
  }

  function audit(lines) {
    const { questions, keys, notices } = parse(lines);
    const duplicate = new Set(questions.filter((q, i) => questions.findIndex(peer => peer.id === q.id) !== i).map(q => q.id));
    const rows = questions.map(question => {
      const expected = question.figures.length ? null : solve(question.stem);
      const answers = keys.get(question.id) ?? [];
      const uniqueOptions = new Set(question.options.map(choice => choice.label)).size === question.options.length;
      const choices = uniqueOptions && question.options.length >= 2 ? question.options : [];
      const matching = expected ? choices.filter(choice => equal(expected, polynomial(choice.text))) : [];
      const raw = answers.length === 1 && !duplicate.has(question.id) ? answers[0] : '';
      const picked = raw && choices.length ? keyChoice(raw, choices) : null;
      const supplied = raw ? polynomial(picked?.text ?? raw) : null;
      const findings = [];
      let keyStatus = 'unchecked';
      let reason = 'This question needs a subject review or a supported expression.';
      if (!raw) reason = answers.length || duplicate.has(question.id) ? 'The key or question ID is ambiguous.' : 'No matching answer-key entry.';
      else if (expected && supplied) {
        keyStatus = equal(expected, supplied) ? 'matches' : 'wrong';
        reason = keyStatus === 'matches' ? 'The key agrees with the computed value.' : 'The key differs from the computed value.';
        if (keyStatus === 'wrong') {
          const replacement = matching.length === 1 ? 'Change the key to option ' + matching[0].label + ' (' + display(expected) + ').'
            : matching.length > 1 ? 'Keep one option equal to ' + display(expected) + ' and key that option.'
            : choices.length ? 'Add exactly one option equal to ' + display(expected) + ' and key that option.'
            : 'Change the key to ' + display(expected) + '.';
          findings.push({ kind:'key', title:'Wrong answer key', evidence:'Key gives ' + (picked ? picked.label + ' · ' + picked.text : raw) +
            '. The question gives ' + display(expected) + '.', fix:replacement });
        }
      } else if (expected) reason = 'The key could not be read as an answer or matched to an option.';
      if (expected && matching.length > 1) {
        findings.push({ kind:'review', title:'More than one correct option', evidence:'Options ' + matching.map(x => x.label).join(', ') + ' equal ' + display(expected) + '.',
          fix:'Keep one equivalent answer and replace the others with distinct distractors.' });
      }
      if (question.printed.length) {
        const hint = question.printed[0];
        const answer = keyChoice(hint, choices);
        const confirmed = equal(expected, polynomial(answer?.text ?? hint));
        findings.push({ kind:confirmed ? 'leak' : 'review', title:confirmed ? 'Answer printed with the question' : 'Answer label in the learner copy',
          evidence:'Learner text includes an answer label followed by “' + hint + '”.',
          fix:'Move that line under Answer Key. Keep the learner question and its choices together.' });
      }
      const candidates = choices.filter(choice => surfaceCue(choice.text));
      const cue = matching.length === 1 && candidates.length === 1 && candidates[0] === matching[0] ? candidates[0] : null;
      return { question, keyStatus, reason, findings, cue, answerKey: raw };
    });

    let run = [];
    let previousGroup;
    function finishRun() {
      if (run.length >= 3) {
        const ids = run.map(row => row.question.id).join(', ');
        for (const row of run) {
          const expression = /^(?:which\s+is|choose|select)\s+the\s+correct\s+expansion\s+of\s+(.+?)[.?!]?\s*$/i.exec(row.question.stem)?.[1];
          const rewrite = expression ? 'Try “Expand ' + expression + '.”' : 'Ask pupils to write the answer.';
          row.findings.push({ kind:'leak', title:'A shortcut gives away the answer',
            evidence:'On ' + ids + ', choosing the only three-term option containing a minus sign always works. Here it selects ' + row.cue.label + ' · ' + row.cue.text + '.',
            fix:rewrite + ' If you keep multiple choice, make a plausible wrong option share the same pattern. If testing identity choice, mix the forms and ask which identity pupils used.' });
        }
      }
      run = [];
    }
    for (const row of rows) {
      const group = row.question.id.replace(/\d+$/, '');
      if (!row.cue || group !== previousGroup) finishRun();
      if (row.cue) run.push(row);
      previousGroup = group;
    }
    finishRun();
    return { rows, notices };
  }

  return { audit, polynomial };
})();

if (typeof module !== 'undefined') module.exports = WorksheetChecker;
