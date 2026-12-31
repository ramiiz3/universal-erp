import { useMemo, useRef, useState } from "react"
import {
  Building2,
  Edit3,
  History,
  Download,
  FileSpreadsheet,
  Upload,
  Mail,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { useERP, type Supplier } from "../context/ERPContext"
import * as XLSX from "xlsx"
import { buildSupplierExportRows, parseSupplierImportRows, supplierRowsToCsv } from "../lib/supplierManagement"

type SupplierForm = Omit<Supplier, "id">

const emptyForm: SupplierForm = {
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
  taxNumber: "",
  status: "Active",
}

function formatCurrency(value: number) {
  return `AED ${value.toFixed(2)}`
}

export default function Suppliers() {
  const {
    suppliers,
    purchases,
    purchaseReturns,
    inventoryLots,
    products,
    createSupplier,
    updateSupplier,
    deleteSupplier,
    importSuppliers,
  } = useERP()

  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("All")
  const [showForm, setShowForm] = useState(false)
  const [historySupplier, setHistorySupplier] = useState<Supplier | null>(null)
  const [editingSupplier, setEditingSupplier] =
    useState<Supplier | null>(null)
  const [form, setForm] = useState<SupplierForm>(
    emptyForm,
  )
  const [error, setError] = useState("")
  const [importError, setImportError] = useState("")
  const [importMessage, setImportMessage] = useState("")
  const supplierFileRef = useRef<HTMLInputElement>(null)

  const supplierStats = useMemo(() => {
    const map = new Map<
      string,
      {
        purchases: number
        totalPurchased: number
        lastPurchase: string | null
      }
    >()

    for (const supplier of suppliers) {
      const stats = {
        purchases: 0,
        totalPurchased: 0,
        lastPurchase: null as string | null,
      }
      map.set(supplier.id, stats)
      map.set(supplier.name.trim().toLowerCase(), stats)
    }

    for (const purchase of purchases) {
      const key = purchase.supplierId ??
        purchase.supplierName.trim().toLowerCase()
      const current = map.get(key)
      if (!current) continue

      current.purchases += 1
      current.totalPurchased += purchase.total
      if (
        !current.lastPurchase ||
        new Date(purchase.createdAt).getTime() >
          new Date(current.lastPurchase).getTime()
      ) {
        current.lastPurchase = purchase.createdAt
      }
    }

    return map
  }, [suppliers, purchases])

  const filteredSuppliers = useMemo(() => {
    const query = search.trim().toLowerCase()

    return [...suppliers]
      .sort((a, b) =>
        a.name.localeCompare(b.name),
      )
      .filter((supplier) => {
        const matchesSearch =
          !query ||
          supplier.name.toLowerCase().includes(query) ||
          supplier.contactPerson
            .toLowerCase()
            .includes(query) ||
          supplier.phone
            .toLowerCase()
            .includes(query) ||
          supplier.email
            .toLowerCase()
            .includes(query) ||
          supplier.taxNumber
            .toLowerCase()
            .includes(query)

        const matchesStatus =
          statusFilter === "All" ||
          supplier.status === statusFilter

        return (
          matchesSearch &&
          matchesStatus
        )
      })
  }, [suppliers, search, statusFilter])

  const activeSuppliers = suppliers.filter(
    (supplier) =>
      supplier.status === "Active",
  ).length

  const totalSupplierPurchases =
    purchases.reduce(
      (sum, purchase) =>
        sum + purchase.total,
      0,
    )

  function getStats(supplier: Supplier) {
    return (
      supplierStats.get(supplier.id) ?? {
        purchases: 0,
        totalPurchased: 0,
        lastPurchase: null,
      }
    )
  }

  const supplierHistory = useMemo(() => {
    if (!historySupplier) return null
    const supplierKey = historySupplier.name.trim().toLowerCase()
    const supplierPurchases = purchases
      .filter((purchase) =>
        purchase.supplierId === historySupplier.id ||
        (!purchase.supplierId && purchase.supplierName.trim().toLowerCase() === supplierKey),
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    const supplierReturns = purchaseReturns
      .filter((record) =>
        record.supplierId === historySupplier.id ||
        record.supplierName.trim().toLowerCase() === supplierKey,
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    const linkedLotIds = new Set(
      supplierPurchases.flatMap((purchase) => purchase.items.map((item) => item.lotId).filter((id): id is string => Boolean(id))),
    )
    const linkedGrnNumbers = new Set(
      supplierPurchases.flatMap((purchase) => [purchase.grnNumber, purchase.purchaseNumber].filter((value): value is string => Boolean(value))),
    )
    const supplierLots = inventoryLots
      .filter((lot) =>
        lot.supplierId === historySupplier.id ||
        lot.supplierName?.trim().toLowerCase() === supplierKey ||
        linkedLotIds.has(lot.id) ||
        Boolean(lot.grnNumber && linkedGrnNumbers.has(lot.grnNumber)),
      )
      .sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"))
    return {
      purchases: supplierPurchases,
      returns: supplierReturns,
      lots: supplierLots,
      totalPurchased: supplierPurchases.reduce((sum, purchase) => sum + purchase.total, 0),
      totalCredits: supplierReturns.reduce((sum, record) => sum + record.totalCreditAmount, 0),
      totalPurchaseReturnLines: supplierReturns.reduce((sum, record) => sum + record.items.length, 0),
    }
  }, [historySupplier, purchases, purchaseReturns, inventoryLots])

  function openAdd() {
    setEditingSupplier(null)
    setForm(emptyForm)
    setError("")
    setShowForm(true)
  }

  function openEdit(supplier: Supplier) {
    setEditingSupplier(supplier)
    setForm({
      name: supplier.name,
      contactPerson: supplier.contactPerson,
      phone: supplier.phone,
      email: supplier.email,
      address: supplier.address,
      taxNumber: supplier.taxNumber,
      status: supplier.status,
    })
    setError("")
    setShowForm(true)
  }

  function handleSubmit(
    event: React.FormEvent,
  ) {
    event.preventDefault()
    setError("")

    try {
      if (editingSupplier) {
        updateSupplier(editingSupplier.id, form)
      } else {
        createSupplier(form)
      }

      setShowForm(false)
      setEditingSupplier(null)
      setForm(emptyForm)
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Could not save supplier.",
      )
    }
  }

  function handleDelete(
    supplier: Supplier,
  ) {
    const stats = getStats(supplier)
    if (stats.purchases > 0) {
      window.alert(
        "This supplier has purchase history and cannot be deleted. Mark it Inactive instead.",
      )
      return
    }

    const confirmed = window.confirm(`Delete ${supplier.name}?`)
    if (!confirmed) return

    try {
      deleteSupplier(supplier.id)
    } catch (deleteError) {
      window.alert(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete supplier.",
      )
    }
  }

  function exportSuppliers(format: "csv" | "xlsx") {
    const rows = buildSupplierExportRows(suppliers)
    const filename = `suppliers-${new Date().toISOString().slice(0, 10)}`
    if (format === "csv") {
      const blob = new Blob([`\uFEFF${supplierRowsToCsv(rows)}`], { type: "text/csv;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `${filename}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      return
    }
    const worksheet = XLSX.utils.aoa_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, "Suppliers")
    XLSX.writeFile(workbook, `${filename}.xlsx`)
  }

  async function importSupplierFile(file?: File) {
    setImportError("")
    setImportMessage("")
    if (!file) return
    try {
      const bytes = await file.arrayBuffer()
      const workbook = XLSX.read(bytes, { type: "array", raw: true })
      const firstSheet = workbook.SheetNames[0]
      if (!firstSheet) throw new Error("The selected file does not contain a worksheet.")
      const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheet], {
        header: 1,
        raw: false,
        defval: "",
        blankrows: false,
      })
      const parsed = parseSupplierImportRows(rows)
      if (parsed.invalidRows.length) {
        throw new Error(parsed.invalidRows.map((row) => `Row ${row.rowNumber}: ${row.message}`).join("\n"))
      }
      if (!parsed.records.length) throw new Error("No supplier records were found in this file.")
      const summary = importSuppliers(parsed.records)
      setImportMessage(`Supplier import complete: ${summary.created} created, ${summary.updated} updated. Existing supplier details were preserved where imported cells were blank.`)
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : "Could not import suppliers.")
    } finally {
      if (supplierFileRef.current) supplierFileRef.current.value = ""
    }
  }

  function formatDate(
    value: string | null,
  ) {
    if (!value) return "No purchases"

    return new Date(value).toLocaleDateString(
      "en-GB",
      {
        day: "2-digit",
        month: "short",
        year: "numeric",
      },
    )
  }

  function sendEmail(
    supplier: Supplier,
  ) {
    if (!supplier.email) {
      window.alert(
        "This supplier does not have an email address.",
      )
      return
    }

    window.location.href =
      `mailto:${supplier.email}`
  }

  function callSupplier(
    supplier: Supplier,
  ) {
    window.location.href =
      `tel:${supplier.phone}`
  }

  return (
    <section className="min-h-full bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-[1700px]">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-6 w-6 text-slate-700" />

              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Suppliers
              </h1>
            </div>

            <p className="mt-1 text-sm text-slate-500">
              Manage pharmacy suppliers and purchasing relationships.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={supplierFileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(event) => void importSupplierFile(event.target.files?.[0])}
            />
            <button type="button" onClick={() => supplierFileRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4" /> Import
            </button>
            <button type="button" onClick={() => exportSuppliers("csv")} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button type="button" onClick={() => exportSuppliers("xlsx")} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <FileSpreadsheet className="h-4 w-4" /> Export Excel
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Supplier
            </button>
                  </div>

        {importError && <div role="alert" className="mb-4 whitespace-pre-line rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{importError}</div>}
        {importMessage && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{importMessage}</div>}
        <p className="mb-3 text-xs text-slate-500">Import CSV / Excel using a Supplier Name column. Phone and contact details are optional. Export the full supplier master at any time.</p>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Total Suppliers
            </p>

            <p className="mt-2 text-2xl font-semibold text-slate-900">
              {suppliers.length}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              {activeSuppliers} active
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Supplier Purchases
            </p>

            <p className="mt-2 text-2xl font-semibold text-slate-900">
              {formatCurrency(
                totalSupplierPurchases,
              )}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Across recorded purchases
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Purchase Records
            </p>

            <p className="mt-2 text-2xl font-semibold text-slate-900">
              {purchases.length}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Linked supplier purchases
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="grid gap-3 lg:grid-cols-[1fr_180px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />

              <input
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
                placeholder="Search supplier, contact, phone, email or tax number..."
                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value)
              }
              className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
            >
              <option value="All">
                All Suppliers
              </option>
              <option value="Active">
                Active
              </option>
              <option value="Inactive">
                Inactive
              </option>
            </select>
          </div>
        </div>

        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Supplier
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Contact
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Purchases
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Total Purchased
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Last Purchase
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Status
                  </th>

                  <th className="px-5 py-4 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredSuppliers.map(
                  (supplier) => {
                    const stats =
                      getStats(supplier)

                    return (
                      <tr
                        key={supplier.id}
                        className="transition hover:bg-slate-50"
                      >
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                              <Building2 className="h-5 w-5" />
                            </div>

                            <div>
                              <p className="font-medium text-slate-900">
                                {supplier.name}
                              </p>

                              <p className="mt-1 text-xs text-slate-500">
                                {supplier.taxNumber
                                  ? `Tax No: ${supplier.taxNumber}`
                                  : "No tax number"}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <p className="text-sm text-slate-700">
                            {supplier.contactPerson ||
                              "No contact person"}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            {supplier.phone}
                          </p>
                        </td>

                        <td className="px-5 py-4 text-sm font-medium text-slate-700">
                          {stats.purchases}
                        </td>

                        <td className="px-5 py-4 text-sm font-semibold text-slate-900">
                          {formatCurrency(
                            stats.totalPurchased,
                          )}
                        </td>

                        <td className="px-5 py-4 text-sm text-slate-600">
                          {formatDate(
                            stats.lastPurchase,
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex rounded-lg px-2.5 py-1 text-xs font-medium ${
                              supplier.status ===
                              "Active"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {supplier.status}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                callSupplier(
                                  supplier,
                                )
                              }
                              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                              title="Call supplier"
                            >
                              <Phone className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                sendEmail(
                                  supplier,
                                )
                              }
                              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                              title="Email supplier"
                            >
                              <Mail className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setHistorySupplier(supplier)}
                              className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-700 hover:bg-emerald-100"
                              title="Supplier purchase, return and batch history"
                              aria-label={`View history for ${supplier.name}`}
                            >
                              <History className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                openEdit(
                                  supplier,
                                )
                              }
                              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                              title="Edit supplier"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                handleDelete(
                                  supplier,
                                )
                              }
                              className="rounded-lg border border-red-100 p-2 text-red-600 hover:bg-red-50"
                              title="Delete supplier"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  },
                )}

                {filteredSuppliers.length ===
                  0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-5 py-14 text-center"
                    >
                      <Building2 className="mx-auto h-9 w-9 text-slate-300" />

                      <p className="mt-3 font-medium text-slate-700">
                        No suppliers found
                      </p>

                      <p className="mt-1 text-sm text-slate-500">
                        Add your first pharmacy supplier.
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {historySupplier && supplierHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm">
          <section role="dialog" aria-modal="true" aria-labelledby="supplier-history-title" className="max-h-[92vh] w-full max-w-6xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Supplier statement & history</p>
                <h2 id="supplier-history-title" className="mt-1 text-xl font-semibold text-slate-900">{historySupplier.name}</h2>
                <p className="mt-1 text-xs text-slate-500">{historySupplier.contactPerson || "No contact person"} · {historySupplier.phone || "No phone"} · {historySupplier.email || "No email"}</p>
              </div>
              <button type="button" onClick={() => setHistorySupplier(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close supplier history"><X className="h-5 w-5"/></button>
            </header>
            <div className="max-h-[calc(92vh-78px)] space-y-5 overflow-y-auto p-5">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 p-4"><p className="text-xs text-slate-500">Purchase documents</p><p className="mt-1 text-xl font-semibold">{supplierHistory.purchases.length}</p></div>
                <div className="rounded-xl border border-slate-200 p-4"><p className="text-xs text-slate-500">Total purchased</p><p className="mt-1 text-xl font-semibold">{formatCurrency(supplierHistory.totalPurchased)}</p></div>
                <div className="rounded-xl border border-slate-200 p-4"><p className="text-xs text-slate-500">Purchase returns</p><p className="mt-1 text-xl font-semibold">{supplierHistory.returns.length} records</p><p className="mt-1 text-[10px] text-slate-500">{supplierHistory.totalPurchaseReturnLines} returned item lines</p></div>
                <div className="rounded-xl border border-slate-200 p-4"><p className="text-xs text-slate-500">Supplier credit recorded</p><p className="mt-1 text-xl font-semibold">{formatCurrency(supplierHistory.totalCredits)}</p></div>
              </div>

              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h3 className="font-semibold text-slate-800">Purchase history</h3>
                  <p className="mt-1 text-xs text-slate-500">Original purchase documents and received batches.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-sm">
                    <thead className="bg-white text-left text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Purchase / GRN</th><th className="px-4 py-3">Supplier invoice</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Products / lines</th><th className="px-4 py-3 text-right">Value</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {supplierHistory.purchases.map((purchase) => (
                        <tr key={purchase.id}>
                          <td className="px-4 py-3"><p className="font-semibold text-slate-800">{purchase.purchaseNumber}</p><p className="text-[10px] text-slate-500">GRN: {purchase.grnNumber || "—"}</p></td>
                          <td className="px-4 py-3">{purchase.supplierInvoice || "—"}</td>
                          <td className="px-4 py-3">{formatDate(purchase.createdAt)}</td>
                          <td className="px-4 py-3">{purchase.items.map((item) => `${item.name} × ${item.quantity}`).join(", ")}</td>
                          <td className="px-4 py-3 text-right font-semibold">{formatCurrency(purchase.total)}</td>
                        </tr>
                      ))}
                      {supplierHistory.purchases.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No purchase records linked to this supplier.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h3 className="font-semibold text-slate-800">Purchase return history</h3>
                  <p className="mt-1 text-xs text-slate-500">Supplier return and credit-note records.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[850px] text-sm">
                    <thead className="bg-white text-left text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Return</th><th className="px-4 py-3">Original purchase</th><th className="px-4 py-3">Credit note</th><th className="px-4 py-3">Date / reason</th><th className="px-4 py-3 text-right">Credit value</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {supplierHistory.returns.map((record) => (
                        <tr key={record.id}>
                          <td className="px-4 py-3 font-semibold">{record.returnNumber}</td>
                          <td className="px-4 py-3">{record.purchaseNumber}</td>
                          <td className="px-4 py-3">{record.creditNoteReference || "—"}</td>
                          <td className="px-4 py-3"><p>{formatDate(record.createdAt)}</p><p className="text-[10px] text-slate-500">{record.reason}</p></td>
                          <td className="px-4 py-3 text-right font-semibold">{formatCurrency(record.totalCreditAmount)}</td>
                        </tr>
                      ))}
                      {supplierHistory.returns.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No purchase returns recorded for this supplier.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h3 className="font-semibold text-slate-800">Supplier batch and expiry history</h3>
                  <p className="mt-1 text-xs text-slate-500">Lots linked by supplier reference or by the original purchase receipt.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[850px] text-sm">
                    <thead className="bg-white text-left text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Product</th><th className="px-4 py-3">Batch</th><th className="px-4 py-3">Expiry</th><th className="px-4 py-3">GRN</th><th className="px-4 py-3 text-right">Current stock</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {supplierHistory.lots.map((lot) => (
                        <tr key={lot.id}>
                          <td className="px-4 py-3">{products.find((product) => product.id === lot.productId)?.name || lot.productId}</td>
                          <td className="px-4 py-3 font-medium">{lot.batch || "—"}</td>
                          <td className="px-4 py-3">{lot.expiry || "Not recorded"}</td>
                          <td className="px-4 py-3">{lot.grnNumber || "—"}</td>
                          <td className="px-4 py-3 text-right font-semibold">{lot.quantity}</td>
                        </tr>
                      ))}
                      {supplierHistory.lots.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No batch records are linked to this supplier. Legacy batches without supplier or purchase links cannot be attributed automatically.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </section>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="font-semibold text-slate-900">
                  {editingSupplier
                    ? "Edit Supplier"
                    : "Add Supplier"}
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Supplier information for purchasing and future supplier management.
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setShowForm(false)
                }
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
            >
              <div className="space-y-4 p-5">
                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                  </div>
                )}

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700">
                    Supplier Name
                  </label>

                  <input
                    value={form.name}
                    onChange={(event) =>
                      setForm(
                        (current) => ({
                          ...current,
                          name: event
                            .target
                            .value,
                        }),
                      )
                    }
                    placeholder="e.g. ABC Healthcare Distribution"
                    className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Contact Person
                    </label>

                    <input
                      value={
                        form.contactPerson
                      }
                      onChange={(event) =>
                        setForm(
                          (current) => ({
                            ...current,
                            contactPerson:
                              event.target
                                .value,
                          }),
                        )
                      }
                      placeholder="Contact name"
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Phone
                    </label>

                    <input
                      value={form.phone}
                      onChange={(event) =>
                        setForm(
                          (current) => ({
                            ...current,
                            phone: event
                              .target
                              .value,
                          }),
                        )
                      }
                      placeholder="+971..."
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Email
                    </label>

                    <input
                      type="email"
                      value={form.email}
                      onChange={(event) =>
                        setForm(
                          (current) => ({
                            ...current,
                            email:
                              event.target
                                .value,
                          }),
                        )
                      }
                      placeholder="supplier@example.com"
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Tax Number
                    </label>

                    <input
                      value={form.taxNumber}
                      onChange={(event) =>
                        setForm(
                          (current) => ({
                            ...current,
                            taxNumber:
                              event.target
                                .value,
                          }),
                        )
                      }
                      placeholder="TRN / Tax registration number"
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700">
                    Address
                  </label>

                  <textarea
                    value={form.address}
                    onChange={(event) =>
                      setForm(
                        (current) => ({
                          ...current,
                          address:
                            event.target
                              .value,
                        }),
                      )
                    }
                    rows={3}
                    placeholder="Supplier address"
                    className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700">
                    Status
                  </label>

                  <select
                    value={form.status}
                    onChange={(event) =>
                      setForm(
                        (current) => ({
                          ...current,
                          status:
                            event.target
                              .value as
                              | "Active"
                              | "Inactive",
                        }),
                      )
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                  >
                    <option value="Active">
                      Active
                    </option>
                    <option value="Inactive">
                      Inactive
                    </option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setShowForm(false)
                  }
                  className="h-11 rounded-xl border border-slate-200 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {editingSupplier
                    ? "Save Changes"
                    : "Add Supplier"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
