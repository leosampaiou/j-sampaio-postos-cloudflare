import { describe, expect, it } from "vitest";
import { createSalaryReceiptPdf } from "./salaryReceiptPdf";

describe("createSalaryReceiptPdf", () => {
  it("gera um PDF válido com a composição do pagamento", () => {
    const { doc, filename, amountWords } = createSalaryReceiptPdf({
      id: 12,
      paymentDate: "2026-12-30",
      amountCents: 315_000,
      baseAmountCents: 300_000,
      commissionCents: 25_500,
      deductionsCents: 10_500,
      deductionsDescription: "Adiantamento salarial",
      employeeName: "Funcionário Teste",
      employeeCpf: "52998224725",
      employeeAddress: "Rua Central, 10, Centro",
      employer: {
        legalName: "J Sampaio Postos Ltda.",
        tradeName: "J Sampaio Postos",
        cnpj: "00.000.000/0001-00",
        address: "Rua Principal, 100",
        city: "Vargem Grande",
        state: "MA",
        postalCode: "65430-000",
      },
    });

    const bytes = new Uint8Array(doc.output("arraybuffer"));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(filename).toContain("20261230");
    expect(amountWords).toBe("três mil e cento e cinquenta reais");
  });

  it("acomoda uma descrição de desconto extensa sem sobrepor a assinatura", () => {
    const { doc } = createSalaryReceiptPdf({
      id: 13,
      paymentDate: "2026-12-30",
      amountCents: 300_000,
      baseAmountCents: 315_000,
      commissionCents: 0,
      deductionsCents: 15_000,
      deductionsDescription: "Ajuste salarial detalhado "
        .repeat(18)
        .slice(0, 500),
      employeeName: "Funcionário Teste",
      employeeCpf: "52998224725",
      employeeAddress: "Rua Central, 10, Centro",
      employer: {
        legalName: "J Sampaio Postos Ltda.",
        tradeName: "J Sampaio Postos",
        cnpj: "00.000.000/0001-00",
        address: "Rua Principal, 100",
        city: "Vargem Grande",
        state: "MA",
        postalCode: "65430-000",
      },
    });

    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(
      new TextDecoder()
        .decode(new Uint8Array(doc.output("arraybuffer")))
        .slice(0, 5)
    ).toBe("%PDF-");
  });
});
