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
  return buildCompanyProductBarcode(
    identity,
    globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 8),
  )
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
