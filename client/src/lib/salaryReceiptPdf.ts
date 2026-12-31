import { jsPDF } from "jspdf";
import { salaryAmountInWords } from "@shared/salaryReceipt";
import logoDataUrl from "./assets/jsampaio-postos-logo.jpg?inline";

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

const PAGE_WIDTH = 210;
const LEFT = 18;
const RIGHT = 192;
const CONTENT_WIDTH = RIGHT - LEFT;
const CONTENT_BOTTOM = 273;
const DECLARATION_BOTTOM = 280;
const FOOTER_LINE_Y = 282;
const BODY_LINE_HEIGHT = 4.2;

const colors = {
  navy: [16, 46, 99] as [number, number, number],
  gold: [231, 171, 0] as [number, number, number],
  ink: [34, 42, 55] as [number, number, number],
  muted: [98, 108, 122] as [number, number, number],
  border: [222, 227, 234] as [number, number, number],
  panel: [246, 248, 251] as [number, number, number],
};

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

const formatCpf = (cpf: string) =>
  cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");

const receiptNumber = (id: number) => String(id).padStart(6, "0");

function setBodyText(doc: jsPDF, size: number, color = colors.ink) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(size);
  doc.setTextColor(...color);
}

function addContinuationHeader(doc: jsPDF, receipt: SalaryReceiptPdfInput) {
  doc.setFillColor(...colors.gold);
  doc.rect(0, 0, PAGE_WIDTH, 3, "F");
  doc.addImage(logoDataUrl, "JPEG", LEFT, 9, 36, 23, "jsampaio-postos", "FAST");
  doc.setTextColor(...colors.navy);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("RECIBO DE PAGAMENTO DE SALÁRIO", 63, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...colors.muted);
  doc.text(`Nº ${receiptNumber(receipt.id)} · continuação`, 63, 25);
  doc.setDrawColor(...colors.border);
  doc.line(LEFT, 37, RIGHT, 37);
}

function addFooter(doc: jsPDF, receipt: SalaryReceiptPdfInput) {
  const pageCount = doc.getNumberOfPages();
  const tradeName = receipt.employer.tradeName || "J Sampaio Postos";
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...colors.border);
    doc.line(LEFT, FOOTER_LINE_Y, RIGHT, FOOTER_LINE_Y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...colors.muted);
    doc.text(
      `${tradeName} · Recibo nº ${receiptNumber(receipt.id)}`,
      LEFT,
      288
    );
    doc.text(`Página ${page} de ${pageCount}`, RIGHT, 288, { align: "right" });
  }
  doc.setPage(1);
}

function nextPage(doc: jsPDF, receipt: SalaryReceiptPdfInput) {
  doc.addPage();
  addContinuationHeader(doc, receipt);
  return 45;
}

export function createSalaryReceiptPdf(receipt: SalaryReceiptPdfInput) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const amountWords = salaryAmountInWords(receipt.amountCents);
  const baseAmountCents =
    receipt.baseAmountCents && receipt.baseAmountCents > 0
      ? receipt.baseAmountCents
      : receipt.amountCents;
  const commissionCents = receipt.commissionCents ?? 0;
  const deductionsCents = receipt.deductionsCents ?? 0;
  const deductionsDescription = receipt.deductionsDescription?.trim() ?? "";
  const employer = receipt.employer;
  const date = new Date(`${receipt.paymentDate}T12:00:00`).toLocaleDateString(
    "pt-BR"
  );
  const employerAddress = [
    employer.address,
    [employer.city, employer.state].filter(Boolean).join("/"),
    employer.postalCode ? `CEP ${employer.postalCode}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  // Cabeçalho da empresa: marca à esquerda e identificação legal à direita.
  doc.setFillColor(...colors.gold);
  doc.rect(0, 0, PAGE_WIDTH, 3, "F");
  doc.addImage(
    logoDataUrl,
    "JPEG",
    LEFT,
    10,
    52,
    33.4,
    "jsampaio-postos",
    "FAST"
  );
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(...colors.gold);
  doc.text("DADOS DO EMPREGADOR", 82, 16);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...colors.navy);
  const legalName =
    employer.legalName || employer.tradeName || "J Sampaio Postos";
  const legalNameLines = doc.splitTextToSize(legalName, 110).slice(0, 2);
  doc.text(legalNameLines, 82, 23, { lineHeightFactor: 1.2 });
  const companyInfoY = 23 + (legalNameLines.length - 1) * 4.5 + 6;
  setBodyText(doc, 8, colors.ink);
  doc.text(`CNPJ ${employer.cnpj}`, 82, companyInfoY);
  const addressLines = doc.splitTextToSize(employerAddress, 110).slice(0, 2);
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.muted);
  doc.text(addressLines, 82, companyInfoY + 6, { lineHeightFactor: 1.2 });
  doc.setDrawColor(...colors.border);
  doc.line(LEFT, 49, RIGHT, 49);

  // Título e metadados do documento.
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...colors.navy);
  doc.text("RECIBO DE PAGAMENTO DE SALÁRIO", LEFT, 62);
  doc.setFillColor(...colors.gold);
  doc.roundedRect(LEFT, 66, 27, 1.5, 0.7, 0.7, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(...colors.muted);
  doc.text("NÚMERO DO RECIBO", LEFT, 75);
  doc.text("DATA DO PAGAMENTO", RIGHT, 75, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...colors.ink);
  doc.text(receiptNumber(receipt.id), LEFT, 81);
  doc.text(date, RIGHT, 81, { align: "right" });

  // Dados do funcionário em um bloco único e fácil de localizar.
  const employeeTop = 87;
  const employeeNameLines = doc.splitTextToSize(receipt.employeeName, 160);
  const employeeNameY = employeeTop + 17;
  const employeeCpfY = employeeNameY + (employeeNameLines.length - 1) * 4.8 + 7;
  const employeeAddressLines = doc.splitTextToSize(
    `Endereço: ${receipt.employeeAddress}`,
    160
  );
  const employeeAddressY = employeeCpfY + 7;
  const employeeBottom =
    employeeAddressY + (employeeAddressLines.length - 1) * 3.8 + 5;

  doc.setFillColor(...colors.panel);
  doc.setDrawColor(...colors.border);
  doc.roundedRect(
    LEFT,
    employeeTop,
    CONTENT_WIDTH,
    employeeBottom - employeeTop,
    2.2,
    2.2,
    "FD"
  );
  doc.setFillColor(...colors.gold);
  doc.roundedRect(
    LEFT,
    employeeTop + 2,
    1.6,
    employeeBottom - employeeTop - 4,
    0.6,
    0.6,
    "F"
  );
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(...colors.muted);
  doc.text("FUNCIONÁRIO", LEFT + 7, employeeTop + 9);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...colors.ink);
  doc.text(employeeNameLines, LEFT + 7, employeeNameY, {
    lineHeightFactor: 1.2,
  });
  setBodyText(doc, 8.2, colors.ink);
  doc.text(`CPF ${formatCpf(receipt.employeeCpf)}`, LEFT + 7, employeeCpfY);
  doc.setFontSize(8);
  doc.setTextColor(...colors.muted);
  doc.text(employeeAddressLines, LEFT + 7, employeeAddressY, {
    lineHeightFactor: 1.15,
  });

  // Valor líquido e sua representação por extenso recebem o destaque principal.
  const amountWordsLines = doc.splitTextToSize(amountWords, CONTENT_WIDTH - 16);
  const amountTop = employeeBottom + 7;
  const amountCardHeight = 36 + (amountWordsLines.length - 1) * 3.6;
  doc.setFillColor(...colors.navy);
  doc.roundedRect(
    LEFT,
    amountTop,
    CONTENT_WIDTH,
    amountCardHeight,
    2.5,
    2.5,
    "F"
  );
  doc.setFillColor(...colors.gold);
  doc.roundedRect(
    LEFT,
    amountTop + 2,
    1.8,
    amountCardHeight - 4,
    0.7,
    0.7,
    "F"
  );
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(226, 233, 243);
  doc.text("VALOR LÍQUIDO PAGO", LEFT + 8, amountTop + 9);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text(money(receipt.amountCents), RIGHT - 7, amountTop + 17, {
    align: "right",
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(226, 233, 243);
  doc.text("VALOR POR EXTENSO", LEFT + 8, amountTop + 25);
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(amountWordsLines, LEFT + 8, amountTop + 32, {
    lineHeightFactor: 1.15,
  });

  // Composição salarial apresentada como tabela simples, com total em destaque acima.
  let currentY = amountTop + amountCardHeight + 9;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...colors.navy);
  doc.text("COMPOSIÇÃO DO PAGAMENTO", LEFT, currentY);
  doc.setDrawColor(...colors.border);
  doc.line(LEFT, currentY + 3, RIGHT, currentY + 3);
  currentY += 11;

  const rows = [
    { label: "Salário-base", value: money(baseAmountCents), color: colors.ink },
    { label: "Comissão", value: money(commissionCents), color: colors.ink },
    {
      label: "Descontos / ajustes",
      value:
        deductionsCents > 0
          ? `- ${money(deductionsCents)}`
          : money(deductionsCents),
      color: deductionsCents > 0 ? colors.navy : colors.ink,
    },
  ];
  rows.forEach((row, index) => {
    const rowY = currentY + index * 8;
    doc.setFont(
      "helvetica",
      index === 2 && deductionsCents > 0 ? "bold" : "normal"
    );
    doc.setFontSize(8.5);
    doc.setTextColor(...colors.ink);
    doc.text(row.label, LEFT + 2, rowY);
    doc.setTextColor(...row.color);
    doc.text(row.value, RIGHT - 2, rowY, { align: "right" });
    if (index < rows.length - 1) {
      doc.setDrawColor(235, 238, 242);
      doc.line(LEFT + 2, rowY + 3, RIGHT - 2, rowY + 3);
    }
  });
  currentY += rows.length * 8 + 1;

  // Detalhe do desconto pode continuar em outra página sem sobrepor a assinatura.
  if (deductionsDescription) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...colors.muted);
    doc.text("DETALHE DOS DESCONTOS", LEFT + 2, currentY + 2);
    currentY += 7;
    const detailLines = doc.splitTextToSize(
      deductionsDescription,
      CONTENT_WIDTH - 4
    );
    let lineIndex = 0;
    while (lineIndex < detailLines.length) {
      if (currentY + BODY_LINE_HEIGHT > CONTENT_BOTTOM) {
        currentY = nextPage(doc, receipt) + 3;
      }
      const availableLines = Math.max(
        1,
        Math.floor((CONTENT_BOTTOM - currentY) / BODY_LINE_HEIGHT) + 1
      );
      const lines = detailLines.slice(lineIndex, lineIndex + availableLines);
      setBodyText(doc, 8, colors.ink);
      doc.text(lines, LEFT + 2, currentY, { lineHeightFactor: 1.2 });
      lineIndex += lines.length;
      currentY += lines.length * BODY_LINE_HEIGHT + 2;
      if (lineIndex < detailLines.length) currentY = nextPage(doc, receipt) + 3;
    }
  }

  // Declaração e assinatura permanecem juntas sempre que há espaço suficiente.
  const declaration = `Declaro que recebi de ${legalName}, inscrita no CNPJ sob nº ${employer.cnpj}, o valor líquido de ${money(receipt.amountCents)} (${amountWords}), referente ao pagamento salarial realizado em ${date}, conforme composição descrita neste recibo. Dou quitação exclusivamente quanto ao valor líquido aqui registrado.`;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  const declarationLines = doc.splitTextToSize(declaration, CONTENT_WIDTH);
  const declarationAndSignatureHeight =
    44 + Math.max(0, declarationLines.length - 1) * 4.2;
  if (currentY + declarationAndSignatureHeight > DECLARATION_BOTTOM) {
    currentY = nextPage(doc, receipt) + 2;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.navy);
  doc.text("DECLARAÇÃO", LEFT, currentY + 3);
  const declarationY = currentY + 9;
  setBodyText(doc, 8.3, colors.ink);
  doc.text(declarationLines, LEFT, declarationY, { lineHeightFactor: 1.2 });
  const declarationBottom =
    declarationY + (declarationLines.length - 1) * BODY_LINE_HEIGHT + 3;
  const signatureY = declarationBottom + 12;

  doc.setDrawColor(130, 140, 153);
  doc.setLineWidth(0.35);
  doc.line(52, signatureY, 158, signatureY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...colors.ink);
  doc.text(receipt.employeeName, 105, signatureY + 6, {
    align: "center",
    maxWidth: 150,
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.muted);
  doc.text(`CPF ${formatCpf(receipt.employeeCpf)}`, 105, signatureY + 11, {
    align: "center",
  });
  doc.setFontSize(7);
  doc.text(
    "Assinatura do funcionário · à mão ou pelo Gov.br",
    105,
    signatureY + 17,
    {
      align: "center",
    }
  );

  addFooter(doc, receipt);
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
