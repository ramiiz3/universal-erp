import { useRef, useState } from "react"
import { Download, FileSpreadsheet, Upload } from "lucide-react"
import * as XLSX from "xlsx"
import { useERP } from "../context/ERPContext"
import { mergeSuppliers, readSupplierRows, supplierSheet, type SupplierRow } from "../lib/supplierTransfer"
import { getBusinessDate } from "../lib/dailyRegister"

const action = "inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-emerald-50"

export default function SupplierTransfer() {
  const {suppliers, inventoryLots, importSuppliers} = useERP()
  const input = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{rows:SupplierRow[]; source:string; summary:string} | null>(null)
  const unlinked = inventoryLots.filter(lot=>!lot.supplierId && lot.supplierName?.trim())
  function exportFile(template: boolean) {
    const book = XLSX.utils.book_new()
    const sheet = XLSX.utils.aoa_to_sheet(supplierSheet(template ? [] : suppliers))
    sheet["!cols"] = [36,24,21,36,46,25,15].map(wch=>({wch}))
    XLSX.utils.book_append_sheet(book, sheet, "Suppliers")
    XLSX.writeFile(book, template ? "Supplier-template.xlsx" : "Suppliers-"+getBusinessDate()+".xlsx")
  }
  function review(rows: SupplierRow[], source: string) {
    setError("")
    setMessage("")
    setPreview(null)
    try {
      const result = mergeSuppliers(suppliers,rows)
      const summary = `${result.created} new · ${result.matched} matched · ${result.updated} with missing details filled · ${result.repeated} repeated names · ${result.missingPhones} without phone numbers`
      setPreview({source,rows,summary})
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }
  async function choose(file?: File) {
    if (!file) return
    setPreview(null)
    setBusy(true)
    setMessage("")
    setError("")
    try {
      const book = /\.csv$/i.test(file.name) ? XLSX.read(await file.text(), {type:"string",raw:true})
        : XLSX.read(await file.arrayBuffer(), {type:"array"})
      const name = book.SheetNames.find(n=>n.toLowerCase()==="suppliers") ?? book.SheetNames[0]
      if (!name) throw new Error("The workbook has no worksheets.")
      const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], {header:1,raw:false,defval:"",blankrows:true})
      review(readSupplierRows(rows),file.name+" · "+name)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  function confirm() {
    if (!preview) return
    try {
      const result = importSuppliers(preview.rows)
      setPreview(null)
      setError("")
      setMessage(`Imported suppliers · ${result.created} created, ${result.matched} matched, ${result.updated} updated. Stock quantities are unchanged.`)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-white">
    <div className="flex flex-wrap items-center gap-2">
      <input type="file" ref={input} accept=".csv,.xls,.xlsx" hidden onChange={event=>{
        void choose(event.target.files?.[0])
        event.target.value = ""
      }} />
      <button type="button" className={action} disabled={busy} onClick={()=>input.current?.click()}><Upload size={16}/>Import suppliers</button>
      <button type="button" className={action} onClick={()=>exportFile(false)}><Download size={16}/>Export suppliers</button>
      <button type="button" className={action} onClick={()=>exportFile(true)}><FileSpreadsheet size={16}/>Download template</button>
      {!!unlinked.length && <button type="button" className={action} disabled={busy}
        onClick={()=>review(unlinked.map(lot=>({name:lot.supplierName!})),"Existing inventory")}>Link suppliers from inventory</button>}
    </div>
    <p className="mt-2 text-xs text-slate-500">Excel or CSV · Supplier Name is required. Matching names fill blank fields only. Add missing phone numbers later.</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    {message && <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p>}
    {preview && <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-800">
      <strong>{preview.source}</strong><p>{preview.summary}</p>
      <div className="max-h-52 overflow-auto"><table className="w-full text-left">
        <thead><tr><th>Supplier</th><th>Phone</th><th>Email</th></tr></thead>
        <tbody>{preview.rows.slice(0,30).map((r,i)=><tr key={i}><td>{r.name}</td><td>{r.phone || "—"}</td><td>{r.email || "—"}</td></tr>)}</tbody>
      </table></div>
      {preview.rows.length>30 && <p>Showing 30 of {preview.rows.length} rows.</p>}
      <div className="flex gap-2">
        <button type="button" className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white" onClick={confirm}>Confirm import</button>
        <button type="button" className={action} onClick={()=>setPreview(null)}>Cancel</button>
      </div>
    </div>}
  </section>
}
