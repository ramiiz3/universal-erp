import type { Product, ProductPackaging } from "../context/ERPContext"

export type CompanyBarcodeIdentity = {
  companyName: string
  mobileNumber: string
}

export function normalizeBarcodeCompanyName(companyName: string): string {
  return companyName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 32)
}

export function normalizeBarcodeMobile(mobileNumber: string): string {
  return mobileNumber.replace(/\D/g, "")
}

/**
 * Builds an internal Code 128 value:
 * COMPANYNAME-MOBILEDIGITS-UNIQUEPRODUCTCODE
 *
 * This is an internal company barcode, not a GS1/EAN product identifier.
 */
export function buildCompanyProductBarcode(
  identity: CompanyBarcodeIdentity,
  uniqueProductCode: string,
): string {
  const company = normalizeBarcodeCompanyName(identity.companyName)
  const mobile = normalizeBarcodeMobile(identity.mobileNumber)
  const suffix = uniqueProductCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16)

  if (!company) throw new Error("Enter the company name before generating a barcode.")
  if (mobile.length < 7) throw new Error("Enter the company's mobile number in Settings before generating a barcode.")
  if (suffix.length < 6) throw new Error("A unique product code of at least six characters is required.")

  return `${company}-${mobile}-${suffix}`
}

export function generateCompanyProductBarcode(identity: CompanyBarcodeIdentity): string {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure barcode generation is unavailable in this browser. Enter a barcode manually.")
  }
  // Validate the label identity as before. Keep existing codes intact and use
  // compact numeric Code 128 for new small roll labels. These are internal IDs.
  buildCompanyProductBarcode(identity, "000000")
  const digits = globalThis.crypto.getRandomValues(new Uint32Array(2))
  return "2" + String(digits[0] % 100000).padStart(5, "0") + String(digits[1] % 1000000).padStart(6, "0")
}



type Codes = Pick<Product, "name" | "barcode" | "alternateBarcodes" | "packagings">
const key = (code?: string) => normalizeProductBarcode(code).toLowerCase()

export function productCodes(product: Codes) {
  return [product.barcode, ...(product.alternateBarcodes ?? []), ...(product.packagings ?? []).map(p => p.barcode)]
    .map(key).filter(Boolean)
}

export function checkBarcodes(products: Codes[]) {
  const owners = new Map<string,string>()
  for (const product of products) {
    for (const code of productCodes(product)) {
      if (owners.has(code)) throw new Error(`Barcode ${code} is repeated on ${owners.get(code)} and ${product.name}. Assign one unique barcode per product or pack.`)
      owners.set(code, product.name)
    }
  }
}

export function resolveBarcode(products: Product[], raw: string) {
  const code = key(raw)
  const matches: { product: Product; pack?: ProductPackaging }[] = []
  if (!code) return
  for (const product of products) {
    if ([product.barcode, ...(product.alternateBarcodes ?? [])].some(value=>key(value) === code)) matches.push({ product })
    for (const pack of product.packagings ?? []) if (key(pack.barcode) === code) matches.push({ product, pack })
  }
  if (matches.length > 1) throw new Error("Multiple products or packs use this barcode. Resolve the duplicate in Products before scanning.")
  const match = matches[0]
  if (match?.product.status === "INACTIVE" || match?.product.status === "DISCONTINUED") {
    throw new Error(match.product.name + " is archived or discontinued.")
  }
  return match
}

export function assignBarcodes(products: Product[], codes: Record<string,string>) {
  const next = products.map(product => {
    if (!Object.hasOwn(codes,product.id)) return product
    const barcode = codes[product.id].trim()
    if (!barcode || product.barcode.trim()) throw new Error("Refresh the selection before generating missing codes.")
    return { ...product, barcode }
  })
  checkBarcodes(next)
  return next
}


export type BarcodeLookupProduct = {
  id: string
  name?: string
  barcode?: string | null
  alternateBarcodes?: readonly (string | null | undefined)[] | null
  packagings?: readonly ({ barcode?: string | null } | null | undefined)[] | null
}

/** Normalize scanner, keyboard-wedge and imported product codes consistently. */
export function normalizeProductBarcode(value: unknown): string {
  return String(value ?? "").normalize("NFKC").trim().toLocaleUpperCase()
}

export function getProductBarcodes(product: BarcodeLookupProduct): string[] {
  return [
    product.barcode,
    ...(product.alternateBarcodes ?? []),
    ...(product.packagings ?? []).map((packaging) => packaging?.barcode),
  ].map(normalizeProductBarcode).filter(Boolean)
}

/** Find a product by main, alternate or packaging barcode. */
export function findProductByBarcode<T extends BarcodeLookupProduct>(
  products: readonly T[],
  value: unknown,
): T | undefined {
  const target = normalizeProductBarcode(value)
  if (!target) return undefined
  return products.find((product) => getProductBarcodes(product).includes(target))
}

/** Return a user-facing conflict when any code is already assigned to another product. */
export function findProductBarcodeConflict(
  products: readonly BarcodeLookupProduct[],
  candidate: BarcodeLookupProduct,
  ignoreProductId?: string,
): string | undefined {
  const candidateCodes = new Set(getProductBarcodes(candidate))
  if (!candidateCodes.size) return undefined

  for (const product of products) {
    if (product.id === ignoreProductId || product.id === candidate.id) continue
    const duplicate = getProductBarcodes(product).find((code) => candidateCodes.has(code))
    if (duplicate) {
      return `Barcode ${duplicate} is already assigned to ${product.name || product.id}.`
    }
  }
  return undefined
}
