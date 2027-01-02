import { describe, expect, it, vi } from "vitest"
import { saveSupplierPdf, supplierPdf, type SupplierCopy } from "./purchasePdf"

const request: SupplierCopy = {
  supplierName: "One / Supplies", supplierInvoice: "", date: "2027-01-02",
  items: [{name:"Example", quantity:2, purchasePrice:9.5, barcode:"001", batch:"", expiry:""}],
}

describe("supplier copies", () => {
  it("keeps requests separate from posted receipts and paginates long orders", () => {
    const draft = supplierPdf(request)
    expect(draft.filename).toMatch(/^Purchase-request_REQ-[0-9A-F]+_One-Supplies_2027-01-02.pdf$/)
    expect(draft.doc.getNumberOfPages()).toBe(1)
    const receipt = supplierPdf({...request, purchaseNumber:"PUR-110", items:Array(80).fill(request.items[0])})
    expect(receipt.filename).toBe("Purchase-receipt_PUR-110_One-Supplies_2027-01-02.pdf")
    expect(receipt.doc.getNumberOfPages()).toBeGreaterThan(1)
  })

  it("writes unique PDF copies to the selected folder and closes the files",async () => {
    const write = vi.fn()
    const close = vi.fn()
    const getFileHandle = vi.fn(async (_name:string) => ({createWritable:async()=>({write,close})}))
    const folder = {name:"Orders",getFileHandle} as unknown as FileSystemDirectoryHandle
    const receipt = {...request,purchaseNumber:"PUR-110"}
    expect(await saveSupplierPdf(receipt,folder)).toContain("Saved in Orders")
    await saveSupplierPdf(receipt,folder)
    expect(getFileHandle.mock.calls[0][0]).not.toEqual(getFileHandle.mock.calls[1][0])
    const blob: Blob = write.mock.calls[0][0]
    expect(await blob.slice(0,5).text()).toBe("%PDF-")
    expect(close).toHaveBeenCalledTimes(2)
  })
})
