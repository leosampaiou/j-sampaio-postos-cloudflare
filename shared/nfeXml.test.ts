import { describe, expect, it } from "vitest";
import { isValidAccessKey } from "./nfe";
import { extractAccessKeyFromXml, parseNfeXml } from "./nfeXml";
import {
  FUEL_INVOICE_KEY,
  FUEL_NFE_XML,
  NON_FUEL_INVOICE_KEY,
  NON_FUEL_NFE_XML,
} from "./nfe.fixtures";

describe("NF-e XML", () => {
  it("extracts a namespaced nfeProc with gasoline and diesel items", () => {
    const invoice = parseNfeXml(FUEL_NFE_XML);
    expect(isValidAccessKey(invoice.accessKey!)).toBe(true);
    expect(invoice).toMatchObject({
      accessKey: FUEL_INVOICE_KEY,
      keyInfo: { model: "55", uf: "SP", number: "12345", series: "1" },
      number: "12345",
      series: "1",
      model: "55",
      issuedAt: "2026-12-17T15:00:00.000Z",
      issuer: {
        cnpj: "12345678000195",
        name: "Distribuidora de Combustíveis Paulista Ltda",
        tradeName: "Distribuidora Paulista",
        uf: "SP",
      },
      recipientCnpj: "45678901000123",
      totalCents: 880000,
      warnings: [],
    });
    expect(invoice.items).toHaveLength(2);
    expect(invoice.items[0]).toEqual({
      code: "GAS001",
      description: "GASOLINA COMUM",
      ncm: "27101259",
      cfop: "5405",
      unit: "L",
      quantity: 1000,
      unitValueCents: 575,
      totalCents: 575000,
      suggestedFuelType: "gasolina_comum",
    });
    expect(invoice.items[1]).toMatchObject({
      description: "ÓLEO DIESEL S10",
      quantity: 500,
      unitValueCents: 610,
      totalCents: 305000,
      suggestedFuelType: "diesel_s10",
    });
  });

  it("handles a single item, absent xmlns, date-only emission, CPF and import notes", () => {
    const invoice = parseNfeXml(NON_FUEL_NFE_XML);
    expect(invoice.accessKey).toBe(NON_FUEL_INVOICE_KEY);
    expect(invoice.issuedAt).toBe("2026-12-18T15:00:00.000Z");
    expect(invoice.recipientCnpj).toBe("52998224725");
    expect(invoice.totalCents).toBe(12345);
    expect(invoice.issuer.tradeName).toBeNull();
    expect(invoice.items[0].suggestedFuelType).toBeNull();
    expect(invoice.warnings).toEqual([]);
  });

  it("sums multiple items when the invoice total is absent", () => {
    const xml = FUEL_NFE_XML.replace(/<total>[\s\S]*?<\/total>/, "");
    const invoice = parseNfeXml(xml);
    expect(invoice.totalCents).toBe(880000);
    expect(invoice.items).toHaveLength(2);
  });

  it("preserves timezone offsets and rounds monetary strings to integer cents", () => {
    const xml = FUEL_NFE_XML.replace("5.7500", "0.0050")
      .replace("5750.00", "0.01")
      .replace("3050.00", "0.00")
      .replaceAll("8800.00", "0.01")
      .replace("12:00:00-03:00", "23:30:00+05:30");
    const invoice = parseNfeXml(xml);
    expect(invoice.issuedAt).toBe("2026-12-17T18:00:00.000Z");
    expect(invoice.items[0].unitValueCents).toBe(1);
    expect(invoice.items[1].totalCents).toBe(0);
    expect(invoice.totalCents).toBe(1);
  });

  it("falls back to item totals and reports an inconsistent declared total", () => {
    const invoice = parseNfeXml(
      FUEL_NFE_XML.replace("<vNF>8800.00", "<vNF>8799.00")
    );
    expect(invoice.totalCents).toBe(879900);
    expect(invoice.warnings.join(" ")).toContain("difere da soma");
  });

  it("reads keys from infNFe and protocol and tolerates extraction failures", () => {
    expect(extractAccessKeyFromXml(FUEL_NFE_XML)).toBe(FUEL_INVOICE_KEY);
    expect(
      extractAccessKeyFromXml(
        `<protNFe><infProt><chNFe>${FUEL_INVOICE_KEY}</chNFe></infProt></protNFe>`
      )
    ).toBe(FUEL_INVOICE_KEY);
    expect(extractAccessKeyFromXml("<invalid>")).toBeNull();
  });

  it("warns about an invalid key without silently accepting it as valid", () => {
    const invoice = parseNfeXml(
      FUEL_NFE_XML.replaceAll(
        `NFe${FUEL_INVOICE_KEY}`,
        `NFe${FUEL_INVOICE_KEY.slice(0, 43)}${FUEL_INVOICE_KEY[43] === "9" ? "0" : "9"}`
      ).replaceAll(
        `chNFe>${FUEL_INVOICE_KEY}`,
        `chNFe>${FUEL_INVOICE_KEY.slice(0, 43)}${FUEL_INVOICE_KEY[43] === "9" ? "0" : "9"}`
      )
    );
    expect(invoice.keyInfo?.valid).toBe(false);
    expect(invoice.warnings.join(" ")).toContain("Dígito verificador");
  });

  it.each([
    "",
    "<root><value>123</value></root>",
    "<NFe>",
    `<!DOCTYPE foo SYSTEM "https://example.test/evil.dtd"><NFe></NFe>`,
    "<NFe><infNFe><ide><nNF>1</nNF></ide></infNFe></NFe>",
    "x".repeat(2_000_001),
  ])("rejects invalid input without external entity resolution", xml => {
    expect(() => parseNfeXml(xml)).toThrow(
      /XML.*(?:NF-e válida|DTD|entidades externas)/
    );
  });
});
