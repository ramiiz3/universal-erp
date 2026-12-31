import { describe, expect, it } from "vitest"
import {
  buildSupplierExportRows,
  linkPurchasesToSuppliers,
  mergeImportedSuppliers,
  parseSupplierImportRows,
  supplierRowsToCsv,
  normalizeSupplierRecords,
  validateSupplierInput,
  type Supplier,
} from "./supplierManagement"

const supplier: Supplier = {
  id: "SUP-1",
  name: "ABC Medical",
  contactPerson: "A Person",
  phone: "+971500000000",
  email: "orders@example.test",
  address: "Ajman",
  taxNumber: "TRN-1",
  status: "Active",
}

describe("central supplier master helpers", () => {
  it("normalizes legacy supplier records while retaining their IDs and details", () => {
    expect(normalizeSupplierRecords([supplier, { name: "Legacy Co" }])).toEqual([
      supplier,
      {
        id: "SUP-MIGRATED-2",
        name: "Legacy Co",
        contactPerson: "",
        phone: "",
        email: "",
        address: "",
        taxNumber: "",
        status: "Active",
      },
    ])
  })

  it("links historical purchases to supplier IDs by normalized supplier name", () => {
    const purchases = [
      { supplierName: " abc medical ", supplierInvoice: "INV-1" },
      { supplierName: "Unmatched Supplier", supplierInvoice: "INV-2" },
      { supplierName: "ABC Medical", supplierId: "SUP-OLD", supplierInvoice: "INV-3" },
    ]
    const linked = linkPurchasesToSuppliers(purchases, [supplier])

    expect(linked[0]?.supplierId).toBe("SUP-1")
    expect(linked[1]?.supplierId).toBeUndefined()
    expect(linked[2]?.supplierId).toBe("SUP-OLD")
    expect(linked.map((item) => item.supplierInvoice)).toEqual(["INV-1", "INV-2", "INV-3"])
  })

  it("trims valid supplier input", () => {
    expect(validateSupplierInput({
      name: "  New Medical  ",
      contactPerson: "  Person  ",
      phone: "  +971 50 123  ",
      email: "  orders@example.test  ",
      address: "  Ajman  ",
      taxNumber: "  TRN-2  ",
      status: "Active",
    }, [supplier])).toMatchObject({
      name: "New Medical",
      contactPerson: "Person",
      phone: "+971 50 123",
      email: "orders@example.test",
      address: "Ajman",
      taxNumber: "TRN-2",
    })
  })

  it("rejects missing names, missing phone numbers and duplicate names", () => {
    const input = {
      name: "ABC Medical",
      contactPerson: "",
      phone: "+971500000000",
      email: "",
      address: "",
      taxNumber: "",
      status: "Active" as const,
    }
    expect(() => validateSupplierInput({ ...input, name: " " }, [])).toThrow(/name is required/)
    expect(() => validateSupplierInput({ ...input, phone: " " }, [])).toThrow(/Phone number is required/)
    expect(() => validateSupplierInput(input, [supplier])).toThrow(/already exists/)
    expect(validateSupplierInput(input, [supplier], "SUP-1").name).toBe("ABC Medical")
  })

  it("imports suppliers by name and updates existing records without erasing known details", () => {
    const parsed = parseSupplierImportRows([
      ["Supplier Name", "Phone", "Email", "Tax Number"],
      [" Health Supplies ", "", "new@example.com", "VAT-001"],
      ["New Supplier", "", "", ""],
      ["", "", "", ""],
    ])
    expect(parsed.invalidRows).toEqual([])
    const merged = mergeImportedSuppliers([{
      id: "SUP-1", name: "Health Supplies", contactPerson: "A", phone: "123",
      email: "old@example.com", address: "Office", taxNumber: "", status: "Active",
    }], parsed.records, 123)
    expect(merged.created).toBe(1)
    expect(merged.updated).toBe(1)
    expect(merged.suppliers[0]).toMatchObject({
      id: "SUP-1", phone: "123", email: "new@example.com", address: "Office", taxNumber: "VAT-001",
    })
    expect(merged.suppliers[1]).toMatchObject({ id: "SUP-IMP-123-2", name: "New Supplier", phone: "" })
  })

  it("exports supplier master data with a stable CSV header and escaped values", () => {
    const rows = buildSupplierExportRows([{
      id: "SUP-1", name: 'Health, "Plus"', contactPerson: "A",
      phone: "123", email: "a@example.com", address: "Unit 1",
      taxNumber: "VAT", status: "Active",
    }])
    const csv = supplierRowsToCsv(rows)
    expect(rows[0]).toEqual(["Supplier ID", "Supplier Name", "Contact Person", "Phone", "Email", "Address", "Tax Number", "Status"])
    expect(csv).toContain('"Health, ""Plus"""')
  })

  it("rejects supplier import files without a Supplier Name column", () => {
    expect(() => parseSupplierImportRows([["Phone"], ["123"]])).toThrow("Supplier Name")
  })

})
