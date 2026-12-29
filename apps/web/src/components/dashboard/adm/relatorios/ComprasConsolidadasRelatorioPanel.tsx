"use client";

import { dateKeyInBrazil } from "@/lib/brazil-time";

import { useEffect, useMemo, useRef, useState } from "react";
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
  consolidatedFilterText,
  printConsolidatedPurchaseReport,
} from "@/lib/compras-relatorios-print";
import {
  PURCHASE_REPORT_PERIOD_MODES,
  PURCHASE_ORIGINS,
  PROVISIONAL_PURCHASE_TOTAL,
  consolidatedEmptyMessage,
  consolidatedSections,
  type ConsolidatedPurchaseReport,
  type PurchaseReportPeriodMode,
} from "@/lib/compras-relatorios-types";
import { useAdmRelatorioTenants } from "./adm-relatorio-shared";

type ProductOption = { id: string; name: string; unit: string; inventoryKind: string; categoryLabel: string };

function reportError(error: unknown, fallback: string) {
  const status = error instanceof Error && "status" in error ? error.status : null;
  if (status === 401) return "Sessão expirada. Entre novamente.";
  if (status === 403) return "Você não tem permissão para consultar este relatório.";
  if (status === 400) return "Filtros inválidos. Verifique o período, a empresa e o produto.";
  return fallback;
}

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
  const today = useMemo(() => dateKeyInBrazil(new Date()), []);
  const currentYear = today.slice(0, 4);
  const currentMonth = Number(today.slice(5, 7));
  const years = useMemo(() => {
    const current = Number(currentYear);
    return Array.from({ length: current - 2019 }, (_, index) => String(current - index));
  }, [currentYear]);
  const { tenants, loading: tenantsLoading, error: tenantsError } = useAdmRelatorioTenants();
  const [tenantId, setTenantId] = useState("");
  const [periodMode, setPeriodMode] = useState<PurchaseReportPeriodMode>("month");
  const [year, setYear] = useState(currentYear);
  const [quarter, setQuarter] = useState(String(Math.ceil(currentMonth / 3)));
  const [month, setMonth] = useState(String(currentMonth));
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [departmentName, setDepartmentName] = useState("");
  const [inventoryKind, setInventoryKind] = useState("");
  const [productId, setProductId] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [origin, setOrigin] = useState("");
  const [departments, setDepartments] = useState<string[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const categoryOptions = useMemo(() => Array.from(
    new Map(products.map((row) => [row.inventoryKind, row.categoryLabel])),
    ([value, label]) => ({ value, label }),
  ).sort((a, b) => a.label.localeCompare(b.label, "pt-BR")), [products]);
  const [filtersError, setFiltersError] = useState("");
  const [filtersLoading, setFiltersLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);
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

  const clearSelection = () => {
    setSupplierId("");
    setOrigin("");
    setDepartmentName("");
    setInventoryKind("");
    setProductSearch("");
    setProductId("");
  };

  const clearFilters = () => {
    activeRequest.current?.abort();
    setBusy(false);
    clearSelection();
    setPeriodMode("year");
    setYear(currentYear);
    setQuarter(String(Math.ceil(currentMonth / 3)));
    setMonth(String(currentMonth));
    setFrom(`${today.slice(0, 7)}-01`);
    setTo(today);
    setReport(null);
  };

  useEffect(() => {
    setDepartments([]);
    setSuppliers([]);
    setProducts([]);
    setFiltersError("");
    setFiltersLoading(!!tenantId);
    if (!tenantId) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const query = new URLSearchParams({ tenantId });
    Promise.all([
      api.get<string[]>(`/compras/reports/departments?${query}`, options),
      api.get<ProductOption[]>(`/compras/reports/products?${query}`, options),
      api.get<{ id: string; name: string }[]>(`/compras/reports/suppliers?${query}`, options),
    ]).then(([deps, catalog, vendors]) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(deps.data) || !Array.isArray(catalog.data) || !Array.isArray(vendors.data)) throw new Error();
      setSuppliers(vendors.data);
      setDepartments([...new Set([...deps.data, "Sem departamento"])]);
      setProducts(catalog.data);
    }).catch((error) => {
      if (!controller.signal.aborted) setFiltersError(reportError(error, "Falha ao carregar os filtros."));
    }).finally(() => {
      if (!controller.signal.aborted) setFiltersLoading(false);
    });
    return () => controller.abort();
  }, [tenantId, retry]);

  useEffect(() => {
    setReport(null);
    setPreviewOpen(false);
    setPreviewHtml(null);
    setBusy(false);
    return () => activeRequest.current?.abort();
  }, [tenantId, periodMode, year, quarter, month, from, to, departmentName, inventoryKind, productId, supplierId, origin]);

  const visibleProducts = useMemo(() => {
    const term = productSearch.trim().toLocaleLowerCase("pt-BR");
    return products.filter((product) => {
      if (inventoryKind && product.inventoryKind !== inventoryKind) return false;
      if (!term) return true;
      return product.name.toLocaleLowerCase("pt-BR").includes(term);
    });
  }, [inventoryKind, productSearch, products]);

  const loadReport = async (): Promise<ConsolidatedPurchaseReport | null> => {
    if (!tenantId) return null;
    if (periodMode === "custom" && (!from || !to || from > to)) {
      setFeedback({ open: true, title: "Período inválido", message: "Verifique as datas inicial e final.", variant: "warning" });
      return null;
    }
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setReport(null);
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
      if (supplierId) params.set("supplierId", supplierId);
      if (origin) params.set("origin", origin);
      const { data } = await api.get<ConsolidatedPurchaseReport>(
        `/compras/reports/compras-consolidadas?${params}`, { signal: controller.signal },
      );
      if (controller.signal.aborted) return null;
      if (data?.tenant?.id !== tenantId || !data.filters || !Array.isArray(data.currencies) ||
          !Array.isArray(data.pendingDirect) || !Array.isArray(data.manualEntries) || !Array.isArray(data.reconciliationNotices) ||
          typeof data.hasPeriodRecords !== "boolean") throw new Error("Resposta inválida");
      setReport(data);
      return data;
    } catch (error) {
      if (!controller.signal.aborted) {
        setFeedback({
          open: true,
          title: "Relatório indisponível",
          message: reportError(error, "Não foi possível carregar o relatório de compras. Tente novamente."),
          variant: "error",
        });
      }
      return null;
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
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
  if (tenantsError || !tenants.length) {
    return <p role="alert" className="py-8 text-center text-sm">
      {tenantsError ? reportError(tenantsError, "Falha ao carregar as empresas.") : "Nenhuma empresa autorizada para consulta."}
    </p>;
  }
  const sections = report ? consolidatedSections(report) : [];
  const actionsDisabled = busy || !tenantId || filtersLoading || !!filtersError;

  return (
    <>
      <DashboardFilterBox accent="emerald" className="sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Empresa</DashboardFieldLabel>
          <Select value={tenantId || "none"} onValueChange={(value) => {
            clearSelection();
            setTenantId(value === "none" ? "" : value);
          }}>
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
              setProductSearch("");
            }}
            placeholder="Todas"
            options={categoryOptions}
          />
        </div>
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Fornecedor</DashboardFieldLabel>
          <NativeSelectField value={supplierId} onChange={(e) => setSupplierId(e.target.value)} placeholder="Todos"
            options={suppliers.map((s) => ({ value: s.id, label: s.name }))} />
        </div>
        <div className="space-y-2">
          <DashboardFieldLabel accent="emerald">Origem</DashboardFieldLabel>
          <NativeSelectField value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Todas"
            options={Object.entries(PURCHASE_ORIGINS).map(([value,label]) => ({ value,label }))} />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <DashboardFieldLabel accent="emerald">Produto</DashboardFieldLabel>
          <Input
            value={productSearch}
            onChange={(e) => {
              setProductSearch(e.target.value);
              setProductId("");
            }}
            placeholder="Buscar produto"
          />
          <NativeSelectField
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            placeholder="Todos"
            options={visibleProducts.map((product) => ({ value: product.id, label: `${product.name} (${product.unit})` }))}
          />
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
          <Button type="button" variant="outline" className="min-h-11" disabled={actionsDisabled} onClick={() => void loadReport()}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Gerar
          </Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={actionsDisabled} onClick={() => void handlePreview()}>
            <Eye className="mr-2 h-4 w-4" />
            Visualizar
          </Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={actionsDisabled} onClick={() => void handlePrint()}>
            <Printer className="mr-2 h-4 w-4" />
            Imprimir
          </Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={actionsDisabled} onClick={() => void handlePrint()}>
            PDF
          </Button>
          <Button
            type="button"
            className="min-h-11 bg-emerald-700 text-white hover:bg-emerald-600"
            disabled={actionsDisabled}
            onClick={() => void handleExcel()}
          >
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Excel
          </Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={clearFilters}>
            Limpar filtros
          </Button>
        </div>
      </DashboardFilterBox>

      {filtersLoading && <p role="status" className="text-sm">Carregando filtros…</p>}
      {filtersError && (
        <div role="alert" className="flex items-center gap-2 text-sm">
          {filtersError}
          <Button variant="outline" type="button" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</Button>
        </div>
      )}
      {busy && <p role="status" className="text-sm">Carregando compras…</p>}
      {report ? (
        <>
        <p className="text-sm text-muted-foreground">{consolidatedFilterText(report)}</p>
        {sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">{consolidatedEmptyMessage(report)}</p>
        ) : (
          sections.map(({ label, block }) => (
            <div key={`${label}-${block.currency}`} className="space-y-4">
              <h3 className="font-medium">{label} · {block.currency}</h3>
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
                            Subtotal do departamento{department.provisional ? ` · ${PROVISIONAL_PURCHASE_TOTAL}` : ""}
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
