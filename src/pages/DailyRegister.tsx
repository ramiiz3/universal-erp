import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, CalendarDays, CheckCircle2, Download, Plus, Wallet } from "lucide-react"
import { useERP } from "../context/ERPContext"
import { createERPBackup, downloadJsonFile, validateERPBackup } from "../lib/erpBackup"
import { getBusinessDate, type DailyRegisterActivity, type DailyRegisterSession } from "../lib/dailyRegister"

function money(value: number) { return `AED ${value.toFixed(2)}` }
function formatBusinessDate(value: string) {
  const [year, month, day] = value.split("-").map(Number)
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}
function Metric({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2.5 last:border-0 dark:border-slate-800">
    <span className={strong ? "text-sm font-semibold text-slate-900 dark:text-white" : "text-sm text-slate-600 dark:text-slate-300"}>{label}</span>
    <span className={strong ? "text-sm font-bold text-slate-900 dark:text-white tabular-nums" : "text-sm font-medium text-slate-700 dark:text-slate-200 tabular-nums"}>{money(value)}</span>
  </div>
}
const activityLabels: Record<DailyRegisterActivity["type"], string> = {
  SALE: "Sale", PURCHASE: "Purchase", CUSTOMER_PAYMENT: "Customer collection",
  SUPPLIER_PAYMENT: "Supplier payment", REFUND: "Refund", INCOME: "Other income", EXPENSE: "Expense",
}

export default function DailyRegister() {
  const {
    dailyRegisters, addDailyCashMovement, ensureDailyRegisterOpen, closeDailyRegister,
    setDailyRegisterOpeningCash, getDailyRegisterSummary, getDailyRegisterActivity,
  } = useERP()
  const [today, setToday] = useState(getBusinessDate)
  const [businessDate, setBusinessDate] = useState(today)
  const lastToday = useRef(today)
  const [openingDraft, setOpeningDraft] = useState("")
  const [countedCash, setCountedCash] = useState("")
  const [closedBy, setClosedBy] = useState("")
  const [closingNotes, setClosingNotes] = useState("")
  const [movementKind, setMovementKind] = useState<"IN" | "OUT">("OUT")
  const [movementCategory, setMovementCategory] = useState("Operating expense")
  const [movementAmount, setMovementAmount] = useState("")
  const [movementNote, setMovementNote] = useState("")
  const [movementMethod, setMovementMethod] = useState<"Cash" | "Card" | "Bank Transfer" | "Credit">("Cash")
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  useEffect(() => {
    const id = window.setInterval(() => setToday(getBusinessDate()), 15_000)
    return () => window.clearInterval(id)
  }, [])
  useEffect(() => {
    setBusinessDate(current => current === lastToday.current ? today : current)
    lastToday.current = today
  }, [today])

  const record = dailyRegisters.find(item => item.businessDate === businessDate)
  const isToday = businessDate === today
  const isOpen = record?.status === "OPEN"
  const openingCash = record?.openingCash ?? 0
  const activity = useMemo(() => getDailyRegisterActivity(businessDate), [getDailyRegisterActivity, businessDate, dailyRegisters])
  const summary = getDailyRegisterSummary(businessDate, openingCash)
  const canEditOpening = isToday && isOpen && activity.length === 0
  const canPost = isToday && isOpen

  useEffect(() => {
    setOpeningDraft(record ? String(record.openingCash) : "")
    setCountedCash(record?.countedCash === undefined ? "" : String(record.countedCash))
    setClosedBy(record?.closedBy ?? "")
    setClosingNotes(record?.notes ?? "")
  }, [businessDate, record?.id, record?.openingCash, record?.countedCash, record?.closedAt])

  function chooseDate(value: string) {
    setBusinessDate(value)
    setError("")
    setSuccess("")
  }
  function saveOpening() {
    setError(""); setSuccess("")
    try {
      if (openingDraft.trim() === "") throw new Error("Enter the opening cash float.")
      const saved = setDailyRegisterOpeningCash({ businessDate, openingCash: Number(openingDraft), openedBy: "Opening float update" })
      setSuccess(`Opening float saved: ${money(saved.openingCash)}.`)
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save opening float.") }
  }
  function saveMovement() {
    setError(""); setSuccess("")
    try {
      addDailyCashMovement({ businessDate, kind: movementKind, category: movementCategory, amount: Number(movementAmount), note: movementNote, paymentMethod: movementMethod })
      setMovementAmount(""); setMovementNote("")
      setSuccess(`${movementKind === "IN" ? "Income" : "Expense"} recorded.`)
    } catch (e) { setError(e instanceof Error ? e.message : "Could not record movement.") }
  }
  function closeDay() {
    setError(""); setSuccess("")
    try {
      const saved = closeDailyRegister({ businessDate, ...(countedCash.trim() === "" ? {} : { countedCash: Number(countedCash) }), closedBy, notes: closingNotes })
      setSuccess(saved.countedCash === undefined
        ? `Day closed. Expected cash ${money(saved.expectedCash ?? summary.expectedCash)} will carry forward.`
        : `Day closed. Cash difference: ${money(saved.cashDifference ?? 0)}.`)
    } catch (e) { setError(e instanceof Error ? e.message : "Could not close the day.") }
  }
  function downloadBackup() {
    setError("")
    try {
      const backup = validateERPBackup(createERPBackup(localStorage))
      downloadJsonFile(`universal-erp-backup-${businessDate}.json`, backup)
      setSuccess("Full ERP backup downloaded. Keep a copy outside this device.")
    } catch (e) { setError(e instanceof Error ? e.message : "Could not download the backup.") }
  }

  const history = [...dailyRegisters].sort((a,b) => b.businessDate.localeCompare(a.businessDate))
  const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"

  return <section className="min-h-full bg-slate-50 p-4 text-slate-900 dark:bg-[#0b120e] dark:text-slate-100 md:p-6">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="flex items-center gap-2"><Wallet className="h-6 w-6 text-emerald-600"/><h1 className="text-2xl font-semibold tracking-tight">Daily Operations &amp; Cash Register</h1></div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Sales, purchases, collections, supplier payments, income and expenses are grouped automatically by business date.</p></div>
        <button type="button" onClick={downloadBackup} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"><Download className="h-4 w-4"/> Download full backup</button>
      </header>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {success && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

      <div className={`flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div><div className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-emerald-600"/><h2 className="font-semibold">Business day · {formatBusinessDate(businessDate)}</h2></div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{isToday ? "Today's register. The new day opens automatically after midnight." : "Historical day view. Previous business days are read-only."}</p></div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm font-medium">Business date<input type="date" value={businessDate} max={today} onChange={e => chooseDate(e.target.value)} className="mt-1 h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"/></label>
          {isToday && <span className={isOpen ? "rounded-full bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" : "rounded-full bg-slate-200 px-3 py-2 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"}>{isOpen ? "DAY OPEN" : record?.status === "CLOSED" ? "DAY CLOSED" : "OPENING…"}</span>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={card}><h2 className="mb-2 font-semibold">Sales · {formatBusinessDate(businessDate)}</h2>
          <Metric label="Total sales" value={summary.sales.total} strong/><Metric label="Cash sales" value={summary.sales.cash}/><Metric label="Card sales" value={summary.sales.card}/><Metric label="Bank transfer sales" value={summary.sales.bankTransfer}/><Metric label="Credit sales" value={summary.sales.credit}/></div>
        <div className={card}><h2 className="mb-2 font-semibold">Purchases · {formatBusinessDate(businessDate)}</h2>
          <Metric label="Total goods received" value={summary.purchases.total} strong/><Metric label="Cash purchases" value={summary.purchases.cash}/><Metric label="Card purchases" value={summary.purchases.card}/><Metric label="Credit purchases / payable" value={summary.purchases.credit}/><Metric label="Consignment stock received" value={summary.purchases.consignment}/>
          {summary.purchases.unspecified > 0 && <Metric label="Legacy · settlement not recorded" value={summary.purchases.unspecified}/>}</div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={card}><h2 className="mb-2 font-semibold">Collections, refunds &amp; supplier payments</h2>
          <Metric label="Customer collections · cash" value={summary.customerCollections.cash}/><Metric label="Customer collections · card / bank" value={summary.customerCollections.card + summary.customerCollections.bankTransfer}/>
          <Metric label="Sales refunds · cash" value={summary.refunds.cash}/><Metric label="Sales refunds · card / bank" value={summary.refunds.card + summary.refunds.bankTransfer}/>
          <Metric label="Supplier payments · cash" value={summary.supplierPayments.cash}/><Metric label="Supplier payments · card / bank" value={summary.supplierPayments.card + summary.supplierPayments.bankTransfer}/></div>
        <div className={card}><h2 className="mb-2 font-semibold">Other income &amp; expenses</h2>
          <Metric label="Other income · cash" value={summary.otherIncome.cash}/><Metric label="Other income · card / bank" value={summary.otherIncome.card + summary.otherIncome.bankTransfer}/><Metric label="Other income · credit" value={summary.otherIncome.credit}/>
          <Metric label="Expenses · cash" value={summary.otherExpenses.cash}/><Metric label="Expenses · card / bank" value={summary.otherExpenses.card + summary.otherExpenses.bankTransfer}/><Metric label="Expenses · credit" value={summary.otherExpenses.credit}/></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={card}><h2 className="font-semibold">Opening cash float</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Opening cash carries forward from the previous day's physical count, or the expected closing cash when no count was entered.</p>
          <div className="mt-4 rounded-xl bg-slate-100 p-4 dark:bg-slate-800"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Opening balance</p><p className="mt-1 text-2xl font-bold tabular-nums">{money(openingCash)}</p></div>
          {canEditOpening && <div className="mt-3"><label className="block text-sm font-medium">Physical opening float (AED)<input type="number" min="0" step="0.01" value={openingDraft} onChange={e => setOpeningDraft(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"/></label><button type="button" onClick={saveOpening} className="mt-3 h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold dark:border-slate-700">Save opening float</button></div>}
          <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800"><Metric label="Expected closing cash" value={summary.expectedCash} strong/>{record?.countedCash !== undefined && <Metric label="Actual counted cash" value={record.countedCash}/ >}{record?.cashDifference !== undefined && <Metric label="Cash difference" value={record.cashDifference}/>}</div>
        </div>
        <div className={card}><h2 className="font-semibold">Record other income or expense</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Record rent, utilities, salary, petty cash, owner funds, other income or expenses that are not already recorded elsewhere.</p>
          <fieldset disabled={!canPost} className="mt-4 space-y-3 disabled:opacity-50">
            <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setMovementKind("IN")} className={movementKind === "IN" ? "h-10 rounded-lg bg-emerald-700 text-sm font-semibold text-white" : "h-10 rounded-lg border border-slate-300 text-sm font-semibold dark:border-slate-700"}>Income received</button><button type="button" onClick={() => setMovementKind("OUT")} className={movementKind === "OUT" ? "h-10 rounded-lg bg-emerald-700 text-sm font-semibold text-white" : "h-10 rounded-lg border border-slate-300 text-sm font-semibold dark:border-slate-700"}>Expense paid</button></div>
            <label className="block text-sm font-medium">Category<select value={movementCategory} onChange={e => setMovementCategory(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"><option>Operating expense</option><option>Rent</option><option>Utilities</option><option>Salary</option><option>Petty cash</option><option>Owner funds</option><option>Other income</option><option>Other</option></select></label>
            <label className="block text-sm font-medium">Payment method<select value={movementMethod} onChange={e => setMovementMethod(e.target.value as typeof movementMethod)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"><option value="Cash">Cash</option><option value="Card">Card</option><option value="Bank Transfer">Bank transfer</option><option value="Credit">Credit</option></select></label>
            <label className="block text-sm font-medium">Amount (AED)<input type="number" min="0.01" step="0.01" value={movementAmount} onChange={e => setMovementAmount(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"/></label>
            <label className="block text-sm font-medium">Description / note<input value={movementNote} onChange={e => setMovementNote(e.target.value)} placeholder="What was received or paid?" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"/></label>
            <button type="button" onClick={saveMovement} disabled={!movementAmount || Number(movementAmount) <= 0 || !movementNote.trim()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40"><Plus className="h-4 w-4"/> Record {movementKind === "IN" ? "income" : "expense"}</button>
          </fieldset>
          {!canPost && <p className="mt-3 text-xs text-slate-500">Other income and expenses can only be posted while today's register is open.</p>}
        </div>
      </div>

      <div className={card}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Close business day</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Closing freezes the day. The next business day opens automatically and carries forward the closing cash balance.</p></div>{isOpen && isToday && <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">READY TO CLOSE</span>}{record?.status === "CLOSED" && <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-bold text-slate-700">CLOSED</span>}</div>
        {isOpen && isToday ? <><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Physical cash counted (optional, AED)<input type="number" min="0" step="0.01" value={countedCash} onChange={e => setCountedCash(e.target.value)} placeholder={summary.expectedCash.toFixed(2)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"/></label><label className="block text-sm font-medium">Closed by<input value={closedBy} onChange={e => setClosedBy(e.target.value)} placeholder="Cashier or manager" className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"/></label></div>
          <label className="mt-3 block text-sm font-medium">Closing notes<textarea value={closingNotes} onChange={e => setClosingNotes(e.target.value)} rows={2} placeholder="Shortage, surplus or closing notes" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"/></label>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600 dark:text-slate-300">Expected drawer cash: <strong>{money(summary.expectedCash)}</strong></p><button type="button" onClick={closeDay} className="h-11 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white">Close day &amp; lock register</button></div></>
          : record?.status === "CLOSED" ? <div className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4"/> This day is closed and read-only.</div> : <p className="mt-4 text-sm text-slate-500">Today's register opens automatically. Historical dates are read-only.</p>}
      </div>

      <div className={card}><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Daily transaction ledger</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Every sale, purchase, collection, refund, supplier payment, income and expense entered for this day.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800">{activity.length} transactions</span></div>
        {activity.length === 0 ? <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800">No transactions recorded for this date yet.</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[840px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800"><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Reference</th><th className="py-2 pr-3">Description</th><th className="py-2 pr-3">Payment</th><th className="py-2 pr-3 text-right">Amount</th><th className="py-2 text-right">Cash impact</th></tr></thead><tbody>{activity.map(item => <tr key={item.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800"><td className="py-3 pr-3 font-medium">{activityLabels[item.type]}</td><td className="py-3 pr-3">{item.reference}</td><td className="py-3 pr-3">{item.description}</td><td className="py-3 pr-3">{item.method}</td><td className="py-3 pr-3 text-right tabular-nums">{money(item.amount)}</td><td className={item.cashImpact < 0 ? "py-3 text-right font-semibold text-red-700 tabular-nums" : "py-3 text-right font-semibold text-emerald-700 tabular-nums"}>{item.cashImpact === 0 ? "—" : `${item.cashImpact < 0 ? "−" : "+"} ${money(Math.abs(item.cashImpact))}`}</td></tr>)}</tbody></table></div>}
      </div>

      <div className={card}><h2 className="mb-3 font-semibold">Daily register history</h2>{history.length === 0 ? <p className="text-sm text-slate-500">No register history available yet.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800"><th className="py-2 pr-3">Business date</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3 text-right">Opening</th><th className="py-2 pr-3 text-right">Sales</th><th className="py-2 pr-3 text-right">Purchases</th><th className="py-2 pr-3 text-right">Expected close</th><th className="py-2 text-right">Counted cash</th></tr></thead><tbody>{history.map((item: DailyRegisterSession) => { const totals = getDailyRegisterSummary(item.businessDate, item.openingCash); return <tr key={item.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800"><td className="py-3 pr-3 font-medium">{formatBusinessDate(item.businessDate)}</td><td className="py-3 pr-3">{item.status}</td><td className="py-3 pr-3 text-right tabular-nums">{money(item.openingCash)}</td><td className="py-3 pr-3 text-right tabular-nums">{money(totals.sales.total)}</td><td className="py-3 pr-3 text-right tabular-nums">{money(totals.purchases.total)}</td><td className="py-3 pr-3 text-right tabular-nums">{money(item.expectedCash ?? totals.expectedCash)}</td><td className="py-3 text-right tabular-nums">{item.countedCash === undefined ? "—" : money(item.countedCash)}</td></tr>})}</tbody></table></div>}</div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/20"><div className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"/><div className="text-sm text-amber-900 dark:text-amber-200"><p className="font-semibold">Accounting accuracy</p><p className="mt-1">The ERP records activity entered into it. Expenses or income outside the ERP still need to be entered here or through a connected module. Physical cash is confirmed only when a person counts it.</p></div></div></div>
    </div>
  </section>
}
