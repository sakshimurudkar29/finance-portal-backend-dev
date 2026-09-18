import { prisma } from "../../lib/prisma";
import { ExchangeRatesSnapshot } from "./types";

export class CurrencyConversionService {
  /**
   * Default benchmark market exchange rates relative to USD (USD = 1.0)
   * 1 unit of foreign currency = X USD
   */
  public static readonly DEFAULT_USD_RATES: Record<string, number> = {
    USD: 1.0,
    EUR: 1.08, // 1 EUR = 1.08 USD
    GBP: 1.28, // 1 GBP = 1.28 USD
    CAD: 0.74, // 1 CAD = 0.74 USD
    AUD: 0.66, // 1 AUD = 0.66 USD
    JPY: 0.0067, // 1 JPY = 0.0067 USD
    INR: 0.012, // 1 INR = 0.012 USD
    CHF: 1.12, // 1 CHF = 1.12 USD
    SGD: 0.76, // 1 SGD = 0.76 USD
  };

  /**
   * Load organization exchange rates and compile an immutable rates dictionary
   * for converting any currency into the target reporting currency.
   */
  public static async getExchangeRatesSnapshot(
    organizationId: string,
    reportingCurrency: string = "USD",
    ratesTimestamp: Date = new Date()
  ): Promise<ExchangeRatesSnapshot> {
    const targetCurr = reportingCurrency.toUpperCase();

    // Query organization specific custom exchange rates
    const customRates = await (prisma as any).organizationExchangeRate.findMany({
      where: {
        organizationId,
      },
    });

    const customRateMap = new Map<string, number>();
    for (const cr of customRates) {
      customRateMap.set(`${cr.sourceCurrency.toUpperCase()}_${cr.targetCurrency.toUpperCase()}`, cr.rate);
    }

    // Build rate multiplier for each known currency: 1 [Currency] = X [ReportingCurrency]
    const compiledRates: Record<string, number> = {};
    const allCurrencies = Array.from(
      new Set([...Object.keys(this.DEFAULT_USD_RATES), targetCurr])
    );

    for (const source of allCurrencies) {
      if (source === targetCurr) {
        compiledRates[source] = 1.0;
        continue;
      }

      // Check direct custom override
      const directKey = `${source}_${targetCurr}`;
      if (customRateMap.has(directKey)) {
        compiledRates[source] = customRateMap.get(directKey)!;
        continue;
      }

      // Check inverse custom override
      const inverseKey = `${targetCurr}_${source}`;
      if (customRateMap.has(inverseKey) && customRateMap.get(inverseKey)! > 0) {
        compiledRates[source] = Math.round((1 / customRateMap.get(inverseKey)!) * 100000) / 100000;
        continue;
      }

      // Triangulate via USD benchmark
      const sourceInUsd = this.DEFAULT_USD_RATES[source] || 1.0;
      const targetInUsd = this.DEFAULT_USD_RATES[targetCurr] || 1.0;
      // 1 source = sourceInUsd USD = (sourceInUsd / targetInUsd) targetCurr
      const crossRate = sourceInUsd / targetInUsd;
      compiledRates[source] = Math.round(crossRate * 100000) / 100000;
    }

    return {
      reportingCurrency: targetCurr,
      rates: compiledRates,
      ratesTimestamp,
    };
  }

  /**
   * Convert an amount into reporting currency using a provided rates snapshot
   */
  public static convert(
    amount: number,
    sourceCurrency: string,
    reportingCurrency: string,
    rates: Record<string, number>
  ): { convertedAmount: number; rateUsed: number } {
    const src = (sourceCurrency || "USD").toUpperCase();
    const tgt = (reportingCurrency || "USD").toUpperCase();

    if (src === tgt) {
      return { convertedAmount: Math.round(amount * 100) / 100, rateUsed: 1.0 };
    }

    const rateUsed = rates[src] !== undefined ? rates[src] : 1.0;
    const convertedAmount = Math.round(amount * rateUsed * 100) / 100;

    return {
      convertedAmount,
      rateUsed,
    };
  }
}

