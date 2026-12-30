import { jsPDF } from "jspdf";
import { salaryAmountInWords } from "@shared/salaryReceipt";

export type SalaryReceiptPdfInput = {
  id: number;
  paymentDate: string;
  amountCents: number;
  employeeName: string;
  employeeCpf: string;
  employeeAddress: string;
  employer: {
    legalName: string;
    tradeName: string;
    cnpj: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
  };
};

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
const formatCpf = (cpf: string) =>
  cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");

export function createSalaryReceiptPdf(receipt: SalaryReceiptPdfInput) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const navy: [number, number, number] = [16, 46, 99];
  const ink: [number, number, number] = [28, 38, 54];
  const pale: [number, number, number] = [242, 246, 251];
  const amountWords = salaryAmountInWords(receipt.amountCents);
  const employer = receipt.employer;
  const employerAddress = [
    employer.address,
    [employer.city, employer.state].filter(Boolean).join("/"),
    employer.postalCode ? `CEP ${employer.postalCode}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const date = new Date(`${receipt.paymentDate}T12:00:00`).toLocaleDateString(
    "pt-BR"
  );

  doc.setFillColor(...navy);
  doc.rect(0, 0, 210, 42, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(employer.tradeName || "J SAMPAIO POSTOS", 18, 17);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(employer.legalName, 18, 25);
  doc.text(`CNPJ ${employer.cnpj}`, 18, 31);
  doc.text(employerAddress, 18, 37, { maxWidth: 174 });

  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("RECIBO DE PAGAMENTO DE SALÁRIO", 105, 61, { align: "center" });
  doc.setDrawColor(210, 218, 228);
  doc.line(18, 68, 192, 68);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Recibo nº ${String(receipt.id).padStart(6, "0")}`, 18, 79);
  doc.text(`Data do pagamento: ${date}`, 192, 79, { align: "right" });

  doc.setFillColor(...pale);
  doc.roundedRect(18, 88, 174, 43, 3, 3, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(89, 101, 119);
  doc.text("FUNCIONÁRIO", 25, 98);
  doc.setFontSize(12);
  doc.setTextColor(...ink);
  doc.text(receipt.employeeName, 25, 106, { maxWidth: 158 });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`CPF: ${formatCpf(receipt.employeeCpf)}`, 25, 115);
  const addressLines = doc.splitTextToSize(
    `Endereço: ${receipt.employeeAddress}`,
    155
  );
  doc.text(addressLines.slice(0, 2), 25, 123);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(220, 227, 236);
  doc.roundedRect(18, 141, 174, 34, 3, 3, "FD");
  doc.setTextColor(89, 101, 119);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("VALOR PAGO", 25, 151);
  doc.setTextColor(...navy);
  doc.setFontSize(20);
  doc.text(money(receipt.amountCents), 25, 166);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...ink);
  doc.setFontSize(10);
  doc.text(`(${amountWords})`, 192, 166, {
    align: "right",
    maxWidth: 112,
  });

  const declaration = `Declaro, para os devidos fins, que recebi de ${employer.legalName}, inscrita no CNPJ sob nº ${employer.cnpj}, o valor acima indicado, referente ao pagamento de salário realizado em ${date}. Dou plena quitação exclusivamente quanto ao valor aqui descrito.`;
  const declarationLines = doc.splitTextToSize(declaration, 174);
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text(declarationLines, 18, 192, { lineHeightFactor: 1.55 });

  doc.setDrawColor(129, 141, 158);
  doc.line(46, 245, 164, 245);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(receipt.employeeName, 105, 252, { align: "center", maxWidth: 160 });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`CPF ${formatCpf(receipt.employeeCpf)}`, 105, 258, {
    align: "center",
  });
  doc.setTextColor(91, 103, 120);
  doc.setFontSize(8);
  doc.text(
    "Assinatura do funcionário — assine eletronicamente pelo Gov.br ou à mão.",
    105,
    266,
    { align: "center", maxWidth: 172 }
  );
  doc.setDrawColor(220, 227, 236);
  doc.line(18, 278, 192, 278);
  doc.setTextColor(...navy);
  doc.setFontSize(7);
  doc.text(
    "Documento gerado pelo Sistema de Gestão — J Sampaio Postos",
    105,
    285,
    { align: "center" }
  );

  const dateKey = receipt.paymentDate.replaceAll("-", "");
  return {
    doc,
    filename: `Recibo_Salarial_${receipt.employeeName.replace(/[^a-z0-9]+/gi, "_")}_${dateKey}.pdf`,
    amountWords,
  };
}
