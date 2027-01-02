import { pickFolder, saveSupplierPdf, type SupplierCopy } from "../lib/purchasePdf"
import { PurchaseSearch } from "../components/PurchaseSearch"
import { resolveBarcode } from "../lib/productBarcode"
import PurchasePayment from "../components/PurchasePayment"
import { unsetTerms } from "../lib/purchaseSettlement"
import { getBusinessDate } from "../lib/dailyRegister"
import { useEffect, useMemo, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import type { FormEvent } from "react"
import {
  Download,
  Eye,
  PackagePlus,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
  Minimize2,
} from "lucide-react"
import { useERP, type Purchase } from "../context/ERPContext"
import { getERPSettings } from "../lib/erpSettings"
import {
  clearPurchaseDraft,
  loadPurchaseDraft,
  savePurchaseDraft,
  setPurchaseDraftMinimized,
} from "../lib/purchaseDraft"

type PurchaseLine = {
  id: string
  productId: string
  name: string
  barcode: string
  quantity: number
  bonusQuantity: number
  mrp: number
  purchasePrice: number
  packageId?: string
  packageName?: string
  purchaseUnit?: string
  baseUnit?: string
  conversionFactor?: number
  baseQuantity?: number
  batch: string
  expiry: string
}

function formatCurrency(value: number) {
  return `AED ${value.toFixed(2)}`
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export default function Purchasing() {
  const businessName = getERPSettings().businessName.trim() || "Company"
  const navigate = useNavigate()
  const location = useLocation()
  const [initialPurchaseDraft] = useState(() => loadPurchaseDraft())

  const { products, purchases, createPurchase, warehouses, storageLocations, suppliers } = useERP()

  const [showForm, setShowForm] = useState(false)
  const [search, setSearch] = useState("")
  const [searchFrom, setSearchFrom] = useState("")
  const [searchTo, setSearchTo] = useState("")
  const [supplierId, setSupplierId] = useState(initialPurchaseDraft?.supplierId ?? "")
  const [terms, setTerms] = useState(initialPurchaseDraft?.terms ?? unsetTerms)
  const [supplierInvoice, setSupplierInvoice] = useState(initialPurchaseDraft?.supplierInvoice ?? "")
  const [purchaseDate, setPurchaseDate] = useState(initialPurchaseDraft?.purchaseDate ?? getBusinessDate())
  const [grnNumber, setGrnNumber] = useState(initialPurchaseDraft?.grnNumber ?? "")
  const [bonusQuantity, setBonusQuantity] = useState(initialPurchaseDraft?.bonusQuantity ?? "0")
  const [mrp, setMrp] = useState(initialPurchaseDraft?.mrp ?? "")
  const [barcode, setBarcode] = useState(initialPurchaseDraft?.barcode ?? "")
  const [selectedProductId, setSelectedProductId] = useState(initialPurchaseDraft?.selectedProductId ?? "")
  const [quantity, setQuantity] = useState(initialPurchaseDraft?.quantity ?? "")
  const [purchasePrice, setPurchasePrice] = useState(initialPurchaseDraft?.purchasePrice ?? "")
  const [selectedPackageId, setSelectedPackageId] = useState(initialPurchaseDraft?.selectedPackageId ?? "")
  const [batch, setBatch] = useState(initialPurchaseDraft?.batch ?? "")
  const [expiry, setExpiry] = useState(initialPurchaseDraft?.expiry ?? "")
  const [lines, setLines] = useState<PurchaseLine[]>(initialPurchaseDraft?.lines ?? [])
  const [error, setError] = useState("")
  const [successNumber, setSuccessNumber] = useState("")
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null)

  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null)
  const [pdfMessage, setPdfMessage] = useState("")
  const [savingPdf, setSavingPdf] = useState(false)
  const pdfStatus = pdfMessage && <p role="status" className="my-2 break-words rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{pdfMessage}</p>

  async function chooseFolder() {
    if (!pickFolder) return
    try {
      const dir = await pickFolder({id:"purchase-pdfs",mode:"readwrite",startIn:"desktop"})
      setFolder(dir)
      setPdfMessage("Purchases will save to "+dir.name+" while this page is open.")
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setFolder(null)
        setPdfMessage("Cannot access that folder. Using browser downloads.")
      }
    }
  }

  async function exportCopy(copy: SupplierCopy) {
    setSavingPdf(true)
    setPdfMessage("Preparing supplier PDF…")
    try {
      setPdfMessage(await saveSupplierPdf(copy, folder))
    } catch {
      setPdfMessage("PDF could not be saved. Retry the PDF without receiving the purchase again.")
    } finally {
      setSavingPdf(false)
    }
  }

  function receiptPdf(purchase: Purchase) {
    void exportCopy({...purchase, date:purchase.createdAt.slice(0,10)})
  }

  function requestPdf() {
    const supplier = suppliers.find(s => s.id === supplierId && s.status === "Active")
    if (!supplier || !lines.length || !purchaseDate) {
      setPdfMessage("Choose a supplier and date and add at least one product first.")
      return
    }
    void exportCopy({supplierName:supplier.name, date:purchaseDate, supplierInvoice:"",
      paymentMethod:terms.method || undefined, items:lines})
  }

  const [warehouseId, setWarehouseId] = useState(
    () => (
      initialPurchaseDraft?.warehouseId && warehouses.some((item) => item.id === initialPurchaseDraft.warehouseId && item.active)
        ? initialPurchaseDraft.warehouseId
        : warehouses.find((item) => item.active && item.type === "MAIN")?.id ??
          warehouses.find((item) => item.active)?.id ?? ""
    ),
  )
  const [locationId, setLocationId] = useState(initialPurchaseDraft?.locationId ?? "")
  const activeWarehouses = warehouses.filter((item) => item.active)
  const availableLocations = storageLocations.filter(
    (item) => item.active && item.warehouseId === warehouseId,
  )




  const filteredPurchases = useMemo(() => {
    const query = search.trim().toLowerCase()

    return [...purchases]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime(),
      )
      .filter((purchase) => {
        const date = purchase.createdAt.slice(0, 10)
        if (searchFrom && date < searchFrom) return false
        if (searchTo && date > searchTo) return false
        if (!query) return true
        return (
          purchase.purchaseNumber.toLowerCase().includes(query) ||
          (purchase.grnNumber ?? "").toLowerCase().includes(query) ||
          purchase.paymentMethod?.toLowerCase().includes(query) ||
          purchase.supplierName.toLowerCase().includes(query) ||
          purchase.supplierInvoice.toLowerCase().includes(query) ||
          purchase.items.some((item) =>
            item.name.toLowerCase().includes(query) ||
            item.batch.toLowerCase().includes(query),
          )
        )
      })
  }, [purchases, search, searchFrom, searchTo])

  const purchaseTotal = lines.reduce(
    (sum, line) =>
      sum + line.quantity * line.purchasePrice,
    0,
  )

  const totalPurchased = purchases.reduce(
    (sum: number, purchase: Purchase) => sum + purchase.total,
    0,
  )

  function resetForm() {
    setSupplierId("")
    setSupplierInvoice("")
    setTerms(unsetTerms)
    setPurchaseDate(getBusinessDate())
    setGrnNumber("")
    setBonusQuantity("0")
    setMrp("")
    setBarcode("")
    setSelectedProductId("")
    setQuantity("")
    setPurchasePrice("")
    setBatch("")
    setExpiry("")
    setLines([])
    setSelectedPackageId("")
    setError("")
  }

  function openForm() {
    clearPurchaseDraft()
    resetForm()
    setPdfMessage("")
    setShowForm(true)
  }

  function minimiseAndAddProduct() {
    try {
      savePurchaseDraft({
        terms,
        supplierId,
        supplierInvoice,
        purchaseDate,
        grnNumber,
        bonusQuantity,
        mrp,
        barcode,
        selectedProductId,
        quantity,
        purchasePrice,
        selectedPackageId,
        batch,
        expiry,
        lines,
        warehouseId,
        locationId,
        minimized: true,
      })
      setShowForm(false)
      navigate("/products?addProduct=1")
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the purchase draft.")
    }
  }

  function discardPurchaseDraft() {
    clearPurchaseDraft()
    setShowForm(false)
    resetForm()
  }

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get("resumePurchase") === "1" && initialPurchaseDraft) {
      setShowForm(true)
      setPurchaseDraftMinimized(false)
      navigate("/purchasing", { replace: true })
    }
  }, [initialPurchaseDraft, location.search, navigate])

  useEffect(() => {
    if (!showForm) return
    try {
      savePurchaseDraft({
        terms,
        supplierId,
        supplierInvoice,
        purchaseDate,
        grnNumber,
        bonusQuantity,
        mrp,
        barcode,
        selectedProductId,
        quantity,
        purchasePrice,
        selectedPackageId,
        batch,
        expiry,
        lines,
        warehouseId,
        locationId,
        minimized: false,
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the purchase draft.")
    }
  }, [showForm, terms, purchaseDate, supplierId, supplierInvoice, grnNumber, bonusQuantity, mrp, barcode, selectedProductId, quantity, purchasePrice, selectedPackageId, batch, expiry, lines, warehouseId, locationId])

  function selectProduct(productId: string) {
    setSelectedProductId(productId)
    setSelectedPackageId("")
    if (!productId) { setPurchasePrice(""); setMrp(""); return }

    const product = products.find(
      (item) => item.id === productId,
    )

    if (product) {
      setPurchasePrice(product.purchasePrice.toFixed(2))
      setMrp(String(product.mrp ?? product.sellingPrice))
    }
  }


  function selectPackage(packageId: string, productId = selectedProductId) {
    setSelectedPackageId(packageId)

    const product = products.find(
      (item) => item.id === productId,
    )

    if (!product) return

    const selectedPackage = product.packagings?.find(
      (item) => item.id === packageId,
    )

    if (!selectedPackage) {
      setPurchasePrice(product.purchasePrice.toFixed(2))
      return
    }

    const factor = selectedPackage.conversionFactor
    const defaultPackagePrice =
      selectedPackage.purchasePrice ??
      product.purchasePrice * factor

    setPurchasePrice(defaultPackagePrice.toFixed(2))
  }

  function handleBarcode() {
    const code = barcode.trim().toLowerCase()

    if (!code) return

    let match
    try {
      match = resolveBarcode(products, code)
    } catch (error) {
      selectProduct("")
      setError(error instanceof Error ? error.message : String(error))
      return
    }
    const product = match?.product
    if (!product) {
      selectProduct("")
      setError(
        `No product found for barcode ${barcode}. Add the product in Products first.`,
      )
      return
    }

    setError("")
    selectProduct(product.id)

    const matchedPackage = match?.pack

    if (matchedPackage) {
      selectPackage(matchedPackage.id, product.id)
    }

    setBarcode("")
  }

  function addLine() {
    setError("")

    if (!selectedProductId) {
      setError("Select a product.")
      return
    }

    const product = products.find(
      (item) => item.id === selectedProductId,
    )

    if (!product) {
      setError("Selected product was not found.")
      return
    }

    const qty = Number(quantity)
    const price = Number(purchasePrice)

    if (!Number.isFinite(qty) || qty <= 0) {
      setError("Quantity must be greater than zero.")
      return
    }

    const selectedPackage = product.packagings?.find(
      (item) => item.id === selectedPackageId,
    )

    if (selectedPackageId && !selectedPackage) {
      setError("The selected package is no longer available for this product.")
      return
    }

    if (selectedPackage && !selectedPackage.purchaseEnabled) {
      setError("This package is not enabled for purchasing.")
      return
    }

    const conversionFactor =
      selectedPackage?.conversionFactor ?? 1

    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
      setError("The package conversion factor is invalid.")
      return
    }

    const bonus = Number(bonusQuantity || 0)
    if (!Number.isFinite(bonus) || bonus < 0) {
      setError("Bonus quantity must be zero or greater.")
      return
    }
    const lineMrp = Number(mrp || product.mrp || product.sellingPrice)
    if (!Number.isFinite(lineMrp) || lineMrp < 0) {
      setError("Enter a valid MRP.")
      return
    }
    const baseQuantity = (qty + bonus) * conversionFactor

    if (!Number.isFinite(baseQuantity) || baseQuantity <= 0) {
      setError("The converted base-unit quantity is invalid.")
      return
    }

    if (!Number.isFinite(price) || price < 0) {
      setError("Enter a valid purchase price.")
      return
    }

    const newLine: PurchaseLine = {
      id: `LINE-${Date.now()}`,
      productId: product.id,
      name: product.name,
      barcode: product.barcode,
      quantity: qty,
      bonusQuantity: bonus,
      mrp: lineMrp,
      purchasePrice: price,
      packageId: selectedPackage?.id,
      packageName: selectedPackage?.name,
      purchaseUnit: selectedPackage?.unit ?? product.unit,
      baseUnit: product.unit,
      conversionFactor,
      baseQuantity,
      batch: batch.trim().toUpperCase(),
      expiry,
    }

    setLines((current) => [
      ...current,
      newLine,
    ])

    setQuantity("")
    setBonusQuantity("0")
    setMrp("")
    setBatch("")
    setExpiry("")
    setBarcode("")
    setSelectedProductId("")
    setSelectedPackageId("")
    setPurchasePrice("")
  }

  function removeLine(id: string) {
    setLines((current) =>
      current.filter((line) => line.id !== id),
    )
  }

  function openPurchaseDetail(purchase: Purchase) {
    setSelectedPurchase(purchase)
  }

  function printPurchase(purchase: Purchase) {
    setSelectedPurchase(purchase)
    window.setTimeout(() => window.print(), 80)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError("")

    const selectedSupplier = suppliers.find(
      (supplier) => supplier.id === supplierId && supplier.status === "Active",
    )
    if (!selectedSupplier) {
      setError("Select an active supplier.")
      return
    }

    if (!lines.length) {
      setError("Add at least one product to the purchase.")
      return
    }

    try {
      if (lines.some(line => !line.batch.trim() || !line.expiry)) {
        throw new Error("Fill in each batch and expiry before receiving stock. You can still save a supplier request PDF.")
      }
      if (!terms.method) throw new Error("Choose a purchase payment type.")
      const purchase = createPurchase({
        paymentMethod: terms.method,
        dueDate: terms.dueDate,
        supplierId: selectedSupplier.id,
        supplierName: selectedSupplier.name,
        supplierInvoice,
        purchaseDate,
        grnNumber,
        warehouseId,
        locationId: locationId || null,
        items: lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          bonusQuantity: line.bonusQuantity,
          mrp: line.mrp,
          purchasePrice: line.purchasePrice,
          packageId: line.packageId,
          batch: line.batch.trim(),
          expiry: line.expiry,
        })),
      })

      setSuccessNumber(purchase.purchaseNumber)
      receiptPdf(purchase)
      clearPurchaseDraft()
      setShowForm(false)
      resetForm()
    } catch (purchaseError) {
      setError(
        purchaseError instanceof Error
          ? purchaseError.message
          : "Could not receive the purchase.",
      )
    }
  }

  return (
    <section className="min-h-full bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-[1700px]">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <PackagePlus className="h-6 w-6 text-slate-700" />
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Purchasing
              </h1>
            </div>

            <p className="mt-1 text-sm text-slate-500">
              Receive supplier purchases into pharmacy inventory.
            </p>
          </div>

          <button
            type="button"
            onClick={openForm}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Purchase
          </button>
        </div>

        {!showForm && !selectedPurchase && !successNumber && pdfStatus}
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Purchase Orders
            </p>

            <p className="mt-2 text-2xl font-semibold text-slate-900">
              {purchases.length}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Received purchase records
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Total Purchased
            </p>

            <p className="mt-2 text-2xl font-semibold text-slate-900">
              {formatCurrency(totalPurchased)}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Recorded supplier cost
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Inventory Impact
            </p>

            <p className="mt-2 text-2xl font-semibold text-emerald-700">
              Stock In
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Every received purchase updates Inventory
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="grid gap-3 md:grid-cols-[minmax(240px,1fr)_180px_180px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search purchase no., GRN, supplier, invoice, product or batch..."
                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
              />
            </div>
            <label className="text-xs font-medium text-slate-500">From date
              <input type="date" value={searchFrom} onChange={(event) => setSearchFrom(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800" />
            </label>
            <label className="text-xs font-medium text-slate-500">To date
              <input type="date" value={searchTo} onChange={(event) => setSearchTo(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800" />
            </label>
          </div>
        </div>

        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[950px] text-left">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Purchase
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Supplier
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Date
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Items
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Total
                  </th>

                  <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Payment
                  </th>

                  <th className="px-5 py-4 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((purchase) => (
                  <tr
                    key={purchase.id}
                    className="hover:bg-slate-50"
                  >
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900">
                        {purchase.purchaseNumber}
                      </p>
                      {purchase.grnNumber && <p className="mt-1 text-xs font-medium text-emerald-700">GRN: {purchase.grnNumber}</p>}
                      {purchase.supplierInvoice && (
                        <p className="mt-1 text-xs text-slate-500">
                          Supplier invoice:{" "}
                          {purchase.supplierInvoice}
                        </p>
                      )}
                    </td>

                    <td className="px-5 py-4 text-sm text-slate-700">
                      {purchase.supplierName}
                    </td>

                    <td className="px-5 py-4 text-sm text-slate-600">
                      {formatDate(purchase.createdAt)}
                    </td>

                    <td className="px-5 py-4 text-sm text-slate-700">
                      {purchase.items.reduce(
                        (sum, item) => sum + item.quantity + (item.bonusQuantity ?? 0),
                        0,
                      )}{" "}
                      units incl. bonus
                    </td>

                    <td className="px-5 py-4 font-semibold text-slate-900">
                      {formatCurrency(purchase.total)}
                    </td>

                    <td className="px-5 py-4">
                      <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                        {purchase.paymentMethod ?? purchase.status}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openPurchaseDetail(purchase)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>

                        <button type="button" disabled={savingPdf} onClick={() => receiptPdf(purchase)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-700">
                          <Download size={14}/> PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => printPurchase(purchase)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Print
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {filteredPurchases.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-5 py-14 text-center"
                    >
                      <PackagePlus className="mx-auto h-9 w-9 text-slate-300" />

                      <p className="mt-3 font-medium text-slate-700">
                        No purchases yet
                      </p>

                      <p className="mt-1 text-sm text-slate-500">
                        Receive your first supplier purchase to add stock.
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="font-semibold text-slate-900">
                  Receive New Purchase
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Save a request PDF to email your supplier. Receive only when stock arrives.
                </p>
              </div>

              <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={minimiseAndAddProduct}
                title="Minimise this purchase and open Add Product"
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                <Minimize2 className="h-4 w-4" />
                Minimise & Add Product
              </button>
              <button
                type="button"
                onClick={discardPurchaseDraft}
                title="Discard purchase draft"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
              </div>
            </div>

            <form
              onKeyDown={e => {
                if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
              }}
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 overflow-y-auto p-5">


                <div className="grid gap-4 md:grid-cols-2">
                  <PurchasePayment terms={terms} onChange={setTerms} date={purchaseDate} />
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <label className="block text-sm font-medium text-slate-700">
                        Supplier
                      </label>

                      <button
                        type="button"
                        onClick={() => navigate("/suppliers")}
                        className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                      >
                        Manage Suppliers
                      </button>
                    </div>

                    <select
                      value={supplierId}
                      onChange={(event) =>
                        setSupplierId(
                          event.target.value,
                        )
                      }
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    >
                      <option value="">
                        Select supplier
                      </option>

                      {suppliers
                        .filter(
                          (supplier) =>
                            supplier.status ===
                            "Active",
                        )
                        .sort((a, b) =>
                          a.name.localeCompare(
                            b.name,
                          ),
                        )
                        .map((supplier) => (
                          <option
                            key={supplier.id}
                            value={supplier.id}
                          >
                            {supplier.name}
                          </option>
                        ))}
                    </select>

                    {suppliers.filter(
                      (supplier) =>
                        supplier.status ===
                        "Active",
                    ).length === 0 && (
                      <p className="mt-2 text-xs text-amber-700">
                        No active suppliers found. Add a supplier first.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Supplier Invoice Number
                    </label>

                    <input
                      value={supplierInvoice}
                      onChange={(event) =>
                        setSupplierInvoice(event.target.value)
                      }
                      placeholder="Optional supplier invoice number"
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">Purchase Date</label>
                    <input
                      type="date"
                      max={getBusinessDate()}
                      value={purchaseDate}
                      onChange={(event) => setPurchaseDate(event.target.value)}
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">GRN Number</label>
                    <input
                      value={grnNumber}
                      onChange={(event) => setGrnNumber(event.target.value)}
                      placeholder="Goods receipt number"
                      className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Receiving Warehouse
                    </label>
                    <select
                      value={warehouseId}
                      onChange={(event) => {
                        setWarehouseId(event.target.value)
                        setLocationId("")
                      }}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm"
                    >
                      {activeWarehouses.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Storage Location (Optional)
                    </label>
                    <select
                      value={locationId}
                      onChange={(event) => setLocationId(event.target.value)}
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm"
                    >
                      <option value="">Not specified</option>
                      {availableLocations.map((item) => (
                        <option key={item.id} value={item.id}>{item.code} — {item.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-4 flex items-center gap-2">
                    <PackagePlus className="h-4 w-4 text-emerald-600" />
                    <h3 className="font-semibold text-slate-900">
                      Add Stock
                    </h3>
                  </div>

                  <PurchaseSearch warehouseId={warehouseId} selectedId={selectedProductId}
                    select={(id, pack) => {
                      setError("")
                      setBarcode("")
                      selectProduct(id)
                      if (pack) selectPackage(pack,id)
                    }} />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">

                    <input
                      value={barcode}
                      onChange={(event) =>
                        setBarcode(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          handleBarcode()
                        }
                      }}
                      placeholder="Scan barcode"
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />

                    <select
                      value={selectedPackageId}
                      disabled={!selectedProductId}
                      onChange={(event) => selectPackage(event.target.value)}
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-100"
                    >
                      <option value="">
                        Base unit ({products.find((item) => item.id === selectedProductId)?.unit || "unit"})
                      </option>

                      {products
                        .find((item) => item.id === selectedProductId)
                        ?.packagings
                        ?.filter((item) => item.purchaseEnabled)
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} — 1 {item.unit} = {item.conversionFactor} base units
                          </option>
                        ))}
                    </select>

                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      value={quantity}
                      onChange={(event) =>
                        setQuantity(event.target.value)
                      }
                      placeholder="Qty"
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />

                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={bonusQuantity}
                      onChange={(event) => setBonusQuantity(event.target.value)}
                      placeholder="Bonus"
                      title="Free bonus quantity"
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400"
                    />

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={mrp}
                      onChange={(event) => setMrp(event.target.value)}
                      placeholder="MRP"
                      title="Maximum retail price"
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400"
                    />

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={purchasePrice}
                      onChange={(event) =>
                        setPurchasePrice(event.target.value)
                      }
                      placeholder="Cost"
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />

                    <input
                      value={batch}
                      onChange={(event) =>
                        setBatch(event.target.value)
                      }
                      placeholder="Batch on receipt"
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm uppercase outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />

                    <input
                      type="date"
                      aria-label="Expiry on receipt"
                      value={expiry}
                      onChange={(event) =>
                        setExpiry(event.target.value)
                      }
                      className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                    />

                    {selectedProductId && (
                      <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 sm:col-span-2">
                        Stock will be received as{" "}
                        {((Number(quantity) || 0) + (Number(bonusQuantity) || 0)) *
                          (products.find((item) => item.id === selectedProductId)
                            ?.packagings?.find((item) => item.id === selectedPackageId)
                            ?.conversionFactor || 1)}{" "}
                        {products.find((item) => item.id === selectedProductId)?.unit || "base units"} including bonus.
                        Package price: {purchasePrice || "0.00"}.
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={addLine}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      <Plus className="h-4 w-4" />
                      Add
                    </button>
                  </div>
                </div>

                <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[950px] text-left">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Product
                          </th>

                          <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Batch
                          </th>

                          <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Expiry
                          </th>

                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Paid Qty</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Bonus</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">MRP</th>

                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Cost
                          </th>

                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Total
                          </th>

                          <th className="px-4 py-3" />
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100">
                        {lines.map((line) => (
                          <tr key={line.id}>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">
                                {line.name}
                              </p>

                              <p className="mt-1 text-xs text-slate-500">
                                {line.barcode}
                              </p>
                            </td>

                            <td className="px-4 py-3 text-sm text-slate-700">
                              <input aria-label={"Batch for "+line.name} value={line.batch} placeholder="On receipt"
                                className="w-28 rounded-lg border border-slate-200 p-2 uppercase"
                                onChange={e=>setLines(lines.map(row=>row.id===line.id ? {...row,batch:e.target.value.toUpperCase()} : row))} />
                            </td>

                            <td className="px-4 py-3 text-sm text-slate-700">
                              <input type="date" aria-label={"Expiry for "+line.name} value={line.expiry}
                                className="rounded-lg border border-slate-200 p-2"
                                onChange={e=>setLines(lines.map(row=>row.id===line.id ? {...row,expiry:e.target.value} : row))} />
                            </td>

                            <td className="px-4 py-3 text-right text-sm font-medium text-slate-700">
                              {line.quantity} {line.purchaseUnit || ""}
                              {line.packageName && (
                                <div className="mt-1 text-xs text-slate-500">
                                  {line.packageName}: {line.baseQuantity} {line.baseUnit}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right text-sm">{line.bonusQuantity} {line.purchaseUnit || ""}</td>
                            <td className="px-4 py-3 text-right text-sm">{formatCurrency(line.mrp)}</td>

                            <td className="px-4 py-3 text-right text-sm text-slate-700">
                              {formatCurrency(
                                line.purchasePrice,
                              )}
                            </td>

                            <td className="px-4 py-3 text-right text-sm font-semibold text-slate-900">
                              {formatCurrency(
                                line.quantity *
                                  line.purchasePrice,
                              )}
                            </td>

                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  removeLine(line.id)
                                }
                                className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        ))}

                        {lines.length === 0 && (
                          <tr>
                            <td
                              colSpan={9}
                              className="px-5 py-12 text-center"
                            >
                              <PackagePlus className="mx-auto h-8 w-8 text-slate-300" />

                              <p className="mt-3 font-medium text-slate-700">
                                No purchase items added
                              </p>

                              <p className="mt-1 text-sm text-slate-500">
                                Select or scan a product above.
                              </p>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-5 text-white">
                    <p className="text-xs uppercase tracking-wide text-white/50">
                      Purchase Total
                    </p>

                    <p className="mt-2 text-3xl font-semibold">
                      {formatCurrency(purchaseTotal)}
                    </p>

                    <p className="mt-1 text-xs text-white/50">
                      Stock will be added immediately after receiving.
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">
                {pdfStatus}
                {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                <div className="mr-auto text-xs text-slate-600">
                  {pickFolder && <button type="button" onClick={chooseFolder} className="block font-semibold text-emerald-800 underline">
                    {folder ? "Change PDF folder · "+folder.name : "Choose PDF folder on Desktop"}
                  </button>}
                  {folder ? "Applies while Purchasing is open." : "PDFs use browser downloads."}
                </div>
                <button type="button" disabled={savingPdf || !lines.length} onClick={requestPdf}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 text-sm font-semibold text-emerald-800 disabled:opacity-50">
                  <Download size={16}/> Supplier request PDF
                </button>
                <button
                  type="button"
                  onClick={discardPurchaseDraft}
                  className="h-11 rounded-xl border border-slate-200 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={!lines.length}
                  className="h-11 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Receive Purchase
                </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedPurchase && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
          <div className="purchase-detail-panel w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Purchase Record</p>
                <h2 className="mt-1 text-xl font-semibold text-slate-900">{selectedPurchase.purchaseNumber}</h2>
              </div>

              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printPurchase(selectedPurchase)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPurchase(null)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="purchase-print-area bg-white p-5">
              <div className="rounded-2xl border border-slate-200 bg-white">
                <div className="border-b border-slate-200 bg-[#17221D] px-6 py-5 text-white">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xl font-semibold">{businessName}</p>
                      <p className="mt-1 text-xs text-white/70">Purchase Record / سجل شراء</p>
                    </div>

                    <div className="text-right">
                      <p className="text-xs uppercase tracking-[0.18em] text-emerald-200/80">Internal Ref</p>
                      <p className="mt-1 text-lg font-semibold">{selectedPurchase.purchaseNumber}</p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 p-6 md:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Supplier</p>
                    <p className="mt-2 text-base font-semibold text-slate-900">{selectedPurchase.supplierName}</p>
                    <p className="mt-1 text-sm text-slate-600">
                      Supplier Invoice: {selectedPurchase.supplierInvoice || "Not provided"}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Purchase Details</p>
                    <p className="mt-2 text-sm text-slate-700">Date: {formatDate(selectedPurchase.createdAt)}</p>
                    <p className="mt-1 text-sm text-slate-700">Status: {selectedPurchase.status} · {selectedPurchase.paymentMethod ?? "Payment unspecified"}</p>
                  </div>
                </div>

                <div className="px-6 pb-6">
                  <div className="overflow-hidden rounded-2xl border border-slate-200">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Product</th>
                          <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Batch</th>
                          <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Expiry</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Qty</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Unit Price</th>
                          <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Total</th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100">
                        {selectedPurchase.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-3 text-sm text-slate-800">
                              <p className="font-medium">{item.name}</p>
                              <p className="mt-1 text-xs text-slate-500">{item.barcode}</p>
                            </td>
                            <td className="px-4 py-3 text-sm text-slate-700">{item.batch}</td>
                            <td className="px-4 py-3 text-sm text-slate-700">{item.expiry}</td>
                            <td className="px-4 py-3 text-right text-sm text-slate-700">{item.quantity}</td>
                            <td className="px-4 py-3 text-right text-sm text-slate-700">{formatCurrency(item.purchasePrice)}</td>
                            <td className="px-4 py-3 text-right text-sm font-semibold text-slate-900">{formatCurrency(item.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="border-t border-slate-200 bg-slate-50 px-6 py-5">
                  <div className="ml-auto max-w-sm space-y-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-medium text-slate-800">{formatCurrency(selectedPurchase.subtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-3">
                      <span className="text-slate-600">Total</span>
                      <span className="text-lg font-semibold text-slate-900">{formatCurrency(selectedPurchase.total)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {successNumber && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-7 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50">
              <PackagePlus className="h-7 w-7 text-emerald-600" />
            </div>

            <h2 className="mt-4 text-xl font-semibold text-slate-900">
              Purchase Received
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              The stock has been added to Inventory and is now available to POS.
            </p>

            <div className="mt-5 rounded-xl bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Purchase Number
              </p>

              <p className="mt-1 text-lg font-semibold text-slate-900">
                {successNumber}
              </p>
            </div>

            {pdfStatus}
            <button type="button" disabled={savingPdf} onClick={() => {
              const purchase = purchases.find(item => item.purchaseNumber === successNumber)
              if (purchase) receiptPdf(purchase)
            }} className="mt-2 text-sm font-semibold text-emerald-700 underline">Save another PDF copy</button>
            <button
              type="button"
              onClick={() => {setSuccessNumber(""); setPdfMessage("")}}
              className="mt-6 h-11 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
