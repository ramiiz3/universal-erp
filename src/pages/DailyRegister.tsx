import { useMemo, useState } from "react"
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  Plus,
  Wallet,
} from "lucide-react"
import { useERP } from "../context/ERPContext"
import { createERPBackup, downloadJsonFile, validateERPBackup } from "../lib/erpBackup"
import { businessDays } from "../lib/businessDays"
import { useBusinessDate } from "../lib/useBusinessDate"
import type { PaymentMethod } from "../context/ERPContext"

function money(value: number) {
  return `AED ${value.toFixed(2)}`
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

export default function DailyRegister() {
  const today = useBusinessDate()
  const [date, select] = useState("")
  const businessDate = date || today
  return <Register key={businessDate} businessDate={businessDate} today={today}
    changeBusinessDate={d => select(d >= today || d.length !== 10 ? "" : d)} />
}

function Register({ businessDate, today, changeBusinessDate }: {
  businessDate: string; today: string; changeBusinessDate: (date: string) => void
}) {
  const erp = useERP()
  const days = useMemo(() => businessDays(erp, today, businessDate), [erp, today, businessDate])
  const day = days.find(item => item.date === businessDate)!
  const {
    saveOpeningCash,
    dailyRegisters,
    dailyCashMovements,
    addDailyCashMovement,
    saveDailyCashReconciliation,
    getDailyRegisterSummary,
  } = erp
  const initialRecord = day.record
  const [editedOpening, setOpeningCash] = useState<string>()
  const openingCash = editedOpening ?? String(day.summary.openingCash)
  const [movementMethod, setMovementMethod] = useState<PaymentMethod>("Cash")
  const [countedCash, setCountedCash] = useState(initialRecord?.countedCash === undefined ? "" : String(initialRecord.countedCash))
  const [reconciledBy, setReconciledBy] = useState(initialRecord?.closedBy ?? "")
  const [reconciliationNotes, setReconciliationNotes] = useState(initialRecord?.notes ?? "")
  const [movementKind, setMovementKind] = useState<"IN" | "OUT">("OUT")
  const [movementCategory, setMovementCategory] = useState("Expense")
  const [movementAmount, setMovementAmount] = useState("")
  const [movementNote, setMovementNote] = useState("")
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  const existingRecord = dailyRegisters.find((item) => item.businessDate === businessDate)
  const existingReconciliation = dailyRegisters.find(
    (item) => item.businessDate === businessDate && item.status === "CLOSED" && item.countedCash !== undefined,
  )
  const hasOpeningFloat = openingCash.trim() !== "" && Number.isFinite(Number(openingCash)) && Number(openingCash) >= 0
  const summary = editedOpening !== undefined && hasOpeningFloat ? getDailyRegisterSummary(businessDate, Number(openingCash)) : day.summary
  const selectedMovements = useMemo(
    () => dailyCashMovements.filter((item) => item.businessDate === businessDate),
    [dailyCashMovements, businessDate],
  )

  function saveFloat() {
    setError("")
    setSuccess("")
    try {
      if (!hasOpeningFloat) throw new Error("Enter a non-negative opening float.")
      saveOpeningCash(businessDate, Number(openingCash))
      setSuccess("Opening cash saved.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save opening cash.")
    }
  }

  function saveCashMovement() {
    setError("")
    setSuccess("")
    try {
      addDailyCashMovement({
        businessDate,
        kind: movementKind,
        method: movementMethod,
        category: movementCategory,
        amount: Number(movementAmount),
        note: movementNote,
      })
      setMovementAmount("")
      setMovementNote("")
      setSuccess("Entry saved for the selected date.")
    } catch (movementError) {
      setError(movementError instanceof Error ? movementError.message : "Could not record the cash movement.")
    }
  }

  function saveReconciliation() {
    setError("")
    setSuccess("")
    try {
      if (openingCash.trim() === "" || countedCash.trim() === "") {
        throw new Error("Enter both the opening cash float and the actual closing cash to reconcile the drawer.")
      }
      const saved = saveDailyCashReconciliation({
        businessDate,
        openingCash: Number(openingCash),
        countedCash: Number(countedCash),
        reconciledBy,
        notes: reconciliationNotes,
      })
      const difference = saved.cashDifference ?? 0
      setSuccess(
        difference === 0
          ? `Cash reconciled for ${businessDate}. The drawer matches the expected amount.`
          : `Cash reconciled for ${businessDate}. Difference: ${money(difference)}.`,
      )
    } catch (reconciliationError) {
      setError(reconciliationError instanceof Error ? reconciliationError.message : "Could not save the cash reconciliation.")
    }
  }

  function downloadBackupNow() {
    setError("")
    try {
      const backup = validateERPBackup(createERPBackup(localStorage))
      downloadJsonFile(`zaky-pharmacy-backup-${businessDate}.json`, backup)
      setSuccess("Full ERP backup downloaded. Copy it to a separate drive or secure cloud folder.")
    } catch (backupError) {
      setError(backupError instanceof Error ? backupError.message : "Could not download the ERP backup.")
    }
  }



  return (
    <section className="min-h-full bg-slate-50 p-4 text-slate-900 dark:bg-[#0b120e] dark:text-slate-100 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-6 w-6 text-emerald-600" />
              <h1 className="text-2xl font-semibold tracking-tight">Daily Summary &amp; Cash Reconciliation</h1>
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              At midnight Dubai time the next day opens with the last counted cash, or the expected balance if no count was saved.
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
              <h2 className="font-semibold">Daily activity · {day.status}</h2>
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Choose a day to review sales, purchases, payments, expenses and other income.</p>
          </div>
          <label className="block text-sm font-medium">
            Business date
            <input type="date" value={businessDate} max={today} onChange={(event) => changeBusinessDate(event.target.value)} className="mt-1 h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-emerald-950 p-5 text-white md:grid-cols-4">
          {([
            ["Opening cash", summary.openingCash],
            ["Cash received", summary.sales.cash + summary.customerCollections.cash + summary.otherCashIn],
            ["Cash paid out", summary.supplierPayments.cash + summary.refunds.cash + summary.otherCashOut],
            ["Expected close", summary.expectedCash],
          ] as const).map(([label,value]) => <div key={label}><p className="text-xs text-emerald-100">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
        </div>
        {day.stale && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Cash activity changed after the last count. Recount the drawer to confirm the closing balance.</p>}
        {summary.expectedCash < 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Negative expected cash. Check the opening float and any unrecorded deposits.</p>}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2 font-semibold">Purchases and consignment</h2>
            <Metric label="Cash purchases" value={day.cash} />
            <Metric label="Card purchases" value={day.card} />
            <Metric label="Credit purchases" value={day.credit} />
            <Metric label="Consignment received at cost" value={day.consignment} />
            {!!day.legacy && <Metric label="Earlier receipts without payment type" value={day.legacy} />}
            <Metric label="Supplier returns · credit notes" value={day.supplierCredits} />
            <Metric label="Consignment cost accrued from sales less returns" value={day.accrued} strong />
            {day.accruals.length > 0 && <details className="mt-2 text-sm">
              <summary className="cursor-pointer font-medium">Consignment sales and returns ({day.accruals.length})</summary>
              {day.accruals.map((entry, index) => <Metric key={index} label={entry.supplier + " · " + entry.reference} value={entry.amount} />)}
            </details>}
            <p className="mt-2 text-xs text-slate-500">Cash and card purchases are included in supplier payments once. Consignment is payable as sold.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2 font-semibold">Income and expenses</h2>
            <Metric label="Sales less refunds" value={summary.sales.total - summary.refunds.total} />
            <Metric label="Other income · all methods" value={day.income} />
            <Metric label="Expenses · all methods" value={day.expenses} />
            <Metric label="Other cash in (including cash income)" value={summary.otherCashIn} />
            <Metric label="Other cash out (including cash expenses)" value={summary.otherCashOut} />
            <Metric label="Net cash movement" value={summary.expectedCash - summary.openingCash} strong />
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2 font-semibold">Sales · {formatBusinessDate(businessDate)}</h2>
            <Metric label={`Sales transactions (${summary.salesCount})`} value={summary.sales.total} strong />
            <Metric label="Cash sales" value={summary.sales.cash} />
            <Metric label="Card sales" value={summary.sales.card} />
            <Metric label="Bank transfer sales" value={summary.sales.bankTransfer} />
            <Metric label="Credit sales" value={summary.sales.credit} />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2 font-semibold">Other payments · {formatBusinessDate(businessDate)}</h2>
            <Metric label="Customer collections · cash" value={summary.customerCollections.cash} />
            <Metric label="Customer collections · card" value={summary.customerCollections.card} />
            <Metric label="Customer collections · bank" value={summary.customerCollections.bankTransfer} />
            <Metric label="Sales refunds · cash" value={summary.refunds.cash} />
            <Metric label="Sales refunds · card" value={summary.refunds.card} />
            <Metric label="Sales refunds · bank" value={summary.refunds.bankTransfer} />
            <Metric label="Supplier payments · cash" value={summary.supplierPayments.cash} />
            <Metric label="Supplier payments · card" value={summary.supplierPayments.card} />
            <Metric label="Supplier payments · bank" value={summary.supplierPayments.bankTransfer} />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold">Opening and closing cash</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Confirm the opening float if it differs from the carried balance. Count the drawer at closing to record any difference.
            </p>
            {existingReconciliation && !day.stale && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4" />
                Reconciled · Difference {money(existingReconciliation.cashDifference ?? 0)}
              </div>
            )}
            {existingRecord?.status === "OPEN" && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                Opening cash saved. Enter the physical count when the day ends.
              </p>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Opening cash float (AED)
                <input type="number" min="0" step="0.01" value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} placeholder="Amount at start of day" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="text-sm font-medium">Actual cash counted (AED)
                <input type="number" min="0" step="0.01" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} placeholder="Amount counted at end" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
              </label>
            </div>
            {!existingReconciliation && <button type="button" onClick={saveFloat} className="mt-3 rounded-lg border border-emerald-600 px-3 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">Save opening cash</button>}
            {hasOpeningFloat && (
              <div className="mt-3 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Expected cash in drawer</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{money(summary.expectedCash)}</p>
              </div>
            )}
            <label className="mt-3 block text-sm font-medium">Reconciled by (optional)
              <input value={reconciledBy} onChange={(event) => setReconciledBy(event.target.value)} placeholder="Cashier or manager" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </label>
            <label className="mt-3 block text-sm font-medium">Notes (optional)
              <textarea value={reconciliationNotes} onChange={(event) => setReconciliationNotes(event.target.value)} rows={2} placeholder="Explain any shortage, surplus or adjustment" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </label>
            <button type="button" onClick={saveReconciliation} className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">
              {existingReconciliation ? "Update closing count" : "Save closing count"}
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold">Record income or expense</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Record only additional entries here. Sales, collections, refunds and supplier payments appear automatically. Only cash affects the drawer. Credit entries are informational.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setMovementKind("IN"); setMovementCategory("Income") }} className={`h-10 rounded-lg border text-sm font-semibold ${movementKind === "IN" ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"}`}>Money in</button>
              <button type="button" onClick={() => { setMovementKind("OUT"); setMovementCategory("Expense") }} className={`h-10 rounded-lg border text-sm font-semibold ${movementKind === "OUT" ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"}`}>Money out</button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Category
                <select value={movementCategory} onChange={(event) => setMovementCategory(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
                  {movementKind === "IN" ? <option>Income</option> : <option>Expense</option>}<option>Cash deposit</option><option>Owner cash movement</option><option>Other</option>
                </select>
              </label>
              <label className="text-sm font-medium">Amount (AED)
                <input type="number" min="0.01" step="0.01" value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)} placeholder="0.00" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
              </label>
            </div>
            <label className="mt-3 block text-sm font-medium">Payment method
              <select value={movementMethod} onChange={e=>setMovementMethod(e.target.value as PaymentMethod)} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 dark:bg-slate-950">
                <option>Cash</option><option>Card</option><option>Bank Transfer</option><option>Credit</option>
              </select>
            </label>
            <label className="mt-3 block text-sm font-medium">Reason / note
              <input value={movementNote} onChange={(event) => setMovementNote(event.target.value)} placeholder="What was this cash movement for?" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </label>
            <button type="button" onClick={saveCashMovement} className="mt-3 inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              <Plus className="h-4 w-4" /> Save entry
            </button>
            {selectedMovements.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <h3 className="mb-2 text-sm font-semibold">Movements · {formatBusinessDate(businessDate)}</h3>
                {selectedMovements.map((item) => (
                  <div key={item.id} className="flex justify-between gap-3 py-1.5 text-sm">
                    <span className="text-slate-600 dark:text-slate-300">{item.category} · {item.method ?? "Cash"} · {item.note}</span>
                    <span className={item.kind === "IN" ? "font-semibold text-emerald-700" : "font-semibold text-red-700"}>{item.kind === "IN" ? "+" : "−"} {money(item.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 font-semibold">Daily opening and closing history</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
              <thead><tr>{["Dubai date", "Status", "Opening", "Sales", "Expected", "Counted", "Difference"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
              <tbody>{days.map(row => <tr key={row.date} className="border-t border-slate-200 dark:border-slate-800">
                <td className="p-2"><button type="button" onClick={()=>changeBusinessDate(row.date)} className="font-semibold text-emerald-700 underline dark:text-emerald-300">{row.date}</button></td>
                <td className="p-2">{row.status}</td>
                {[row.summary.openingCash, row.summary.sales.total, row.summary.expectedCash, row.record?.countedCash,
                  row.record?.countedCash === undefined ? undefined : row.record.countedCash - row.summary.expectedCash].map((value,i)=>
                  <td key={i} className="p-2">{value === undefined ? "—" : money(value)}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/20">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="text-sm text-amber-900 dark:text-amber-200">
              <p className="font-semibold">Protect your pharmacy records</p>
              <p className="mt-1">A cash reconciliation does not delete or lock transactions. A full backup can be downloaded at any time. Keep backup copies in a separate drive or secure cloud folder.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
