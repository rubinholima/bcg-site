import * as XLSX from "xlsx";
import type { ConsolidatedPurchaseReport } from "@/lib/compras-relatorios-types";
import { consolidatedFilterText } from "@/lib/compras-relatorios-print";

export function downloadConsolidatedPurchaseXlsx(report: ConsolidatedPurchaseReport): void {
  const rows: Array<Array<string | number>> = [
    ["Boston City Group — Compras consolidadas"],
    [report.tenant.name],
    [consolidatedFilterText(report)],
    [],
    ["Departamento", "Produto", "Categoria", "Unidade", "Quantidade", "Preço médio", "Total", "Moeda"],
  ];
  if (report.currencies.length === 0) {
    rows.push(["Nenhuma compra concluída no período"]);
  }
  for (const block of report.currencies) {
    for (const department of block.departments) {
      for (const product of department.products) {
        rows.push([
          department.departmentName,
          product.productName,
          product.categoryLabel ?? "—",
          product.unit,
          product.quantity,
          product.averageUnitPrice ?? "—",
          product.totalAmount ?? "—",
          block.currency,
        ]);
      }
      rows.push([
        department.departmentName,
        "Subtotal do departamento",
        "",
        "",
        "",
        "",
        department.subtotal ?? "—",
        block.currency,
      ]);
    }
    rows.push(["Total geral", "", "", "", "", "", block.grandTotal ?? "—", block.currency]);
    rows.push([]);
  }
  for (const notice of report.reconciliationNotices ?? []) {
    rows.push([notice]);
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Compras consolidadas");
  const safe = report.tenant.name.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-") || "empresa";
  XLSX.writeFile(book, `compras-consolidadas-${safe}-${report.filters.from}.xlsx`);
}
