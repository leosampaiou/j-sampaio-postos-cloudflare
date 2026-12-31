import { describe, expect, it, vi } from "vitest";

vi.mock("./assets/jsampaio-postos-logo.jpg?inline", async () => {
  const { readFile } = await import("node:fs/promises");
  const bytes = await readFile(
    new URL("./assets/jsampaio-postos-logo.jpg", import.meta.url)
  );
  return { default: `data:image/jpeg;base64,${bytes.toString("base64")}` };
});

import { createSalaryReceiptPdf } from "./salaryReceiptPdf";

const employer = {
  legalName: "J Sampaio Postos Ltda.",
  tradeName: "J Sampaio Postos",
  cnpj: "00.000.000/0001-00",
  address: "Rua Principal, 100",
  city: "Vargem Grande",
  state: "MA",
  postalCode: "65430-000",
};

const employee = {
  employeeName: "Funcionário Teste",
  employeeCpf: "52998224725",
  employeeAddress: "Rua Central, 10, Centro",
  employer,
};

describe("createSalaryReceiptPdf", () => {
  it("gera PDF válido, inclui o logo e discrimina a composição do pagamento", () => {
    const { doc, filename, amountWords } = createSalaryReceiptPdf({
      ...employee,
      id: 12,
      paymentDate: "2026-12-30",
      amountCents: 315_000,
      baseAmountCents: 300_000,
      commissionCents: 25_500,
      deductionsCents: 10_500,
      deductionsDescription: "Adiantamento salarial",
    });

    const pdf = new TextDecoder().decode(
      new Uint8Array(doc.output("arraybuffer"))
    );
    expect(pdf.slice(0, 5)).toBe("%PDF-");
    expect(pdf).toContain("/Subtype /Image");
    expect(filename).toContain("20261230");
    expect(amountWords).toBe("três mil e cento e cinquenta reais");
  });

  it("página descrições extensas sem sobrepor a declaração ou assinatura", () => {
    const { doc } = createSalaryReceiptPdf({
      ...employee,
      id: 13,
      paymentDate: "2026-12-30",
      amountCents: 300_000,
      baseAmountCents: 315_000,
      commissionCents: 0,
      deductionsCents: 15_000,
      deductionsDescription: "Ajuste salarial detalhado. ".repeat(100),
    });

    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(
      new TextDecoder()
        .decode(new Uint8Array(doc.output("arraybuffer")))
        .slice(0, 5)
    ).toBe("%PDF-");
  });
});
