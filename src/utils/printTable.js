/**
 * Print a plain A4 table report (accounts statements, journals, reports).
 *
 * Opens a hidden iframe, writes a self-contained RTL HTML document and calls
 * print() — so the app window itself is never reprinted and the table keeps
 * its full width (no clipped columns like window.print() on a scroll box).
 */
export function printTable({ title = 'تقرير', subtitle = '', columns = [], rows = [], footer = [] }) {
  try {
    const esc = (v) =>
      String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const head = columns.map((c) => `<th>${esc(c.label)}</th>`).join('');
    const body = rows
      .map((row, i) => {
        const cells = columns
          .map((c) => `<td class="${c.align === 'center' ? 'c' : c.align === 'left' ? 'l' : ''}">${esc(row[c.key])}</td>`)
          .join('');
        return `<tr class="${i % 2 ? 'z' : ''}">${cells}</tr>`;
      })
      .join('');

    const foot = footer.length
      ? `<tfoot>${footer
          .map((f) => `<tr>${columns.map((c, i) => `<td class="${i === 0 ? 'l b' : ''}">${esc(f[i] ?? '')}</td>`).join('')}</tr>`)
          .join('')}</tfoot>`
      : '';

    const html = `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 12mm 10mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
  h1 { font-size: 17px; margin: 0 0 2px; }
  .sub { color: #475569; font-size: 11px; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: #0f766e; color: #fff; padding: 6px 5px; font-size: 11px; border: 1px solid #0f766e; text-align: right; }
  tbody td, tfoot td { padding: 5px; border: 1px solid #cbd5e1; text-align: right; }
  tbody tr.z td { background: #f1f5f9; }
  td.c { text-align: center; } td.l { text-align: left; } td.b { font-weight: 700; }
  tfoot td { background: #e2e8f0; font-weight: 700; }
  .sign { margin-top: 18px; display: flex; justify-content: space-between; font-size: 11px; color: #334155; }
</style></head><body>
  <h1>${esc(title)}</h1>
  ${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ''}
  <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>
  <div class="sign"><span>التوقيع: ....................</span><span>طُبع في: ${esc(new Date().toLocaleString('ar-EG'))}</span></div>
</body></html>`;

    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '-10000px';
    frame.style.bottom = '0';
    frame.style.width = '1px';
    frame.style.height = '1px';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    const doc = win.document;
    doc.open();
    doc.write(html);
    doc.close();

    let printed = false;
    const fire = () => {
      if (printed) return;
      printed = true;
      try {
        win.focus();
        win.print();
      } catch (e) {
        console.warn('print() failed:', e);
      } finally {
        setTimeout(() => frame.remove(), 60000);
      }
    };
    frame.onload = fire;
    setTimeout(fire, 350);
  } catch (e) {
    console.warn('printTable failed:', e);
  }
}

export function downloadCsv(filename, columns, rows) {
  const content =
    '\uFEFF' +
    [columns.map((c) => `"${String(c.label).replace(/"/g, '""')}"`).join(',')]
      .concat(
        rows.map((r) =>
          columns.map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`).join(',')
        )
      )
      .join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
