import { describe, expect, it, vi } from "vitest";
import { lookupInvoiceByKey } from "./nfeLookup";
import { FUEL_INVOICE_KEY, FUEL_NFE_XML } from "../shared/nfe.fixtures";

const jsonResponse = (data: unknown) =>
  new Response(JSON.stringify(data), {
    headers: { "content-type": "application/json" },
  });

describe("invoice lookup", () => {
  it("combines provider items with a CNPJ registry issuer using an authorized GET", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async (url, init) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        if (String(url).includes("/nota/")) {
          expect(new Headers(init?.headers).get("authorization")).toBe(
            "Bearer test-secret"
          );
          return jsonResponse({
            notaFiscal: {
              numero: "00012345",
              serie: "0001",
              data_emissao: "2026-12-17T12:00:00-03:00",
              emitente: { cnpj: "12345678000195" },
              itens: [
                {
                  codigo: "G1",
                  descricao: "GASOLINA COMUM",
                  ncm: "27101259",
                  cfop: "5405",
                  quantidade: "1000,000",
                  unidade: "L",
                  valor_unitario: "R$ 5,7500",
                  valor_total: "R$ 5.750,00",
                },
                {
                  codigo: "D1",
                  nome: "DIESEL S10",
                  ncm: "27101932",
                  qCom: "500.000",
                  uCom: "L",
                  vUnCom: "6.1000",
                  vProd: "3050.00",
                },
              ],
            },
          });
        }
        expect(String(url)).toContain(
          `/api/cnpj/v1/${FUEL_INVOICE_KEY.slice(6, 20)}`
        );
        return jsonResponse({
          razao_social: "Distribuidora de Combustíveis Ltda",
          nome_fantasia: "Distribuidora",
        });
      });
    const result = await lookupInvoiceByKey(FUEL_INVOICE_KEY, {
      fetchImpl,
      providerUrl: "https://api.test/nota/{key}",
      providerToken: "test-secret",
      registryUrl: "https://api.test/api/cnpj/v1/{cnpj}",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      source: "provider",
      providerConfigured: true,
      issuerName: "Distribuidora de Combustíveis Ltda",
      issuerTradeName: "Distribuidora",
      number: "12345",
      series: "1",
      issuedAt: "2026-12-17T15:00:00.000Z",
      totalCents: 880000,
      warnings: [],
    });
    expect(result.items.map(item => item.suggestedFuelType)).toEqual([
      "gasolina_comum",
      "diesel_s10",
    ]);
  });

  it("returns registry identity and derives invoice fields from the key", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        razao_social: "Distribuidora Ltda",
        nome_fantasia: "Distribuidora",
      })
    );
    const result = await lookupInvoiceByKey(FUEL_INVOICE_KEY, {
      fetchImpl,
      providerUrl: null,
      registryUrl: "https://api.test/cnpj/{cnpj}",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      source: "cnpj-registry",
      providerConfigured: false,
      issuerName: "Distribuidora Ltda",
      issuerTradeName: "Distribuidora",
      number: "12345",
      series: "1",
      issuedAt: null,
      totalCents: null,
      items: [],
      warnings: [],
    });
  });

  it("never throws on network failures and returns key-only prefill", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("offline"));
    const result = await lookupInvoiceByKey(FUEL_INVOICE_KEY, {
      fetchImpl,
      providerUrl: "https://api.test/nota/{key}",
      registryUrl: "https://api.test/cnpj/{cnpj}",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.source).toBe("key-only");
    expect(result.issuerName).toBeNull();
    expect(result.warnings).toHaveLength(2);
  });

  it("parses provider XML and skips the registry when issuer name is already available", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(FUEL_NFE_XML, {
        headers: { "content-type": "application/xml" },
      })
    );
    const result = await lookupInvoiceByKey(FUEL_INVOICE_KEY, {
      fetchImpl,
      providerUrl: "https://api.test/nota/{key}",
      registryUrl: "https://api.test/cnpj/{cnpj}",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      source: "provider",
      issuerName: "Distribuidora de Combustíveis Paulista Ltda",
      issuerTradeName: "Distribuidora Paulista",
      number: "12345",
      series: "1",
      totalCents: 880000,
      issuedAt: "2026-12-17T15:00:00.000Z",
      warnings: [],
    });
    expect(result.items).toHaveLength(2);
  });

  it("accepts a raw XML string embedded in provider JSON", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ xml: FUEL_NFE_XML }));
    const result = await lookupInvoiceByKey(FUEL_INVOICE_KEY, {
      fetchImpl,
      providerUrl: "https://api.test/{key}",
      registryUrl: null,
    });
    expect(result.source).toBe("provider");
    expect(result.items).toHaveLength(2);
    expect(result.issuerName).toBe(
      "Distribuidora de Combustíveis Paulista Ltda"
    );
  });

  it("rejects an invalid check digit before making any request", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const invalidKey = `${FUEL_INVOICE_KEY.slice(0, 43)}${FUEL_INVOICE_KEY[43] === "9" ? "0" : "9"}`;
    await expect(
      lookupInvoiceByKey(invalidKey, {
        fetchImpl,
        registryUrl: null,
      })
    ).rejects.toThrow("Chave de acesso inválida.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
