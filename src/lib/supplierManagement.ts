export type Supplier = {
  id: string
  name: string
  contactPerson: string
  phone: string
  email: string
  address: string
  taxNumber: string
  status: "Active" | "Inactive"
}

export type SupplierInput = Omit<Supplier, "id">

export function normalizeSupplierRecords(value: unknown): Supplier[] {
  if (!Array.isArray(value)) return []

  return value
    .map((entry, index) => {
      if (!entry || typeof entry !== "object") return null
      const raw = entry as Record<string, unknown>
      const name = String(raw.name ?? "").trim()
      if (!name) return null

      return {
        id: String(raw.id ?? `SUP-MIGRATED-${index + 1}`),
        name,
        contactPerson: String(raw.contactPerson ?? "").trim(),
        phone: String(raw.phone ?? "").trim(),
        email: String(raw.email ?? "").trim(),
        address: String(raw.address ?? "").trim(),
        taxNumber: String(raw.taxNumber ?? "").trim(),
        status: raw.status === "Inactive" ? "Inactive" as const : "Active" as const,
      }
    })
    .filter((supplier): supplier is Supplier => supplier !== null)
}

export function validateSupplierInput(
  input: SupplierInput,
  existing: readonly Supplier[],
  excludeId?: string,
): SupplierInput {
  const normalized: SupplierInput = {
    name: input.name.trim(),
    contactPerson: input.contactPerson.trim(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    address: input.address.trim(),
    taxNumber: input.taxNumber.trim(),
    status: input.status === "Inactive" ? "Inactive" : "Active",
  }

  if (!normalized.name) throw new Error("Supplier name is required.")
  if (!normalized.phone) throw new Error("Phone number is required.")

  const duplicate = existing.some(
    (supplier) =>
      supplier.id !== excludeId &&
      supplier.name.trim().toLowerCase() === normalized.name.toLowerCase(),
  )
  if (duplicate) throw new Error("A supplier with this name already exists.")

  return normalized
}

export function linkPurchasesToSuppliers<
  T extends { supplierName: string; supplierId?: string },
>(
  purchases: readonly T[],
  suppliers: readonly Supplier[],
): T[] {
  const byName = new Map(
    suppliers.map((supplier) => [supplier.name.trim().toLowerCase(), supplier.id]),
  )

  return purchases.map((purchase) => {
    if (purchase.supplierId) return { ...purchase }
    const supplierId = byName.get(purchase.supplierName.trim().toLowerCase())
    return supplierId ? { ...purchase, supplierId } : { ...purchase }
  })
}


export type SupplierImportRecord = {
  name: string
  contactPerson?: string
  phone?: string
  email?: string
  address?: string
  taxNumber?: string
  status?: "Active" | "Inactive"
}

export type SupplierImportResult = {
  suppliers: Supplier[]
  created: number
  updated: number
  invalidRows: { rowNumber: number; message: string }[]
}

export const SUPPLIER_EXPORT_HEADERS = [
  "Supplier ID",
  "Supplier Name",
  "Contact Person",
  "Phone",
  "Email",
  "Address",
  "Tax Number",
  "Status",
] as const

function normalizeSupplierHeader(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[\\s_-]+/g, " ").replace(/[^a-z0-9 ]/g, "")
}

/** Parse supplier CSV/XLSX rows using common supplier-column aliases. */
export function parseSupplierImportRows(rows: unknown[][]): {
  records: SupplierImportRecord[]
  invalidRows: { rowNumber: number; message: string }[]
} {
  if (rows.length < 2) throw new Error("The supplier file must include a header row and at least one supplier.")
  const headers = rows[0].map(normalizeSupplierHeader)
  const aliases: Record<keyof SupplierImportRecord, string[]> = {
    name: ["supplier name", "supplier", "vendor name", "vendor", "name"],
    contactPerson: ["contact person", "contact", "person", "representative"],
    phone: ["phone", "phone number", "mobile", "mobile number", "telephone"],
    email: ["email", "email address"],
    address: ["address", "supplier address"],
    taxNumber: ["tax number", "tax no", "vat number", "vat no", "trn", "tax registration number"],
    status: ["status", "supplier status"],
  }
  const columns = Object.fromEntries(
    Object.entries(aliases).map(([key, names]) => [
      key,
      headers.findIndex((header) => names.includes(header)),
    ]),
  ) as Record<keyof SupplierImportRecord, number>

  if (columns.name < 0) throw new Error("A Supplier Name column is required.")
  const records: SupplierImportRecord[] = []
  const invalidRows: { rowNumber: number; message: string }[] = []

  rows.slice(1).forEach((row, index) => {
    if (row.every((value) => String(value ?? "").trim() === "")) return
    const read = (key: keyof SupplierImportRecord) => {
      const column = columns[key]
      return column < 0 ? "" : String(row[column] ?? "").trim()
    }
    const name = read("name")
    if (!name) {
      invalidRows.push({ rowNumber: index + 2, message: "Supplier name is required." })
      return
    }
    const rawStatus = read("status").toLowerCase()
    records.push({
      name,
      contactPerson: read("contactPerson"),
      phone: read("phone"),
      email: read("email"),
      address: read("address"),
      taxNumber: read("taxNumber"),
      ...(rawStatus ? { status: rawStatus === "inactive" ? "Inactive" : "Active" } : {}),
    })
  })

  if (!records.length && !invalidRows.length) {
    throw new Error("The supplier file contains no supplier records.")
  }
  return { records, invalidRows }
}

/** Merge imported suppliers by normalized name, preserving existing details when imports are blank. */
export function mergeImportedSuppliers(
  existing: readonly Supplier[],
  records: readonly SupplierImportRecord[],
  now = Date.now(),
): SupplierImportResult {
  const suppliers = normalizeSupplierRecords(existing)
  const byName = new Map(suppliers.map((supplier) => [supplier.name.trim().toLowerCase(), supplier.id]))
  let created = 0
  let updated = 0
  const invalidRows: SupplierImportResult["invalidRows"] = []

  records.forEach((record, index) => {
    const name = String(record.name ?? "").trim()
    if (!name) {
      invalidRows.push({ rowNumber: index + 1, message: "Supplier name is required." })
      return
    }
    const key = name.toLowerCase()
    const existingId = byName.get(key)
    const imported = {
      name,
      contactPerson: String(record.contactPerson ?? "").trim(),
      phone: String(record.phone ?? "").trim(),
      email: String(record.email ?? "").trim(),
      address: String(record.address ?? "").trim(),
      taxNumber: String(record.taxNumber ?? "").trim(),
      status: record.status === "Inactive" ? "Inactive" as const : "Active" as const,
    }

    if (existingId) {
      const currentIndex = suppliers.findIndex((supplier) => supplier.id === existingId)
      const current = suppliers[currentIndex]
      const merged: Supplier = {
        ...current,
        name: imported.name,
        contactPerson: imported.contactPerson || current.contactPerson,
        phone: imported.phone || current.phone,
        email: imported.email || current.email,
        address: imported.address || current.address,
        taxNumber: imported.taxNumber || current.taxNumber,
        status: record.status ?? current.status,
      }
      if (JSON.stringify(current) !== JSON.stringify(merged)) {
        suppliers[currentIndex] = merged
        updated += 1
      }
      return
    }

    const id = `SUP-IMP-${now}-${index + 1}`
    const supplier: Supplier = { id, ...imported }
    suppliers.push(supplier)
    byName.set(key, id)
    created += 1
  })

  return { suppliers, created, updated, invalidRows }
}

export function buildSupplierExportRows(suppliers: readonly Supplier[]): (string | number)[][] {
  return [
    [...SUPPLIER_EXPORT_HEADERS],
    ...[...suppliers].sort((a, b) => a.name.localeCompare(b.name)).map((supplier) => [
      supplier.id,
      supplier.name,
      supplier.contactPerson,
      supplier.phone,
      supplier.email,
      supplier.address,
      supplier.taxNumber,
      supplier.status,
    ]),
  ]
}

export function supplierRowsToCsv(rows: (string | number)[][]): string {
  return rows.map((row) => row.map((cell) => {
    const value = String(cell ?? "")
    return /[",\\r\\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  }).join(",")).join("\\r\\n")
}
