"use client";

import { PROVISIONAL_PURCHASE_TOTAL } from "@/lib/compras-relatorios-types";

import { useEffect, useMemo, useState } from "react";
import { Eye, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FeedbackModal, type FeedbackVariant } from "@/components/ui/feedback-modal";
import { PrintPreviewDialog } from "@/components/ui/print-preview-dialog";
import {
  DashboardDeptSection,
  DashboardFieldLabel,
  DashboardFilterBox,
} from "@/components/dashboard/DashboardDeptHeader";
import { NativeSelectField } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { downloadConsolidatedPurchaseXlsx } from "@/lib/compras-consolidadas-export";
import {
  buildConsolidatedPurchasePrintHtml,
  printConsolidatedPurchaseReport,
} from "@/lib/compras-relatorios-print";
import {
  PURCHASE_REPORT_PERIOD_MODES,
  type ConsolidatedPurchaseReport,
  type PurchaseReportPeriodMode,
} from "@/lib/compras-relatorios-types";
import { useAdmRelatorioTenants } from "./adm-relatorio-shared";
import { useInventoryCategories } from "@/hooks/useInventoryCategories";

type ProductOption = { id: string; name: string; unit: string; inventoryKind: string | null };

const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function fmtMoney(value: number | null, currency: string): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (currency === "BRL") return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return `${currency} ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtAvg(value: number | null, currency: string): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (currency === "BRL") {
    return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  }
  return `${currency} ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export function ComprasConsolidadasRelatorioPanel() {
  const now = useMemo(() => new Date(), []);
  const years = useMemo(() => {
    const current = now.getFullYear();
    return Array.from({ length: current - 2019 }, (_, index) => String(current - index));
  }, [now]);
  const { tenants, loading: tenantsLoading } = useAdmRelatorioTenants();
  const [tenantId, setTenantId] = useState("");
  const [periodMode, setPeriodMode] = useState<PurchaseReportPeriodMode>("month");
  const [year, setYear] = useState(String(now.getFullYear()));
  const [quarter, setQuarter] = useState(String(Math.floor(now.getMonth() / 3) + 1));
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [from, setFrom] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [departmentName, setDepartmentName] = useState("");
  const [inventoryKind, setInventoryKind] = useState("");
  const [productId, setProductId] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [departments, setDepartments] = useState<string[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const { options: categoryOptions } = useInventoryCategories(tenantId || undefined);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ConsolidatedPurchaseReport | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: FeedbackVariant;
  }>({ open: false, title: "", message: "", variant: "info" });

  useEffect(() => {
    if (tenants.length === 1) setTenantId(tenants[0]!.id);
  }, [tenants]);

  useEffect(() => {
    if (!tenantId) {
      setDepartments([]);
      setProducts([]);
      setDepartmentName("");
      setProductId("");
      return;
    }
    let cancelled = false;
    api
      .get<string[]>(`/compras/reports/departments?tenantId=${encodeURIComponent(tenantId)}`)
      .then(({ data }) => {
        if (!cancelled) setDepartments(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setDepartments([]);
      });
    api
      .get<ProductOption[]>(`/compras/reports/products?tenantId=${encodeURIComponent(tenantId)}`)
      .then(({ data }) => {
        if (!cancelled) setProducts(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  useEffect(() => {
    setReport(null);
  }, [tenantId, periodMode, year, quarter, month, from, to, departmentName, inventoryKind, productId]);

  const visibleProducts = useMemo(() => {
    const term = productSearch.trim().toLocaleLowerCase("pt-BR");
    return products.filter((product) => {
      if (inventoryKind && product.inventoryKind !== inventoryKind) return false;
      if (!term) return true;
      return product.name.toLocaleLowerCase("pt-BR").includes(term);
    });
  }, [inventoryKind, productSearch, products]);

  const fetchReport = async (): Promise<ConsolidatedPurchaseReport | null> => {
    if (!tenantId) {
      setFeedback({
        open: true,
        title: "Empresa obrigatória",
        message: "Selecione a empresa para gerar o relatório.",
        variant: "warning",
      });
      return null;
    }
    try {
      const params = new URLSearchParams({ tenantId, periodMode });
      if (periodMode === "custom") {
        if (from) params.set("from", from);
        if (to) params.set("to", to);
      } else {
        params.set("year", year);
        if (periodMode === "quarter") params.set("quarter", quarter);
        if (periodMode === "month") params.set("month", month);
      }
      if (departmentName.trim()) params.set("departmentName", departmentName.trim());
      if (inventoryKind.trim()) params.set("inventoryKind", inventoryKind.trim());
      if (productId.trim()) params.set("productId", productId.trim());
      const { data } = await api.get<ConsolidatedPurchaseReport>(
        `/compras/reports/compras-consolidadas?${params.toString()}`,
      );
      return data;
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "response" in e
          ? (e as { response?: { data?: { message?: string | string[] } } }).response?.data?.message
          : null;
      const detail = Array.isArray(msg) ? msg.join(", ") : typeof msg === "string" ? msg : null;
      setFeedback({
        open: true,
        title: "Erro",
        message: detail ? `Não foi possível carregar o relatório. ${detail}` : "Não foi possível carregar o relatório de compras.",
        variant: "error",
      });
      return null;
    }
  };

  const loadReport = async () => {
    setBusy(true);
    const data = await fetchReport();
    if (data) setReport(data);
    setBusy(false);
    return data;
  };

  const handlePreview = async () => {
    const data = report ?? (await loadReport());
    if (!data) return;
    setPreviewHtml(buildConsolidatedPurchasePrintHtml(data));
    setPreviewOpen(true);
  };

  const handlePrint = async () => {
    const data = report ?? (await loadReport());
    if (data) printConsolidatedPurchaseReport(data);
  };

  const handleExcel = async () => {
    const data = report ?? (await loadReport());
    if (data) downloadConsolidatedPurchaseXlsx(data);
  };

  if (tenantsLoading) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Carregando…</p>;
  }

  return (
    <>
      <DashboardFilterBox accent="emerald" className="sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Empresa</DashboardFieldLabel>
          <Select value={tenantId || "none"} onValueChange={(value) => setTenantId(value === "none" ? "" : value)}>
            <SelectTrigger>
              <SelectValue placeholder="Selecione…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Selecione…</SelectItem>
              {tenants.map((tenant) => (
                <SelectItem key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Período</DashboardFieldLabel>
          <Select value={periodMode} onValueChange={(value) => setPeriodMode(value as PurchaseReportPeriodMode)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PURCHASE_REPORT_PERIOD_MODES.map((mode) => (
                <SelectItem key={mode.value} value={mode.value}>
                  {mode.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {periodMode !== "custom" ? (
          <div className="space-y-2">
            <DashboardFieldLabel accent="emerald">Ano</DashboardFieldLabel>
            <NativeSelectField
              value={year}
              onChange={(e) => setYear(e.target.value)}
              options={years.map((value) => ({ value, label: value }))}
            />
          </div>
        ) : null}
        {periodMode === "quarter" ? (
          <div className="space-y-2">
            <DashboardFieldLabel accent="emerald">Trimestre</DashboardFieldLabel>
            <NativeSelectField
              value={quarter}
              onChange={(e) => setQuarter(e.target.value)}
              options={[
                { value: "1", label: "1º trimestre" },
                { value: "2", label: "2º trimestre" },
                { value: "3", label: "3º trimestre" },
                { value: "4", label: "4º trimestre" },
              ]}
            />
          </div>
        ) : null}
        {periodMode === "month" ? (
          <div className="space-y-2">
            <DashboardFieldLabel accent="emerald">Mês</DashboardFieldLabel>
            <NativeSelectField
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              options={MONTHS.map((label, index) => ({ value: String(index + 1), label }))}
            />
          </div>
        ) : null}
        {periodMode === "custom" ? (
          <>
            <div className="space-y-2">
              <DashboardFieldLabel accent="emerald">De</DashboardFieldLabel>
              <Input type="date" className="text-foreground" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-2">
              <DashboardFieldLabel accent="emerald">Até</DashboardFieldLabel>
              <Input type="date" className="text-foreground" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </>
        ) : null}
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Departamento</DashboardFieldLabel>
          <NativeSelectField
            value={departmentName}
            onChange={(e) => setDepartmentName(e.target.value)}
            placeholder="Todos"
            options={departments.map((name) => ({ value: name, label: name }))}
          />
        </div>
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Categoria</DashboardFieldLabel>
          <NativeSelectField
            value={inventoryKind}
            onChange={(e) => {
              setInventoryKind(e.target.value);
              setProductId("");
            }}
            placeholder="Todas"
            options={categoryOptions.map((row) => ({ value: row.slug, label: row.name }))}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <DashboardFieldLabel accent="emerald">Produto</DashboardFieldLabel>
          <Input
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
            placeholder="Buscar produto"
          />
          <NativeSelectField
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            placeholder="Todos"
            options={visibleProducts.map((product) => ({ value: product.id, label: product.name }))}
          />
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || !tenantId} onClick={() => void loadReport()}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Gerar
          </Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || !tenantId} onClick={() => void handlePreview()}>
            <Eye className="mr-2 h-4 w-4" />
            Visualizar
          </Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || !tenantId} onClick={() => void handlePrint()}>
            <Printer className="mr-2 h-4 w-4" />
            Imprimir
          </Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || !tenantId} onClick={() => void handlePrint()}>
            PDF
          </Button>
          <Button
            type="button"
            className="min-h-11 bg-emerald-700 text-white hover:bg-emerald-600"
            disabled={busy || !tenantId}
            onClick={() => void handleExcel()}
          >
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Excel
          </Button>
        </div>
      </DashboardFilterBox>

      {report ? (
        <>
        {report.currencies.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma compra concluída no período.</p>
        ) : (
          report.currencies.map((block) => (
            <div key={block.currency} className="space-y-4">
              {block.departments.map((department) => (
                <DashboardDeptSection
                  key={`${block.currency}-${department.departmentName}`}
                  title={department.departmentName}
                  aside={<span className="text-xs text-muted-foreground">{block.currency}</span>}
                >
                  <div className="-mx-2 overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-border/60 text-xs uppercase text-muted-foreground">
                          <th className="px-2 py-2">Produto</th>
                          <th className="px-2 py-2">Categoria</th>
                          <th className="px-2 py-2">Unidade</th>
                          <th className="px-2 py-2 text-right">Quantidade</th>
                          <th className="px-2 py-2 text-right">Preço médio</th>
                          <th className="px-2 py-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {department.products.map((row, index) => (
                          <tr key={`${row.productId ?? "item"}-${row.unit}-${index}`} className="border-b border-border/40">
                            <td className="px-2 py-2">{row.productName}</td>
                            <td className="px-2 py-2">{row.categoryLabel ?? "—"}</td>
                            <td className="px-2 py-2">{row.unit}</td>
                            <td className="px-2 py-2 text-right tabular-nums">
                              {row.quantity?.toLocaleString("pt-BR", { maximumFractionDigits: 3 }) ?? "Indisponível"}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums">{fmtAvg(row.averageUnitPrice, block.currency)}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{row.totalAmount == null ? "Indisponível" : fmtMoney(row.totalAmount, block.currency)}
                              {row.provisional ? <div className="text-xs text-amber-200">{PROVISIONAL_PURCHASE_TOTAL}</div> : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td className="px-2 py-2 font-medium" colSpan={5}>
                            {department.provisional ? PROVISIONAL_PURCHASE_TOTAL : "Subtotal do departamento"}
                          </td>
                          <td className="px-2 py-2 text-right font-medium tabular-nums">
                            {department.subtotal == null ? "Indisponível" : fmtMoney(department.subtotal, block.currency)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </DashboardDeptSection>
              ))}
              <p className="text-sm font-medium">
                {block.provisional ? PROVISIONAL_PURCHASE_TOTAL : "Total geral"} ({block.currency}): {block.grandTotal == null ? "Indisponível" : fmtMoney(block.grandTotal, block.currency)}
              </p>
            </div>
          ))
        )}
        {report.reconciliationNotices?.length > 0 ? (
          <ul className="space-y-1 text-sm text-amber-200">
            {report.reconciliationNotices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        ) : null}
        </>
      ) : null}

      <PrintPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Compras consolidadas"
        html={previewHtml}
        onPrint={() => {
          if (report) printConsolidatedPurchaseReport(report);
        }}
        landscape
      />
      <FeedbackModal
        open={feedback.open}
        onOpenChange={(open) => setFeedback((current) => ({ ...current, open }))}
        title={feedback.title}
        message={feedback.message}
        variant={feedback.variant}
      />
    </>
  );
}
