import { describe, expect, it } from "vitest";
import {
  formatInvoiceLabel,
  isValidAccessKey,
  normalizeAccessKey,
  parseAccessKey,
  suggestFuelType,
} from "./nfe";
import { FUEL_INVOICE_KEY } from "./nfe.fixtures";

describe("NF-e access key", () => {
  it("normalizes raw, grouped, URN and NFC-e QR-code text", () => {
    const key = FUEL_INVOICE_KEY;
    const groups = key.match(/.{4}/g)!.join(" \r\n ");
    const qr = `https://www.nfce.fazenda.sp.gov.br/qrcode?p=${encodeURIComponent(`${key}|2|2|1|ABCDEF0123456789`)}`;
    expect(normalizeAccessKey(key)).toBe(key);
    expect(normalizeAccessKey(`DANFE  ${groups}\r\n`)).toBe(key);
    expect(normalizeAccessKey(`nfe://consulta?p=${key}|2|2|1|SIGNATURE`)).toBe(
      key
    );
    expect(normalizeAccessKey(qr)).toBe(key);
    expect(normalizeAccessKey(`https://nfce.test/qr?chave=${key}`)).toBe(key);
  });

  it("returns null for incomplete or unrelated input", () => {
    expect(normalizeAccessKey("")).toBeNull();
    expect(normalizeAccessKey("NF-e 12345")).toBeNull();
    expect(normalizeAccessKey("3526 1234 extra 5678")).toBeNull();
  });

  it("validates the modulo-11 check digit and rejects incorrect lengths", () => {
    expect(isValidAccessKey(FUEL_INVOICE_KEY)).toBe(true);
    expect(
      isValidAccessKey(
        `${FUEL_INVOICE_KEY.slice(0, 43)}${FUEL_INVOICE_KEY[43] === "9" ? "0" : "9"}`
      )
    ).toBe(false);
    expect(isValidAccessKey("3526121234")).toBe(false);
  });

  it("parses UF, period, issuer, model, series and plain invoice number", () => {
    expect(parseAccessKey(FUEL_INVOICE_KEY)).toEqual({
      key: FUEL_INVOICE_KEY,
      uf: "SP",
      ufName: "São Paulo",
      issuedYear: 2026,
      issuedMonth: 12,
      issuerCnpj: "12345678000195",
      model: "55",
      series: "1",
      number: "12345",
      emissionType: "Normal",
      checkDigit: FUEL_INVOICE_KEY[43],
      valid: true,
    });
    expect(parseAccessKey("invalid")).toBeNull();
  });

  it("preserves an invalid check digit in parsed key information", () => {
    const key = `${FUEL_INVOICE_KEY.slice(0, 43)}${FUEL_INVOICE_KEY[43] === "9" ? "0" : "9"}`;
    expect(parseAccessKey(key)).toMatchObject({ key, valid: false });
  });

  it("formats NF-e and NFC-e labels without padding the number", () => {
    expect(
      formatInvoiceLabel({ model: "55", series: "1", number: "12345" })
    ).toBe("NF-e 12345 · série 1");
    expect(formatInvoiceLabel({ model: "65", series: "2", number: "5" })).toBe(
      "NFC-e 5 · série 2"
    );
  });
});

describe("fuel item classification", () => {
  it("accepts supported gasoline and S10 diesel descriptions with volume units", () => {
    expect(
      suggestFuelType({
        description: "GASOLINA COMUM",
        ncm: "27101259",
        unit: "L",
      })
    ).toBe("gasolina_comum");
    expect(
      suggestFuelType({ description: "Gasolina C", ncm: "271012", unit: "LTR" })
    ).toBe("gasolina_comum");
    expect(
      suggestFuelType({
        description: "ÓLEO DIESEL S10",
        ncm: "27.10.19.32",
        unit: "litros",
      })
    ).toBe("diesel_s10");
    expect(
      suggestFuelType({
        description: "DIESEL BS10",
        ncm: "27101932",
        unit: "LT",
      })
    ).toBe("diesel_s10");
    expect(
      suggestFuelType({
        description: "OL DIESEL S10",
        ncm: "27102000",
        unit: "L",
      })
    ).toBe("diesel_s10");
  });

  it("does not guess unsupported fuel types or diesel S500", () => {
    expect(
      suggestFuelType({
        description: "GASOLINA ADITIVADA",
        ncm: "27101259",
        unit: "L",
      })
    ).toBeNull();
    expect(
      suggestFuelType({
        description: "ETANOL HIDRATADO",
        ncm: "22071000",
        unit: "L",
      })
    ).toBeNull();
    expect(
      suggestFuelType({ description: "ARLA 32", ncm: "382499", unit: "L" })
    ).toBeNull();
    expect(
      suggestFuelType({
        description: "DIESEL S500",
        ncm: "27101921",
        unit: "L",
      })
    ).toBeNull();
    expect(
      suggestFuelType({
        description: "Lubrificante",
        ncm: "27101931",
        unit: "L",
      })
    ).toBeNull();
  });

  it("requires a fuel NCM and a volume unit", () => {
    expect(
      suggestFuelType({ description: "GASOLINA COMUM", unit: "L" })
    ).toBeNull();
    expect(
      suggestFuelType({
        description: "GASOLINA COMUM",
        ncm: "84212300",
        unit: "L",
      })
    ).toBeNull();
    expect(
      suggestFuelType({
        description: "GASOLINA COMUM",
        ncm: "27101259",
        unit: "M3",
      })
    ).toBeNull();
    expect(
      suggestFuelType({
        description: "DIESEL S10",
        ncm: "27101932",
        unit: "UN",
      })
    ).toBeNull();
    expect(suggestFuelType({ ncm: "27101932", unit: "L" })).toBeNull();
  });
});
