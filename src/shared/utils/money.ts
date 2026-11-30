import { Prisma } from "@prisma/client";

export type MoneyInput = Prisma.Decimal | number | string;

export const DEFAULT_CURRENCY = "INR";
export const CURRENCY_DECIMAL_PLACES = 2;
export const RATE_DECIMAL_PLACES = 4;
export const ROUNDING_MODE = Prisma.Decimal.ROUND_HALF_UP;

/**
 * Converts any monetary input (Decimal, number, string) into a Prisma.Decimal.
 * Validates that the input represents a valid finite number.
 */
export function toDecimal(value: MoneyInput): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`[MONETARY ERROR] Cannot convert non-finite number '${value}' to Decimal.`);
    }
    return new Prisma.Decimal(value.toString());
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || isNaN(Number(trimmed))) {
      throw new Error(`[MONETARY ERROR] Cannot convert invalid string '${value}' to Decimal.`);
    }
    return new Prisma.Decimal(trimmed);
  }

  throw new Error(`[MONETARY ERROR] Unsupported input type for toDecimal: ${typeof value}`);
}

/**
 * Rounds a Decimal to standard monetary precision (default 2 decimal places) using ROUND_HALF_UP.
 */
export function roundMoney(value: MoneyInput, scale = CURRENCY_DECIMAL_PLACES): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(scale, ROUNDING_MODE);
}

/**
 * Converts value to monetary precision (2 decimal places) with ROUND_HALF_UP.
 */
export function toMoney(value: MoneyInput): Prisma.Decimal {
  return roundMoney(value, CURRENCY_DECIMAL_PLACES);
}

/**
 * Converts value to rate/unit price precision (4 decimal places) with ROUND_HALF_UP.
 */
export function toRate(value: MoneyInput): Prisma.Decimal {
  return roundMoney(value, RATE_DECIMAL_PLACES);
}

/**
 * Converts an INR amount to integer paise (minor units) for payment gateways (e.g. Razorpay).
 * Eliminates floating-point multiplication drift.
 * Example: 19.99 INR -> 1999 paise
 */
export function toPaise(amount: MoneyInput): number {
  const decimal = toDecimal(amount);
  return decimal.mul(100).toDecimalPlaces(0, ROUNDING_MODE).toNumber();
}

/**
 * Converts integer paise back to an INR Decimal with 2 decimal places.
 * Example: 1999 paise -> 19.99 INR
 */
export function fromPaise(paise: number | string): Prisma.Decimal {
  const decimalPaise = toDecimal(paise);
  return decimalPaise.div(100).toDecimalPlaces(CURRENCY_DECIMAL_PLACES, ROUNDING_MODE);
}

/**
 * Adds two monetary values together and rounds to scale.
 */
export function addMoney(a: MoneyInput, b: MoneyInput, scale = CURRENCY_DECIMAL_PLACES): Prisma.Decimal {
  return toDecimal(a).add(toDecimal(b)).toDecimalPlaces(scale, ROUNDING_MODE);
}

/**
 * Subtracts b from a and rounds to scale.
 */
export function subMoney(a: MoneyInput, b: MoneyInput, scale = CURRENCY_DECIMAL_PLACES): Prisma.Decimal {
  return toDecimal(a).sub(toDecimal(b)).toDecimalPlaces(scale, ROUNDING_MODE);
}

/**
 * Multiplies an amount by a factor and rounds to scale using ROUND_HALF_UP.
 */
export function mulMoney(amount: MoneyInput, factor: MoneyInput, scale = CURRENCY_DECIMAL_PLACES): Prisma.Decimal {
  return toDecimal(amount).mul(toDecimal(factor)).toDecimalPlaces(scale, ROUNDING_MODE);
}

/**
 * Divides an amount by a divisor and rounds to scale using ROUND_HALF_UP.
 */
export function divMoney(amount: MoneyInput, divisor: MoneyInput, scale = CURRENCY_DECIMAL_PLACES): Prisma.Decimal {
  const decDivisor = toDecimal(divisor);
  if (decDivisor.isZero()) {
    throw new Error("[MONETARY ERROR] Division by zero in monetary arithmetic.");
  }
  return toDecimal(amount).div(decDivisor).toDecimalPlaces(scale, ROUNDING_MODE);
}

/**
 * Sums an array of monetary values with cumulative precision and final rounding.
 */
export function sumMoney(items: MoneyInput[], scale = CURRENCY_DECIMAL_PLACES): Prisma.Decimal {
  const total = items.reduce<Prisma.Decimal>((acc, item) => {
    return acc.add(toDecimal(item));
  }, new Prisma.Decimal(0));

  return total.toDecimalPlaces(scale, ROUNDING_MODE);
}

/**
 * Calculates a percentage rate of an amount: amount * (ratePercentage / 100).
 * Rounds to scale using ROUND_HALF_UP.
 */
export function percentMoney(
  amount: MoneyInput,
  ratePercentage: MoneyInput,
  scale = CURRENCY_DECIMAL_PLACES
): Prisma.Decimal {
  const decAmount = toDecimal(amount);
  const decRate = toDecimal(ratePercentage).div(100);
  return decAmount.mul(decRate).toDecimalPlaces(scale, ROUNDING_MODE);
}

export interface LineItemCalculation {
  baseAmount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  netAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
}

/**
 * Calculates a comprehensive line-item financial breakdown with discounts and taxes.
 */
export function calculateLineItem(
  quantity: number,
  unitPrice: MoneyInput,
  taxRatePercentage: MoneyInput = 0,
  discountPercentage: MoneyInput = 0
): LineItemCalculation {
  if (quantity < 0) {
    throw new Error("[MONETARY ERROR] Quantity cannot be negative.");
  }

  const decQuantity = new Prisma.Decimal(quantity);
  const decUnitPrice = toDecimal(unitPrice);
  const baseAmount = decQuantity.mul(decUnitPrice).toDecimalPlaces(CURRENCY_DECIMAL_PLACES, ROUNDING_MODE);

  const discountAmount = percentMoney(baseAmount, discountPercentage);
  const netAmount = baseAmount.sub(discountAmount);
  const taxAmount = percentMoney(netAmount, taxRatePercentage);
  const totalAmount = netAmount.add(taxAmount);

  return {
    baseAmount,
    discountAmount,
    netAmount,
    taxAmount,
    totalAmount,
  };
}

/**
 * Comparison helpers
 */
export function isZero(value: MoneyInput): boolean {
  return toDecimal(value).isZero();
}

export function isPositive(value: MoneyInput): boolean {
  return toDecimal(value).isPositive() && !toDecimal(value).isZero();
}

export function isNegative(value: MoneyInput): boolean {
  return toDecimal(value).isNegative();
}

export function isEqual(a: MoneyInput, b: MoneyInput): boolean {
  return toDecimal(a).equals(toDecimal(b));
}

export function isGreaterThan(a: MoneyInput, b: MoneyInput): boolean {
  return toDecimal(a).greaterThan(toDecimal(b));
}

export function isLessThan(a: MoneyInput, b: MoneyInput): boolean {
  return toDecimal(a).lessThan(toDecimal(b));
}

export function isGreaterThanOrEqual(a: MoneyInput, b: MoneyInput): boolean {
  return toDecimal(a).greaterThanOrEqualTo(toDecimal(b));
}

export function isLessThanOrEqual(a: MoneyInput, b: MoneyInput): boolean {
  return toDecimal(a).lessThanOrEqualTo(toDecimal(b));
}

/**
 * Safe serialization for API responses:
 * Converts Decimal, number, or string to a primitive JavaScript number with 2 decimal places.
 * Guarantees backward compatibility for existing frontend clients.
 */
export function serializeMoney(value: MoneyInput | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const dec = toDecimal(value);
  return Number(dec.toFixed(CURRENCY_DECIMAL_PLACES));
}

/**
 * Formats a monetary amount into a clean display string.
 * Example: 1500.5 -> "Rs. 1,500.50"
 */
export function formatMoney(amount: MoneyInput, currency = DEFAULT_CURRENCY): string {
  const dec = roundMoney(amount);
  const formattedNumber = dec.toNumber().toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return currency === "INR" ? `Rs. ${formattedNumber}` : `${currency} ${formattedNumber}`;
}
