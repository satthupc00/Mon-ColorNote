// Công cụ cho ghi chú Tab Xanh dương: tính số cộng dồn theo dòng + đổi chữ Markdown sang định dạng.

// ---------- Tính số ----------
// Mỗi dòng lấy 1 số ở cuối dòng. Số phải có dấu (+1, -0.5) hoặc đứng sau dấu ":" / "=" (Đầu năm: 12)
// để các số như năm "2026" trong câu thường không bị cộng nhầm.
const NUM_RE = /(?:(?:^|[\s(])([+\-−–])\s?|[:=]\s*([+\-−–]?)\s?)(\d+(?:[.,]\d+)?)\s*(?:ngày|ng|d|h|giờ)?\.?\s*$/i;
export function lineValue(text) {
  const m = NUM_RE.exec((text || '').replace(/ /g, ' ').trim());
  if (!m) return null;
  const sign = m[1] || m[2] || '';
  const v = parseFloat(m[3].replace(',', '.'));
  return Number.isFinite(v) ? (sign && sign !== '+' ? -v : v) : null;
}
const BLOCK = /^(DIV|P|LI|H[1-6]|TR|UL|OL|TABLE|TBODY|THEAD|BLOCKQUOTE|PRE|HR)$/;
const isBlock = n => n.nodeType === 1 && BLOCK.test(n.tagName);
// tách nội dung ghi chú thành các dòng: { el: khối chứa dòng (nếu cả khối là 1 dòng), text }
export function linesOf(root) {
  const out = []; let buf = '';
  const flush = () => { if (buf.trim()) out.push({ el: null, text: buf }); buf = ''; };
  const walk = node => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { buf += c.textContent; continue; }
      if (c.nodeType !== 1) continue;
      if (c.tagName === 'BR') { flush(); continue; }
      if (!isBlock(c)) { buf += c.textContent; continue; }
      flush();
      const leaf = ![...c.querySelectorAll('*')].some(x => isBlock(x) || x.tagName === 'BR');
      if (leaf) { if (c.textContent.trim()) out.push({ el: c, text: c.textContent }); }
      else walk(c);
      flush();
    }
  };
  walk(root); flush();
  return out;
}
export function calcOf(root) {
  const rows = []; let run = 0, start = null, plus = 0, minus = 0;
  for (const l of linesOf(root)) {
    const v = lineValue(l.text); if (v == null) continue;
    if (start == null) start = v; else if (v >= 0) plus += v; else minus += v;
    run += v; rows.push({ el: l.el, v, run });
  }
  return { rows, total: run, start, plus, minus, n: rows.length };
}
export const fmtNum = v => { const r = Math.round(v * 100) / 100; return (Object.is(r, -0) ? 0 : r).toString(); };
export const fmtSigned = v => (v > 0 ? '+' : '') + fmtNum(v);

// ---------- Markdown → HTML (khi dán chữ copy từ Claude, GitHub, VS Code…) ----------
const MD_LINE = /^\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|\|.*\||```|(?:[-*_]\s*){3,}$)/;
export function looksMarkdown(text) {
  if (!text || text.length > 200000) return false;
  const lines = text.split(/\r?\n/);
  let n = 0, strong = false;
  for (const l of lines) {
    if (MD_LINE.test(l)) { n++; if (/^\s{0,3}(#{1,6}\s|```|\|.*\|)/.test(l) || /^\s*[-*+]\s\[[ xX]\]\s/.test(l)) strong = true; }
    else if (/`[^`\n]+`|\*\*[^*\n]+\*\*/.test(l)) n++;
  }
  return strong || n >= 2;
}
const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = escHtml(s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<b>${a || b}</b>`)
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<i>$2</i>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escHtml(codes[+i])}</code>`);
}
const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
export function mdToHtml(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out = []; let para = [], lists = [];
  const endPara = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const endLists = (keep = 0) => { while (lists.length > keep) out.push(`</li></${lists.pop().tag}>`); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) { endPara(); endLists(); continue; }
    // khối code ``` → mỗi dòng là 1 chữ nền xám
    if (/^\s*```/.test(l)) {
      endPara(); endLists();
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) out.push(lines[i].trim() ? `<div><code>${escHtml(lines[i])}</code></div>` : '<div><br></div>');
      continue;
    }
    let m;
    if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) { endPara(); endLists(); const h = Math.min(4, m[1].length); out.push(`<h${h}>${inline(m[2])}</h${h}>`); continue; }
    if (/^\s{0,3}(?:[-*_]\s*){3,}$/.test(l)) { endPara(); endLists(); out.push('<hr>'); continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      endPara(); endLists();
      const head = cells(l); i++;
      const rows = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(cells(lines[++i]));
      out.push(`<table><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map(r => `<tr>${head.map((_, k) => `<td>${inline(r[k] || '')}</td>`).join('')}</tr>`).join('')}</table>`);
      continue;
    }
    if ((m = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(l))) { endPara(); endLists(); out.push(`<div data-todo="${m[1] === ' ' ? 0 : 1}">${inline(m[2]) || '<br>'}</div>`); continue; }
    if ((m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l))) {
      endPara();
      const depth = Math.min(3, Math.floor(m[1].replace(/\t/g, '    ').length / 2)), tag = /\d/.test(m[2]) ? 'ol' : 'ul';
      while (lists.length > depth + 1) out.push(`</li></${lists.pop().tag}>`);
      if (lists.length === depth + 1 && lists[depth].tag !== tag) out.push(`</li></${lists.pop().tag}>`);
      if (lists.length === depth + 1) out.push('</li><li>');
      else { while (lists.length < depth + 1) { lists.push({ tag }); out.push(`<${tag}><li>`); } }
      out.push(inline(m[3]));
      continue;
    }
    if ((m = /^\s*>\s?(.*)$/.exec(l))) { endPara(); endLists(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if (lists.length && /^\s{2,}\S/.test(l)) { out.push('<br>' + inline(l.trim())); continue; }
    endLists(); para.push(l.trim());
  }
  endPara(); endLists();
  return out.join('');
}
