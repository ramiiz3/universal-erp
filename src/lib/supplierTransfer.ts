import type { InventoryLot } from "../context/ERPContext"
import type { Supplier } from "./supplierManagement"

export const supplierHeaders = ["Supplier Name", "Contact Person", "Phone", "Email", "Address", "Tax Number", "Status"]
export const supplierKey = (s = "") => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
export type SupplierRow = Partial<Omit<Supplier, "id" | "status">> & { name: string; status?: string; rowNumber?: number }

export function supplierSheet(suppliers: Supplier[]) {
  return [supplierHeaders, ...suppliers.map(s => [s.name, s.contactPerson, s.phone, s.email, s.address, s.taxNumber, s.status])]
}

export function readSupplierRows(rows: unknown[][]): SupplierRow[] {
  const aliases = [
    ["supplier name","name","supplier","vendor","vendor name","company name"],
    ["contact person","supplier contact","contact name","contact"],
    ["phone","phone number","supplier phone","mobile","mobile number","telephone","tel"],
    ["email","email address","supplier email","e-mail"], ["address","supplier address"],
    ["tax number","trn","tax registration number","vat number","gstin","tax id"], ["status","supplier status"],
  ]
  const headers = rows.map(row => row.map(cell=>supplierKey(String(cell ?? "").replace(/_/g," "))))
  const first = headers.findIndex(row=>row.some(h=>aliases[0].includes(h)))
  if (first < 0) throw new Error("Add a Supplier Name column or use the template.")
  const columns = aliases.map(names => headers[first].findIndex(h=>names.includes(h)))
  const result: SupplierRow[] = []
  rows.slice(first+1).forEach((row,i) => {
    if (row.every(cell=>!String(cell ?? "").trim())) return
    const [name,contactPerson,phone,email,address,taxNumber,status] = columns.map(n=>String(row[n] ?? "").trim())
    result.push({name,contactPerson,phone,email,address,taxNumber,status,rowNumber:first+i+2})
  })
  if (!result.length) throw new Error("This sheet has no suppliers to import.")
  return result
}

// Keep existing identifiers, non-empty details and active/inactive state.
// A stock sheet often contains only names. A supplier sheet can fill gaps later.
export function mergeSuppliers(existing: Supplier[], rows: SupplierRow[]) {
  const suppliers = existing.map(s=>({...s}))
  const byName = new Map<string,Supplier>()
  const ambiguous = new Set<string>()
  const touched = new Set<string>()
  const added = new Set<string>()
  const changed = new Set<string>()
  for (const s of suppliers) {
    const key = supplierKey(s.name)
    if (byName.has(key)) ambiguous.add(key)
    byName.set(key,s)
  }
  for (const [i,row] of rows.entries()) {
    const label = "Row " + (row.rowNumber ?? i+2)
    const key = supplierKey(row.name)
    if (!key) throw new Error(label + " needs a supplier name.")
    if (ambiguous.has(key)) throw new Error(label + " matches multiple suppliers. Resolve the duplicate name first.")
    const status = supplierKey(row.status)
    if (status && !["active","inactive"].includes(status)) throw new Error(label + " needs Active or Inactive status.")
    if (row.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim())) throw new Error(label + " has an invalid email.")
    let supplier = byName.get(key)
    if (!supplier) {
      supplier = { id: "SUP-" + crypto.randomUUID(), name: row.name.trim().replace(/\s+/g," "),
        status: status === "inactive" ? "Inactive" : "Active", phone:"", email:"", address:"", contactPerson:"", taxNumber:"" }
      added.add(key)
      suppliers.push(supplier)
      byName.set(key,supplier)
    }
    touched.add(key)
    for (const field of ["contactPerson","phone","email","address","taxNumber"] as const) {
      const value = row[field]?.trim()
      if (!value) continue
      if (field === "taxNumber" && supplier.taxNumber && supplierKey(supplier.taxNumber) !== supplierKey(value)) {
        throw new Error(label + " has a different tax number for " + supplier.name + ". Verify the supplier before importing.")
      }
      if (!supplier[field]) {
        supplier[field] = value
        if (!added.has(key)) changed.add(key)
      }
    }
  }
  return { suppliers, byName, created: added.size, updated: changed.size, matched: touched.size - added.size,
    repeated: rows.length - touched.size, missingPhones: [...touched].filter(k=>!byName.get(k)?.phone).length }
}

export function linkSupplierLots(lots: InventoryLot[], byName: Map<string,Supplier>) {
  return lots.map(lot=>{
    if (lot.supplierId || !lot.supplierName) return lot
    const supplier = byName.get(supplierKey(lot.supplierName))
    return supplier ? {...lot, supplierId:supplier.id, supplierName:supplier.name} : lot
  })
}
