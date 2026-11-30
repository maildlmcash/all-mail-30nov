// On phones, wide data tables become stacked cards (see `.table.stacked` in app.css).
// (Not `.stack`: that is the grid layout helper, and it would turn every table into a grid.)
// Each cell needs the column name as a label, so we copy it from the table header.
// Tables are written by hand across many pages; one observer keeps them all labelled.

function label(table: HTMLTableElement) {
  const heads = [...table.querySelectorAll('thead th')].map((th) => (th.textContent ?? '').trim());
  if (!heads.length) return;
  table.classList.add('stacked');
  for (const tr of table.querySelectorAll('tbody tr')) {
    [...tr.children].forEach((cell, i) => {
      const el = cell as HTMLElement;
      const want = heads[i] ?? '';
      if (el.dataset.label !== want) el.dataset.label = want;
    });
  }
}

export function watchTables(root: HTMLElement = document.body): () => void {
  let queued = false;
  const run = () => {
    queued = false;
    root.querySelectorAll<HTMLTableElement>('table.table').forEach(label);
  };
  const mo = new MutationObserver(() => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(run);
    }
  });
  mo.observe(root, { childList: true, subtree: true });
  run();
  return () => mo.disconnect();
}
