export type DailyRegisterStatus = "OPEN" | "CLOSED"
export type DailyCashMovementKind = "IN" | "OUT"

export type DailyRegisterAmounts = {
  cash: number
  card: number
  bankTransfer: number
  credit: number
  total: number
}

export type DailyPurchaseAmounts = DailyRegisterAmounts & {
  consignment: number
  unspecified: number
}

export type DailyRegisterSummary = {
  salesCount: number
  sales: DailyRegisterAmounts
  purchases: DailyPurchaseAmounts
  customerCollections: DailyRegisterAmounts
  refunds: DailyRegisterAmounts
  supplierPayments: DailyRegisterAmounts
  otherIncome: DailyRegisterAmounts
  otherExpenses: DailyRegisterAmounts
  openingCash: number
  otherCashIn: number
  otherCashOut: number
  expectedCash: number
}

export type DailyRegisterSession = {
  id: string
  businessDate: string
  openedAt: string
  openedBy: string
  openingCash: number
  status: DailyRegisterStatus
  closedAt?: string
  closedBy?: string
  countedCash?: number
  expectedCash?: number
  cashDifference?: number
  notes?: string
  summary?: DailyRegisterSummary
}

export type DailyRegisterCashMovement = {
  id: string
  businessDate: string
  kind: DailyCashMovementKind
  category: string
  amount: number
  note: string
  createdAt: string
  paymentMethod?: string
}

type DatedAmount = { amount: number; createdAt?: string; paymentDate?: string; method: string }
type RegisterSale = { createdAt: string; total: number; paymentMethod: string }
type RegisterPurchase = { createdAt: string; total: number; settlementType?: string; paymentMethod?: string }
type RegisterReturn = { createdAt: string; refundTotal: number; refundMethod: string }
type RegisterSupplierInvoice = { payments?: DatedAmount[] }

const roundMoney = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100

export const DEFAULT_BUSINESS_TIME_ZONE = "Asia/Dubai"

export function getBusinessDate(
  date = new Date(),
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date)
  const year = parts.find((part) => part.type === "year")?.value
  const month = parts.find((part) => part.type === "month")?.value
  const day = parts.find((part) => part.type === "day")?.value
  if (!year || !month || !day) {
    throw new Error("Could not determine the business date for the configured time zone.")
  }
  return `${year}-${month}-${day}`
}

export function validateDailyRegisterMoney(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be zero or greater.`)
  }
  return roundMoney(value)
}

function emptyAmounts(): DailyRegisterAmounts {
  return { cash: 0, card: 0, bankTransfer: 0, credit: 0, total: 0 }
}

function emptyPurchaseAmounts(): DailyPurchaseAmounts {
  return { ...emptyAmounts(), consignment: 0, unspecified: 0 }
}

function paymentBucket(method: string): keyof Omit<DailyRegisterAmounts, "total"> | null {
  switch (method.trim().toLowerCase()) {
    case "cash": return "cash"
    case "card": return "card"
    case "credit": return "credit"
    case "bank transfer":
    case "bank": return "bankTransfer"
    default: return null
  }
}

function addAmount(target: DailyRegisterAmounts, method: string, amount: number) {
  if (!Number.isFinite(amount) || amount < 0) return
  const bucket = paymentBucket(method)
  if (!bucket) return
  target[bucket] = roundMoney(target[bucket] + amount)
  target.total = roundMoney(target.total + amount)
}

function occurredOn(value: string | undefined, businessDate: string): boolean {
  if (!value) return false
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value === businessDate
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && getBusinessDate(date) === businessDate
}

export function calculateDailyRegisterSummary(input: {
  businessDate: string
  openingCash: number
  sales: readonly RegisterSale[]
  purchases?: readonly RegisterPurchase[]
  customerPayments: readonly DatedAmount[]
  returns: readonly RegisterReturn[]
  supplierInvoices: readonly RegisterSupplierInvoice[]
  cashMovements?: readonly DailyRegisterCashMovement[]
}): DailyRegisterSummary {
  const sales = emptyAmounts()
  const purchases = emptyPurchaseAmounts()
  const customerCollections = emptyAmounts()
  const refunds = emptyAmounts()
  const supplierPayments = emptyAmounts()
  const otherIncome = emptyAmounts()
  const otherExpenses = emptyAmounts()
  let salesCount = 0

  for (const sale of input.sales) {
    if (!occurredOn(sale.createdAt, input.businessDate)) continue
    salesCount += 1
    addAmount(sales, sale.paymentMethod, sale.total)
  }

  for (const purchase of input.purchases ?? []) {
    if (!occurredOn(purchase.createdAt, input.businessDate)) continue
    const settlementType = purchase.settlementType ?? purchase.paymentMethod
    if (!settlementType) {
      purchases.unspecified = roundMoney(purchases.unspecified + Math.max(0, purchase.total))
      purchases.total = roundMoney(purchases.total + Math.max(0, purchase.total))
      continue
    }
    if (settlementType.trim().toLowerCase() === "consignment") {
      purchases.consignment = roundMoney(purchases.consignment + Math.max(0, purchase.total))
      purchases.total = roundMoney(purchases.total + Math.max(0, purchase.total))
      continue
    }
    addAmount(purchases, settlementType, purchase.total)
  }

  for (const payment of input.customerPayments) {
    if (!occurredOn(payment.createdAt, input.businessDate)) continue
    addAmount(customerCollections, payment.method, payment.amount)
  }

  for (const record of input.returns) {
    if (!occurredOn(record.createdAt, input.businessDate)) continue
    addAmount(refunds, record.refundMethod, record.refundTotal)
  }

  for (const invoice of input.supplierInvoices) {
    for (const payment of invoice.payments ?? []) {
      if (!occurredOn(payment.createdAt || payment.paymentDate, input.businessDate)) continue
      addAmount(supplierPayments, payment.method, payment.amount)
    }
  }

  const cashMovements = (input.cashMovements ?? []).filter(
    (movement) => movement.businessDate === input.businessDate,
  )
  for (const movement of cashMovements) {
    const method = movement.paymentMethod ?? "Cash"
    if (movement.kind === "IN") addAmount(otherIncome, method, movement.amount)
    else addAmount(otherExpenses, method, movement.amount)
  }
  const otherCashIn = otherIncome.cash
  const otherCashOut = otherExpenses.cash

  const openingCash = validateDailyRegisterMoney(input.openingCash, "Opening cash")
  const expectedCash = roundMoney(
    openingCash +
    sales.cash +
    customerCollections.cash +
    otherCashIn -
    refunds.cash -
    supplierPayments.cash -
    purchases.cash -
    otherCashOut,
  )

  return {
    salesCount,
    sales,
    purchases,
    customerCollections,
    refunds,
    supplierPayments,
    otherIncome,
    otherExpenses,
    openingCash,
    otherCashIn,
    otherCashOut,
    expectedCash,
  }
}


export function isValidBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function getPreviousBusinessDate(value: string): string {
  if (!isValidBusinessDate(value)) throw new Error("Choose a valid business date.")
  const date = new Date(`${value}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export function buildDailyRegisterSession(input: {
  businessDate: string
  openingCash: number
  openedBy?: string
  now?: Date
}): DailyRegisterSession {
  if (!isValidBusinessDate(input.businessDate)) throw new Error("Choose a valid business date to open.")
  const openingCash = validateDailyRegisterMoney(input.openingCash, "Opening cash")
  const now = input.now ?? new Date()
  return {
    id: `REGISTER-${input.businessDate}`,
    businessDate: input.businessDate,
    openedAt: now.toISOString(),
    openedBy: (input.openedBy ?? "System").trim() || "System",
    openingCash,
    status: "OPEN",
  }
}

/** Close a day using the calculated drawer amount; an actual count is optional. */
export function closeDailyRegisterSession(input: {
  session: DailyRegisterSession
  summary: DailyRegisterSummary
  countedCash?: number
  closedBy?: string
  notes?: string
  now?: Date
}): DailyRegisterSession {
  if (input.session.status === "CLOSED") return input.session
  const expectedCash = roundMoney(input.summary.expectedCash)
  if (!Number.isFinite(expectedCash)) throw new Error("Expected closing cash must be a finite amount.")
  const countedCash = input.countedCash === undefined
    ? undefined
    : validateDailyRegisterMoney(input.countedCash, "Counted closing cash")
  const closedBy = (input.closedBy ?? "").trim()
  return {
    ...input.session,
    status: "CLOSED",
    closedAt: (input.now ?? new Date()).toISOString(),
    closedBy,
    expectedCash,
    ...(countedCash === undefined ? {} : {
      countedCash,
      cashDifference: roundMoney(countedCash - expectedCash),
    }),
    notes: (input.notes ?? "").trim(),
    summary: input.summary,
  }
}

/** Pick the most recent closing balance to carry into the next business date. */
export function getCarriedForwardCash(
  sessions: readonly DailyRegisterSession[],
  targetBusinessDate: string,
  fallback = 0,
): number {
  const prior = [...sessions]
    .filter((session) => session.businessDate < targetBusinessDate)
    .sort((a, b) => b.businessDate.localeCompare(a.businessDate))[0]
  if (!prior) return validateDailyRegisterMoney(fallback, "Opening cash")
  if (prior.countedCash !== undefined) return validateDailyRegisterMoney(prior.countedCash, "Previous counted closing cash")
  if (prior.expectedCash !== undefined) {
    // Physical opening cash cannot be negative. Carry a zero float forward when
    // the prior day's calculated drawer balance was negative, while retaining
    // the negative expected close and discrepancy in the closed day record.
    if (!Number.isFinite(prior.expectedCash)) return validateDailyRegisterMoney(fallback, "Opening cash")
    return validateDailyRegisterMoney(Math.max(0, prior.expectedCash), "Previous expected closing cash")
  }
  return validateDailyRegisterMoney(fallback, "Opening cash")
}
 
export type DailyRegisterActivity = {
  id: string
  type: "SALE" | "PURCHASE" | "CUSTOMER_PAYMENT" | "SUPPLIER_PAYMENT" | "REFUND" | "INCOME" | "EXPENSE"
  reference: string
  description: string
  method: string
  amount: number
  createdAt: string
  cashImpact: number
}

export function buildDailyRegisterActivity(input: {
  businessDate: string
  sales: readonly (RegisterSale & { id?: string; invoiceNumber?: string; customerName?: string })[]
  purchases?: readonly (RegisterPurchase & { id?: string; purchaseNumber?: string; supplierName?: string })[]
  customerPayments: readonly (DatedAmount & { id?: string; reference?: string; customerName?: string })[]
  returns: readonly (RegisterReturn & { id?: string; returnNumber?: string })[]
  supplierInvoices: readonly ({ id?: string; billNumber?: string; supplierName?: string; payments?: (DatedAmount & { id?: string; reference?: string })[] })[]
  cashMovements?: readonly DailyRegisterCashMovement[]
}): DailyRegisterActivity[] {
  const result: DailyRegisterActivity[] = []
  for (const sale of input.sales) {
    if (!occurredOn(sale.createdAt, input.businessDate)) continue
    result.push({
      id: sale.id ?? sale.invoiceNumber ?? `SALE-${sale.createdAt}`,
      type: "SALE",
      reference: sale.invoiceNumber ?? "Sale",
      description: sale.customerName ?? "POS sale",
      method: sale.paymentMethod,
      amount: sale.total,
      createdAt: sale.createdAt,
      cashImpact: sale.paymentMethod === "Cash" ? sale.total : 0,
    })
  }
  for (const purchase of input.purchases ?? []) {
    if (!occurredOn(purchase.createdAt, input.businessDate)) continue
    const method = purchase.settlementType ?? purchase.paymentMethod ?? "Not recorded"
    result.push({
      id: purchase.id ?? purchase.purchaseNumber ?? `PURCHASE-${purchase.createdAt}`,
      type: "PURCHASE",
      reference: purchase.purchaseNumber ?? "Purchase",
      description: purchase.supplierName ?? "Supplier purchase",
      method,
      amount: purchase.total,
      createdAt: purchase.createdAt,
      cashImpact: method === "Cash" ? -purchase.total : 0,
    })
  }
  for (const payment of input.customerPayments) {
    if (!occurredOn(payment.createdAt, input.businessDate)) continue
    result.push({
      id: payment.id ?? payment.reference ?? `CUSTOMER-PAY-${payment.createdAt}`,
      type: "CUSTOMER_PAYMENT",
      reference: payment.reference ?? "Customer collection",
      description: payment.customerName ?? "Customer payment",
      method: payment.method,
      amount: payment.amount,
      createdAt: payment.createdAt ?? input.businessDate,
      cashImpact: payment.method === "Cash" ? payment.amount : 0,
    })
  }
  for (const record of input.returns) {
    if (!occurredOn(record.createdAt, input.businessDate)) continue
    result.push({
      id: record.id ?? record.returnNumber ?? `REFUND-${record.createdAt}`,
      type: "REFUND",
      reference: record.returnNumber ?? "Sales return",
      description: "Sales refund",
      method: record.refundMethod,
      amount: record.refundTotal,
      createdAt: record.createdAt,
      cashImpact: record.refundMethod === "Cash" ? -record.refundTotal : 0,
    })
  }
  for (const invoice of input.supplierInvoices) {
    for (const payment of invoice.payments ?? []) {
      if (!occurredOn(payment.createdAt || payment.paymentDate, input.businessDate)) continue
      const createdAt = payment.createdAt || payment.paymentDate || input.businessDate
      result.push({
        id: payment.id ?? `${invoice.id ?? invoice.billNumber ?? "SUPPLIER"}-${createdAt}-${payment.amount}`,
        type: "SUPPLIER_PAYMENT",
        reference: payment.reference || invoice.billNumber || "Supplier payment",
        description: invoice.supplierName ?? "Supplier invoice settlement",
        method: payment.method,
        amount: payment.amount,
        createdAt,
        cashImpact: payment.method === "Cash" ? -payment.amount : 0,
      })
    }
  }
  for (const movement of input.cashMovements ?? []) {
    if (movement.businessDate !== input.businessDate) continue
    const method = movement.paymentMethod ?? "Cash"
    result.push({
      id: movement.id,
      type: movement.kind === "IN" ? "INCOME" : "EXPENSE",
      reference: movement.category,
      description: movement.note,
      method,
      amount: movement.amount,
      createdAt: movement.createdAt,
      cashImpact: method === "Cash" ? (movement.kind === "IN" ? movement.amount : -movement.amount) : 0,
    })
  }
  return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
