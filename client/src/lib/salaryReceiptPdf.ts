import { jsPDF } from "jspdf";
import { salaryAmountInWords } from "@shared/salaryReceipt";

export type SalaryReceiptPdfInput = {
  id: number;
  paymentDate: string;
  amountCents: number;
  baseAmountCents?: number;
  commissionCents?: number;
  deductionsCents?: number;
  deductionsDescription?: string | null;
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
  const baseAmountCents =
    receipt.baseAmountCents && receipt.baseAmountCents > 0
      ? receipt.baseAmountCents
      : receipt.amountCents;
  const commissionCents = receipt.commissionCents ?? 0;
  const deductionsCents = receipt.deductionsCents ?? 0;
  const deductionsDescription = receipt.deductionsDescription?.trim() ?? "";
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

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  const deductionLines = deductionsDescription
    ? doc.splitTextToSize(deductionsDescription, 155)
    : [];
  const descriptionY = 181;
  const separatorY = deductionLines.length
    ? descriptionY + deductionLines.length * 3.2 + 3
    : 185;
  const liquidY = separatorY + 9;
  const amountWordsY = liquidY + 7;
  const compositionBottom = amountWordsY + 6;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(220, 227, 236);
  doc.roundedRect(18, 140, 174, compositionBottom - 140, 3, 3, "FD");
  doc.setTextColor(89, 101, 119);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("COMPOSIÇÃO DO PAGAMENTO", 25, 150);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...ink);
  doc.text("Salário base", 25, 159);
  doc.text(money(baseAmountCents), 185, 159, { align: "right" });
  doc.text("Comissão", 25, 167);
  doc.text(money(commissionCents), 185, 167, { align: "right" });
  doc.text("Descontos / ajustes", 25, 175);
  doc.text(`− ${money(deductionsCents)}`, 185, 175, { align: "right" });
  if (deductionLines.length) {
    doc.setTextColor(89, 101, 119);
    doc.setFontSize(7);
    doc.text(deductionLines, 25, descriptionY, { lineHeightFactor: 1.3 });
  }
  doc.setDrawColor(210, 218, 228);
  doc.line(25, separatorY, 185, separatorY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...navy);
  doc.text("VALOR LÍQUIDO PAGO", 25, liquidY);
  doc.setFontSize(14);
  doc.text(money(receipt.amountCents), 185, liquidY, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...ink);
  doc.text(`(${amountWords})`, 25, amountWordsY, { maxWidth: 160 });

  const declaration = `Declaro, para os devidos fins, que recebi de ${employer.legalName}, inscrita no CNPJ sob nº ${employer.cnpj}, o valor líquido acima indicado, composto pelo salário-base, comissão e descontos/ajustes discriminados neste recibo, referente ao pagamento realizado em ${date}. Dou quitação exclusivamente quanto ao valor líquido aqui descrito.`;
  const declarationLines = doc.splitTextToSize(declaration, 174);
  const declarationY = compositionBottom + 11;
  const declarationLineHeight = 10 * 0.3528 * 1.45;
  const declarationEndY =
    declarationY + (declarationLines.length - 1) * declarationLineHeight;
  doc.setFontSize(10);
  doc.setTextColor(...ink);
  doc.text(declarationLines, 18, declarationY, { lineHeightFactor: 1.45 });

  const signatureOnSecondPage = declarationEndY > 239;
  if (signatureOnSecondPage) {
    doc.addPage();
    doc.setTextColor(...navy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("ASSINATURA DO RECIBO", 105, 64, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    doc.text(`Recibo nº ${String(receipt.id).padStart(6, "0")}`, 105, 74, {
      align: "center",
    });
  }
  const signatureY = signatureOnSecondPage ? 142 : 254;
  doc.setDrawColor(129, 141, 158);
  doc.line(46, signatureY, 164, signatureY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(receipt.employeeName, 105, signatureY + 7, {
    align: "center",
    maxWidth: 160,
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`CPF ${formatCpf(receipt.employeeCpf)}`, 105, signatureY + 13, {
    align: "center",
  });
  doc.setTextColor(91, 103, 120);
  doc.setFontSize(8);
  doc.text(
    "Assinatura do funcionário — assine eletronicamente pelo Gov.br ou à mão.",
    105,
    signatureY + 21,
    { align: "center", maxWidth: 172 }
  );
  doc.setDrawColor(220, 227, 236);
  doc.line(18, 282, 192, 282);
  doc.setTextColor(...navy);
  doc.setFontSize(7);
  doc.text(
    "Documento gerado pelo Sistema de Gestão — J Sampaio Postos",
    105,
    289,
    { align: "center" }
  );

  const dateKey = receipt.paymentDate.replaceAll("-", "");
  return {
    doc,
    filename: `Recibo_Salarial_${receipt.employeeName.replace(/[^a-z0-9]+/gi, "_")}_${dateKey}.pdf`,
    amountWords,
  };
}

export async function shareSalaryReceiptPdf(receipt: SalaryReceiptPdfInput) {
  const { doc, filename } = createSalaryReceiptPdf(receipt);
  const file = new File([doc.output("blob")], filename, {
    type: "application/pdf",
  });
  const date = new Date(`${receipt.paymentDate}T12:00:00`).toLocaleDateString(
    "pt-BR"
  );
  const message = `Olá! Segue o recibo salarial referente a ${date}, no valor líquido de ${money(receipt.amountCents)}.`;

  if (
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({ files: [file], title: filename, text: message });
    return "shared" as const;
  }

  doc.save(filename);
  window.open(
    `https://wa.me/?text=${encodeURIComponent(message)}`,
    "_blank",
    "noopener,noreferrer"
  );
  return "downloaded" as const;
}

export function printSalaryReceiptPdf(receipt: SalaryReceiptPdfInput) {
  const { doc, filename } = createSalaryReceiptPdf(receipt);
  doc.autoPrint({ variant: "non-conform" });
  const url = URL.createObjectURL(doc.output("blob"));
  const printWindow = window.open(url, "_blank");

  if (!printWindow) {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    doc.save(filename);
    return "downloaded" as const;
  }

  printWindow.opener = null;
  window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  return "opened" as const;
}
