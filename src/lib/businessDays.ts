import { calculateDailyRegisterSummary, getBusinessDate, type DailyRegisterSession, type DailyRegisterCashMovement } from "./dailyRegister"
import type { Purchase, Sale, InventoryLot } from "../context/ERPContext"
import type { CustomerPayment } from "./customerPayments"
import type { SalesReturn } from "./salesReturns"
import type { PurchaseReturn } from "./purchaseReturns"
import type { SupplierInvoice, SupplierInvoicePayment } from "./supplierInvoices"
import { consignmentActivity, type Accrual } from "./purchaseSettlement"

type Data = {
  dailyRegisters: DailyRegisterSession[]
  dailyCashMovements: DailyRegisterCashMovement[]
  sales: Sale[]
  purchases: Purchase[]
  inventoryLots: InventoryLot[]
  salesReturns: SalesReturn[]
  purchaseReturns: PurchaseReturn[]
  customerPayments: CustomerPayment[]
  supplierInvoices: SupplierInvoice[]
}

type Activity = {
  record?: DailyRegisterSession
  sales: Sale[]
  purchases: Purchase[]
  returns: SalesReturn[]
  credits: PurchaseReturn[]
  customerPayments: CustomerPayment[]
  payments: SupplierInvoicePayment[]
  cashMovements: DailyRegisterCashMovement[]
  accruals: Accrual[]
}

export function dateKey(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? getBusinessDate(d) : ""
}

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

// Reconstruct each day from its documents. No writes are required overnight or while the shop is offline.
export function businessDays(data: Data, today: string, selected = today) {
  const days = new Map<string,Activity>()
  function bucket(date: string) {
    let row = days.get(date)
    if (!row) {
      row = { sales: [], purchases: [], returns: [], credits: [], customerPayments: [], payments: [], cashMovements: [], accruals: [] }
      days.set(date,row)
    }
    return row
  }
  bucket(today)
  bucket(selected)
  for (const item of data.dailyRegisters) bucket(item.businessDate).record = item
  for (const item of data.sales) bucket(dateKey(item.createdAt)).sales.push(item)
  for (const item of data.purchases) bucket(dateKey(item.createdAt)).purchases.push(item)
  for (const item of data.salesReturns) bucket(dateKey(item.createdAt)).returns.push(item)
  for (const item of data.purchaseReturns) bucket(dateKey(item.createdAt)).credits.push(item)
  for (const item of data.customerPayments) bucket(dateKey(item.createdAt)).customerPayments.push(item)
  for (const invoice of data.supplierInvoices) for (const payment of invoice.payments) {
    bucket(dateKey(payment.businessDate || payment.createdAt || payment.paymentDate)).payments.push(payment)
  }
  for (const item of data.dailyCashMovements) bucket(item.businessDate).cashMovements.push(item)
  for (const item of consignmentActivity(data)) bucket(dateKey(item.createdAt)).accruals.push(item)

  let carry = 0
  return [...days.keys()].filter(date => date && date <= today).sort().map(date => {
    const row = days.get(date)!
    const record = row.record
    const opening = record?.openingCash ?? carry
    const summary = calculateDailyRegisterSummary({ ...row, businessDate: date, openingCash: 0,
      supplierInvoices: [{ payments: row.payments }] })
    summary.openingCash = opening
    summary.expectedCash = money(summary.expectedCash + opening)
    const stale = record?.countedCash !== undefined && record.expectedCash !== summary.expectedCash
    const counted = !stale && record?.status === "CLOSED" ? record.countedCash : undefined
    carry = counted ?? summary.expectedCash
    const received = (method?: Purchase["paymentMethod"]) => money(row.purchases.filter(p => p.paymentMethod === method).reduce((s,p)=>s+p.total,0))
    const other = (kind: "IN"|"OUT", category: string) => money(row.cashMovements.filter(m=>m.kind===kind && m.category===category).reduce((s,m)=>s+m.amount,0))
    return { date, ...row, summary, stale, counted, closing: carry,
      status: stale ? "Recount needed" : counted !== undefined ? "Counted" : date === today ? "Open" : "Auto-closed",
      cash: received("Cash"), card: received("Card"), credit: received("Credit"), consignment: received("Consignment"), legacy: received(),
      supplierCredits: money(row.credits.filter(r=>!data.purchases.some(p=>p.id===r.purchaseId && p.paymentMethod==="Consignment")).reduce((s,r)=>s+r.totalCreditAmount,0)),
      accrued: money(row.accruals.reduce((s,r)=>s+r.amount,0)),
      income: other("IN","Income"), expenses: other("OUT","Expense"),
    }
  }).reverse()
}
