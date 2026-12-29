import * as XLSX from "xlsx";
import { PROVISIONAL_PURCHASE_TOTAL, consolidatedEmptyMessage, consolidatedSections, type ConsolidatedPurchaseReport } from "@/lib/compras-relatorios-types";
import { consolidatedFilterText } from "@/lib/compras-relatorios-print";

export function downloadConsolidatedPurchaseXlsx(report: ConsolidatedPurchaseReport): void {
  const rows: Array<Array<string | number>> = [
    ["Boston City Group — Compras consolidadas"],
    [report.tenant.name],
    [consolidatedFilterText(report)],
    [],
    ["Departamento", "Produto", "Categoria", "Unidade", "Quantidade", "Preço médio", "Total", "Moeda", "Conciliação"],
  ];
  const sections = consolidatedSections(report);
  if (!sections.length) {
    rows.push([consolidatedEmptyMessage(report)]);
  }
  for (const { label, block } of sections) {
    rows.push([label, block.currency]);
    for (const department of block.departments) {
      for (const product of department.products) {
        rows.push([
          department.departmentName,
          product.productName,
          product.categoryLabel ?? "—",
          product.unit,
          product.quantity ?? "Indisponível",
          product.averageUnitPrice ?? "—",
          product.totalAmount ?? "Indisponível",
          block.currency,
          product.provisional ? PROVISIONAL_PURCHASE_TOTAL : "",
        ]);
      }
      rows.push([
        department.departmentName,
        "Subtotal do departamento",
        "",
        "",
        "",
        "",
        department.subtotal ?? "Indisponível",
        block.currency,
        department.provisional ? PROVISIONAL_PURCHASE_TOTAL : "",
      ]);
    }
    rows.push(["Total geral", "", "", "", "", "", block.grandTotal ?? "Indisponível", block.currency, block.provisional ? PROVISIONAL_PURCHASE_TOTAL : ""]);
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
