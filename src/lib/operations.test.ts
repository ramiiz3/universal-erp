import { describe, expect, it } from "vitest"
import type { InventoryLot, Product, Purchase, Sale } from "../context/ERPContext"
import { businessDays } from "./businessDays"
import { applyInventoryImport, detectInventoryColumnMapping, previewInventoryImport } from "./inventoryTransfer"
import { assignBarcodes, resolveBarcode } from "./productBarcode"
import { billForReceipt, reconcilePurchaseBills, type PurchaseMethod } from "./purchaseSettlement"
import { applySupplierInvoicePayment } from "./supplierInvoices"
import { linkSupplierLots, mergeSuppliers, readSupplierRows, supplierSheet } from "./supplierTransfer"
import type { SalesReturn } from "./salesReturns"

const date = "2026-12-31"
const createdAt = date + "T19:59:59.000Z"
const tomorrow = "2027-01-01"
const empty = {
  inventoryLots: [], sales: [], purchases: [], dailyRegisters: [], customerPayments: [],
  dailyCashMovements: [], purchaseReturns: [], salesReturns: [], supplierInvoices: [],
}
function receipt(method: PurchaseMethod): Purchase {
  return {
    id:"p", purchaseNumber:"P-1", supplierName:"One", supplierInvoice:"", supplierId:"s", createdAt,
    paymentMethod:method, total:30, subtotal:30, status:"Received",
    items:[{id:"i", productId:"a", name:"Pack", barcode:"123", quantity:3, purchasePrice:10, total:30,
      lotId:"lot", batch:"A", expiry:"2030-02", baseUnitPurchasePrice:10}],
  }
}

describe("purchase settlement and automatic business days", () => {
  it.each(["Cash","Card","Credit","Consignment"] as const)("posts a single %s receipt and separates stock from payments", method => {
    const purchase = receipt(method)
    const bill = billForReceipt(purchase, [], new Date("2027-01-02T10:00Z"))!
    expect(bill.balance).toBe(method === "Credit" ? 30 : 0)
    expect(bill.amount).toBe(method === "Consignment" ? 0 : 30)
    expect(bill.payments.length).toBe(["Cash","Card"].includes(method)?1:0)
    const [next,day] = businessDays({...empty,purchases:[purchase],supplierInvoices:[bill]},tomorrow)
    expect(day.summary.expectedCash).toBe(method === "Cash" ? -30 : 0)
    expect(next.summary.openingCash).toBe(day.summary.expectedCash)
    expect(day.status).toBe("Auto-closed")
    expect(next.status).toBe("Open")
    expect(()=>billForReceipt(purchase,[bill])).toThrow()
  })

  it("charges only consigned allocations, carries transferred packs and reverses paid returns into supplier credit",()=>{
    const p = receipt("Consignment")
    const bill = billForReceipt(p,[])!
    const sales = [{createdAt,invoiceNumber:"A",items:[{batchAllocations:[
      {lotId:"owned",quantity:2},{lotId:"lot",quantity:0.2},{lotId:"transfer",quantity:0.5},
    ]}]}] as Sale[]
    const inventoryLots = [{id:"transfer",consignmentLotId:"lot"}] as InventoryLot[]
    const data = {...empty,inventoryLots,sales,purchases:[p],supplierInvoices:[bill]}
    const [accrued] = reconcilePurchaseBills(data)
    expect(accrued.balance).toBe(7)
    const paid = applySupplierInvoicePayment(accrued,{method:"Card",paymentDate:date,amount:7})
    const salesReturns = [{createdAt:date+"T20:00:00Z",items:[{allocations:[{lotId:"transfer",quantity:0.5}]}]}] as SalesReturn[]
    const [updated] = reconcilePurchaseBills({...data,salesReturns,supplierInvoices:[paid]})
    expect(updated).toMatchObject({amount:2,paidAmount:7,supplierCredit:5,balance:0})
    expect(reconcilePurchaseBills({...data,salesReturns,supplierInvoices:[updated]})).toEqual([updated])
  })

  it("carries an actual closing count, excludes card expenses from cash and detects a late posting",()=>{
    const data = {...empty,
      dailyRegisters:[{id:"d",businessDate:date,openedBy:"owner",openedAt:createdAt,openingCash:100,
        countedCash:99,expectedCash:100,status:"CLOSED" as const}],
      dailyCashMovements:[{id:"c",businessDate:date,createdAt,kind:"OUT" as const,category:"Expense",method:"Card" as const,amount:4,note:"taxi"}]}
    const [next, prior] = businessDays(data,tomorrow)
    expect(next.summary.openingCash).toBe(99)
    expect(prior.expenses).toBe(4)
    const [after, stale] = businessDays({...data,dailyCashMovements:[{...data.dailyCashMovements[0],method:"Cash"}]},tomorrow)
    expect(stale.stale).toBe(true)
    expect(after.summary.openingCash).toBe(96)
  })
})

describe("supplier imports",()=>{
  it("links same-name suppliers, separates lots from different vendors and preserves zero-prefixed text",()=>{
    const mapping=detectInventoryColumnMapping(["Product Name","Stock Quantity","Supplier","Supplier Phone","Batch"])
    const preview=previewInventoryImport([["A","2","One","0012","X"],["A","4","Two","","X"],["B","0"," ONE ","",""]],mapping)
    const result=applyInventoryImport([],[],preview.records,"merge","W")
    expect(result.suppliers).toHaveLength(2)
    expect(result.suppliers[0].phone).toBe("0012")
    expect(result.inventoryLots.map(l=>l.supplierId)).toEqual(result.suppliers.map(s=>s.id))
    expect(mergeSuppliers(result.suppliers,readSupplierRows(supplierSheet(result.suppliers))).suppliers).toEqual(result.suppliers)
  })
  it("fills missing details without reactivating or overwriting a supplier",()=>{
    const old=mergeSuppliers([], [{name:"First  Supply",phone:"001",status:"Inactive"}])
    const result=mergeSuppliers(old.suppliers,[{name:"first supply",phone:"999",status:"Active",address:"A"}])
    expect(result.created).toBe(0)
    expect(result.suppliers[0]).toMatchObject({phone:"001",status:"Inactive",address:"A"})
    const lot={supplierName:"first supply",quantity:22} as InventoryLot
    expect(linkSupplierLots([lot],result.byName)[0]).toMatchObject({supplierId:old.suppliers[0].id,quantity:22})
    expect(old.suppliers[0].address).toBe("")
  })
  it("rejects conflicting tax numbers and blank names",()=>{
    expect(()=>mergeSuppliers([],[{name:"A",taxNumber:"10"},{name:"a",taxNumber:"11"}])).toThrow("tax number")
    expect(()=>mergeSuppliers([],[{name:""}])).toThrow("name")
  })
})

it("saves multiple printed codes and checks normalized pack conflicts",()=>{
  const products=[{id:"A",barcode:"",packagings:[{id:"pack",barcode:"xyz"}]},{id:"B",barcode:""}] as Product[]
  const saved=assignBarcodes(products,{A:"001",B:"002"})
  expect(saved.map(p=>p.barcode)).toEqual(["001","002"])
  expect(resolveBarcode(saved," ＸＹＺ ")?.pack?.id).toBe("pack")
  expect(()=>assignBarcodes(products,{B:"XyZ"})).toThrow("repeated")
})
