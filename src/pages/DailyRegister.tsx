import { useEffect, useMemo, useState } from "react"
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  Plus,
  Wallet,
} from "lucide-react"
import { useERP, type PaymentMethod } from "../context/ERPContext"
import { createERPBackup, downloadJsonFile, validateERPBackup } from "../lib/erpBackup"
import { getBusinessDate, type DailyRegisterSession } from "../lib/dailyRegister"

function money(value: number) {
  return \`AED \${value.toFixed(2)}\`
}

function formatBusinessDate(value: string) {
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(year, month - 1, day)
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}

function Metric({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2.5 last:border-0 dark:border-slate-800">
      <span className={strong ? "text-sm font-semibold text-slate-900 dark:text-white" : "text-sm text-slate-600 dark:text-slate-300"}>{label}</span>
      <span className={strong ? "text-sm font-bold text-slate-900 dark:text-white tabular-nums" : "text-sm font-medium text-slate-700 dark:text-slate-200 tabular-nums"}>{money(value)}</span>
    </div>
  )
}

const movementMethods: PaymentMethod[] = ["Cash", "Card", "Bank Transfer", "Credit"]

export default function DailyRegister() {
  const {
    dailyRegisters,
    addDailyCashMovement,
    ensureDailyRegisterOpen,
    closeDailyRegister,
    setDailyRegisterOpeningCash,
    getDailyRegisterSummary,
    getDailyRegisterActivity,
  } = useERP()

  const [clock, setClock] = useState(() => Date.now())
  const today = getBusinessDate(new Date(clock))
  const initialRecord = dailyRegisters.find((item) => item.businessDate === today)
  const [businessDate, setBusinessDate] = useState(today)
  const [followsToday, setFollowsToday] = useState(true)
  const [openingCash, setOpeningCash] = useState(initialRecord ? String(initialRecord.openingCash) : "0")
  const [countedCash, setCountedCash] = useState(initialRecord?.countedCash === undefined ? "" : String(initialRecord.countedCash))
  const [reconciledBy, setReconciledBy] = useState(initialRecord?.closedBy ?? "")
  const [reconciliationNotes, setReconciliationNotes] = useState(initialRecord?.notes ?? "")
  const [movementKind, setMovementKind] = useState<"IN" | "OUT">("OUT")
  const [movementCategory, setMovementCategory] = useState("Expense")
  const [movementPaymentMethod, setMovementPaymentMethod] = useState<PaymentMethod>("Cash")
  const [movementAmount, setMovementAmount] = useState("")
  const [movementNote, setMovementNote] = useState("")
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  useEffect(() => {
    const intervalId = window.setInterval(() => setClock(Date.now()), 30_000)
    return () => window.clearInterval(intervalId)
  }, [])

  useEffect(() => {
    if (!followsToday) return
    setBusinessDate(today)
    const record = dailyRegisters.find((item) => item.businessDate === today)
    setOpeningCash(record ? String(record.openingCash) : "0")
    setCountedCash(record?.countedCash === undefined ? "" : String(record.countedCash))
    setReconciledBy(record?.closedBy ?? "")
    setReconciliationNotes(record?.notes ?? "")
  }, [today, followsToday, dailyRegisters])

  const existingRecord = dailyRegisters.find((item) => item.businessDate === businessDate)
  const isClosed = existingRecord?.status === "CLOSED"
  const hasOpeningFloat = openingCash.trim() !== "" && Number.isFinite(Number(openingCash)) && Number(openingCash) >= 0
  const summary = getDailyRegisterSummary(businessDate, existingRecord?.openingCash ?? (hasOpeningFloat ? Number(openingCash) : 0))
  const activities = useMemo(() => getDailyRegisterActivity(businessDate), [getDailyRegisterActivity, businessDate])
  const activityTotals = useMemo(() => activities.reduce((total, activity) => {
    total.cashImpact += activity.cashImpact
    total.income += activity.type === "INCOME" ? activity.amount : 0
    total.expenses += activity.type === "EXPENSE" ? activity.amount : 0
    return total
  }, { cashImpact: 0, income: 0, expenses: 0 }), [activities])
  const recentRecords = [...dailyRegisters].sort((a, b) => b.businessDate.localeCompare(a.businessDate))

  function changeBusinessDate(nextDate: string) {
    setBusinessDate(nextDate)
    setFollowsToday(nextDate === today)
    const record = dailyRegisters.find((item) => item.businessDate === nextDate)
    setOpeningCash(record ? String(record.openingCash) : "0")
    setCountedCash(record?.countedCash === undefined ? "" : String(record.countedCash))
    setReconciledBy(record?.closedBy ?? "")
    setReconciliationNotes(record?.notes ?? "")
    setError("")
    setSuccess("")
  }

  function openDay() {
    setError("")
    setSuccess("")
    try {
      const opened = ensureDailyRegisterOpen(businessDate, reconciledBy || "System")
      setOpeningCash(String(opened.openingCash))
      setSuccess(\`Register opened for \${businessDate}.\`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the register.")
    }
  }

  function saveOpeningFloat() {
    setError("")
    setSuccess("")
    try {
      const opened = setDailyRegisterOpeningCash({
        businessDate,
        openingCash: Number(openingCash),
        openedBy: reconciledBy || "System",
      })
      setOpeningCash(String(opened.openingCash))
      setSuccess(\`Opening float saved: \${money(opened.openingCash)}.\`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the opening float.")
    }
  }

  function saveCashMovement() {
    setError("")
    setSuccess("")
    try {
      addDailyCashMovement({
        businessDate,
        kind: movementKind,
        category: movementCategory,
        amount: Number(movementAmount),
        note: movementNote,
        paymentMethod: movementPaymentMethod,
      })
      setMovementAmount("")
      setMovementNote("")
      setSuccess(\`\${movementKind === "IN" ? "Income" : "Expense"} recorded for the selected date.\`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not record the movement.")
    }
  }

  function closeDay() {
    setError("")
    setSuccess("")
    try {
      const saved = closeDailyRegister({
        businessDate,
        countedCash: countedCash.trim() === "" ? undefined : Number(countedCash),
        closedBy: reconciledBy,
        notes: reconciliationNotes,
      })
      setCountedCash(saved.countedCash === undefined ? "" : String(saved.countedCash))
      setSuccess(
        saved.countedCash === undefined
          ? \`Day closed. Expected closing cash: \${money(saved.expectedCash ?? summary.expectedCash)}.\`
          : \`Day closed. Cash difference: \${money(saved.cashDifference ?? 0)}.\`,
      )
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not close the day.")
    }
  }

  function downloadBackupNow() {
    setError("")
    try {
      const backup = validateERPBackup(createERPBackup(localStorage))
      downloadJsonFile(\`zaky-pharmacy-backup-\${businessDate}.json\`, backup)
      setSuccess("Full ERP backup downloaded. Copy it to a separate drive or secure cloud folder.")
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not download the ERP backup.")
    }
  }

  return (
    <section className="min-h-full bg-slate-50 p-4 text-slate-900 dark:bg-[#0b120e] dark:text-slate-100 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-6 w-6 text-emerald-600" />
              <h1 className="text-2xl font-semibold tracking-tight">Daily Operations &amp; Cash Register</h1>
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              The ERP opens each Dubai business day automatically, captures sales and purchases, and carries the closing balance into the next day.
            </p>
          </div>
          <button type="button" onClick={downloadBackupNow} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <Download className="h-4 w-4" /> Download full backup
          </button>
        </header>

        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        {success && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-emerald-600" />
              <h2 className="font-semibold">Daily activity</h2>
              {isClosed
                ? <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">CLOSED</span>
                : <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">OPEN</span>}
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Every sale, purchase, refund, collection, supplier payment, income and expense is shown for the selected date.</p>
          </div>
          <label className="block text-sm font-medium">
            Business date
            <input type="date" value={businessDate} max={today} onChange={(event) => changeBusinessDate(event.target.value)} className="mt-1 h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sales</p>
            <p className="mt-2 text-xl font-bold">{money(summary.sales.total)}</p>
            <p className="mt-1 text-xs text-slate-500">{summary.salesCount} transactions</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Purchases received</p>
            <p className="mt-2 text-xl font-bold">{money(summary.purchases.total)}</p>
            <p className="mt-1 text-xs text-slate-500">Cash, card, credit and consignment</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Other income</p>
            <p className="mt-2 text-xl font-bold text-emerald-700">{money(summary.otherIncome.total)}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Other expenses</p>
            <p className="mt-2 text-xl font-bold text-red-700">{money(summary.otherExpenses.total)}</p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2 font-semibold">Sales by payment method</h2>
            <Metric label="Cash" value={summary.sales.cash} />
            <Metric label="Card" value={summary.sales.card} />
            <Metric label="Bank transfer" value={summary.sales.bankTransfer} />
            <Metric label="Credit" value={summary.sales.credit} />
            <Metric label="Customer collections · all methods" value={summary.customerCollections.total} />
            <Metric label="Refunds · all methods" value={summary.refunds.total} />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2 font-semibold">Purchases &amp; supplier payments</h2>
            <Metric label="Purchases · cash" value={summary.purchases.cash} />
            <Metric label="Purchases · card" value={summary.purchases.card} />
            <Metric label="Purchases · credit" value={summary.purchases.credit} />
            <Metric label="Purchases · consignment" value={summary.purchases.consignment} />
            <Metric label="Purchases · legacy / unspecified" value={summary.purchases.unspecified} />
            <Metric label="Supplier payments made today" value={summary.supplierPayments.total} strong />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Opening &amp; closing register</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Expected closing cash is calculated automatically. A physical count is optional, but recommended before closing.</p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-slate-500">Expected closing cash</p>
              <p className="text-2xl font-bold tabular-nums">{money(existingRecord?.expectedCash ?? summary.expectedCash)}</p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium">Opening float (AED)
              <input type="number" min="0" step="0.01" value={openingCash} disabled={isClosed} onChange={(event) => setOpeningCash(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-800" />
            </label>
            <label className="text-sm font-medium">Physical closing cash (optional)
              <input type="number" min="0" step="0.01" value={countedCash} disabled={isClosed} onChange={(event) => setCountedCash(event.target.value)} placeholder="Count drawer before close" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-800" />
            </label>
            <label className="text-sm font-medium">Responsible person
              <input value={reconciledBy} disabled={isClosed} onChange={(event) => setReconciledBy(event.target.value)} placeholder="Cashier / manager" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-800" />
            </label>
            <label className="text-sm font-medium">Closing notes
              <input value={reconciliationNotes} disabled={isClosed} onChange={(event) => setReconciliationNotes(event.target.value)} placeholder="Short note, if required" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-800" />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {!existingRecord && <button type="button" onClick={openDay} className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold">Open day</button>}
            {!isClosed && <button type="button" onClick={saveOpeningFloat} disabled={!hasOpeningFloat || activities.length > 0} className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold disabled:opacity-40">Save opening float</button>}
            {!isClosed && <button type="button" onClick={closeDay} className="h-10 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">Close day</button>}
            {isClosed && <span className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"><CheckCircle2 className="h-4 w-4" /> Closed {existingRecord.closedAt ? new Date(existingRecord.closedAt).toLocaleString() : ""}</span>}
          </div>
          {existingRecord?.countedCash !== undefined && (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Cash difference: <strong>{money(existingRecord.cashDifference ?? 0)}</strong></p>
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold">Record other income or expense</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Record non-sales income, overheads, petty cash, deposits and owner cash movements here. POS, purchase and supplier payments are added automatically.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" disabled={isClosed} onClick={() => setMovementKind("IN")} className={\`h-10 rounded-lg border text-sm font-semibold disabled:opacity-40 \${movementKind === "IN" ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"}\`}>Income received</button>
              <button type="button" disabled={isClosed} onClick={() => setMovementKind("OUT")} className={\`h-10 rounded-lg border text-sm font-semibold disabled:opacity-40 \${movementKind === "OUT" ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"}\`}>Expense paid</button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Category
                <select value={movementCategory} disabled={isClosed} onChange={(event) => setMovementCategory(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950">
                  <option>Expense</option><option>Petty cash</option><option>Utilities</option><option>Rent</option><option>Salary</option><option>Cash deposit</option><option>Owner cash movement</option><option>Other income</option><option>Other</option>
                </select>
              </label>
              <label className="text-sm font-medium">Payment method
                <select value={movementPaymentMethod} disabled={isClosed} onChange={(event) => setMovementPaymentMethod(event.target.value as PaymentMethod)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950">
                  {movementMethods.map((method) => <option key={method}>{method}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium">Amount (AED)
                <input type="number" min="0.01" step="0.01" value={movementAmount} disabled={isClosed} onChange={(event) => setMovementAmount(event.target.value)} placeholder="0.00" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="text-sm font-medium">Description / note
                <input value={movementNote} disabled={isClosed} onChange={(event) => setMovementNote(event.target.value)} placeholder="What was the transaction for?" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950" />
              </label>
            </div>
            <button type="button" disabled={isClosed} onClick={saveCashMovement} className="mt-3 inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800">
              <Plus className="h-4 w-4" /> Record {movementKind === "IN" ? "income" : "expense"}
            </button>
            <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Metric label="Cash effect from all recorded transactions" value={summary.expectedCash - summary.openingCash} strong />
              <Metric label="Other income recorded" value={activityTotals.income} />
              <Metric label="Other expenses recorded" value={activityTotals.expenses} />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold">Daily cash movement</h2>
            <Metric label="Opening cash" value={summary.openingCash} />
            <Metric label="Cash sales" value={summary.sales.cash} />
            <Metric label="Cash customer collections" value={summary.customerCollections.cash} />
            <Metric label="Cash income" value={summary.otherIncome.cash} />
            <Metric label="Cash purchases" value={summary.purchases.cash} />
            <Metric label="Cash supplier payments" value={summary.supplierPayments.cash} />
            <Metric label="Cash refunds" value={summary.refunds.cash} />
            <Metric label="Cash expenses" value={summary.otherExpenses.cash} />
            <div className="mt-3 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Expected closing cash in drawer</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{money(summary.expectedCash)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Complete transaction log · {formatBusinessDate(businessDate)}</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{activities.length} recorded financial activities for this date.</p>
            </div>
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Net drawer movement: {money(activityTotals.cashImpact)}</span>
          </div>
          {activities.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No transactions recorded for this date yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800"><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Reference / details</th><th className="py-2 pr-3">Method</th><th className="py-2 pr-3 text-right">Amount</th><th className="py-2 text-right">Cash impact</th></tr></thead>
                <tbody>
                  {activities.map((activity) => (
                    <tr key={activity.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="py-2.5 pr-3 tabular-nums">{new Date(activity.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td>
                      <td className="py-2.5 pr-3">{activity.type.replaceAll("_", " ")}</td>
                      <td className="py-2.5 pr-3"><span className="font-medium">{activity.reference}</span><span className="block text-xs text-slate-500">{activity.description}</span></td>
                      <td className="py-2.5 pr-3">{activity.method}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{money(activity.amount)}</td>
                      <td className={\`py-2.5 text-right tabular-nums \${activity.cashImpact < 0 ? "text-red-700" : activity.cashImpact > 0 ? "text-emerald-700" : "text-slate-500"}\`}>{activity.cashImpact === 0 ? "—" : \`\${activity.cashImpact > 0 ? "+" : "−"}\${money(Math.abs(activity.cashImpact))}\`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 font-semibold">Daily register history</h2>
          {recentRecords.length === 0 ? (
            <p className="text-sm text-slate-500">The current business day will appear here automatically.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800"><th className="py-2 pr-3">Business date</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3 text-right">Opening cash</th><th className="py-2 pr-3 text-right">Sales</th><th className="py-2 pr-3 text-right">Purchases</th><th className="py-2 pr-3 text-right">Expected close</th><th className="py-2 text-right">Counted cash</th></tr></thead>
                <tbody>
                  {recentRecords.map((item: DailyRegisterSession) => {
                    const rowSummary = getDailyRegisterSummary(item.businessDate, item.openingCash)
                    return (
                      <tr key={item.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                        <td className="py-3 pr-3"><button type="button" onClick={() => changeBusinessDate(item.businessDate)} className="font-medium text-emerald-700 hover:underline">{item.businessDate}</button></td>
                        <td className="py-3 pr-3"><span className={\`rounded-full px-2 py-1 text-xs font-semibold \${item.status === "CLOSED" ? "bg-slate-100 text-slate-700" : "bg-emerald-100 text-emerald-800"}\`}>{item.status}</span></td>
                        <td className="py-3 pr-3 text-right tabular-nums">{money(item.openingCash)}</td>
                        <td className="py-3 pr-3 text-right tabular-nums">{money(rowSummary.sales.total)}</td>
                        <td className="py-3 pr-3 text-right tabular-nums">{money(rowSummary.purchases.total)}</td>
                        <td className="py-3 pr-3 text-right tabular-nums">{money(item.expectedCash ?? rowSummary.expectedCash)}</td>
                        <td className="py-3 text-right tabular-nums">{item.countedCash === undefined ? "—" : money(item.countedCash)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/20">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="text-sm text-amber-900 dark:text-amber-200">
              <p className="font-semibold">Physical cash still requires a real count</p>
              <p className="mt-1">All recorded ERP activity is totalled automatically. The system cannot observe cash in the drawer, so the manager should enter an actual count at closing when available. If no count is entered, the expected ERP balance carries forward.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
