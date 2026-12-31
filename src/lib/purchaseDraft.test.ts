import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  clearPurchaseDraft,
  loadPurchaseDraft,
  PURCHASE_DRAFT_EVENT,
  PURCHASE_DRAFT_STORAGE_KEY,
  savePurchaseDraft,
  setPurchaseDraftMinimized,
} from "./purchaseDraft"

const sample = {
  supplierId: "supplier-1",
  supplierInvoice: "INV-1",
  purchaseDate: "2026-11-20",
  grnNumber: "GRN-001",
  settlementType: "Credit" as const,
  bonusQuantity: "0",
  mrp: "8",
  barcode: "",
  selectedProductId: "product-1",
  quantity: "2",
  purchasePrice: "4",
  selectedPackageId: "strip",
  batch: "B001",
  expiry: "2027-12-31",
  lines: [{
    id: "line-1", productId: "product-1", name: "Medicine", barcode: "123",
    quantity: 2, bonusQuantity: 0, mrp: 8, purchasePrice: 4, packageId: "strip", packageName: "Strip",
    purchaseUnit: "strip", baseUnit: "tablet", conversionFactor: 10,
    baseQuantity: 20, batch: "B001", expiry: "2027-12-31",
  }],
  warehouseId: "warehouse-1",
  locationId: "",
  minimized: false,
}

describe("purchase draft persistence", () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    const listeners = new Map<string, Set<EventListener>>()
    const sessionStore = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)) },
      removeItem: (key: string) => { values.delete(key) },
      clear: () => { values.clear() },
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() { return values.size },
    } as Storage
    vi.stubGlobal("window", {
      sessionStorage: sessionStore,
      dispatchEvent: (event: Event) => {
        listeners.get(event.type)?.forEach((listener) => listener.call(window, event))
        return true
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(listener)
      },
      removeEventListener: (type: string, listener: EventListener) => {
        listeners.get(type)?.delete(listener)
      },
    })
  })

  it("saves and restores the complete purchase draft", () => {
    savePurchaseDraft(sample)
    expect(loadPurchaseDraft()).toMatchObject(sample)
  })

  it("persists minimize and resume state", () => {
    savePurchaseDraft(sample)
    setPurchaseDraftMinimized(true)
    expect(loadPurchaseDraft()?.minimized).toBe(true)
    setPurchaseDraftMinimized(false)
    expect(loadPurchaseDraft()?.minimized).toBe(false)
  })

  it("notifies the global purchase dock on updates", () => {
    const listener = vi.fn()
    window.addEventListener(PURCHASE_DRAFT_EVENT, listener)
    savePurchaseDraft(sample)
    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener(PURCHASE_DRAFT_EVENT, listener)
  })

  it("clears after completion or cancellation", () => {
    savePurchaseDraft(sample)
    clearPurchaseDraft()
    expect(loadPurchaseDraft()).toBeNull()
    expect(window.sessionStorage.getItem(PURCHASE_DRAFT_STORAGE_KEY)).toBeNull()
  })

  it("ignores invalid session data", () => {
    window.sessionStorage.setItem(PURCHASE_DRAFT_STORAGE_KEY, "{bad json")
    expect(loadPurchaseDraft()).toBeNull()
  })
})
