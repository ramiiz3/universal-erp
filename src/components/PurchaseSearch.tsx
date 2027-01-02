import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { useERP, type Product } from "../context/ERPContext"
import { normalizeProductBarcode, productCodes } from "../lib/productBarcode"
import { isInventoryLotExpired } from "../lib/saleLotAllocation"

const key = (text: string) => normalizeProductBarcode(text).toLowerCase()

export function PurchaseSearch({warehouseId, selectedId, select}: {
  warehouseId: string
  selectedId: string
  select: (id: string, packId?: string) => void
}) {
  const {products, inventoryLots} = useERP()
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const selected = products.find(p => p.id === selectedId)
  const available = useMemo(() => {
    const totals = new Map<string, number>()
    for (const lot of inventoryLots) {
      if (lot.warehouseId !== warehouseId || lot.quantity <= 0 || isInventoryLotExpired(lot)) continue
      totals.set(lot.productId, (totals.get(lot.productId) ?? 0) + lot.quantity)
    }
    return totals
  }, [inventoryLots, warehouseId])
  // Search the product master even when there has never been a receipt in this warehouse.
  const catalog = useMemo(() => products
    .filter(p => p.status !== "INACTIVE" && p.status !== "DISCONTINUED")
    .map(p => {
      const codes = productCodes(p)
      return {p, codes, text: key([p.name,p.sku,p.genericName,p.brand,p.manufacturer,...codes].join(" "))}
    }), [products])
  const term = selected ? "" : key(query)
  const words = term.split(/\s+/)
  const results = !open ? [] : catalog.filter(row => words.every(word => row.text.includes(word)))
    .map(row => ({...row, priority: row.codes.includes(term) || key(row.p.sku) === term ? 0 : row.text.startsWith(term) ? 1 : 2}))
    .sort((a,b) => a.priority - b.priority || a.p.name.localeCompare(b.p.name)).slice(0,30)

  function choose(p: Product) {
    const pack = term && p.packagings?.find(item => item.purchaseEnabled && key(item.barcode ?? "") === term)
    select(p.id, pack ? pack.id : undefined)
    setQuery("")
    setOpen(false)
    document.getElementById("purchase-lookup")?.blur()
    setIndex(0)
  }

  return <div className="relative mb-3 text-slate-900">
    <label htmlFor="purchase-lookup" className="mb-1 block text-sm font-medium">Find a product · includes sold-out items</label>
    <Search className="pointer-events-none absolute left-3 top-9 size-4 text-slate-400" />
    <input id="purchase-lookup" autoComplete="off" role="combobox" aria-expanded={open} aria-autocomplete="list"
      aria-controls="purchase-results" aria-activedescendant={open && results[index] ? "purchase-option-"+index : undefined}
      className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm focus:border-emerald-600"
      placeholder="Search by product name, generic name, SKU or barcode"
      value={selected?.name ?? query}
      onFocus={e => {e.target.select(); setOpen(true); setIndex(0)}}
      onBlur={() => setOpen(false)}
      onChange={e => {setQuery(e.target.value); select(""); setIndex(0); setOpen(true)}}
      onKeyDown={e => {
        if (e.key === "Escape") {setOpen(false); return}
        if (e.key === "Enter") {
          e.preventDefault()
          if (open && results[index]) choose(results[index].p)
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          const next = Math.max(0, Math.min(results.length-1, index + (e.key === "ArrowDown" ? 1 : -1)))
          setIndex(next)
          setOpen(true)
          requestAnimationFrame(() => document.getElementById("purchase-option-"+next)?.scrollIntoView({block:"nearest"}))
        }
      }}/>
    {open && <ul id="purchase-results" role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
      {results.map(({p},i) => {
        const qty = available.get(p.id) ?? 0
        return <li key={p.id} role="option" id={"purchase-option-"+i} aria-selected={i===index}
          onMouseDown={e=>e.preventDefault()} onClick={()=>choose(p)}
          className={"flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-emerald-50 "+(i===index?"bg-emerald-50":"")}>
          <div><strong>{p.name}</strong><div className="text-xs text-slate-500">{[p.sku,p.barcode,p.genericName,p.manufacturer].filter(Boolean).join(" · ")}</div></div>
          <span className={"shrink-0 text-xs font-semibold "+(qty?"text-emerald-700":"text-orange-700")}>{qty ? Number(qty.toFixed(3))+" "+p.unit : "Sold out"}</span>
        </li>
      })}
      {!results.length && <li className="p-3 text-sm">No matching active products. Try a shorter name or add a new product.</li>}
    </ul>}
  </div>
}
