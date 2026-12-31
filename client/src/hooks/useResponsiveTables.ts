import { useEffect } from "react";

const TABLE_SELECTOR =
  "table.data-table, table.closure-table, table.nozzle-table";

/**
 * Copia o texto do cabeçalho para `data-label` em cada célula.
 * Em telas estreitas o CSS transforma as tabelas em cartões e usa o rótulo
 * como legenda de cada campo. Acompanha tabelas renderizadas depois
 * (paginação, filtros, novas linhas) sem alterar os componentes de negócio.
 */
export function useResponsiveTables() {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const apply = (table: HTMLTableElement) => {
      const headerCells = Array.from(table.tHead?.rows ?? [])
        .flatMap(row => Array.from(row.cells))
        .filter(cell => !cell.colSpan || cell.colSpan === 1);
      if (!headerCells.length) return;
      const labels = headerCells.map(cell =>
        (cell.textContent ?? "").replace(/\s+/g, " ").trim()
      );
      for (const row of Array.from(table.tBodies).flatMap(body =>
        Array.from(body.rows)
      )) {
        if (row.dataset.labelsApplied === "1") continue;
        let index = 0;
        for (const cell of Array.from(row.cells)) {
          const label = labels[index];
          if (label && !cell.dataset.label) cell.dataset.label = label;
          index += cell.colSpan || 1;
        }
        row.dataset.labelsApplied = "1";
      }
    };

    let scheduled = false;
    const run = () => {
      scheduled = false;
      document
        .querySelectorAll<HTMLTableElement>(TABLE_SELECTOR)
        .forEach(apply);
    };
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(run);
    };

    run();
    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === "childList" && mutation.addedNodes.length) {
          schedule();
          return;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
}
