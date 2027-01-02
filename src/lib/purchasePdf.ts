import jsPDF from "jspdf"
import type { Purchase } from "../context/ERPContext"
import { getERPSettings } from "./erpSettings"

export type SupplierCopy = Pick<Purchase, "supplierName" | "paymentMethod" | "supplierInvoice" | "grnNumber"> & {
  date: string
  purchaseNumber?: string
  items: Pick<Purchase["items"][number], "name" | "barcode" | "quantity" | "bonusQuantity" | "purchasePrice" | "purchaseUnit" | "packageName" | "batch" | "expiry">[]
}

export function supplierPdf(copy: SupplierCopy) {
  const shop = getERPSettings()
  const doc = new jsPDF({unit:"mm", format:"a4", compress:true})
  const title = copy.purchaseNumber ? "Purchase receipt" : "Purchase request"
  const reference = copy.purchaseNumber || "REQ-" + crypto.randomUUID().slice(0,8).toUpperCase()
  const safeName = copy.supplierName.replace(/[^\p{L}\p{N}._-]+/gu,"-").slice(0,50)
  const filename = [title.replace(" ","-"), reference.replace(/[^\w.-]/g,"-"), safeName, copy.date].join("_")+".pdf"
  doc.setProperties({title: title+" "+reference})
  const ink = "#122d39", accent = "#007362"
  let y = 0
  const font = (size: number, bold = false, color = ink) =>
    doc.setFont("helvetica",bold?"bold":"normal").setFontSize(size).setTextColor(color)
  const right = (value: string,x: number) => doc.text(value,x,y,{align:"right"})
  function header() {
    doc.setFillColor(ink).rect(0,0,210,27,"F")
    y=17
    font(18,true,"#ffffff").text(title,14,y)
    font(11,true,"#ffffff")
    right(reference,196)
    y=36
    font(9,true,accent).text("FROM",14,y).text("SUPPLIER",111,y)
    y+=6
    font(12,true)
    const from: string[] = doc.splitTextToSize(shop.businessName || "Company",90)
    const to: string[] = doc.splitTextToSize(copy.supplierName,84)
    doc.text(from,14,y).text(to,111,y)
    y+=Math.max(from.length,to.length)*5+1
    font(9)
    const contact: string[] = doc.splitTextToSize([shop.address,shop.phone,shop.email].filter(Boolean).join("   |   "),90)
    const details: string[] = doc.splitTextToSize([copy.date,copy.paymentMethod,copy.supplierInvoice && "Invoice "+copy.supplierInvoice,copy.grnNumber && "GRN "+copy.grnNumber].filter(Boolean).join("   |   "),84)
    if (contact.length) doc.text(contact,14,y)
    doc.text(details,111,y)
    y+=Math.max(contact.length,details.length)*4+2
    doc.setFillColor("#e5f4ef").rect(14,y,182,10,"F")
    y+=6.5
    font(9,true,accent).text("Product / unit",17,y)
    right("Qty",111); right("Bonus",132); right("Cost (AED)",162); right("Total (AED)",193)
    y+=10
  }
  function space(height: number) {
    if (y+height>279) { doc.addPage(); header() }
  }
  header()
  let total = 0
  for (const item of copy.items) {
    const unit = item.packageName || item.purchaseUnit
    const detail = [unit,item.barcode,item.batch && "Batch "+item.batch,item.expiry && "Exp "+item.expiry].filter(Boolean).join("   |   ")
    font(10,true)
    const name: string[] = doc.splitTextToSize(item.name,74)
    font(8)
    const info: string[] = detail ? doc.splitTextToSize(detail,74) : []
    space(name.length*4.5+info.length*3.5+6)
    font(10,true).text(name,17,y)
    font(9)
    const amount = item.quantity * item.purchasePrice
    total += amount
    right(String(item.quantity),111); right(String(item.bonusQuantity ?? 0),132)
    right(item.purchasePrice.toFixed(2),162); right(amount.toFixed(2),193)
    y+=name.length*4.5
    if (info.length) font(8,false,"#486574").text(info,17,y)
    y+=info.length*3.5+1
    doc.setDrawColor("#d8e2e6").line(14,y,196,y)
    y+=6
  }
  space(22)
  font(12,true,accent)
  right("Total value    AED "+total.toFixed(2),193)
  y+=9
  font(9).text(copy.purchaseNumber ? "Goods received. This document confirms quantities and value only." :
    "Please confirm availability, unit prices and delivery date before dispatch.",14,y)
  const pages = doc.getNumberOfPages()
  for(let page=1;page<=pages;page++){
    doc.setPage(page)
    font(8,false,"#486574").text(reference+"   /   "+copy.date,14,288)
    doc.text(page+" / "+pages,196,288,{align:"right"})
  }
  return {doc,filename}
}

export const pickFolder = typeof window === "undefined" ? undefined : (window as Window & {
  showDirectoryPicker?: (options: {id: string; mode:"readwrite"; startIn:"desktop"}) => Promise<FileSystemDirectoryHandle>
}).showDirectoryPicker?.bind(window)

export async function saveSupplierPdf(copy: SupplierCopy, folder: FileSystemDirectoryHandle | null) {
  const {doc,filename} = supplierPdf(copy)
  if (folder) {
    try {
      // Include a suffix so that exporting an existing receipt never replaces an edited copy.
      const name = filename.slice(0,-4)+"_"+crypto.randomUUID().slice(0,8)+".pdf"
      const file = await folder.getFileHandle(name,{create:true})
      const stream = await file.createWritable()
      await stream.write(doc.output("blob"))
      await stream.close()
      return "Saved in "+folder.name+" / "+name
    } catch {
      doc.save(filename)
      return "Folder unavailable. Check browser downloads for "+filename
    }
  }
  doc.save(filename)
  return "Check browser downloads for "+filename
}
