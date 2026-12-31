import type { InventoryLot, Purchase, Sale } from "../context/ERPContext"
import type { SalesReturn } from "./salesReturns"
import type { PurchaseReturn } from "./purchaseReturns"
import { applySupplierInvoicePayment, buildSupplierInvoice, type SupplierInvoice } from "./supplierInvoices"

export const purchaseMethods = ["Cash", "Card", "Credit", "Consignment"] as const
export type PurchaseMethod = typeof purchaseMethods[number]
export type PurchaseTerms = { method: PurchaseMethod | ""; dueDate: string }
export const unsetTerms: PurchaseTerms = { method: "", dueDate: "" }
const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100

// Payment and receipt are committed together. The register reads only payments for drawer outflows.
export function billForReceipt(p: Purchase, invoices: SupplierInvoice[], now = new Date()) {
  const method = p.paymentMethod
  if (!method || !purchaseMethods.includes(method) || !p.supplierId) throw new Error("Choose a supplier and purchase payment type.")
  if (!Number.isFinite(p.total) || p.total < 0) throw new Error("Invalid receipt amount.")
  if (!cents(p.total)) return
  const date = p.createdAt.slice(0, 10)
  const due = method === "Credit" ? p.dueDate || date : date
  if (due < date) throw new Error("Due date cannot precede the purchase.")
  const bill = buildSupplierInvoice({
    supplierId: p.supplierId, invoiceNumber: p.supplierInvoice || p.purchaseNumber,
    invoiceDate: date, dueDate: due, amount: p.total, purchaseIds: [p.id],
  }, [{ id: p.supplierId, name: p.supplierName }], [p], invoices, now)
  bill.purchaseMethod = method
  if (method === "Consignment") {
    bill.amount = bill.balance = 0
    bill.status = "PAID"
    bill.dueDate = ""
  }
  if (method === "Cash" || method === "Card") {
    const paid = applySupplierInvoicePayment(bill, {
      amount: bill.amount, paymentDate: date, method, reference: p.purchaseNumber,
    }, now)
    paid.payments[0].businessDate = date
    return paid
  }
  return bill
}

type Source = {
  purchases: Purchase[]
  inventoryLots: InventoryLot[]
  sales: Sale[]
  salesReturns: SalesReturn[]
  purchaseReturns: PurchaseReturn[]
  supplierInvoices: SupplierInvoice[]
}
export type Accrual = { createdAt: string; amount: number; purchaseId: string; reference: string; supplier: string }

// Attribute base units, including split packs, to their original receipt even after transfers.
// Rebuild from immutable allocations, so a reload, return or sync never posts a second charge.
export function consignmentActivity(data: Pick<Source,"purchases"|"inventoryLots"|"sales"|"salesReturns">): Accrual[] {
  const sources = new Map<string, { purchaseId: string; cost: number; supplier: string }>()
  for (const p of data.purchases) {
    if (p.paymentMethod !== "Consignment") continue
    for (const line of p.items) {
      if (line.lotId) sources.set(line.lotId, { purchaseId: p.id, cost: line.baseUnitPurchasePrice ?? line.purchasePrice, supplier: p.supplierName })
    }
  }
  if (!sources.size) return []
  for (const lot of data.inventoryLots) {
    const origin = lot.consignmentLotId && sources.get(lot.consignmentLotId)
    if (origin) sources.set(lot.id, origin)
  }
  const entries: Accrual[] = []
  function post(allocations: {lotId: string; quantity: number}[], sign: number, createdAt: string, reference: string) {
    for (const allocation of allocations) {
      const source = sources.get(allocation.lotId)
      if (source) entries.push({ createdAt, reference, purchaseId: source.purchaseId, supplier: source.supplier,
        amount: sign * allocation.quantity * source.cost })
    }
  }
  for (const sale of data.sales) for (const item of sale.items) post(item.batchAllocations ?? [], 1, sale.createdAt, sale.invoiceNumber)
  for (const ret of data.salesReturns) for (const item of ret.items) post(item.allocations, -1, ret.createdAt, ret.returnNumber)
  // Round the running balance per receipt, not every tablet's fractional cost.
  const totals = new Map<string, number>()
  return entries.sort((a,b) => a.createdAt.localeCompare(b.createdAt)).map(entry => {
    const prior = totals.get(entry.purchaseId) ?? 0
    totals.set(entry.purchaseId, prior + entry.amount)
    return { ...entry, amount: cents(cents(prior + entry.amount) - cents(prior)) }
  })
}

export function reconcilePurchaseBills(data: Source): SupplierInvoice[] {
  if (!data.supplierInvoices.some(i => i.purchaseMethod)) return data.supplierInvoices
  const accrued = new Map<string, number>()
  for (const item of consignmentActivity(data)) accrued.set(item.purchaseId, (accrued.get(item.purchaseId) ?? 0) + item.amount)
  const credits = new Map<string, number>()
  for (const r of data.purchaseReturns) credits.set(r.purchaseId, (credits.get(r.purchaseId) ?? 0) + r.totalCreditAmount)
  const byId = new Map(data.purchases.map(p => [p.id,p]))
  return data.supplierInvoices.map(bill => {
    const id = bill.purchaseIds[0]
    const p = byId.get(id)
    if (!bill.purchaseMethod || !p) return bill
    const amount = Math.max(0, cents(bill.purchaseMethod === "Consignment"
      ? accrued.get(id) ?? 0 : p.total - (credits.get(id) ?? 0)))
    const paidAmount = cents(bill.payments.reduce((sum,x) => sum + x.amount, 0))
    const balance = Math.max(0, cents(amount - paidAmount))
    return { ...bill, amount, paidAmount, balance, supplierCredit: Math.max(0,cents(paidAmount - amount)),
      status: balance === 0 ? "PAID" : paidAmount ? "PARTIALLY_PAID" : "UNPAID" }
  })
}
