import { purchaseMethods, type PurchaseTerms } from "../lib/purchaseSettlement"

export default function PurchasePayment({ terms, onChange, date }: {
  terms: PurchaseTerms; onChange: (terms: PurchaseTerms) => void; date: string
}) {
  return <fieldset className="col-span-full rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-900">
    <legend className="px-1 font-semibold">Purchase payment type</legend>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {purchaseMethods.map(method => <label key={method} className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-2 py-2.5 font-medium ${terms.method === method ? "border-emerald-800 bg-emerald-800 text-white" : "border-slate-200 bg-white"}`}>
        <input type="radio" name="purchase-payment" required checked={terms.method === method}
          onChange={() => onChange({ ...terms, method })} />{method}
      </label>)}
    </div>
    <p className="mt-2 text-xs leading-5">{{
      "": "Choose how this receipt will be settled. The choice applies to every line.",
      Cash: "Paid from the cash drawer on the purchase date. A paid bill is recorded automatically.",
      Card: "Paid by card on the purchase date. Cash in the drawer stays unchanged.",
      Credit: "An unpaid bill will appear in Supplier Invoices. Record payments there.",
      Consignment: "Nothing is due at receipt. Each sale adds the cost of the units sold to Supplier Invoices. Customer returns reverse that cost.",
    }[terms.method]}</p>
    {terms.method === "Credit" && <label className="mt-2 flex flex-wrap items-center gap-3">Payment due
      <input type="date" className="rounded-lg border bg-white p-2" value={terms.dueDate || date} min={date}
        onChange={event => onChange({ ...terms, dueDate: event.target.value })} />
    </label>}
  </fieldset>
}
