export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A plain page for a client, made to be printed or saved as a PDF. title and subtitle are escaped here; css and body are not. */
export function printPage({ title, subtitle, date, css, body }: { title: string; subtitle: string; date: string; css: string; body: string }) {
  return `<!DOCTYPE html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(`${title} - ${date}`)}</title>
<style>
  body { font: 14px/1.45 system-ui, sans-serif; color: #11151e; max-width: 800px; margin: 24px auto; padding: 0 16px; }
  h1 { font-size: 22px; margin: 0; } h2 { font-size: 16px; margin: 0 0 8px; }
  header { margin-bottom: 20px; } header p { margin: 4px 0; color: #475569; }
  button { font: inherit; background: #11151e; color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; margin-top: 8px; }
  ${css}
  @media print { button { display: none; } body { margin: 0; max-width: none; padding: 0; } @page { size: A4; margin: 15mm; } }
</style></head><body>
<header><h1>${esc(title)}</h1><p>${esc(subtitle)}</p>
<button onclick="window.print()">Print or save as PDF</button></header>
${body}
</body></html>`;
}
