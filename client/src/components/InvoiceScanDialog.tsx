import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileCode2,
  Keyboard,
  Loader2,
  ScanBarcode,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import {
  formatInvoiceLabel,
  isValidAccessKey,
  normalizeAccessKey,
  parseAccessKey,
} from "@shared/nfe";
import { type FuelType, fuelTypeLabel } from "@shared/fuel";

export type InvoiceTankOption = {
  id: number;
  name: string;
  code: string;
  fuelType: FuelType;
};

/** Dados prontos para preencher o formulário "Registrar entrada". */
export type InvoiceDraft = {
  token: string;
  supplier?: string;
  invoiceNumber?: string;
  invoiceAccessKey?: string;
  occurredAt?: string;
  quantityLiters?: number;
  totalCents?: number;
  tankId?: number;
  notes?: string;
  summary: string;
};

type DetectedItem = {
  description: string;
  unit: string | null;
  quantity: number;
  totalCents: number;
  suggestedFuelType: FuelType | null;
};

type DetectedInvoice = {
  accessKey: string | null;
  supplier: string | null;
  invoiceNumber: string | null;
  number: string | null;
  series: string | null;
  issuedAt: string | null;
  totalCents: number | null;
  items: DetectedItem[];
  source: "provider" | "cnpj-registry" | "key-only" | "xml";
  warnings: string[];
};

type ScanMode = "camera" | "key" | "xml";

const brl = (cents: number | null | undefined) =>
  typeof cents === "number"
    ? (cents / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })
    : "—";

const num = (value: number | null | undefined, digits = 3) =>
  typeof value === "number"
    ? value.toLocaleString("pt-BR", { maximumFractionDigits: digits })
    : "—";

const dateLabel = (iso: string | null) => {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/** ISO → valor aceito por <input type="datetime-local"> no fuso do aparelho. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatKey = (key: string) => key.replace(/(\d{4})(?=\d)/g, "$1 ");

const centsToInput = (cents: number) =>
  (cents / 100).toFixed(2).replace(".", ",");

/* ------------------------------------------------------------------ */
/* Leitor de câmera: BarcodeDetector nativo com fallback ZXing          */
/* ------------------------------------------------------------------ */

type BarcodeDetectorLike = {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
};

const BARCODE_FORMATS = [
  "code_128",
  "code_39",
  "itf",
  "ean_13",
  "qr_code",
  "data_matrix",
];

function CameraScanner({
  onDetect,
  paused,
}: {
  onDetect: (raw: string) => void;
  paused: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<"starting" | "live" | "denied" | "none">(
    "starting"
  );
  const detectRef = useRef(onDetect);
  detectRef.current = onDetect;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let frame = 0;
    let detector: BarcodeDetectorLike | null = null;
    let zxingControls: { stop: () => void } | null = null;
    let lastRaw = "";
    let lastAt = 0;

    const emit = (raw: string) => {
      const value = raw.trim();
      if (!value || pausedRef.current) return;
      const now = Date.now();
      if (value === lastRaw && now - lastAt < 2500) return;
      lastRaw = value;
      lastAt = now;
      detectRef.current(value);
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("none");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
      } catch {
        if (!cancelled) setStatus("denied");
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      video.setAttribute("playsinline", "true");
      video.muted = true;
      try {
        await video.play();
      } catch {
        // Alguns navegadores exigem interação; o toque no vídeo retoma.
      }
      setStatus("live");

      const Detector = (window as any).BarcodeDetector;
      if (typeof Detector === "function") {
        try {
          const supported: string[] = await Detector.getSupportedFormats?.();
          const formats = supported
            ? BARCODE_FORMATS.filter(format => supported.includes(format))
            : undefined;
          detector = new Detector(formats?.length ? { formats } : undefined);
        } catch {
          detector = null;
        }
      }

      const tick = async () => {
        if (cancelled || !detector) return;
        const canvas = canvasRef.current;
        if (
          !pausedRef.current &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          canvas
        ) {
          const width = Math.min(video.videoWidth, 1280);
          const scale = width / video.videoWidth;
          canvas.width = width;
          canvas.height = Math.round(video.videoHeight * scale);
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            try {
              const codes = await detector.detect(canvas);
              if (codes.length) emit(codes[0].rawValue);
            } catch {
              // quadro sem leitura
            }
          }
        }
        frame = window.setTimeout(tick, 180);
      };

      if (detector) {
        tick();
        return;
      }

      // Fallback universal: @zxing/browser
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromStream(
          stream,
          video,
          result => {
            if (result) emit(result.getText());
          }
        );
        zxingControls = { stop: () => controls.stop() };
      } catch {
        // sem leitor disponível; vídeo continua como guia visual
      }
    };

    start();

    return () => {
      cancelled = true;
      window.clearTimeout(frame);
      zxingControls?.stop();
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);

  return (
    <div className={`scan-camera scan-camera-${status}`}>
      <video
        ref={videoRef}
        className="scan-camera-video"
        muted
        playsInline
        onClick={event => {
          const video = event.currentTarget;
          if (video.paused) video.play().catch(() => undefined);
        }}
      />
      <canvas ref={canvasRef} className="scan-camera-canvas" aria-hidden />
      {status === "live" && <div className="scan-camera-frame" aria-hidden />}
      {status === "starting" && (
        <div className="scan-camera-overlay">
          <Loader2 className="animate-spin" size={22} /> Abrindo a câmera…
        </div>
      )}
      {status === "denied" && (
        <div className="scan-camera-overlay">
          <AlertTriangle size={22} />
          <span>
            A câmera não foi liberada. Permita o acesso nas configurações do
            navegador ou use a chave da nota / o XML.
          </span>
        </div>
      )}
      {status === "none" && (
        <div className="scan-camera-overlay">
          <Camera size={22} />
          <span>
            Este aparelho não oferece leitura por câmera. Informe a chave da
            nota ou importe o XML.
          </span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Diálogo                                                              */
/* ------------------------------------------------------------------ */

export default function InvoiceScanDialog({
  open,
  onOpenChange,
  tanks,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tanks: InvoiceTankOption[];
  onApply: (draft: InvoiceDraft) => void;
}) {
  const [mode, setMode] = useState<ScanMode>("camera");
  const [invoice, setInvoice] = useState<DetectedInvoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manualKey, setManualKey] = useState("");
  const [selectedItem, setSelectedItem] = useState<number | null>(null);
  const [tankId, setTankId] = useState<string>("");
  const [liters, setLiters] = useState<string>("");
  const [value, setValue] = useState<string>("");
  const lookup = trpc.inventory.lookupInvoice.useMutation();
  const parseXml = trpc.inventory.parseInvoiceXml.useMutation();
  const busy = lookup.isPending || parseXml.isPending;

  const reset = useCallback(() => {
    setInvoice(null);
    setError(null);
    setManualKey("");
    setSelectedItem(null);
    setTankId("");
    setLiters("");
    setValue("");
    setMode("camera");
  }, []);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const items = invoice?.items ?? [];
  const currentItem = selectedItem != null ? items[selectedItem] : undefined;
  const currentFuel: FuelType | null = currentItem?.suggestedFuelType ?? null;

  const tanksForFuel = useMemo(
    () =>
      currentFuel ? tanks.filter(tank => tank.fuelType === currentFuel) : tanks,
    [tanks, currentFuel]
  );

  const preselectTank = useCallback(
    (fuel: FuelType | null) => {
      const match = fuel ? tanks.find(tank => tank.fuelType === fuel) : null;
      setTankId(
        match ? String(match.id) : tanks.length === 1 ? String(tanks[0].id) : ""
      );
    },
    [tanks]
  );

  const showInvoice = useCallback(
    (next: DetectedInvoice) => {
      setInvoice(next);
      const firstFueled = next.items.findIndex(item => item.suggestedFuelType);
      const index =
        firstFueled >= 0 ? firstFueled : next.items.length ? 0 : null;
      setSelectedItem(index);
      const fuel = index != null ? next.items[index].suggestedFuelType : null;
      preselectTank(fuel);
      if (index != null) {
        const item = next.items[index];
        setLiters(item.quantity ? String(item.quantity).replace(".", ",") : "");
        setValue(centsToInput(item.totalCents || next.totalCents || 0));
      } else {
        setLiters("");
        setValue(next.totalCents ? centsToInput(next.totalCents) : "");
      }
    },
    [preselectTank]
  );

  const lookupKey = useCallback(
    async (raw: string) => {
      const key = normalizeAccessKey(raw);
      if (!key || !isValidAccessKey(key)) {
        setError(
          "O código lido não parece ser a chave de uma nota fiscal. Posicione o leitor sobre o código de barras do DANFE ou o QR Code da NFC-e."
        );
        return;
      }
      setError(null);
      try {
        const result = await lookup.mutateAsync({ accessKey: key });
        showInvoice({
          accessKey: result.accessKey,
          supplier: result.issuerTradeName || result.issuerName || null,
          invoiceNumber: result.number,
          number: result.number,
          series: result.series,
          issuedAt: result.issuedAt,
          totalCents: result.totalCents,
          items: result.items.map(item => ({
            description: item.description,
            unit: item.unit,
            quantity: item.quantity,
            totalCents: item.totalCents,
            suggestedFuelType: item.suggestedFuelType,
          })),
          source: result.source,
          warnings: result.warnings,
        });
      } catch (err: any) {
        setError(err?.message ?? "Não foi possível consultar a nota fiscal.");
      }
    },
    [lookup, showInvoice]
  );

  const onDetected = useCallback(
    (raw: string) => {
      if (invoice || busy) return;
      lookupKey(raw);
    },
    [invoice, busy, lookupKey]
  );

  const submitManualKey = async () => {
    const key = normalizeAccessKey(manualKey);
    if (!key || !isValidAccessKey(key)) {
      setError(
        "A chave de acesso tem 44 dígitos. Confira os números e tente novamente."
      );
      return;
    }
    await lookupKey(key);
  };

  const onXmlFile = async (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("O arquivo XML deve ter até 5 MB.");
      return;
    }
    setError(null);
    try {
      const xml = await file.text();
      const parsed = await parseXml.mutateAsync({ xml });
      showInvoice({
        accessKey: parsed.accessKey,
        supplier: parsed.issuer.tradeName || parsed.issuer.name || null,
        invoiceNumber: parsed.number,
        number: parsed.number,
        series: parsed.series,
        issuedAt: parsed.issuedAt,
        totalCents: parsed.totalCents,
        items: parsed.items.map(item => ({
          description: item.description,
          unit: item.unit,
          quantity: item.quantity,
          totalCents: item.totalCents,
          suggestedFuelType: item.suggestedFuelType,
        })),
        source: "xml",
        warnings: parsed.warnings,
      });
    } catch (err: any) {
      setError(
        err?.message ??
          "Não foi possível ler o XML. Use o arquivo .xml original da NF-e."
      );
    }
  };

  const keyInfo = invoice?.accessKey ? parseAccessKey(invoice.accessKey) : null;
  const invoiceLabel = keyInfo ? formatInvoiceLabel(keyInfo) : null;
  const totalValue = Number(value.replace(/\./g, "").replace(",", "."));
  const totalLiters = Number(liters.replace(/\./g, "").replace(",", "."));
  const canApply =
    !!invoice &&
    tankId !== "" &&
    Number.isFinite(totalLiters) &&
    totalLiters > 0 &&
    Number.isFinite(totalValue) &&
    totalValue > 0;

  const apply = () => {
    if (!invoice || !canApply) return;
    const numberLabel =
      invoice.number && invoice.series
        ? `${invoice.number}/${invoice.series}`
        : (invoice.number ?? invoiceLabel ?? undefined);
    onApply({
      token:
        globalThis.crypto?.randomUUID?.() ??
        `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      supplier: invoice.supplier ?? undefined,
      invoiceNumber: numberLabel ?? undefined,
      invoiceAccessKey: invoice.accessKey ?? undefined,
      occurredAt: toLocalInput(invoice.issuedAt),
      quantityLiters: Math.round(totalLiters * 1000) / 1000,
      totalCents: Math.round(totalValue * 100),
      tankId: Number(tankId),
      notes: currentItem ? currentItem.description : undefined,
      summary: invoice.number
        ? `NF-e nº ${invoice.number}`
        : (invoiceLabel ?? "Nota lida"),
    });
    onOpenChange(false);
  };

  const handleItemChange = (index: number) => {
    setSelectedItem(index);
    const item = items[index];
    if (!item) return;
    preselectTank(item.suggestedFuelType);
    setLiters(item.quantity ? String(item.quantity).replace(".", ",") : "");
    setValue(centsToInput(item.totalCents || invoice?.totalCents || 0));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="invoice-scan-dialog">
        <DialogHeader>
          <DialogTitle className="invoice-scan-title">
            <ScanBarcode size={20} /> Ler nota fiscal
          </DialogTitle>
          <DialogDescription>
            Aponte a câmera para o código de barras do DANFE (NF-e) ou o QR Code
            da NFC-e. Você também pode digitar a chave ou importar o XML.
          </DialogDescription>
        </DialogHeader>

        {!invoice && (
          <>
            <div
              className="scan-tabs"
              role="tablist"
              aria-label="Forma de leitura"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "camera"}
                className={mode === "camera" ? "active" : ""}
                onClick={() => setMode("camera")}
              >
                <Camera size={16} /> Câmera
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "key"}
                className={mode === "key" ? "active" : ""}
                onClick={() => setMode("key")}
              >
                <Keyboard size={16} /> Chave da nota
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "xml"}
                className={mode === "xml" ? "active" : ""}
                onClick={() => setMode("xml")}
              >
                <FileCode2 size={16} /> Arquivo XML
              </button>
            </div>

            {mode === "camera" && (
              <CameraScanner onDetect={onDetected} paused={busy || !!error} />
            )}

            {mode === "key" && (
              <form
                className="scan-key-form"
                onSubmit={event => {
                  event.preventDefault();
                  submitManualKey();
                }}
              >
                <Label htmlFor="scan-manual-key">
                  Chave de acesso (44 dígitos)
                </Label>
                <Input
                  id="scan-manual-key"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={63}
                  placeholder="0000 0000 0000 0000 …"
                  value={formatKey(manualKey)}
                  onChange={event =>
                    setManualKey(
                      event.target.value.replace(/\D/g, "").slice(0, 44)
                    )
                  }
                />
                <div className="scan-key-hint">
                  {manualKey.length > 0 && manualKey.length < 44
                    ? `${manualKey.length}/44 dígitos`
                    : "A chave fica logo abaixo do código de barras, na parte superior do DANFE."}
                </div>
                <Button
                  className="primary-button"
                  type="submit"
                  disabled={busy || manualKey.length !== 44}
                >
                  {lookup.isPending ? (
                    <>
                      <Loader2 className="animate-spin" size={16} />{" "}
                      Consultando…
                    </>
                  ) : (
                    "Buscar nota"
                  )}
                </Button>
              </form>
            )}

            {mode === "xml" && (
              <div className="scan-xml">
                <Label htmlFor="scan-xml-file">Arquivo XML da NF-e</Label>
                <Input
                  id="scan-xml-file"
                  type="file"
                  accept=".xml,text/xml,application/xml"
                  onChange={event => onXmlFile(event.target.files?.[0] ?? null)}
                />
                <p>
                  O XML traz todos os itens com volume e valor. Ele costuma
                  chegar por e-mail do fornecedor ou pelo portal da SEFAZ.
                </p>
                {parseXml.isPending && (
                  <div className="scan-key-hint">
                    <Loader2 className="animate-spin" size={14} /> Lendo o XML…
                  </div>
                )}
              </div>
            )}

            {busy && mode === "camera" && (
              <div className="scan-status">
                <Loader2 className="animate-spin" size={16} /> Nota lida!
                Buscando os dados do emitente…
              </div>
            )}

            {error && (
              <div className="scan-error" role="alert">
                <AlertTriangle size={16} /> {error}
              </div>
            )}
          </>
        )}

        {invoice && (
          <div className="scan-result">
            <div className="scan-result-head">
              <CheckCircle2 size={18} />
              <div>
                <strong>Nota reconhecida</strong>
                <span>
                  {invoice.source === "xml"
                    ? "Dados completos vindos do XML"
                    : invoice.source === "provider"
                      ? "Dados completos vindos da consulta online"
                      : "Chave e emitente lidos; confira volume e valor"}
                </span>
              </div>
            </div>

            <dl className="scan-result-facts">
              <div>
                <dt>Fornecedor</dt>
                <dd>{invoice.supplier ?? "Não informado"}</dd>
              </div>
              <div>
                <dt>Nota</dt>
                <dd>
                  {invoice.number
                    ? `Nº ${invoice.number}${invoice.series ? ` · série ${invoice.series}` : ""}`
                    : (invoiceLabel ?? "—")}
                </dd>
              </div>
              <div>
                <dt>Emissão</dt>
                <dd>{dateLabel(invoice.issuedAt)}</dd>
              </div>
              <div>
                <dt>Total da nota</dt>
                <dd>{brl(invoice.totalCents)}</dd>
              </div>
              {invoice.accessKey && (
                <div className="scan-result-key">
                  <dt>Chave de acesso</dt>
                  <dd title={invoice.accessKey}>
                    {formatKey(invoice.accessKey)}
                  </dd>
                </div>
              )}
            </dl>

            {items.length > 0 && (
              <fieldset className="scan-items">
                <legend>Qual item está entrando no tanque?</legend>
                {items.map((item, index) => (
                  <label
                    key={`${item.description}-${index}`}
                    className={`scan-item${selectedItem === index ? " selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="scan-item"
                      checked={selectedItem === index}
                      onChange={() => handleItemChange(index)}
                    />
                    <span className="scan-item-main">
                      <strong>{item.description}</strong>
                      <small>
                        {num(item.quantity)} {item.unit ?? ""} ·{" "}
                        {brl(item.totalCents)}
                      </small>
                    </span>
                    {item.suggestedFuelType && (
                      <span className="fuel-type-badge">
                        {fuelTypeLabel(item.suggestedFuelType)}
                      </span>
                    )}
                  </label>
                ))}
              </fieldset>
            )}

            {items.length === 0 && (
              <p className="scan-key-hint scan-manual-hint">
                A chave não traz os itens da nota: digite os litros e o valor
                impressos no DANFE, ou importe o arquivo XML para preencher tudo
                automaticamente.
              </p>
            )}

            <div className="scan-confirm-grid">
              <div className="field">
                <Label htmlFor="scan-tank">Tanque de destino</Label>
                <select
                  id="scan-tank"
                  className="form-select"
                  value={tankId}
                  onChange={event => setTankId(event.target.value)}
                >
                  <option value="" disabled>
                    Selecione
                  </option>
                  {tanksForFuel.map(tank => (
                    <option value={tank.id} key={tank.id}>
                      {tank.name} · {fuelTypeLabel(tank.fuelType)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <Label htmlFor="scan-liters">Litros recebidos</Label>
                <Input
                  id="scan-liters"
                  inputMode="decimal"
                  placeholder="0,000"
                  value={liters}
                  onChange={event => setLiters(event.target.value)}
                />
              </div>
              <div className="field">
                <Label htmlFor="scan-value">Valor total (R$)</Label>
                <Input
                  id="scan-value"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={value}
                  onChange={event => setValue(event.target.value)}
                />
              </div>
            </div>

            {invoice.warnings.length > 0 && (
              <ul className="scan-warnings">
                {invoice.warnings.slice(0, 4).map(warning => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}

            <div className="scan-result-actions">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInvoice(null);
                  setError(null);
                }}
              >
                <X size={16} /> Trocar nota
              </Button>
              <Button
                type="button"
                className="primary-button"
                disabled={!canApply}
                onClick={apply}
              >
                <CheckCircle2 size={16} /> Preencher entrada
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
