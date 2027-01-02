import { describe, expect, it, beforeEach, afterEach, vi } from "vitest"
import type { InventoryLot, Product } from "../context/ERPContext"
import {
  allocateSaleLots,
  calculateLotSaleTotals,
  getSaleablePackageCount,
} from "./saleLotAllocation"

const product: Product = {
  id: "product-1",
  name: "Test medicine",
  category: "Medicine",
  sku: "SKU-1",
  barcode: "123",
  purchasePrice: 4,
  sellingPrice: 15,
  minimumStock: 0,
  vatRate: 5,
  unit: "Box",
}

const lots: InventoryLot[] = [
  {
    id: "lot-earlier",
    productId: product.id,
    batch: "EARLY",
    expiry: "2027-01-01",
    quantity: 2,
    purchasePrice: 5,
    sellingPrice: 10,
  },
  {
    id: "lot-later",
    productId: product.id,
    batch: "LATE",
    expiry: "2028-01-01",
    quantity: 5,
    purchasePrice: 8,
    sellingPrice: 20,
  },
]

describe("sale lot allocation", () => {
  // Keep the test sale before the fixture expiry dates regardless of the CI date.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-01T12:00:00Z")) })
  afterEach(() => { vi.useRealTimers() })
  it("splits partial lot quantities and uses each allocated lot's price and cost", () => {
    const result = allocateSaleLots(
      [{ product, quantity: 3, unitPrice: product.sellingPrice }],
      lots,
    )

    expect(result.unallocated).toEqual([])
    expect(result.lines.map(({ lotId, quantity, unitPrice, unitCost, totalCost }) => ({
      lotId,
      quantity,
      unitPrice,
      unitCost,
      totalCost,
    }))).toEqual([
      {
        lotId: "lot-earlier",
        quantity: 2,
        unitPrice: 10,
        unitCost: 5,
        totalCost: 10,
      },
      {
        lotId: "lot-later",
        quantity: 1,
        unitPrice: 20,
        unitCost: 8,
        totalCost: 8,
      },
    ])
    expect(result.updatedLots.map((lot) => lot.quantity)).toEqual([0, 4])
    expect(lots.map((lot) => lot.quantity)).toEqual([2, 5])
    expect(calculateLotSaleTotals(result.lines, 4)).toEqual({
      subtotal: 40,
      discount: 4,
      vat: 1.8,
      total: 37.8,
    })
  })

  it("keeps product-price fallback for lots without a lot-specific selling price", () => {
    const [lotWithoutPrice] = lots.map((lot) => ({ ...lot, quantity: 5 }))
    delete lotWithoutPrice.sellingPrice

    const result = allocateSaleLots(
      [{ product, quantity: 2, unitPrice: 12 }],
      [lotWithoutPrice],
    )

    expect(result.lines).toHaveLength(1)
    expect(result.lines[0].unitPrice).toBe(12)
  })

  it("uses remaining lot stock across requests and reports shortages", () => {
    const result = allocateSaleLots(
      [
        { product, quantity: 4, unitPrice: 15 },
        { product, quantity: 5, unitPrice: 15 },
      ],
      lots,
    )

    expect(result.lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(7)
    expect(result.unallocated).toEqual([
      { productId: product.id, productName: product.name, quantity: 2 },
    ])
  })

  it("calculates discount and VAT over lot-priced taxable and non-taxable lines", () => {
    const nonTaxableProduct = { ...product, id: "product-2", vatRate: 0 }
    const allocation = allocateSaleLots(
      [
        { product, quantity: 2, unitPrice: 10 },
        { product: nonTaxableProduct, quantity: 2, unitPrice: 20 },
      ],
      [
        { ...lots[0], quantity: 2, sellingPrice: 10 },
        {
          ...lots[1],
          id: "lot-nontax",
          productId: nonTaxableProduct.id,
          quantity: 2,
          sellingPrice: 20,
        },
      ],
    )

    expect(calculateLotSaleTotals(allocation.lines, 6)).toEqual({
      subtotal: 60,
      discount: 6,
      vat: 0.9,
      total: 54.9,
    })
  })

  it("does not charge VAT on products explicitly marked VAT-exempt", () => {
    const vatExemptProduct = {
      ...product,
      id: "product-vat-exempt",
      vatApplicable: false,
      vatRate: 5,
    }
    const allocation = allocateSaleLots(
      [{ product: vatExemptProduct, quantity: 2, unitPrice: 10 }],
      [{ ...lots[0], productId: vatExemptProduct.id, quantity: 2, sellingPrice: 10 }],
    )

    expect(calculateLotSaleTotals(allocation.lines, 1)).toEqual({
      subtotal: 20,
      discount: 1,
      vat: 0,
      total: 19,
    })
  })

  it("allocates package sales across FEFO batches using the selected package price", () => {
    const packageLots: InventoryLot[] = [
      { ...lots[0], quantity: 12, sellingPrice: 9, expiry: "2027-01-01" },
      { ...lots[1], quantity: 24, sellingPrice: 19, expiry: "2028-01-01" },
    ]

    // One carton contains 12 pieces.
    // Two cartons at AED 120 each = 24 base pieces at AED 10 per piece.
    // A sealed carton must come from one supplier lot; it is never split.
    const result = allocateSaleLots(
      [{
        product,
        requestId: "box-line",
        quantity: 24,
        saleUnitConversionFactor: 12,
        unitPrice: 10,
        unitPriceOverride: true,
      }],
      packageLots,
    )

    expect(result.unallocated).toEqual([])
    expect(result.lines.map((line) => ({
      requestId: line.requestId,
      lotId: line.lotId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    }))).toEqual([
      { requestId: "box-line", lotId: "lot-earlier", quantity: 12, unitPrice: 10 },
      { requestId: "box-line", lotId: "lot-later", quantity: 12, unitPrice: 10 },
    ])

    expect(result.updatedLots.map((lot) => lot.quantity)).toEqual([0, 12])

    const baseQuantity = result.lines.reduce(
      (sum, line) => sum + line.quantity,
      0,
    )
    const costOfGoodsSold = result.lines.reduce(
      (sum, line) => sum + line.totalCost,
      0,
    )

    expect(baseQuantity).toBe(24)
    expect(costOfGoodsSold).toBe(156)

    const totals = calculateLotSaleTotals(result.lines, 20)
    expect(totals.subtotal).toBe(240)
    expect(totals.discount).toBe(20)
    expect(totals.vat).toBeCloseTo(11)
    expect(totals.total).toBeCloseTo(231)
  })


  it("allocates complete strips from the earliest-expiring supplier lot without mixing batches", () => {
    const supplierLots: InventoryLot[] = [
      {
        id: "supplier-a",
        productId: product.id,
        batch: "A-100",
        expiry: "2027-03-31",
        quantity: 15,
        purchasePrice: 2,
        supplierId: "supplier-a-id",
        supplierName: "Supplier A",
        grnNumber: "GRN-A",
      },
      {
        id: "supplier-b",
        productId: product.id,
        batch: "B-200",
        expiry: "2027-09-30",
        quantity: 20,
        purchasePrice: 3,
        supplierId: "supplier-b-id",
        supplierName: "Supplier B",
        grnNumber: "GRN-B",
      },
    ]

    const result = allocateSaleLots(
      [{
        product,
        requestId: "strip-line",
        quantity: 30,
        saleUnitConversionFactor: 10,
        unitPrice: 5,
        unitPriceOverride: true,
      }],
      supplierLots,
    )

    expect(result.unallocated).toEqual([])
    expect(result.lines.map((line) => ({
      requestId: line.requestId,
      lotId: line.lotId,
      batch: line.batch,
      supplierName: line.supplierName,
      quantity: line.quantity,
    }))).toEqual([
      { requestId: "strip-line", lotId: "supplier-a", batch: "A-100", supplierName: "Supplier A", quantity: 10 },
      { requestId: "strip-line", lotId: "supplier-b", batch: "B-200", supplierName: "Supplier B", quantity: 20 },
    ])
    expect(result.updatedLots.map((lot) => lot.quantity)).toEqual([5, 0])
  })

  it("does not combine partial stock from two supplier lots to make one sealed pack", () => {
    const partialLots: InventoryLot[] = [
      { ...lots[0], id: "partial-a", quantity: 5, expiry: "2027-01-01" },
      { ...lots[1], id: "partial-b", quantity: 5, expiry: "2027-02-01" },
    ]

    const result = allocateSaleLots(
      [{ product, quantity: 10, saleUnitConversionFactor: 10 }],
      partialLots,
    )

    expect(result.lines).toEqual([])
    expect(result.unallocated).toEqual([
      { productId: product.id, productName: product.name, quantity: 10 },
    ])
    expect(result.updatedLots.map((lot) => lot.quantity)).toEqual([5, 5])
  })

  it("sells a box, two strips and five loose tablets from the same box stock", () => {
    // Base stock is Box. One Box = 10 Strips = 100 Tablets.
    const stockLots: InventoryLot[] = [
      {
        id: "box-stock",
        productId: product.id,
        batch: "BOX-100",
        expiry: "2028-12-31",
        quantity: 2,
        purchasePrice: 40,
        supplierName: "Pharmacy Supplier",
      },
    ]

    const result = allocateSaleLots(
      [
        {
          product,
          requestId: "box-line",
          quantity: 1,
          saleUnitConversionFactor: 1,
          unitPrice: 100,
          unitPriceOverride: true,
        },
        {
          product,
          requestId: "strip-line",
          quantity: 0.2,
          saleUnitConversionFactor: 0.1,
          unitPrice: 100,
          unitPriceOverride: true,
        },
        {
          product,
          requestId: "tablet-line",
          quantity: 0.05,
          saleUnitConversionFactor: 0.01,
          unitPrice: 100,
          unitPriceOverride: true,
        },
      ],
      stockLots,
    )

    expect(result.unallocated).toEqual([])
    expect(result.lines.map((line) => ({
      requestId: line.requestId,
      quantity: line.quantity,
      lotId: line.lotId,
    }))).toEqual([
      { requestId: "box-line", quantity: 1, lotId: "box-stock" },
      { requestId: "strip-line", quantity: 0.2, lotId: "box-stock" },
      { requestId: "tablet-line", quantity: 0.05, lotId: "box-stock" },
    ])
    expect(result.updatedLots[0].quantity).toBeCloseTo(0.75)
  })

  it("never allocates expired batches and treats month-only expiry as valid through month end", () => {
    const expired = {
      ...lots[0],
      id: "expired-lot",
      batch: "EXPIRED",
      expiry: "2026-01-31",
      quantity: 4,
    }
    const monthValid = {
      ...lots[1],
      id: "month-valid-lot",
      batch: "MONTH-VALID",
      expiry: "2026-02",
      quantity: 3,
    }

    const result = allocateSaleLots(
      [{ product, quantity: 2 }],
      [expired, monthValid],
      new Date("2026-02-01T12:00:00"),
    )

    expect(result.unallocated).toEqual([])
    expect(result.lines.map((line) => line.lotId)).toEqual(["month-valid-lot"])
    expect(result.updatedLots.find((lot) => lot.id === "expired-lot")?.quantity).toBe(4)
    expect(result.updatedLots.find((lot) => lot.id === "month-valid-lot")?.quantity).toBe(1)
  })

  it("counts complete selling units per warehouse and excludes expired stock", () => {
    const inventory: InventoryLot[] = [
      { ...lots[0], id: "warehouse-a-1", quantity: 9, warehouseId: "a", expiry: "2028-01-01" },
      { ...lots[0], id: "warehouse-a-2", quantity: 12, warehouseId: "a", expiry: "2028-02-01" },
      { ...lots[0], id: "warehouse-b", quantity: 100, warehouseId: "b", expiry: "2028-03-01" },
      { ...lots[0], id: "warehouse-a-expired", quantity: 100, warehouseId: "a", expiry: "2020-01-01" },
    ]
    expect(getSaleablePackageCount(inventory, product.id, "a", 10)).toBe(1)
    expect(getSaleablePackageCount(inventory, product.id, "b", 10)).toBe(10)
    expect(getSaleablePackageCount(inventory, product.id, "missing", 1)).toBe(0)
    expect(getSaleablePackageCount(inventory, product.id, "a", 0)).toBe(0)
  })

})
