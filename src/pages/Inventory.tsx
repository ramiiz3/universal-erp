import { supplierKey } from "../lib/supplierTransfer"
import { resolveBarcode, productCodes } from "../lib/productBarcode"
import { toStockMovementDelta, validateStockWriteOff } from "../lib/stockAdjustment"
import {
  Archive,
  AlertTriangle,
  Barcode,
  Download,
  FileSpreadsheet,
  Minus,
  Maximize2,
  Barcode as BarcodeIcon,
  Package,
  Plus,
  Search,
  ScanLine,
  Trash2,
  Upload,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import * as XLSX from "xlsx"
import {
  useERP,
  type InventoryLot,
  type Product,
} from "../context/ERPContext"
import BarcodePreview from "../components/BarcodePreview"
import { generateCompanyProductBarcode } from "../lib/productBarcode"
import { getERPSettings } from "../lib/erpSettings"
import {
  buildInventoryExportRows,
  detectInventoryHeaderRow,
  detectInventoryColumnMapping,
  INVENTORY_COLUMNS,
  inventoryRowsToCsv,
  previewInventoryImport,
  type InventoryColumnMapping,
  type InventoryImportMode,
  type InventoryImportResult,
} from "../lib/inventoryTransfer"
import {
  expiryWithinWindow,
  formatExpiryDisplay,
  normalizeExpiryValue,
  parseExpiryDate,
} from "../lib/expiry"

function money(value: number) {
  return `AED ${value.toLocaleString("en-AE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function importMoney(value: number | undefined) {
  if (value === undefined) return "—"
  return money(value)
}

function formatDate(value: string) {
  return formatExpiryDisplay(value)
}

function expiringWithin90Days(
  date: string,
) {
  const expiry = parseExpiryDate(date)
  const today = new Date()

  if (!expiry) {
    return false
  }

  const limit = new Date(today)
  limit.setDate(limit.getDate() + 90)

  return expiryWithinWindow(date, today, limit)
}

type ParsedWorkbook = {
  sheetNames: string[]
  sheets: Record<string, unknown[][]>
}

const EMPTY_SHEET_ROWS: unknown[][] = []
const EMPTY_ROW: unknown[] = []

export default function Inventory() {
  const [search, setSearch] = useState("")
  const [productStatusFilter, setProductStatusFilter] = useState<"ACTIVE" | "INACTIVE" | "DISCONTINUED" | "ALL">("ACTIVE")
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([])
  const [showReceive, setShowReceive] =
    useState(false)

  const [selectedLot, setSelectedLot] =
    useState<InventoryLot | null>(null)

  const [scannerValue, setScannerValue] =
    useState("")

  const [scannedProductId, setScannedProductId] =
    useState<string | null>(null)

  const [batch, setBatch] = useState("")
  const [expiry, setExpiry] = useState("")
  const [quantity, setQuantity] = useState("")
  const [purchasePrice, setPurchasePrice] =
    useState("")
  const [newProductName, setNewProductName] =
    useState("")
  const [newCategory, setNewCategory] =
    useState("")
  const [newSKU, setNewSKU] =
    useState("")
  const [sellingPrice, setSellingPrice] =
    useState("")
  const [vatRate, setVatRate] =
    useState("5")
  const [unit, setUnit] =
    useState("Pack")
  const [showImport, setShowImport] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [exportError, setExportError] = useState("")
  const [importWorkbook, setImportWorkbook] = useState<ParsedWorkbook | null>(null)
  const [selectedSheet, setSelectedSheet] = useState("")
  const [headerRowIndex, setHeaderRowIndex] = useState(0)
  const [columnMapping, setColumnMapping] = useState<InventoryColumnMapping>({})
  const [importMode, setImportMode] = useState<InventoryImportMode>("merge")
  const [importFileName, setImportFileName] = useState("")
  const [importError, setImportError] = useState("")
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<InventoryImportResult | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const {
    products,
    suppliers,
    inventoryLots,
    warehouses,
    storageLocations,
    receiveStock,
    addProductAndReceive,
    addProduct,
    updateProduct,
    deleteProducts,
    archiveProducts,
    adjustStock,
    getProductStock,
    importInventory,
  } = useERP()

  const defaultWarehouseId = () =>
    warehouses.find((item) => item.active && item.type === "MAIN")?.id ??
    warehouses.find((item) => item.active)?.id ??
    ""

  const [receiveWarehouseId, setReceiveWarehouseId] =
    useState(defaultWarehouseId)
  const [receiveLocationId, setReceiveLocationId] = useState("")
  const [adjustWarehouseId, setAdjustWarehouseId] =
    useState(defaultWarehouseId)
  const [adjustLocationId, setAdjustLocationId] = useState("")

  const [productForm, setProductForm] = useState({
    name: "",
    category: "",
    sku: "",
    barcode: "",
    companyName: "",
    genericName: "",
    mrp: "",
    purchasePrice: "",
    sellingPrice: "",
    minimumStock: "0",
    vatRate: "5",
    unit: "Pack",
    openingQuantity: "0",
    openingBatch: "",
    openingExpiry: "",
    openingPurchasePrice: "",
  })

  const productMap = useMemo(
    () =>
      new Map(
        products.map((product) => [
          product.id,
          product,
        ]),
      ),
    [products],
  )

  // previously we filtered lots for the lot-centric view; Inventory is now product-centric

    const filteredProducts = useMemo(() => {
      const q = search.trim().toLowerCase()

      return products.filter((product) => {
        const status = product.status || "ACTIVE"
        const matchesStatus = productStatusFilter === "ALL" || status === productStatusFilter
        if (!matchesStatus) return false
        if (!q) return true

        const matchesProduct =
          product.name.toLowerCase().includes(q) ||
          product.sku.toLowerCase().includes(q) ||
          productCodes(product).some(code => code.includes(q)) ||
          product.category.toLowerCase().includes(q)

        const matchesLot = inventoryLots.some((lot) =>
          lot.productId === product.id &&
          [
            lot.batch,
            lot.purchaseDate,
            lot.grnNumber,
            lot.supplierName,
            lot.expiry,
            String(lot.mrp ?? ""),
          ].some((value) => String(value ?? "").toLowerCase().includes(q)),
        )

        return matchesProduct || matchesLot
      })
    }, [products, inventoryLots, search, productStatusFilter])

    const [showAdd, setShowAdd] = useState(false)
    const [showEdit, setShowEdit] = useState(false)
    const [editingProduct, setEditingProduct] = useState<Product | null>(null)
    const [minimizedProductForm, setMinimizedProductForm] = useState<"add" | "edit" | null>(null)
    const [productBarcodeError, setProductBarcodeError] = useState("")
    const [showAdjust, setShowAdjust] = useState(false)
    const [adjustProductId, setAdjustProductId] = useState<string | null>(null)
    const [adjustLotId, setAdjustLotId] = useState<string | null>(null)
    const [adjustQty, setAdjustQty] = useState("")
    const [adjustReason, setAdjustReason] = useState("Stock Count")
    const [adjustType, setAdjustType] = useState<"ADJUSTMENT" | "DAMAGE" | "LOSS">("ADJUSTMENT")

    const [showProductLots, setShowProductLots] = useState<string | null>(null)

  const activeWarehouses = warehouses.filter((item) => item.active)

  const receiveLocations = storageLocations.filter(
    (item) => item.active && item.warehouseId === receiveWarehouseId,
  )

  const adjustLocations = storageLocations.filter(
    (item) => item.active && item.warehouseId === adjustWarehouseId,
  )

  const adjustmentLots = inventoryLots.filter(
    (lot) =>
      lot.productId === adjustProductId &&
      lot.warehouseId === adjustWarehouseId &&
      lot.quantity > 0,
  )

  const totalUnits = inventoryLots.reduce(
    (sum, lot) =>
      sum + lot.quantity,
    0,
  )

  const inventoryValue = inventoryLots.reduce(
    (sum, lot) =>
      sum +
      lot.quantity *
        lot.purchasePrice,
    0,
  )

  const lowStockProducts = products.filter(
    (product) => {
      const stock =
        getProductStock(product.id)

      return (
        stock > 0 &&
        stock <= product.minimumStock
      )
    },
  )

  const outOfStockProducts =
    products.filter(
      (product) =>
        getProductStock(product.id) === 0,
    )


  const expiringSoon = inventoryLots.filter(
    (lot) =>
      lot.quantity > 0 &&
      expiringWithin90Days(lot.expiry),
  ).length

  const activeSheetRows = importWorkbook?.sheets[selectedSheet] ?? EMPTY_SHEET_ROWS
  const importHeaders = activeSheetRows[headerRowIndex] ?? EMPTY_ROW
  const selectedHeaderDetection = useMemo(
    () => detectInventoryHeaderRow([importHeaders]),
    [importHeaders],
  )
  const importPreview = useMemo(
    () =>
      importWorkbook
        ? previewInventoryImport(
            activeSheetRows.slice(headerRowIndex + 1),
            columnMapping,
            headerRowIndex + 2,
            selectedHeaderDetection?.isZakiStockSummary ?? false,
          )
        : { records: [], invalidRows: [], duplicateRows: [] },
    [activeSheetRows, columnMapping, headerRowIndex, importWorkbook, selectedHeaderDetection],
  )
  const importProductCount = new Set(
    importPreview.records.map((record) => record.productKey),
  ).size
  const supplierNames = new Set(importPreview.records.map(r=>supplierKey(r.supplierName)).filter(Boolean))
  const knownNames = new Set(suppliers.map(s=>supplierKey(s.name)))
  const newNames = [...supplierNames].filter(name=>!knownNames.has(name))
  const importBatchCount = importPreview.records.filter(
    (record) => record.forceNewLot || record.quantity > 0 || record.batch || record.expiry,
  ).length
  const importDataRowCount =
    importPreview.records.length +
    importPreview.invalidRows.length +
    importPreview.duplicateRows.length

  const scannedProduct =
    scannedProductId
      ? products.find(
          (product) =>
            product.id ===
            scannedProductId,
        ) ?? null
      : null

  function resetReceiveForm() {
    setScannerValue("")
    setScannedProductId(null)
    setBatch("")
    setExpiry("")
    setQuantity("")
    setPurchasePrice("")
  }

  function openReceiveStock() {
    resetReceiveForm()
    setReceiveWarehouseId(defaultWarehouseId())
    setReceiveLocationId("")
    setShowReceive(true)
  }

  function openImport() {
    setShowImport(true)
    setImportWorkbook(null)
    setSelectedSheet("")
    setHeaderRowIndex(0)
    setColumnMapping({})
    setImportError("")
    setImportResult(null)
    setImportMode("merge")
  }

  async function handleImportFile(file?: File) {
    if (!file) return

    setImportError("")
    setImportResult(null)
    setImportFileName(file.name)
    try {
      const isCsv = file.name.toLowerCase().endsWith(".csv")
      if (!isCsv && !/\.(xls|xlsx)$/i.test(file.name)) {
        throw new Error("Choose an .xls, .xlsx or .csv file.")
      }
      const input = isCsv ? await file.text() : await file.arrayBuffer()
      const workbook = XLSX.read(input, {
        type: isCsv ? "string" : "array",
        raw: isCsv,
      })
      if (workbook.SheetNames.length === 0) {
        throw new Error("The selected file does not contain any worksheets.")
      }

      const sheets: Record<string, unknown[][]> = {}
      for (const sheetName of workbook.SheetNames) {
        sheets[sheetName] = XLSX.utils.sheet_to_json<unknown[]>(
          workbook.Sheets[sheetName],
          { header: 1, raw: true, defval: "", blankrows: true },
        )
      }
      const firstSheet = workbook.SheetNames[0]
      const firstRows = sheets[firstSheet] ?? []
      const detectedHeader = detectInventoryHeaderRow(firstRows)
      const headerRowIndex = detectedHeader?.rowIndex ?? 0
      const headers = firstRows[headerRowIndex] ?? []
      setImportWorkbook({ sheetNames: workbook.SheetNames, sheets })
      setSelectedSheet(firstSheet)
      setHeaderRowIndex(headerRowIndex)
      setColumnMapping(detectedHeader?.mapping ?? detectInventoryColumnMapping(headers))
    } catch (error) {
      setImportWorkbook(null)
      setImportError(
        `Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  function selectImportSheet(sheetName: string) {
    const sheetRows = importWorkbook?.sheets[sheetName] ?? []
    const detectedHeader = detectInventoryHeaderRow(sheetRows)
    setSelectedSheet(sheetName)
    setHeaderRowIndex(detectedHeader?.rowIndex ?? 0)
    setColumnMapping(
      detectedHeader?.mapping ?? detectInventoryColumnMapping(sheetRows[0] ?? []),
    )
  }

  function selectHeaderRow(index: number) {
    setHeaderRowIndex(index)
    const detectedHeader = detectInventoryHeaderRow([activeSheetRows[index] ?? []])
    setColumnMapping(detectedHeader?.mapping ?? detectInventoryColumnMapping(activeSheetRows[index] ?? []))
  }

  function downloadInventory(format: "csv" | "xlsx") {
    setExportError("")
    try {
      const rows = buildInventoryExportRows(products, inventoryLots)
      const filename = `inventory-${new Date().toISOString().slice(0, 10)}`
      if (format === "csv") {
        const blob = new Blob([`\uFEFF${inventoryRowsToCsv(rows)}`], {
          type: "text/csv;charset=utf-8",
        })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement("a")
        anchor.href = url
        anchor.download = `${filename}.csv`
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 0)
      } else {
        const worksheet = XLSX.utils.aoa_to_sheet(rows)
        const workbook = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(workbook, worksheet, "Inventory")
        XLSX.writeFile(workbook, `${filename}.xlsx`)
      }
    } catch (error) {
      setExportError(
        `Could not export inventory: ${error instanceof Error ? error.message : String(error)}`,
      )
      return
    }
    setShowExport(false)
  }

  async function confirmImport() {
    if (importPreview.invalidRows.length > 0) {
      setImportError("Fix or remove every invalid row before importing.")
      return
    }
    if (importPreview.records.length === 0) {
      setImportError("There are no valid inventory rows to import.")
      return
    }
    const duplicateNotice = importPreview.duplicateRows.length
      ? ` ${importPreview.duplicateRows.length} duplicate row(s) will be skipped.`
      : ""
    const modeLabel = importMode === "merge" ? "Merge" : "Replace Existing Stock"
    if (!window.confirm(
      `${modeLabel} ${importPreview.records.length} inventory row(s) for ${importProductCount} product(s)?${duplicateNotice} A recoverable backup will be created before saving.`,
    )) {
      return
    }

    setImporting(true)
    setImportError("")
    try {
      const result = await importInventory(importPreview.records, importMode)
      setImportResult(result)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error))
    } finally {
      setImporting(false)
    }
  }

    function closeProductForm() {
      setShowAdd(false)
      setShowEdit(false)
      setMinimizedProductForm(null)
    }

    function minimizeProductForm(mode: "add" | "edit") {
      setShowAdd(false)
      setShowEdit(false)
      setMinimizedProductForm(mode)
    }

    function restoreProductForm() {
      if (minimizedProductForm === "add") setShowAdd(true)
      if (minimizedProductForm === "edit") setShowEdit(true)
      setMinimizedProductForm(null)
    }

    function generateInventoryProductBarcode() {
      setProductBarcodeError("")
      try {
        const settings = getERPSettings()
        const barcode = generateCompanyProductBarcode({
          companyName: settings.businessName.trim() || "Zaki Pharmacy LLC",
          mobileNumber: settings.phone,
        })
        setProductForm((current) => ({ ...current, barcode }))
      } catch (error) {
        setProductBarcodeError(error instanceof Error ? error.message : String(error))
      }
    }

    useEffect(() => {
      if (!showAdd && !showEdit) return
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setShowAdd(false)
          setShowEdit(false)
          setMinimizedProductForm(null)
        }
      }
      window.addEventListener("keydown", handleKeyDown)
      return () => window.removeEventListener("keydown", handleKeyDown)
    }, [showAdd, showEdit])

    function openAddProduct() {
        setMinimizedProductForm(null)
        setShowEdit(false)
        setProductBarcodeError("")
        setEditingProduct(null)
        setProductForm({
          name: "",
          category: "",
          sku: "",
          barcode: "",
          companyName: "",
          genericName: "",
          mrp: "",
          purchasePrice: "",
          sellingPrice: "",
          minimumStock: "0",
          vatRate: "5",
          unit: "Pack",
          openingQuantity: "0",
          openingBatch: "",
          openingExpiry: "",
          openingPurchasePrice: "",
        })
        setShowAdd(true)
    }

    function openEditProduct(product: Product) {
        setMinimizedProductForm(null)
        setShowAdd(false)
        setProductBarcodeError("")
        setEditingProduct(product)
        setProductForm({
          name: product.name,
          category: product.category,
          sku: product.sku,
          barcode: product.barcode,
          companyName: product.companyName ?? "",
          genericName: product.genericName ?? "",
          mrp: String(product.mrp ?? product.sellingPrice),
          purchasePrice: String(product.purchasePrice),
          sellingPrice: String(product.sellingPrice),
          minimumStock: String(product.minimumStock),
          vatRate: String(product.vatRate),
          unit: product.unit,
          openingQuantity: "0",
          openingBatch: "",
          openingExpiry: "",
          openingPurchasePrice: "",
        })
        setShowEdit(true)
    }

    function saveProduct(form: Omit<Product, "id">, opening?: { quantity: number; batch: string; expiry: string; purchasePrice: number } | null) {
      try {
        if (editingProduct) {
          updateProduct(editingProduct.id, form)
          setShowEdit(false)
          setMinimizedProductForm(null)
          window.alert("Product changes saved successfully.")
          return
        }
        if (opening && opening.quantity > 0) {
          addProductAndReceive(form, opening.batch, opening.expiry, opening.quantity, opening.purchasePrice)
        } else {
          addProduct(form)
        }
        setShowAdd(false)
        setMinimizedProductForm(null)
        window.alert("Product saved successfully.")
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "The product could not be saved.")
      }
    }

    function handleDeleteInventoryProduct(product: Product) {
      const stock = getProductStock(product.id)
      if (!window.confirm(`Permanently delete ${product.name} and its ${stock} on-hand units, batches and stock movement history? A backup is saved first. Products referenced by sales or purchasing records cannot be erased.`)) return
      try {
        const result = deleteProducts([product.id], { removeInventory: true })
        if (result.blocked.length) {
          const blocked = result.blocked[0]
          if (window.confirm(`${blocked.name} is linked to transaction history and cannot be permanently erased. Archive it instead? Existing invoices and purchases will remain intact.`)) {
            archiveProducts([product.id])
          }
        }
        setSelectedProductIds((current) => current.filter((id) => id !== product.id))
        if (editingProduct?.id === product.id) {
          setShowEdit(false)
          setEditingProduct(null)
        }
        if (showProductLots === product.id) setShowProductLots(null)
      } catch (error) {
        window.alert(error instanceof Error ? error.message : String(error))
      }
    }

    function handleBulkDeleteInventoryProducts(ids: string[], removeInventory = false) {
      const uniqueIds = [...new Set(ids)].filter((id) => products.some((product) => product.id === id))
      if (!uniqueIds.length) return
      const confirmation = removeInventory
        ? `PERMANENTLY delete ${uniqueIds.length} selected product(s) and their stock lots and movement history? The ERP will first save a recovery backup. Sales, purchases, returns, orders and transfers will never be deleted; products linked to them will be retained.`
        : `Delete ${uniqueIds.length} selected product(s) only where no stock or stock movement remains?`
      if (!window.confirm(confirmation)) return
      try {
        const result = deleteProducts(uniqueIds, { removeInventory, archiveBlocked: true })
        const archived = result.blocked.length
        setSelectedProductIds([])
        const blocked = result.blocked.length
          ? "\n\nProducts with transaction history were archived (not erased):\n" + result.blocked.map((item) => `• ${item.name}: ${item.reason}`).join("\n")
          : ""
        const inventorySummary = removeInventory
          ? `\nInventory lots removed: ${result.removedLots}. Stock movements removed: ${result.removedMovements}.`
          : ""
        window.alert(`${result.deletedIds.length} product(s) permanently deleted. ${archived} product(s) archived to preserve transaction history.${inventorySummary}${blocked}`)
      } catch (error) {
        window.alert(error instanceof Error ? error.message : String(error))
      }
    }

    function handleArchiveInventoryProducts(ids: string[]) {
    const uniqueIds = [...new Set(ids)].filter((id) => products.some((product) => product.id === id))
    if (!uniqueIds.length) return
    if (!window.confirm(`Archive ${uniqueIds.length} selected product(s)? They will be hidden from active product selection, while old invoices, purchases and stock records remain intact.`)) return
    try {
      const archived = archiveProducts(uniqueIds)
      setSelectedProductIds([])
      window.alert(`${archived} product(s) archived. Historical transactions and stock records were preserved.`)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error))
    }
  }

  function openAdjust(productId: string) {
      setAdjustProductId(productId)
      setAdjustLotId(null)
      setAdjustWarehouseId(defaultWarehouseId())
      setAdjustLocationId("")
      setAdjustQty("")
      setAdjustReason("Stock Count")
      setAdjustType("ADJUSTMENT")
      setShowAdjust(true)
    }

    function doAdjust() {
      if (!adjustProductId) return

      let delta: number
      try {
        delta = toStockMovementDelta(Number(adjustQty), adjustType)
        validateStockWriteOff(adjustType, delta, adjustLotId, adjustReason)
      } catch (err: any) {
        window.alert(err?.message ?? String(err))
        return
      }

      const selectedAdjustmentLot = adjustLotId
        ? inventoryLots.find((lot) => lot.id === adjustLotId)
        : undefined

      if (delta < 0 && !selectedAdjustmentLot) {
        window.alert("Select a batch/lot before reducing stock.")
        return
      }

      if (
        selectedAdjustmentLot &&
        selectedAdjustmentLot.warehouseId !== adjustWarehouseId
      ) {
        window.alert("The selected lot belongs to another warehouse.")
        return
      }

      if (!adjustWarehouseId) {
        window.alert("Select an active warehouse.")
        return
      }

      try {
        adjustStock(
          adjustProductId,
          adjustLotId,
          delta,
          adjustReason,
          adjustWarehouseId,
          selectedAdjustmentLot ? undefined : adjustLocationId || null,
          adjustType,
        )

        window.alert("Stock adjusted.")
        setShowAdjust(false)
      } catch (err: any) {
        window.alert(err?.message ?? String(err))
      }
    }

  function closeReceiveStock() {
    setShowReceive(false)
    resetReceiveForm()
  }

  function handleBarcodeScan(
    value: string,
  ) {
    const barcode = value.trim()

    if (!barcode) {
      return
    }

    let match
    try {
      match = resolveBarcode(products, barcode)
    } catch (error) {
      setScannedProductId(null)
      setScannerValue("")
      window.alert(error instanceof Error ? error.message : String(error))
      return
    }
    const product = match?.product
    if (!product) {
      // New product flow: keep barcode and prepare new product form
      setScannerValue(barcode)
      setScannedProductId(null)

      setNewProductName("")
      setNewCategory("")
      setNewSKU("")
      setSellingPrice("")
      setVatRate("5")
      setUnit("Pack")
      setPurchasePrice("")

      setBatch("")
      setExpiry("")
      setQuantity("")

      return
    }

    if (match?.pack) {
      setScannedProductId(null)
      setScannerValue("")
      window.alert("This is a pack barcode. Use Purchasing to receive packs with their conversion, or scan the base stock unit here.")
      return
    }
    setScannerValue(barcode)
    setScannedProductId(product.id)

    setPurchasePrice(String(product.purchasePrice))

    setBatch("")
    setExpiry("")
    setQuantity("")
  }

  function receive() {
    // If existing product flow
    if (scannedProduct) {
      if (!batch.trim()) {
        window.alert(
          "Batch number is required.",
        )
        return
      }

      if (!expiry) {
        window.alert(
          "Expiry date is required.",
        )
        return
      }

      const qty = Number(quantity)

      if (!qty || qty <= 0) {
        window.alert(
          "Enter a valid quantity greater than zero.",
        )
        return
      }

      const cost =
        Number(purchasePrice) ||
        scannedProduct.purchasePrice

      receiveStock(
        scannedProduct.id,
        batch,
        expiry,
        qty,
        cost,
        receiveWarehouseId,
        receiveLocationId || null,
      )

      window.alert(
        `${qty} units received for ${scannedProduct.name}.`,
      )

      closeReceiveStock()

      return
    }

    // New product flow
    const barcode = scannerValue.trim()

    if (!barcode) {
      window.alert("Scan a product first.")
      return
    }

    if (!newProductName.trim()) {
      window.alert("Product name is required.")
      return
    }

    if (!batch.trim()) {
      window.alert("Batch number is required.")
      return
    }

    if (!expiry) {
      window.alert("Expiry date is required.")
      return
    }

    const qty = Number(quantity)

    if (!qty || qty <= 0) {
      window.alert(
        "Enter a valid quantity greater than zero.",
      )
      return
    }

    const pPrice = Number(purchasePrice)
    const sPrice = Number(sellingPrice)

    if (!Number.isFinite(pPrice)) {
      window.alert("Purchase price is required.")
      return
    }

    if (!Number.isFinite(sPrice)) {
      window.alert("Selling price is required.")
      return
    }

    try {
      const result = addProductAndReceive(
        {
          name: newProductName.trim(),
          category: newCategory.trim(),
          sku: newSKU.trim(),
          barcode,
          purchasePrice: pPrice,
          sellingPrice: sPrice,
          minimumStock: 0,
          vatRate: vatRate.trim() === "" ? 5 : Number(vatRate),
          unit: unit || "Pack",
        },
        batch,
        expiry,
        qty,
        pPrice,
        receiveWarehouseId,
        receiveLocationId || null,
      )

      window.alert(
        `${qty} units created and received for ${result.product.name}.`,
      )

      closeReceiveStock()
    } catch (err: any) {
      window.alert(err?.message ?? String(err))
    }
    // done
  }

  return (
    <section className="space-y-6 p-5 md:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-2xl font-semibold">
            Inventory
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Track stock, batches, expiry dates and stock levels.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openImport}
            className="flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Upload size={17} />
            Import Inventory
          </button>
          <button
            type="button"
            onClick={() => {
              setExportError("")
              setShowExport(true)
            }}
            className="flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Download size={17} />
            Export Inventory
          </button>
          <button
            type="button"
            onClick={openReceiveStock}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <ScanLine size={17} />
            Receive Stock
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard
          title="Products"
          value={String(
            products.length,
          )}
        />

        <SummaryCard
          title="Total Units"
          value={String(totalUnits)}
        />

        <SummaryCard
          title="Stock Value"
          value={money(inventoryValue)}
        />

        <SummaryCard
          title="Low Stock"
          value={String(
            lowStockProducts.length,
          )}
        />

        <SummaryCard
          title="Expiring Soon"
          value={String(
            expiringSoon,
          )}
        />
      </div>

      {(lowStockProducts.length > 0 ||
        outOfStockProducts.length > 0) && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/20 md:flex-row md:items-center">
          <AlertTriangle
            size={20}
            className="text-amber-600"
          />

          <div>
            <div className="font-semibold">
              Inventory attention required
            </div>

            <div className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {
                lowStockProducts.length
              }{" "}
              low-stock product
              {lowStockProducts.length ===
              1
                ? ""
                : "s"} and{" "}
              {
                outOfStockProducts.length
              }{" "}
              out-of-stock product
              {outOfStockProducts.length ===
              1
                ? ""
                : "s"}.
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl border bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="relative">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />

          <input
            value={search}
            onChange={(event) =>
              setSearch(
                event.target.value,
              )
            }
            placeholder="Search by product, code, barcode, batch, GRN, supplier or purchase date..."
            className="h-11 w-full rounded-xl border bg-white pl-10 pr-4 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="inventory-product-status" className="text-xs font-semibold text-slate-500">Product status</label>
          <select
            id="inventory-product-status"
            value={productStatusFilter}
            onChange={(event) => {
              setProductStatusFilter(event.target.value as typeof productStatusFilter)
              setSelectedProductIds([])
            }}
            className="h-10 rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ACTIVE">Active products</option>
            <option value="INACTIVE">Archived products</option>
            <option value="DISCONTINUED">Discontinued products</option>
            <option value="ALL">All statuses</option>
          </select>
          <span className="text-xs text-slate-500">Archived products remain available here for review and restoration.</span>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between p-4">
          <div className="flex flex-wrap gap-2">
            <button onClick={openReceiveStock} className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"><ScanLine size={16}/> Receive Stock</button>
            <button onClick={openAddProduct} className="flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold"><Plus size={14}/> Add Product</button>
            <button onClick={() => handleBulkDeleteInventoryProducts(products.map((product) => product.id), true)} disabled={products.length === 0} className="flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/30"><Trash2 size={15}/> Delete All + Stock</button>
          </div>

          <div className="text-sm text-slate-500">Showing {filteredProducts.length} products</div>
        </div>

        {selectedProductIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-red-100 bg-red-50/70 px-4 py-3 dark:border-red-950 dark:bg-red-950/20">
            <span className="text-sm font-medium">{selectedProductIds.length} product(s) selected</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSelectedProductIds([])} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900">Cancel selection</button>
              <button type="button" onClick={() => handleArchiveInventoryProducts(selectedProductIds)} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800"><Archive size={13}/> Archive Selected</button>
              <button type="button" onClick={() => handleBulkDeleteInventoryProducts(selectedProductIds)} className="rounded-lg border border-red-300 px-3 py-2 text-xs font-semibold text-red-700">Delete Selected</button>
              <button type="button" onClick={() => handleBulkDeleteInventoryProducts(selectedProductIds, true)} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white">Delete Selected + Stock</button>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] text-sm">
            <thead className="border-b bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
              <tr className="text-left">
                <th className="w-12 px-4 py-4">
                  <input
                    type="checkbox"
                    aria-label="Select all visible inventory products"
                    checked={filteredProducts.length > 0 && filteredProducts.every((product) => selectedProductIds.includes(product.id))}
                    onChange={() => {
                      const visibleIds = filteredProducts.map((product) => product.id)
                      const allSelected = visibleIds.every((id) => selectedProductIds.includes(id))
                      setSelectedProductIds((current) => allSelected ? current.filter((id) => !visibleIds.includes(id)) : [...new Set([...current, ...visibleIds])])
                    }}
                    className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                  />
                </th>
                <th className="px-5 py-4 font-medium text-slate-500">Product</th>
                <th className="px-5 py-4 font-medium text-slate-500">SKU</th>
                <th className="px-5 py-4 font-medium text-slate-500">Barcode</th>
                <th className="px-5 py-4 font-medium text-slate-500">Category</th>
                <th className="px-5 py-4 font-medium text-slate-500">Actual Cost</th>
                <th className="px-5 py-4 font-medium text-slate-500">MRP</th>
                <th className="px-5 py-4 font-medium text-slate-500">Selling Price</th>
                <th className="px-5 py-4 font-medium text-slate-500">On Hand</th>
                <th className="px-5 py-4 font-medium text-slate-500">Min Stock / Reorder At</th>
                <th className="px-5 py-4 font-medium text-slate-500">Status</th>
                <th className="px-5 py-4 text-right font-medium text-slate-500">Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredProducts.map((product) => {
                const stock = getProductStock(product.id)
                const status = product.status === "INACTIVE"
                  ? "Archived"
                  : product.status === "DISCONTINUED"
                    ? "Discontinued"
                    : stock === 0
                      ? "Out of Stock"
                      : stock <= product.minimumStock
                        ? "Low Stock"
                        : "In Stock"

                return (
                  <tr key={product.id} className="border-b last:border-b-0 dark:border-slate-800">
                    <td className="px-4 py-4">
                      <input
                        type="checkbox"
                        checked={selectedProductIds.includes(product.id)}
                        onChange={() => setSelectedProductIds((current) => current.includes(product.id) ? current.filter((id) => id !== product.id) : [...current, product.id])}
                        aria-label={`Select ${product.name}`}
                        className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                      />
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"><Package size={18}/></div>
                        <div>
                          <div className="font-semibold">{product.name}</div>
                          <div className="text-xs text-slate-500">{product.unit}</div>
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-4">{product.sku || product.id}</td>
                    <td className="px-5 py-4 font-mono text-xs">{product.barcode}</td>
                    <td className="px-5 py-4">{product.category}</td>
                    <td className="px-5 py-4">{money(product.purchasePrice)}</td>
                    <td className="px-5 py-4">{money(product.mrp ?? product.sellingPrice)}</td>
                    <td className="px-5 py-4">{money(product.sellingPrice)}</td>
                    <td className="px-5 py-4">
                      <div className="font-semibold">On hand: {stock}</div>
                      <div className="text-xs text-slate-500">{product.unit}</div>
                    </td>
                    <td className="px-5 py-4">{product.minimumStock}</td>
                    <td className="px-5 py-4">{status}</td>

                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => { setScannedProductId(product.id); openReceiveStock() }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Receive Stock">Receive</button>
                        <button onClick={() => openAdjust(product.id)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Manage Stock">Manage Stock</button>
                        <button onClick={() => openEditProduct(product)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Edit Product">Edit</button>
                        <button onClick={() => setShowProductLots(product.id)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="View Lots">Lots</button>
                        <button onClick={() => handleDeleteInventoryProduct(product)} className="rounded-lg p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30" title="Delete Product" aria-label={`Delete ${product.name}`}><Trash2 size={16}/></button>
                      </div>
                    </td>
                  </tr>
                )
              })}

              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-5 py-12 text-center text-slate-500">No products found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showImport && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3 className="text-lg font-semibold">Import Inventory</h3>
                <p className="mt-1 text-sm text-slate-500">Review and validate the spreadsheet before saving.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close import dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 p-5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xls,.xlsx,.csv"
                className="hidden"
                onChange={(event) => {
                  void handleImportFile(event.target.files?.[0])
                  event.target.value = ""
                }}
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <FileSpreadsheet size={17} />
                  Choose Excel or CSV file
                </button>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  {importFileName || "No file selected"}
                </span>
                <span className="text-xs text-slate-500">Supports .xls, .xlsx and .csv</span>
              </div>

              {importWorkbook && (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    {importWorkbook.sheetNames.length > 1 && (
                      <label className="space-y-2">
                        <span className="text-sm font-medium">Worksheet</span>
                        <select
                          value={selectedSheet}
                          onChange={(event) => selectImportSheet(event.target.value)}
                          className="h-10 w-full rounded-lg border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                        >
                          {importWorkbook.sheetNames.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="space-y-2">
                      <span className="text-sm font-medium">Column headings are on row</span>
                      <select
                        value={headerRowIndex}
                        onChange={(event) => selectHeaderRow(Number(event.target.value))}
                        className="h-10 w-full rounded-lg border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                      >
                        {activeSheetRows.slice(0, 20).map((row, index) => (
                          <option key={index} value={index}>
                            {index + 1}: {row.map((cell) => String(cell ?? "").trim()).filter(Boolean).slice(0, 4).join(" · ") || "(blank row)"}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {selectedHeaderDetection && (
                    <p className="text-sm text-emerald-700 dark:text-emerald-400">
                      Headings detected on row {headerRowIndex + 1}
                      {selectedHeaderDetection.isZakiStockSummary
                        ? " · ZAKI PHARMACY STOCK SUMMARY layout · each source row imports as a separate lot"
                        : " · column positions, including blank spacer columns, are retained"}
                    </p>
                  )}

                  <section className="rounded-xl border p-4 dark:border-slate-700">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="font-semibold">Map spreadsheet columns</h4>
                      <p className="text-xs text-slate-500">Product name and stock quantity are required. Unmapped or blank optional fields are left unchanged on existing products.</p>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {INVENTORY_COLUMNS.map(({ key, label }) => (
                        <label key={key} className="space-y-1.5">
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span>
                          <select
                            value={columnMapping[key] == null ? "" : String(columnMapping[key])}
                            onChange={(event) => setColumnMapping((current) => ({
                              ...current,
                              [key]: event.target.value === "" ? null : Number(event.target.value),
                            }))}
                            className="h-9 w-full rounded-lg border bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="">Not mapped</option>
                            {importHeaders.map((header, index) => (
                              <option key={index} value={index}>
                                {String.fromCharCode(65 + index)} · {String(header ?? "").trim() || `Column ${index + 1}`}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  </section>

                  <fieldset className="grid gap-3 md:grid-cols-2">
                    <legend className="mb-2 text-sm font-semibold">Import mode</legend>
                    <label className="flex cursor-pointer gap-3 rounded-xl border p-4 dark:border-slate-700">
                      <input type="radio" name="inventory-import-mode" value="merge" checked={importMode === "merge"} onChange={() => setImportMode("merge")} />
                      <span>
                        <span className="block text-sm font-semibold">Merge</span>
                        <span className="text-xs text-slate-500">Update matching products and add imported quantities to matching lots, except exported lot IDs which update as a snapshot.</span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer gap-3 rounded-xl border p-4 dark:border-slate-700">
                      <input type="radio" name="inventory-import-mode" value="replace" checked={importMode === "replace"} onChange={() => setImportMode("replace")} />
                      <span>
                        <span className="block text-sm font-semibold">Replace Existing Stock</span>
                        <span className="text-xs text-slate-500">Set existing lot quantities to zero, then apply the imported stock. Products, lots, sales and purchase history are retained.</span>
                      </span>
                    </label>
                  </fieldset>

                  <section className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950">
                    <h4 className="font-semibold">Import preview</h4>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                      <div><span className="text-slate-500">Products</span><div className="font-semibold">{importProductCount}</div></div>
                      <div><span className="text-slate-500">Data rows / separate lots</span><div className="font-semibold">{importDataRowCount} / {importBatchCount}</div></div>
                      <div><span className="text-slate-500">Stock quantity</span><div className="font-semibold">{importPreview.records.reduce((sum, record) => sum + record.quantity, 0)}</div></div>
                      <div><span className="text-slate-500">Invalid / duplicate rows</span><div className="font-semibold">{importPreview.invalidRows.length} / {importPreview.duplicateRows.length}</div></div>
                    </div>
                    <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
                      {supplierNames.size ? `${supplierNames.size} suppliers · ${newNames.length} new. Existing suppliers are matched by name.` : "Map a Supplier column to create suppliers and link stock during this import."}
                    </p>
                    {importPreview.records.length > 0 && (
                      <div className="mt-4 max-h-56 overflow-auto rounded-lg border dark:border-slate-700">
                        <table className="w-full min-w-[980px] text-left text-xs">
                          <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                            <tr>{["Row", "Product", "Barcode / SKU", "Batch", "Expiry", "Quantity", "COST (Purchase / Unit)", "TOTAL (Purchase Value)", "S PRICE (Selling / Unit)", "TOTAL (Selling Value)"].map((heading) => <th key={heading} className="px-3 py-2 font-semibold">{heading}</th>)}</tr>
                          </thead>
                          <tbody>
                            {importPreview.records.slice(0, 30).map((record) => (
                              <tr key={record.rowNumber} className="border-t dark:border-slate-800">
                                <td className="px-3 py-2">{record.rowNumber}</td>
                                <td className="px-3 py-2">{record.product.name}</td>
                                <td className="px-3 py-2">{record.product.barcode || record.product.sku || "—"}</td>
                                <td className="px-3 py-2">{record.batch || "Not provided"}</td>
                                <td className="px-3 py-2">{record.expiry || "—"}</td>
                                <td className="px-3 py-2">{record.quantity}</td>
                                <td className="px-3 py-2">{importMoney(record.lotPurchasePrice ?? record.product.purchasePrice)}</td>
                                <td className="px-3 py-2">{importMoney(record.lotTotalPurchaseValue)}</td>
                                <td className="px-3 py-2">{importMoney(record.lotSellingPrice ?? record.product.sellingPrice)}</td>
                                <td className="px-3 py-2">{importMoney(record.lotTotalSellingValue)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {importPreview.records.length > 30 && <p className="p-2 text-center text-xs text-slate-500">Showing first 30 valid rows.</p>}
                      </div>
                    )}
                    {(importPreview.invalidRows.length > 0 || importPreview.duplicateRows.length > 0) && (
                      <div className="mt-3 max-h-36 space-y-1 overflow-auto text-xs">
                        {importPreview.invalidRows.map((issue) => <p key={`invalid-${issue.rowNumber}`} className="text-red-700 dark:text-red-400">Row {issue.rowNumber}: {issue.message}</p>)}
                        {importPreview.duplicateRows.map((issue) => <p key={`duplicate-${issue.rowNumber}`} className="text-amber-700 dark:text-amber-400">Row {issue.rowNumber}: {issue.message}</p>)}
                      </div>
                    )}
                  </section>
                </>
              )}

              {importError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{importError}</p>}
              {importResult && (
                <div role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <p className="font-semibold">Inventory import completed. A recoverable backup was saved before the update.</p>
                  <p className="mt-1">Products: {importResult.createdProducts} created, {importResult.updatedProducts} updated. Lots: {importResult.createdLots} created, {importResult.updatedLots} updated. Imported stock quantity: {importResult.totalImportedQuantity}. Suppliers: {importResult.createdSuppliers} created, {importResult.matchedSuppliers} matched.</p>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 border-t pt-4 dark:border-slate-800">
                <button type="button" onClick={() => setShowImport(false)} className="rounded-xl border px-4 py-2.5 text-sm dark:border-slate-700">
                  {importResult ? "Done" : "Cancel"}
                </button>
                {importWorkbook && !importResult && (
                  <button
                    type="button"
                    disabled={importing || importPreview.records.length === 0 || importPreview.invalidRows.length > 0}
                    onClick={() => void confirmImport()}
                    className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {importing ? "Importing…" : `Import ${importPreview.records.length} rows`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showExport && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b p-5 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-semibold">Export Inventory</h3>
                <p className="mt-1 text-sm text-slate-500">{products.length} products, including zero-stock products and individual lots.</p>
              </div>
              <button type="button" onClick={() => setShowExport(false)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close export dialog"><X size={18} /></button>
            </div>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <button type="button" onClick={() => downloadInventory("xlsx")} className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"><FileSpreadsheet size={17} />Download Excel</button>
              <button type="button" onClick={() => downloadInventory("csv")} className="flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"><Download size={17} />Download CSV</button>
            </div>
            {exportError && <p role="alert" className="mx-5 mb-5 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{exportError}</p>}
          </div>
        </div>
      )}

      {showReceive && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b p-5 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-semibold">
                  Receive Stock
                </h3>

                <p className="mt-1 text-sm text-slate-500">
                  Scan a product barcode to begin receiving stock.
                </p>
              </div>

              <button
                type="button"
                onClick={
                  closeReceiveStock
                }
                className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-2">
                  <span className="text-sm font-medium">Receiving Warehouse</span>
                  <select
                    value={receiveWarehouseId}
                    onChange={(event) => {
                      setReceiveWarehouseId(event.target.value)
                      setReceiveLocationId("")
                    }}
                    className="h-11 w-full rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {activeWarehouses.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium">Storage Location (Optional)</span>
                  <select
                    value={receiveLocationId}
                    onChange={(event) => setReceiveLocationId(event.target.value)}
                    className="h-11 w-full rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Not specified</option>
                    {receiveLocations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} — {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <label className="text-sm font-medium">
                  Scan Barcode
                </label>

                <div className="relative mt-2">
                  <Barcode
                    size={19}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    autoFocus
                    value={scannerValue}
                    onChange={(event) => { setScannedProductId(null); setScannerValue(event.target.value) }}
                    onKeyDown={(event) => {
                      if (
                        event.key ===
                        "Enter"
                      ) {
                        handleBarcodeScan(
                          scannerValue,
                        )
                      }
                    }}
                    placeholder="Scan barcode and press Enter..."
                    className="h-12 w-full rounded-xl border bg-white pl-10 pr-4 font-mono text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <p className="mt-2 text-xs text-slate-500">
                  USB/Bluetooth scanners work when this field is focused.
                </p>
              </div>

              {scannedProduct ? (
                <>
                  <div className="rounded-2xl border bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="text-xs uppercase tracking-wide text-slate-400">
                          Product Found
                        </div>

                        <div className="mt-1 text-lg font-semibold">
                          {
                            scannedProduct.name
                          }
                        </div>

                        <div className="mt-1 text-sm text-slate-500">
                          {
                            scannedProduct.sku
                          }{" "}
                          ·{" "}
                          {
                            scannedProduct.barcode
                          }
                        </div>
                      </div>

                      <div className="rounded-xl bg-emerald-100 px-3 py-2 text-sm font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                        Current Stock:{" "}
                        {
                          getProductStock(
                            scannedProduct.id,
                          )
                        }
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-blue-300">
                    Enter the batch and expiry from the shipment you are receiving. A new batch creates a separate inventory lot.
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Batch Number"
                      value={batch}
                      onChange={setBatch}
                      placeholder="e.g. PDX9832"
                    />

                    <Field
                      label="Expiry Month/Year"
                      value={normalizeExpiryValue(expiry)}
                      onChange={setExpiry}
                      type="month"
                    />

                    <Field
                      label="Quantity Received"
                      value={quantity}
                      onChange={setQuantity}
                      type="number"
                      placeholder="50"
                    />

                    <Field
                      label="Purchase Price"
                      value={purchasePrice}
                      onChange={setPurchasePrice}
                      type="number"
                      placeholder="10.00"
                    />
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-xs uppercase tracking-wide text-slate-400">
                    New Product
                  </div>

                  <div className="mt-3 text-lg font-semibold">
                    Create product for barcode {scannerValue}
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <Field label="Product Name" value={newProductName} onChange={setNewProductName} />
                    <Field label="Category" value={newCategory} onChange={setNewCategory} />
                    <Field label="SKU" value={newSKU} onChange={setNewSKU} placeholder="Auto-generated" />
                    <Field label="Barcode" value={scannerValue} onChange={setScannerValue} />
                    <Field label="Purchase Price" value={purchasePrice} onChange={setPurchasePrice} type="number" />
                    <Field label="Selling Price" value={sellingPrice} onChange={setSellingPrice} type="number" />
                    <Field label="VAT Rate" value={vatRate} onChange={setVatRate} type="number" />
                    <Field label="Unit" value={unit} onChange={setUnit} />
                    <Field label="Batch Number" value={batch} onChange={setBatch} />
                    <Field label="Expiry Month/Year" value={normalizeExpiryValue(expiry)} onChange={setExpiry} type="month" />
                    <Field label="Quantity Received" value={quantity} onChange={setQuantity} type="number" />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t pt-5 dark:border-slate-800">
                <button
                  type="button"
                  onClick={
                    closeReceiveStock
                  }
                  className="rounded-xl border px-4 py-2.5 text-sm dark:border-slate-700"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={!(scannedProduct || scannerValue)}
                  onClick={receive}
                  className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus size={17} />
                  {scannedProduct ? "Receive Stock" : "Create & Receive Stock"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAdd && (
        <div
          role="presentation"
          className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-slate-950/55 p-3 pt-5 backdrop-blur-[2px] sm:p-5 sm:pt-8"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeProductForm()
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-add-product-title"
            className="flex max-h-[min(92vh,960px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-900">
              <div className="min-w-0">
                <h3 id="inventory-add-product-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Add Product</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Create a new product. Optionally add opening stock.</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button type="button" onClick={() => minimizeProductForm("add")} title="Minimize and keep this draft" aria-label="Minimize Add Product form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800">
                  <Minus size={18} />
                </button>
                <button type="button" onClick={closeProductForm} title="Close form" aria-label="Close Add Product form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800">
                  <X size={19} />
                </button>
              </div>
            </header>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Product Name" value={productForm.name} onChange={(v) => setProductForm({...productForm, name: v})} />
                <Field label="Category" value={productForm.category} onChange={(v) => setProductForm({...productForm, category: v})} />
                <Field label="SKU" value={productForm.sku} onChange={(v) => setProductForm({...productForm, sku: v})} placeholder="Auto-generated" />
                <div className="space-y-2">
                  <Field label="Barcode / GTIN" value={productForm.barcode} onChange={(v) => { setProductForm({...productForm, barcode: v}); setProductBarcodeError("") }} />
                  <button type="button" onClick={generateInventoryProductBarcode} className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950">
                    <BarcodeIcon size={15} /> Generate Code 128
                  </button>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Internal barcode based on company name, registered mobile and a unique product code. This is not a GS1/retail GTIN.</p>
                  {productBarcodeError && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{productBarcodeError}</p>}
                  <BarcodePreview value={productForm.barcode} />
                </div>
                <Field label="Company" value={productForm.companyName} onChange={(v) => setProductForm({...productForm, companyName: v})} />
                <Field label="Generic Name" value={productForm.genericName} onChange={(v) => setProductForm({...productForm, genericName: v})} />
                <Field label="MRP" value={productForm.mrp} onChange={(v) => setProductForm({...productForm, mrp: v})} type="number" />
                <Field label="Purchase Price" value={productForm.purchasePrice} onChange={(v) => setProductForm({...productForm, purchasePrice: v})} type="number" />
                <Field label="Selling Price" value={productForm.sellingPrice} onChange={(v) => setProductForm({...productForm, sellingPrice: v})} type="number" />
                <Field label="Minimum Stock" value={productForm.minimumStock} onChange={(v) => setProductForm({...productForm, minimumStock: v})} type="number" />
                <p className="text-xs text-slate-500 sm:col-span-2">Reorder alert threshold only. This does not change On Hand quantity. Use Receive Stock or Manage Stock to change physical stock.</p>
                <Field label="VAT Rate" value={productForm.vatRate} onChange={(v) => setProductForm({...productForm, vatRate: v})} type="number" />
              </div>

              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">Opening Stock <span className="font-normal text-slate-500">(optional)</span></div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Use this only when creating the product with an opening stock batch.</p>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <Field label="Quantity" value={productForm.openingQuantity} onChange={(v) => setProductForm({...productForm, openingQuantity: v})} type="number" />
                  <Field label="Batch" value={productForm.openingBatch} onChange={(v) => setProductForm({...productForm, openingBatch: v})} />
                  <Field label="Expiry Month/Year" value={normalizeExpiryValue(productForm.openingExpiry)} onChange={(v) => setProductForm({...productForm, openingExpiry: v})} type="month" />
                  <Field label="Purchase Price" value={productForm.openingPurchasePrice} onChange={(v) => setProductForm({...productForm, openingPurchasePrice: v})} type="number" />
                </div>
              </section>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-700 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">Draft stays available when minimized. Press Esc to close.</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={closeProductForm} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
                <button type="button" onClick={() => {
                  const form = {
                    name: productForm.name.trim(),
                    category: productForm.category.trim(),
                    sku: productForm.sku.trim(),
                    barcode: productForm.barcode.trim(),
                    companyName: productForm.companyName.trim(),
                    genericName: productForm.genericName.trim(),
                    mrp: Number(productForm.mrp) || Number(productForm.sellingPrice) || 0,
                    purchasePrice: Number(productForm.purchasePrice) || 0,
                    sellingPrice: Number(productForm.sellingPrice) || 0,
                    minimumStock: Number(productForm.minimumStock) || 0,
                    vatRate: Number(productForm.vatRate) || 5,
                    unit: productForm.unit || "Pack",
                  }
                  const openingQty = Number(productForm.openingQuantity || 0)
                  const opening = openingQty > 0 ? { quantity: openingQty, batch: productForm.openingBatch, expiry: productForm.openingExpiry, purchasePrice: Number(productForm.openingPurchasePrice) || form.purchasePrice } : null
                  saveProduct(form, opening)
                }} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700">Create Product</button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {showEdit && editingProduct && (
        <div
          role="presentation"
          className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-slate-950/55 p-3 pt-5 backdrop-blur-[2px] sm:p-5 sm:pt-8"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeProductForm()
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-edit-product-title"
            className="flex max-h-[min(92vh,960px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-900">
              <div className="min-w-0">
                <h3 id="inventory-edit-product-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Edit Product</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Update product details.</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button type="button" onClick={() => minimizeProductForm("edit")} title="Minimize and keep this draft" aria-label="Minimize Edit Product form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"><Minus size={18} /></button>
                <button type="button" onClick={closeProductForm} title="Close form" aria-label="Close Edit Product form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"><X size={19} /></button>
              </div>
            </header>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Product Name" value={productForm.name} onChange={(v) => setProductForm({...productForm, name: v})} />
                <Field label="Category" value={productForm.category} onChange={(v) => setProductForm({...productForm, category: v})} />
                <Field label="SKU" value={productForm.sku} onChange={(v) => setProductForm({...productForm, sku: v})} />
                <div className="space-y-2">
                  <Field label="Barcode / GTIN" value={productForm.barcode} onChange={(v) => { setProductForm({...productForm, barcode: v}); setProductBarcodeError("") }} />
                  <button type="button" onClick={generateInventoryProductBarcode} className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950"><BarcodeIcon size={15} /> Generate Code 128</button>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Internal Code 128 barcode · not a GS1/retail GTIN.</p>
                  {productBarcodeError && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{productBarcodeError}</p>}
                  <BarcodePreview value={productForm.barcode} />
                </div>
                <Field label="Company" value={productForm.companyName} onChange={(v) => setProductForm({...productForm, companyName: v})} />
                <Field label="Generic Name" value={productForm.genericName} onChange={(v) => setProductForm({...productForm, genericName: v})} />
                <Field label="MRP" value={productForm.mrp} onChange={(v) => setProductForm({...productForm, mrp: v})} type="number" />
                <Field label="Purchase Price" value={productForm.purchasePrice} onChange={(v) => setProductForm({...productForm, purchasePrice: v})} type="number" />
                <Field label="Selling Price" value={productForm.sellingPrice} onChange={(v) => setProductForm({...productForm, sellingPrice: v})} type="number" />
                <Field label="Minimum Stock" value={productForm.minimumStock} onChange={(v) => setProductForm({...productForm, minimumStock: v})} type="number" />
                <p className="text-xs text-slate-500 sm:col-span-2">Reorder alert threshold only. This does not change On Hand quantity. Use Receive Stock or Manage Stock to change physical stock.</p>
                <Field label="VAT Rate" value={productForm.vatRate} onChange={(v) => setProductForm({...productForm, vatRate: v})} type="number" />
              </div>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-700 dark:bg-slate-950">
              <p className="text-xs text-slate-500 dark:text-slate-400">Draft stays available when minimized. Press Esc to close.</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={closeProductForm} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
                <button type="button" onClick={() => handleDeleteInventoryProduct(editingProduct)} className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/30"><Trash2 size={14}/> Delete</button>
                <button type="button" onClick={() => {
                  const form = {
                    name: productForm.name.trim(),
                    category: productForm.category.trim(),
                    sku: productForm.sku.trim(),
                    barcode: productForm.barcode.trim(),
                    companyName: productForm.companyName.trim(),
                    genericName: productForm.genericName.trim(),
                    mrp: Number(productForm.mrp) || Number(productForm.sellingPrice) || 0,
                    purchasePrice: Number(productForm.purchasePrice) || 0,
                    sellingPrice: Number(productForm.sellingPrice) || 0,
                    minimumStock: Number(productForm.minimumStock) || 0,
                    vatRate: Number(productForm.vatRate) || 5,
                    unit: productForm.unit || "Pack",
                  }
                  saveProduct(form, null)
                }} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700">Save Changes</button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {minimizedProductForm && !showAdd && !showEdit && (
        <div className="fixed bottom-5 right-5 z-[75] flex items-center gap-2 rounded-2xl border border-emerald-200 bg-white p-2 shadow-xl dark:border-emerald-900 dark:bg-slate-900">
          <button type="button" onClick={restoreProductForm} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">
            <Maximize2 size={15} /> Restore {minimizedProductForm === "add" ? "Add Product" : "Edit Product"}
          </button>
          <button type="button" onClick={closeProductForm} aria-label="Discard minimized product form" title="Close draft" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><X size={17} /></button>
        </div>
      )}

      {showAdjust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b p-5 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-semibold">Adjust Stock</h3>
              </div>
              <button type="button" onClick={() => setShowAdjust(false)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18}/></button>
            </div>

            <div className="p-5">
              <div className="mb-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                This screen changes physical stock on hand. Minimum Stock is only the reorder alert threshold; it does not add or remove stock. To increase stock, use Receive Stock. To correct or reduce a batch, use the adjustment below.
              </div>
              <div className="grid gap-3">
                <label className="space-y-2">
                  <span className="text-sm font-medium">Warehouse</span>
                  <select
                    value={adjustWarehouseId}
                    onChange={(event) => {
                      setAdjustWarehouseId(event.target.value)
                      setAdjustLotId(null)
                      setAdjustLocationId("")
                    }}
                    className="h-11 w-full rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {activeWarehouses.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium">
                    Existing Batch / Lot (required when reducing stock)
                  </span>
                  <select
                    value={adjustLotId ?? ""}
                    onChange={(event) => setAdjustLotId(event.target.value || null)}
                    className="h-11 w-full rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Create new opening lot (positive quantity only)</option>
                    {adjustmentLots.map((lot) => (
                      <option key={lot.id} value={lot.id}>
                        {lot.batch} · Expiry {lot.expiry || "Not specified"} · Qty {lot.quantity}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium">Storage Location (for new stock)</span>
                  <select
                    value={adjustLocationId}
                    disabled={Boolean(adjustLotId)}
                    onChange={(event) => setAdjustLocationId(event.target.value)}
                    className="h-11 w-full rounded-xl border bg-white px-3 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Not specified</option>
                    {adjustLocations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} — {item.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium">Adjustment Type</span>
                  <select
                    value={adjustType}
                    onChange={(event) => {
                      const nextType = event.target.value as "ADJUSTMENT" | "DAMAGE" | "LOSS"
                      setAdjustType(nextType)
                      setAdjustQty("")
                      setAdjustReason(nextType === "ADJUSTMENT" ? "Stock Count" : "")
                    }}
                    className="h-11 w-full rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="ADJUSTMENT">Stock Adjustment</option>
                    <option value="DAMAGE">Damaged Stock</option>
                    <option value="LOSS">Stock Loss</option>
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-medium">{adjustType === "ADJUSTMENT" ? "Quantity Delta (use negative to reduce)" : "Quantity to write off (enter a positive quantity)"}</span>
                  <input type="number" min={adjustType === "ADJUSTMENT" ? undefined : 1} step="1" value={adjustQty} onChange={(e) => setAdjustQty(e.target.value)} className="h-11 w-full rounded-xl border px-3 text-sm outline-none"/>
                  {adjustType !== "ADJUSTMENT" && <span className="text-xs text-slate-500">The selected batch will be reduced and recorded as {adjustType === "DAMAGE" ? "Damaged Stock" : "Stock Loss"}.</span>}
                </label>
                <label className="space-y-2"><span className="text-sm font-medium">{adjustType === "ADJUSTMENT" ? "Reason" : "Reason (required)"}</span><input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder={adjustType === "DAMAGE" ? "e.g. Broken seal, damaged packaging" : adjustType === "LOSS" ? "e.g. Missing during stock verification" : "Enter adjustment reason"} className="h-11 w-full rounded-xl border px-3 text-sm outline-none"/></label>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => setShowAdjust(false)} className="rounded-xl border px-4 py-2.5 text-sm">Cancel</button>
                <button onClick={() => { doAdjust() }} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white">{adjustType === "DAMAGE" ? "Record damage" : adjustType === "LOSS" ? "Record loss" : "Apply"}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showProductLots && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b p-5 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-semibold">Lots</h3>
                <p className="mt-1 text-sm text-slate-500">Showing lots for product</p>
              </div>
              <button type="button" onClick={() => setShowProductLots(null)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18}/></button>
            </div>

            <div className="p-5">
              <div className="grid gap-3">
                {inventoryLots.filter(l => l.productId === showProductLots).sort((a,b) => (b.purchaseDate ?? "").localeCompare(a.purchaseDate ?? "")).map(l => (
                  <div key={l.id} className="rounded-xl border p-3">
                    <div className="flex items-center justify-between">
                      <div className="font-semibold">Batch {l.batch || "—"}</div>
                      <div className="text-sm text-slate-500">Expiry {formatDate(l.expiry)}</div>
                    </div>
                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <p>Purchase date: <strong>{l.purchaseDate || "Not recorded"}</strong></p>
                      <p>GRN: <strong>{l.grnNumber || "Not recorded"}</strong></p>
                      <p>Supplier: <strong>{l.supplierName || "Not recorded"}</strong></p>
                      <p>Stock: <strong>{l.quantity} {productMap.get(l.productId)?.unit || ""}</strong></p>
                      <p>Purchase qty: <strong>{l.purchaseQuantity ?? l.quantity}</strong></p>
                      <p>Bonus qty: <strong>{l.bonusQuantity ?? 0}</strong></p>
                      <p>Actual purchase price: <strong>{importMoney(l.actualPurchasePrice ?? l.purchasePrice)}</strong></p>
                      <p>MRP: <strong>{importMoney(l.mrp ?? productMap.get(l.productId)?.mrp ?? productMap.get(l.productId)?.sellingPrice ?? 0)}</strong></p>
                    </div>
                    <div className="mt-2 text-sm">Cost per stock unit: {importMoney(l.purchasePrice)}{l.sellingPrice === undefined ? "" : ` · Selling: ${importMoney(l.sellingPrice)}`}</div>
                    {(l.totalPurchaseValue !== undefined || l.totalSellingValue !== undefined) && (
                      <div className="mt-1 text-xs text-slate-500">
                        {l.totalPurchaseValue === undefined ? "" : `Purchase value: ${importMoney(l.totalPurchaseValue)}`}
                        {l.totalPurchaseValue !== undefined && l.totalSellingValue !== undefined ? " · " : ""}
                        {l.totalSellingValue === undefined ? "" : `Selling value: ${importMoney(l.totalSellingValue)}`}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedLot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b p-5 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-semibold">
                  Inventory Lot
                </h3>

                <p className="text-sm text-slate-500">
                  {
                    productMap.get(
                      selectedLot.productId,
                    )?.name
                  }
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setSelectedLot(
                    null,
                  )
                }
                className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Detail
                label="Batch"
                value={
                  selectedLot.batch
                }
              />

              <Detail
                label="Expiry"
                value={formatDate(
                  selectedLot.expiry,
                )}
              />

              <Detail
                label="Lot Quantity"
                value={String(
                  selectedLot.quantity,
                )}
              />

              <Detail
                label="Purchase Price"
                value={money(
                  selectedLot.purchasePrice,
                )}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function SummaryCard({
  title,
  value,
}: {
  title: string
  value: string
}) {
  return (
    <div className="rounded-2xl border bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="text-sm text-slate-500">
        {title}
      </div>

      <div className="mt-3 text-2xl font-bold">
        {value}
      </div>
    </div>
  )
}

function Detail({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950">
      <div className="text-xs text-slate-500">
        {label}
      </div>

      <div className="mt-1 font-semibold">
        {value}
      </div>
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: string
  placeholder?: string
}) {
  return (
    <label className="space-y-2">
      <span className="text-sm font-medium">
        {label}
      </span>

      <input
        type={type}
        value={value}
        onChange={(event) =>
          onChange(
            event.target.value,
          )
        }
        placeholder={placeholder}
        className="h-11 w-full rounded-xl border px-3 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950"
      />
    </label>
  )
}
