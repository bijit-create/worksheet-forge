'use strict';

const WordWorksheet = (() => {
  const limit = 12 * 1024 * 1024;
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const math = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const first = (parent, name, ns = word) => parent?.getElementsByTagNameNS(ns, name)[0];
  const val = (node, name = 'val') => node?.getAttributeNS(word, name);

  async function inflate(bytes, length) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const output = new Uint8Array(length);
    let written = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (written + value.length > length) throw new Error('The Word archive expanded beyond its stated size.');
        output.set(value, written);
        written += value.length;
      }
    } finally {
      await reader.cancel();
    }
    if (written !== length) throw new Error('The Word archive is damaged.');
    return output;
  }

  async function wordParts(file) {
    if (!/\.docx$/i.test(file.name)) throw new Error('Choose a Word .docx file.');
    if (file.size > limit || file.size < 22) throw new Error('Choose a valid Word file under 12 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const u16 = n => view.getUint16(n, true);
    const u32 = n => view.getUint32(n, true);
    const earliest = Math.max(0, bytes.length - 65557);
    let end = bytes.length - 22;
    while (end >= earliest && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
    if (end < earliest || u16(end + 4) || u16(end + 6)) throw new Error('Save a fresh, unprotected copy as .docx.');
    const count = u16(end + 10);
    const directory = u32(end + 16);
    const directoryEnd = directory + u32(end + 12);
    if (count > 4096 || directoryEnd > end) throw new Error('This Word archive is too large or unreadable.');
    const entries = new Map();
    const decoder = new TextDecoder();
    let offset = directory;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > directoryEnd || u32(offset) !== 0x02014b50) throw new Error('The Word archive is damaged.');
      const nameLength = u16(offset + 28);
      const next = offset + 46 + nameLength + u16(offset + 30) + u16(offset + 32);
      if (next > directoryEnd) throw new Error('The Word archive is damaged.');
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
      if (/^word\/(?:document\.xml|numbering\.xml|_rels\/document\.xml\.rels|media\/[^/]+\.(?:png|jpe?g))$/i.test(name)) {
        const start = u32(offset + 42);
        const method = u16(offset + 10);
        const packed = u32(offset + 20);
        const length = u32(offset + 24);
        if (u16(offset + 8) & 1 || length > limit || start + 30 > directory ||
            u32(start) !== 0x04034b50 || ![0, 8].includes(method)) {
          throw new Error('Save an unprotected Word .docx with a simpler layout.');
        }
        const data = start + 30 + u16(start + 26) + u16(start + 28);
        if (data + packed > directory || entries.has(name) || (method === 0 && length !== packed)) {
          throw new Error('The Word archive is damaged.');
        }
        const contents = bytes.subarray(data, data + packed);
        entries.set(name, () => method === 8 ? inflate(contents, length) : contents);
      }
      offset = next;
    }
    if (!entries.has('word/document.xml')) throw new Error('This file has no Word document body.');
    return entries;
  }

  function xml(source) {
    if (/<!(?:DOCTYPE|ENTITY)/i.test(source)) throw new Error('This document contains unsupported XML.');
    const tree = new DOMParser().parseFromString(source, 'application/xml');
    if (tree.querySelector('parsererror')) throw new Error('This document contains unreadable XML.');
    return tree;
  }

  function asText(node, figure) {
    if (!node) return '';
    if (node.namespaceURI === word) {
      if (node.localName === 't') return node.textContent;
      if (node.localName === 'tab') return '\t';
      if (['br', 'cr'].includes(node.localName)) return '\n';
      if (['del', 'moveFrom', 'pPr', 'rPr'].includes(node.localName)) return '';
      if (node.localName === 'drawing') {
        const blips = [...node.getElementsByTagNameNS(drawing, 'blip')];
        const blip = blips.length === 1 ? blips[0] : undefined;
        return figure(blip?.getAttributeNS(relationship, 'embed'));
      }
      if (['pict', 'object'].includes(node.localName)) return ' [image or object] ';
      if (node.localName === 'r' && val(first(node, 'vertAlign')) === 'superscript') {
        return '^(' + [...node.children].map(child => asText(child, figure)).join('') + ')';
      }
    }
    if (node.namespaceURI === math) {
      if (node.localName === 't') return node.textContent;
      if (node.localName === 'sSup') {
        return '(' + asText(first(node, 'e', math), figure) + ')^(' + asText(first(node, 'sup', math), figure) + ')';
      }
      if (node.localName === 'd') {
        const expressions = [...node.children].filter(child => child.localName === 'e');
        return expressions.length === 1 ? '(' + asText(expressions[0], figure) + ')' : ' [complex equation] ';
      }
      if (['f', 'rad', 'nary', 'm', 'eqArr', 'sSub', 'sSubSup', 'func', 'limLow'].includes(node.localName)) {
        return ' [complex equation] ';
      }
    }
    return [...node.children].map(child => asText(child, figure)).join('');
  }

  function numbering(source) {
    const starts = new Map();
    if (!source) return starts;
    const tree = xml(source);
    const abstract = new Map([...tree.getElementsByTagNameNS(word, 'abstractNum')].map(node => [val(node, 'abstractNumId'), node]));
    for (const node of tree.getElementsByTagNameNS(word, 'num')) {
      const scheme = abstract.get(val(first(node, 'abstractNumId')));
      const level = [...(scheme?.children ?? [])].find(child => child.localName === 'lvl' && val(child, 'ilvl') === '0');
      const override = [...node.children].find(child => child.localName === 'lvlOverride' && val(child, 'ilvl') === '0');
      const format = val(first(override, 'numFmt')) ?? val(first(level, 'numFmt'));
      if (format === 'decimal') starts.set(val(node, 'numId'), Number(val(first(override, 'startOverride')) ?? val(first(level, 'start')) ?? 1));
    }
    return starts;
  }

  async function read(file) {
    const entries = await wordParts(file);
    const decoder = new TextDecoder();
    const part = async name => entries.has(name) ? decoder.decode(await entries.get(name)()) : '';
    const body = first(xml(await part('word/document.xml')), 'body');
    if (!body) throw new Error('This document has no readable Word body.');
    const numbers = numbering(await part('word/numbering.xml'));
    const source = await part('word/_rels/document.xml.rels');
    const targets = new Map();
    if (source) {
      const nodes = xml(source).getElementsByTagNameNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship');
      for (const node of nodes) {
        const target = node.getAttribute('Target') ?? '';
        if (!node.getAttribute('Type')?.endsWith('/image') || node.getAttribute('TargetMode') === 'External') continue;
        const name = target.startsWith('/word/media/') ? target.slice(1) : 'word/' + target;
        if (entries.has(name) && /^word\/media\//.test(name)) targets.set(node.getAttribute('Id'), name);
      }
    }
    const images = [];
    function figure(id) {
      const name = targets.get(id);
      if (!name) return ' [image or object] ';
      images.push(name);
      return ' \u0002' + (images.length - 1) + '\u0003 ';
    }
    function paragraph(node) {
      const text = asText(node, figure).trim();
      const properties = first(node, 'pPr');
      const style = val(first(properties, 'pStyle')) ?? '';
      if (text && /^(?:heading|title|subtitle)/i.test(style)) return '\u0001' + text;
      const props = first(properties, 'numPr');
      const id = val(first(props, 'numId'));
      if (!text || (val(first(props, 'ilvl')) ?? '0') !== '0' || !numbers.has(id)) return text;
      const number = numbers.get(id);
      numbers.set(id, number + 1);
      return /^\d+[.)]/.test(text) ? text : number + '. ' + text;
    }
    function block(node) {
      if (node.namespaceURI !== word) return [];
      if (node.localName === 'p') return paragraph(node).split('\n');
      if (node.localName === 'tbl') {
        return [...node.children].filter(row => row.localName === 'tr').flatMap(row => {
          const cells = [...row.children].filter(cell => cell.localName === 'tc')
            .map(cell => [...cell.children].flatMap(block).filter(Boolean));
          if (/^(?:[A-Z]{1,3}-?)?\d+$/i.test(cells[0]?.[0] ?? '') && cells[0].length === 1) {
            return [cells[0][0] + '. ' + (cells[1]?.[0] ?? ''), ...(cells[1] ?? []).slice(1), ...cells.slice(2).flat()];
          }
          return cells.flat();
        });
      }
      if (['sdt', 'sdtContent', 'customXml', 'ins', 'moveTo'].includes(node.localName)) return [...node.children].flatMap(block);
      if (node.localName === 'altChunk') return ['[embedded document]'];
      return [];
    }
    const lines = [...body.children].flatMap(block).map(line => line.trim()).filter(Boolean);
    if (!lines.length) throw new Error('No text was found in the Word body. Use a worksheet with editable text.');
    async function readImage(index) {
      const name = images[index];
      if (!name) throw new Error('The embedded diagram is unavailable.');
      const mime = /\.png$/i.test(name) ? 'image/png' : 'image/jpeg';
      return new Blob([await entries.get(name)()], { type: mime });
    }
    return { lines, readImage };
  }

  return { read };
})();
