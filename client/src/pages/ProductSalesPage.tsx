import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import "./ProductSalesPage.css";
import { parseCurrencyCents } from "@shared/currency";
import {
  businessDateInSaoPaulo,
  shiftCalendarDate,
} from "@shared/businessDate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import QueryError from "@/components/QueryError";
import { toast } from "sonner";
import {
  Barcode,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  Boxes,
  ChartNoAxesCombined,
  ClipboardList,
  PackagePlus,
  Target,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type User = {
  id: number;
  fullName: string;
  role: "frentista" | "gerente" | "administrador";
};
type Product = {
  id: number;
  barcode: string;
  name: string;
  brand: string | null;
  category: string | null;
  specification: string | null;
  priceCents: number;
  stockQuantity: number | null;
  active: boolean;
  commissionMode?: "none" | "percent" | "fixed";
  commissionValue?: number;
};
type CartLine = { product: Product; quantity: number };
const money = (cents: number) =>
  ((cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
const stockMovementLabels: Record<string, string> = {
  opening_balance: "Saldo inicial",
  entry: "Entrada",
  sale: "Venda",
  sale_reversal: "Estorno de venda",
  sale_correction: "Correção de venda",
  adjustment: "Ajuste",
};
const shiftOptions = [
  { value: "manha", label: "Manhã" },
  { value: "tarde", label: "Tarde" },
  { value: "noite", label: "Noite" },
] as const;

function BarcodeScanner({
  onCode,
  disabled = false,
  compact = false,
}: {
  onCode: (code: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer = 0;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error("Câmera indisponível neste navegador.");
        const Detector = (window as any).BarcodeDetector;
        if (!Detector)
          throw new Error(
            "Leitura automática não é compatível neste navegador. Digite ou pesquise o código."
          );
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) return;
        const node = video.current;
        if (!node) return;
        node.srcObject = stream;
        await node.play();
        const detector = new Detector({
          formats: [
            "ean_13",
            "ean_8",
            "upc_a",
            "upc_e",
            "code_128",
            "code_39",
            "itf",
          ],
        });
        setStatus("Aponte a câmera para o código de barras.");
        const scan = async () => {
          if (stopped || !video.current) return;
          try {
            const result = await detector.detect(video.current);
            const code = result?.[0]?.rawValue;
            if (code) {
              stopped = true;
              onCodeRef.current(code);
              setOpen(false);
              return;
            }
          } catch {
            /* O próximo quadro tenta novamente. */
          }
          if (!stopped) timer = window.setTimeout(() => void scan(), 250);
        };
        void scan();
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "Não foi possível abrir a câmera."
        );
        setOpen(false);
        toast.error(
          error instanceof Error
            ? error.message
            : "Não foi possível abrir a câmera. Digite o código manualmente."
        );
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (video.current) video.current.srcObject = null;
    };
  }, [open]);
  return (
    <div className="barcode-tools">
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => setOpen(value => !value)}
      >
        {open ? <CameraOff size={17} /> : <Camera size={17} />}
        {open ? "Fechar câmera" : compact ? "Escanear" : "Ler com câmera"}
      </Button>
      {open && (
        <div className="scanner-preview">
          <video
            ref={video}
            playsInline
            muted
            aria-label="Visualização da câmera para código de barras"
          />
          <p>{status || "Solicitando acesso à câmera…"}</p>
        </div>
      )}
    </div>
  );
}

function SaleRegister({ user }: { user: User }) {
  const utils = trpc.useUtils();
  const [selectedShift, setSelectedShift] = useState<
    (typeof shiftOptions)[number]["value"] | null
  >(null);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [addedNotice, setAddedNotice] = useState("");
  const [confirmationUncertain, setConfirmationUncertain] = useState(false);
  const [receipt, setReceipt] = useState<{
    id: number;
    totalCents: number;
    repeated: boolean;
    date: string;
    shift: string;
    items: { name: string; quantity: number }[];
  } | null>(null);
  const key = useRef(crypto.randomUUID());
  const submittedDate = useRef<string | null>(null);
  const submitLock = useRef(false);
  const currentShift = trpc.products.currentShift.useQuery(undefined, {
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const catalog = trpc.products.catalog.useQuery();
  const sale = trpc.products.createSale.useMutation({
    onSuccess: result => {
      setReceipt({
        id: result.id,
        totalCents: result.totalCents,
        repeated: result.repeated,
        date: submittedDate.current ?? currentShift.data?.date ?? "",
        shift: result.shift,
        items: cart.map(line => ({
          name: line.product.name,
          quantity: line.quantity,
        })),
      });
      setCart([]);
      setSearch("");
      setAddedNotice("");
      setConfirmationUncertain(false);
      key.current = crypto.randomUUID();
      void Promise.all([
        utils.products.slot.invalidate(),
        utils.products.report.invalidate(),
        utils.products.myDashboard.invalidate(),
        utils.products.catalog.invalidate(),
        utils.products.list.invalidate(),
        utils.products.stockHistory.invalidate(),
      ]).catch(() => {
        toast.error(
          `Venda #${result.id} registrada, mas alguns dados não atualizaram. Recarregue a página.`
        );
      });
      toast.success(
        result.repeated
          ? `Venda #${result.id} já estava registrada. Nenhuma duplicação foi criada.`
          : `Venda #${result.id} registrada com sucesso.`
      );
    },
    onError: error => {
      const code = error.data?.code;
      const definitiveFailure = [
        "BAD_REQUEST",
        "FORBIDDEN",
        "CONFLICT",
      ].includes(code ?? "");
      const uncertain = !definitiveFailure;
      setConfirmationUncertain(uncertain);
      if (!uncertain) key.current = crypto.randomUUID();
      toast.error(
        uncertain
          ? "A confirmação não chegou. A venda pode ter sido registrada; mantenha este carrinho e tente confirmar novamente para evitar duplicação."
          : error.message
      );
    },
    onSettled: () => {
      submitLock.current = false;
    },
  });
  const locked = sale.isPending || confirmationUncertain;
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    if (!term) return [];
    return (catalog.data ?? [])
      .filter(product =>
        `${product.name} ${product.brand ?? ""} ${product.barcode} ${product.category ?? ""}`
          .toLocaleLowerCase("pt-BR")
          .includes(term)
      )
      .slice(0, 8);
  }, [catalog.data, search]);
  const total = cart.reduce(
    (sum, line) => sum + line.product.priceCents * line.quantity,
    0
  );
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const addProduct = (product: Product) => {
    const existing = cart.find(line => line.product.id === product.id);
    if (product.stockQuantity === 0) {
      toast.error(`${product.name} está sem estoque.`);
      return;
    }
    if (
      product.stockQuantity !== null &&
      existing &&
      existing.quantity >= product.stockQuantity
    ) {
      toast.error(
        `Estoque insuficiente de ${product.name}. Disponível: ${product.stockQuantity}.`
      );
      return;
    }
    const alreadyAdded = Boolean(existing);
    setCart(current => {
      const existing = current.find(line => line.product.id === product.id);
      return existing
        ? current.map(line =>
            line.product.id === product.id
              ? { ...line, quantity: line.quantity + 1 }
              : line
          )
        : [...current, { product, quantity: 1 }];
    });
    setAddedNotice(
      alreadyAdded
        ? `Quantidade de ${product.name} atualizada no carrinho.`
        : `${product.name} adicionado ao carrinho.`
    );
    setReceipt(null);
    setSearch("");
  };
  const selectByCode = (code: string) => {
    if (locked) return;
    const product = catalog.data?.find(
      item => item.barcode === code && item.active
    );
    if (product) addProduct(product);
    else {
      setSearch(code);
      toast.error(
        "Código não encontrado em produtos ativos. Confira o código ou use a busca manual."
      );
    }
  };
  const handleSearchEnter = () => {
    const term = search.trim();
    if (!term) return;
    const exact = catalog.data?.find(
      product => product.barcode === term && product.active
    );
    const match = exact ?? (filtered.length === 1 ? filtered[0] : undefined);
    if (match) addProduct(match);
    else if (!filtered.length)
      toast.error("Nenhum produto encontrado. Confira o nome ou código.");
  };
  const submit = () => {
    if (submitLock.current || sale.isPending) return;
    if (!cart.length) return toast.error("Adicione ao menos um produto.");
    if (!currentShift.data)
      return toast.error(
        "Aguardando a confirmação do horário oficial para identificar o turno."
      );
    submitLock.current = true;
    submittedDate.current = currentShift.data.date;
    setReceipt(null);
    sale.mutate({
      closureDate: currentShift.data.date,
      shift:
        user.role === "frentista"
          ? undefined
          : (selectedShift ?? currentShift.data.shift),
      idempotencyKey: key.current,
      items: cart.map(line => ({
        productId: line.product.id,
        quantity: line.quantity,
      })),
    });
  };

  const sellerInitials = user.fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0] ?? "")
    .join("")
    .toLocaleUpperCase("pt-BR");
  const activeShift =
    user.role === "frentista"
      ? currentShift.data?.shift
      : (selectedShift ?? currentShift.data?.shift);
  const shiftLabel = shiftOptions.find(
    item => item.value === activeShift
  )?.label;
  const shiftDate = currentShift.data?.date
    ? new Date(`${currentShift.data.date}T12:00:00`).toLocaleDateString("pt-BR")
    : "";

  return (
    <section className="sale-flow-card">
      {receipt ? (
        <section
          className={`sale-success-screen ${receipt.repeated ? "sale-success-replayed" : ""}`}
          role="status"
          aria-live="polite"
        >
          <div className="sale-success-mark">
            <CheckCircle2 size={34} />
          </div>
          <span className="sale-success-eyebrow">
            {receipt.repeated ? "CONFIRMAÇÃO RECUPERADA" : "VENDA REGISTRADA"}
          </span>
          <h2>
            {receipt.repeated
              ? "Esta venda já estava registrada"
              : "Venda concluída"}
          </h2>
          <p className="sale-success-meta">
            Venda #{receipt.id} ·{" "}
            {new Date(`${receipt.date}T12:00:00`).toLocaleDateString("pt-BR")} ·{" "}
            {shiftOptions.find(item => item.value === receipt.shift)?.label ??
              "Turno"}
          </p>
          <p>
            {receipt.repeated
              ? "A venda já existia. Nenhuma duplicação foi criada."
              : "Venda registrada e vinculada ao fechamento do turno."}
          </p>
          <div className="sale-success-items">
            {receipt.items.map((item, index) => (
              <div key={`${item.name}-${index}`}>
                <span>{item.name}</span>
                <strong>
                  {item.quantity} {item.quantity === 1 ? "unidade" : "unidades"}
                </strong>
              </div>
            ))}
          </div>
          <div className="sale-success-total">
            <span>Total confirmado pelo servidor</span>
            <strong>{money(receipt.totalCents)}</strong>
          </div>
          <Button
            className="sale-new-button"
            onClick={() => {
              setReceipt(null);
              setCart([]);
              setSearch("");
              setAddedNotice("");
            }}
          >
            <Plus size={18} /> Registrar outra venda
          </Button>
        </section>
      ) : (
        <>
          <header className="sale-topbar">
            <div className="sale-seller">
              <span className="sale-seller-avatar">{sellerInitials}</span>
              <span>
                <small>Vendedor</small>
                <strong>{user.fullName}</strong>
              </span>
            </div>
            <div
              className={`sale-shift-chip ${activeShift === "manha" ? "morning" : "night"}`}
            >
              <Clock3 size={19} />
              <span>
                <strong>
                  {user.role === "frentista"
                    ? (shiftLabel ??
                      (currentShift.isError
                        ? "Turno indisponível"
                        : "Identificando turno…"))
                    : "Turno da venda"}
                </strong>
                <small>
                  {currentShift.data
                    ? `${shiftDate} · ${currentShift.data.time} · São Paulo`
                    : "Horário oficial"}
                </small>
              </span>
              {user.role !== "frentista" && (
                <select
                  className="sale-shift-select"
                  aria-label="Escolher turno da venda"
                  value={selectedShift ?? currentShift.data?.shift ?? ""}
                  disabled={
                    sale.isPending ||
                    confirmationUncertain ||
                    !currentShift.data
                  }
                  onChange={event =>
                    setSelectedShift(
                      event.target
                        .value as (typeof shiftOptions)[number]["value"]
                    )
                  }
                >
                  {shiftOptions.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </header>

          {currentShift.isError && !currentShift.data && (
            <QueryError
              message="Não foi possível confirmar o turno pelo horário oficial. A venda ficará indisponível até a consulta voltar."
              retry={() => currentShift.refetch()}
            />
          )}
          {confirmationUncertain && (
            <div className="sale-feedback sale-feedback-warning" role="alert">
              <CircleAlert size={20} />
              <span>
                A confirmação não chegou. A venda pode ter sido registrada.
                Mantenha os mesmos itens e toque em “Tentar confirmar novamente”
                para verificar sem duplicar.
              </span>
            </div>
          )}
          {sale.isError && !confirmationUncertain && (
            <div className="sale-feedback sale-feedback-error" role="alert">
              <CircleAlert size={20} />
              <span>
                <strong>A venda não foi registrada.</strong>
                <small>{sale.error.message}</small>
              </span>
            </div>
          )}

          <div className="sale-workspace-grid">
            <section className="sale-entry-panel">
              <div className="sale-panel-heading">
                <span className="sale-panel-icon">
                  <Barcode size={20} />
                </span>
                <span>
                  <h2>Adicionar produtos</h2>
                  <small>Pesquise ou escaneie o código de barras.</small>
                </span>
              </div>
              <div className="field sale-search-field">
                <Label htmlFor="product-search">Produto</Label>
                <div className="product-scan-row sale-search-row">
                  <Input
                    id="product-search"
                    value={search}
                    disabled={locked || catalog.isLoading}
                    onChange={event => {
                      setSearch(event.target.value);
                      setAddedNotice("");
                    }}
                    onKeyDown={event => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleSearchEnter();
                      }
                    }}
                    placeholder="Nome, marca ou código"
                    autoComplete="off"
                  />
                  <BarcodeScanner
                    onCode={selectByCode}
                    disabled={locked}
                    compact
                  />
                </div>
                <small role={catalog.isLoading ? "status" : undefined}>
                  {catalog.isLoading
                    ? "Carregando catálogo para a busca…"
                    : "Ex.: óleo 5W-30 ou os números do código."}
                </small>
              </div>
              {addedNotice && (
                <div
                  className="sale-added-message"
                  role="status"
                  aria-live="polite"
                >
                  <CheckCircle2 size={17} /> {addedNotice}
                </div>
              )}

              {search.trim() ? (
                <div
                  className="product-search-results"
                  role="group"
                  aria-label="Produtos encontrados"
                >
                  {filtered.map(product => (
                    <button
                      type="button"
                      key={product.id}
                      disabled={locked || product.stockQuantity === 0}
                      onClick={() => addProduct(product)}
                    >
                      <span>
                        <strong>{product.name}</strong>
                        <small>
                          {product.brand ? `${product.brand} · ` : ""}Código{" "}
                          {product.barcode} ·{" "}
                          {product.stockQuantity === null
                            ? "Estoque não controlado"
                            : product.stockQuantity === 0
                              ? "Esgotado"
                              : `Estoque: ${product.stockQuantity}`}
                        </small>
                      </span>
                      <b>{money(product.priceCents)}</b>
                      <Plus size={18} />
                    </button>
                  ))}
                  {!filtered.length && (
                    <p role="status">
                      {catalog.isLoading
                        ? "Carregando produtos…"
                        : "Nenhum produto encontrado. Tente outro nome ou código."}
                    </p>
                  )}
                </div>
              ) : (
                <div className="sale-search-hint">
                  <ShoppingCart size={20} />
                  <span>
                    Os produtos adicionados aparecerão no resumo da venda.
                  </span>
                </div>
              )}
              {catalog.isError && (
                <QueryError
                  message="Não foi possível carregar os produtos."
                  retry={() => catalog.refetch()}
                />
              )}
            </section>

            <section className="sale-order-panel" aria-label="Venda atual">
              <div className="sale-order-heading">
                <span>
                  <h2>Venda atual</h2>
                  <small>
                    {itemCount} {itemCount === 1 ? "unidade" : "unidades"}
                  </small>
                </span>
                <span className="sale-order-icon">
                  <ShoppingCart size={19} />
                </span>
              </div>

              {cart.length ? (
                <div className="sale-order-items" aria-live="polite">
                  {cart.map(line => (
                    <div className="sale-order-item" key={line.product.id}>
                      <span className="sale-order-product">
                        <strong>{line.product.name}</strong>
                        <small>
                          {money(line.product.priceCents)} cada · subtotal{" "}
                          {money(line.product.priceCents * line.quantity)}
                        </small>
                      </span>
                      <span className="sale-order-actions">
                        <span className="quantity-control">
                          <button
                            type="button"
                            disabled={locked}
                            aria-label={`Diminuir ${line.product.name}`}
                            onClick={() =>
                              setCart(current =>
                                current.flatMap(row =>
                                  row.product.id !== line.product.id
                                    ? [row]
                                    : row.quantity > 1
                                      ? [{ ...row, quantity: row.quantity - 1 }]
                                      : []
                                )
                              )
                            }
                          >
                            <Minus size={15} />
                          </button>
                          <b>{line.quantity}</b>
                          <button
                            type="button"
                            aria-label={`Aumentar ${line.product.name}`}
                            disabled={
                              locked ||
                              (line.product.stockQuantity !== null &&
                                line.quantity >= line.product.stockQuantity)
                            }
                            onClick={() =>
                              setCart(current =>
                                current.map(row =>
                                  row.product.id === line.product.id
                                    ? { ...row, quantity: row.quantity + 1 }
                                    : row
                                )
                              )
                            }
                          >
                            <Plus size={15} />
                          </button>
                        </span>
                        <button
                          className="sale-remove-item"
                          type="button"
                          disabled={locked}
                          aria-label={`Remover ${line.product.name}`}
                          onClick={() =>
                            setCart(current =>
                              current.filter(
                                row => row.product.id !== line.product.id
                              )
                            )
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="sale-empty-order">
                  <span>
                    <ShoppingCart size={25} />
                  </span>
                  <strong>A venda começa por aqui</strong>
                  <small>
                    Busque um produto ou escaneie o código para adicioná-lo.
                  </small>
                </div>
              )}

              <div className="sale-order-footer">
                <div className="sale-order-total">
                  <span>Total da venda</span>
                  <strong>{money(total)}</strong>
                </div>
                <Button
                  className="sale-confirm-button"
                  disabled={
                    sale.isPending ||
                    catalog.isLoading ||
                    !currentShift.data ||
                    (!cart.length && !confirmationUncertain)
                  }
                  onClick={submit}
                >
                  <Check size={19} />
                  {sale.isPending
                    ? "Registrando venda…"
                    : confirmationUncertain
                      ? "Tentar confirmar novamente"
                      : cart.length
                        ? "Confirmar venda"
                        : "Adicione um produto"}
                </Button>
                <small>
                  {sale.isPending
                    ? "Aguarde a confirmação. Não toque novamente."
                    : "Registrada no turno e incluída no fechamento."}
                </small>
              </div>
            </section>
          </div>
        </>
      )}
    </section>
  );
}

type PeriodPreset = "today" | "7days" | "month" | "custom";
type SharedPeriod = {
  preset: PeriodPreset;
  setPreset: (value: PeriodPreset) => void;
  customFrom: string;
  setCustomFrom: (value: string) => void;
  customTo: string;
  setCustomTo: (value: string) => void;
  from: string;
  to: string;
  invalid: boolean;
};
function PeriodControls({ period }: { period: SharedPeriod }) {
  return (
    <div className="product-period-controls" aria-label="Período do relatório">
      <div
        className="period-presets"
        role="group"
        aria-label="Selecionar período"
      >
        {(
          [
            ["today", "Hoje"],
            ["7days", "Últimos 7 dias"],
            ["month", "Este mês"],
            ["custom", "Personalizado"],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            key={value}
            className={period.preset === value ? "selected" : ""}
            aria-pressed={period.preset === value}
            onClick={() => period.setPreset(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {period.preset === "custom" && (
        <div className="period-custom-fields">
          <div className="field">
            <Label htmlFor="product-period-from">De</Label>
            <Input
              id="product-period-from"
              type="date"
              value={period.customFrom}
              onChange={event => period.setCustomFrom(event.target.value)}
            />
          </div>
          <div className="field">
            <Label htmlFor="product-period-to">Até</Label>
            <Input
              id="product-period-to"
              type="date"
              value={period.customTo}
              onChange={event => period.setCustomTo(event.target.value)}
            />
          </div>
        </div>
      )}
      {period.invalid && (
        <div className="inline-alert" role="alert">
          Informe um período válido; a data inicial não pode ser posterior à
          final.
        </div>
      )}
    </div>
  );
}

function CatalogManager() {
  const utils = trpc.useUtils();
  const query = trpc.products.list.useQuery();
  const [editing, setEditing] = useState<Product | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [specification, setSpecification] = useState("");
  const [price, setPrice] = useState("");
  const [stockQuantity, setStockQuantity] = useState("");
  const [stockReason, setStockReason] = useState("");
  const [mode, setMode] = useState<"none" | "percent" | "fixed">("none");
  const [commissionValue, setCommissionValue] = useState("");
  const [search, setSearch] = useState("");
  const utilsMutation = trpc.products.save.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.products.list.invalidate(),
        utils.products.catalog.invalidate(),
        utils.products.stockHistory.invalidate(),
      ]);
      reset();
      toast.success("Produto salvo no catálogo.");
    },
    onError: error => toast.error(error.message),
  });
  const toggle = trpc.products.setActive.useMutation({
    onSuccess: () => utils.products.list.invalidate(),
    onError: error => toast.error(error.message),
  });
  function reset() {
    setEditing(null);
    setBarcode("");
    setName("");
    setBrand("");
    setCategory("");
    setSpecification("");
    setPrice("");
    setStockQuantity("");
    setStockReason("");
    setMode("none");
    setCommissionValue("");
    setFormOpen(false);
  }
  function startCreate() {
    reset();
    setFormOpen(true);
  }
  function edit(product: Product) {
    setEditing(product);
    setFormOpen(true);
    setBarcode(product.barcode);
    setName(product.name);
    setBrand(product.brand ?? "");
    setCategory(product.category ?? "");
    setSpecification(product.specification ?? "");
    setPrice((product.priceCents / 100).toFixed(2).replace(".", ","));
    setStockQuantity(
      product.stockQuantity === null ? "" : String(product.stockQuantity)
    );
    setStockReason("");
    setMode(product.commissionMode ?? "none");
    setCommissionValue(
      product.commissionMode === "percent"
        ? ((product.commissionValue ?? 0) / 100).toString().replace(".", ",")
        : product.commissionMode === "fixed"
          ? ((product.commissionValue ?? 0) / 100).toFixed(2).replace(".", ",")
          : ""
    );
  }
  function save(event: React.FormEvent) {
    event.preventDefault();
    const priceCents = parseCurrencyCents(price);
    const raw = Number(commissionValue.replace(".", "").replace(",", "."));
    if (priceCents === null)
      return toast.error("Informe um preço válido em reais.");
    if (mode !== "none" && (!Number.isFinite(raw) || raw < 0))
      return toast.error("Informe um valor de comissão válido.");
    const value =
      mode === "percent"
        ? Math.round(raw * 100)
        : mode === "fixed"
          ? parseCurrencyCents(commissionValue)
          : 0;
    if (value === null) return toast.error("Informe uma comissão fixa válida.");
    const stockText = stockQuantity.trim();
    if (editing && editing.stockQuantity !== null && !stockText)
      return toast.error(
        "O controle de estoque não pode ser removido. Informe 0 se o produto estiver esgotado."
      );
    const stockValue = stockText ? Number(stockText) : undefined;
    if (
      stockValue !== undefined &&
      (!Number.isSafeInteger(stockValue) ||
        stockValue < 0 ||
        stockValue > 2_147_483_647)
    )
      return toast.error(
        "Informe uma quantidade inteira de estoque igual ou maior que zero."
      );
    const stockChanged = Boolean(
      editing &&
        (editing.stockQuantity === null
          ? stockValue !== undefined
          : stockValue !== editing.stockQuantity)
    );
    if (stockChanged && stockReason.trim().length < 5)
      return toast.error(
        "Informe o motivo do ajuste de estoque (mínimo 5 caracteres)."
      );
    utilsMutation.mutate({
      id: editing?.id,
      barcode,
      name,
      brand: brand || null,
      category: category || null,
      specification: specification || null,
      priceCents,
      stockQuantity: stockValue,
      stockReason: stockChanged ? stockReason.trim() : undefined,
      commissionMode: mode,
      commissionValue: value,
    });
  }
  const stockValue = stockQuantity.trim() ? Number(stockQuantity) : undefined;
  const stockChanged = Boolean(
    editing &&
      (editing.stockQuantity === null
        ? stockValue !== undefined
        : stockValue !== editing.stockQuantity)
  );
  const visible = (query.data ?? []).filter(item =>
    `${item.name} ${item.brand ?? ""} ${item.barcode}`
      .toLocaleLowerCase("pt-BR")
      .includes(search.trim().toLocaleLowerCase("pt-BR"))
  );
  return (
    <div className="management-workspace product-management-workspace">
      <section className="panel product-catalog-panel">
        <div className="product-section-heading">
          <div>
            <span className="eyebrow">CADASTRO OPERACIONAL</span>
            <h2>Catálogo por unidade</h2>
            <p>
              O código de barras preserva zeros à esquerda. Informar o estoque
              ativa a baixa automática nas vendas; produtos sem contagem ficam
              sem controle. Produtos inativos permanecem no histórico.
            </p>
          </div>
          <span className="product-count">
            {query.data?.length ?? 0} produtos
          </span>
        </div>
        <div className="catalog-actions">
          <Button className="primary-button" onClick={startCreate}>
            <Plus size={17} /> Cadastrar produto
          </Button>
        </div>
        {formOpen && (
          <form className="product-form" onSubmit={save}>
            <div className="form-heading">
              <div>
                <span className="eyebrow">
                  {editing ? "EDIÇÃO DE PRODUTO" : "NOVO CADASTRO"}
                </span>
                <h3>
                  {editing ? `Editar ${editing.name}` : "Cadastrar produto"}
                </h3>
              </div>
              <Button type="button" variant="outline" onClick={reset}>
                Cancelar
              </Button>
            </div>
            <div className="field">
              <Label htmlFor="product-barcode">Código de barras</Label>
              <div className="product-scan-row">
                <Input
                  id="product-barcode"
                  value={barcode}
                  onChange={event => setBarcode(event.target.value)}
                  required
                  maxLength={80}
                />
                <BarcodeScanner onCode={setBarcode} />
              </div>
            </div>
            <div className="field">
              <Label htmlFor="product-name">Nome</Label>
              <Input
                id="product-name"
                value={name}
                onChange={event => setName(event.target.value)}
                required
                maxLength={160}
              />
            </div>
            <div className="field">
              <Label htmlFor="product-brand">Marca</Label>
              <Input
                id="product-brand"
                value={brand}
                onChange={event => setBrand(event.target.value)}
                maxLength={120}
              />
            </div>
            <div className="field">
              <Label htmlFor="product-category">Categoria</Label>
              <Input
                id="product-category"
                value={category}
                onChange={event => setCategory(event.target.value)}
                maxLength={120}
              />
            </div>
            <div className="field">
              <Label htmlFor="product-specification">Especificação</Label>
              <Input
                id="product-specification"
                value={specification}
                onChange={event => setSpecification(event.target.value)}
                maxLength={240}
              />
            </div>
            <div className="field">
              <Label htmlFor="product-price">Preço de venda (R$)</Label>
              <Input
                id="product-price"
                inputMode="decimal"
                value={price}
                onChange={event => setPrice(event.target.value)}
                placeholder="0,00"
                required
              />
            </div>
            <div className="field">
              <Label htmlFor="product-stock">
                {editing
                  ? "Estoque atual (unidades)"
                  : "Estoque inicial (unidades)"}
              </Label>
              <Input
                id="product-stock"
                type="number"
                inputMode="numeric"
                min="0"
                max="2147483647"
                step="1"
                value={stockQuantity}
                onChange={event => setStockQuantity(event.target.value)}
                placeholder={editing ? "Sem controle cadastrado" : "Opcional"}
              />
              <small>
                As vendas dão baixa automática. Deixe vazio para não controlar
                este produto.
              </small>
            </div>
            {stockChanged && (
              <div className="field product-stock-reason">
                <Label htmlFor="product-stock-reason">
                  Motivo do ajuste de estoque
                </Label>
                <Input
                  id="product-stock-reason"
                  value={stockReason}
                  onChange={event => setStockReason(event.target.value)}
                  minLength={5}
                  maxLength={1000}
                  required
                />
                <small>O ajuste fica registrado na auditoria.</small>
              </div>
            )}
            <div className="field">
              <Label htmlFor="product-commission-mode">
                Comissão por produto
              </Label>
              <select
                id="product-commission-mode"
                className="form-select"
                value={mode}
                onChange={event => setMode(event.target.value as typeof mode)}
              >
                <option value="none">Sem comissão</option>
                <option value="percent">Percentual do preço</option>
                <option value="fixed">Valor fixo por unidade</option>
              </select>
            </div>
            {mode !== "none" && (
              <div className="field">
                <Label htmlFor="product-commission-value">
                  {mode === "percent" ? "Percentual (%)" : "Comissão fixa (R$)"}
                </Label>
                <Input
                  id="product-commission-value"
                  inputMode="decimal"
                  value={commissionValue}
                  onChange={event => setCommissionValue(event.target.value)}
                  required
                />
              </div>
            )}
            <div className="product-form-actions">
              <Button
                className="primary-button"
                disabled={utilsMutation.isPending}
              >
                {utilsMutation.isPending
                  ? "Salvando…"
                  : editing
                    ? "Salvar alterações"
                    : "Cadastrar produto"}
              </Button>
              <Button type="button" variant="outline" onClick={reset}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
        <div className="field product-filter">
          <Label htmlFor="product-filter">Filtrar catálogo</Label>
          <Input
            id="product-filter"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Nome, marca ou código"
          />
        </div>
        {query.isLoading && (
          <div className="product-empty-state">Carregando catálogo…</div>
        )}
        {query.isError && (
          <QueryError
            message="Não foi possível carregar o catálogo."
            retry={() => query.refetch()}
          />
        )}
        {!query.isLoading && !query.isError && (
          <div
            className="table-scroll"
            role="region"
            aria-label="Catálogo de produtos"
            tabIndex={0}
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th>Produto / código</th>
                  <th>Categoria</th>
                  <th>Preço</th>
                  <th>Estoque</th>
                  <th>Comissão</th>
                  <th>Status</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(product => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.name}</strong>
                      <small className="product-table-sub">
                        {product.brand ? `${product.brand} · ` : ""}
                        {product.barcode}
                      </small>
                    </td>
                    <td>{product.category || product.specification || "—"}</td>
                    <td>{money(product.priceCents)}</td>
                    <td>
                      {product.stockQuantity === null ? (
                        <span className="status-badge neutral">
                          Não controlado
                        </span>
                      ) : (
                        <strong>{product.stockQuantity} un.</strong>
                      )}
                    </td>
                    <td>
                      {product.commissionMode === "percent"
                        ? `${((product.commissionValue ?? 0) / 100).toLocaleString("pt-BR")}%`
                        : product.commissionMode === "fixed"
                          ? `${money(product.commissionValue ?? 0)} / un.`
                          : "—"}
                    </td>
                    <td>
                      <span
                        className={`status-badge ${product.active ? "success" : "neutral"}`}
                      >
                        {product.active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td>
                      <div className="product-row-actions">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => edit(product)}
                        >
                          Editar
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={toggle.isPending}
                          onClick={() =>
                            toggle.mutate({
                              id: product.id,
                              active: !product.active,
                            })
                          }
                        >
                          {product.active ? "Inativar" : "Reativar"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!visible.length && (
                  <tr>
                    <td colSpan={7}>
                      {search.trim()
                        ? "Nenhum produto corresponde ao filtro."
                        : "Nenhum produto cadastrado ainda."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function StockManagement() {
  const utils = trpc.useUtils();
  const productsQuery = trpc.products.list.useQuery();
  const history = trpc.products.stockHistory.useQuery();
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [movementDate, setMovementDate] = useState(() =>
    businessDateInSaoPaulo()
  );
  const [unitCost, setUnitCost] = useState("");
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const idempotencyKey = useRef(crypto.randomUUID());
  const entry = trpc.products.recordStockEntry.useMutation({
    onSuccess: async result => {
      idempotencyKey.current = crypto.randomUUID();
      setQuantity("");
      setUnitCost("");
      setSupplier("");
      setReference("");
      setNotes("");
      await Promise.all([
        utils.products.list.invalidate(),
        utils.products.catalog.invalidate(),
        utils.products.stockHistory.invalidate(),
      ]);
      toast.success(
        result.repeated
          ? "Esta entrada já havia sido registrada; o estoque não foi duplicado."
          : "Entrada registrada e estoque atualizado."
      );
    },
    onError: error =>
      toast.error(
        `${error.message} Se necessário, tente novamente: a mesma chave de segurança será mantida.`
      ),
  });
  const controlled = (productsQuery.data ?? []).filter(
    product => product.stockQuantity !== null
  );
  const zeroStock = controlled.filter(product => product.stockQuantity === 0);
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsedQuantity = Number(quantity);
    if (!productId)
      return toast.error("Selecione o produto que receberá a entrada.");
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity <= 0)
      return toast.error("A quantidade deve ser um número inteiro positivo.");
    if (!movementDate) return toast.error("Informe a data da entrada.");
    const parsedUnitCostCents = unitCost.trim()
      ? parseCurrencyCents(unitCost)
      : undefined;
    if (
      unitCost.trim() &&
      (parsedUnitCostCents == null || parsedUnitCostCents < 0)
    )
      return toast.error("Informe um custo unitário válido em reais.");
    const unitCostCents = parsedUnitCostCents ?? undefined;
    entry.mutate({
      idempotencyKey: idempotencyKey.current,
      productId: Number(productId),
      quantity: parsedQuantity,
      movementDate,
      unitCostCents,
      supplier: supplier.trim() || undefined,
      reference: reference.trim() || undefined,
      notes: notes.trim() || undefined,
    });
  }
  return (
    <div className="management-workspace stock-workspace">
      <div className="stats-grid stock-stats">
        <article className="stat-card">
          <span>Produtos com estoque controlado</span>
          <strong>
            {productsQuery.isLoading || productsQuery.isError
              ? "—"
              : controlled.length}
          </strong>
        </article>
        <article className="stat-card">
          <span>Produtos sem controle</span>
          <strong>
            {productsQuery.isLoading || productsQuery.isError
              ? "—"
              : (productsQuery.data?.length ?? 0) - controlled.length}
          </strong>
        </article>
        <article className="stat-card stat-card-yellow">
          <span>Produtos zerados</span>
          <strong>
            {productsQuery.isLoading || productsQuery.isError
              ? "—"
              : zeroStock.length}
          </strong>
        </article>
      </div>
      {productsQuery.isError && (
        <QueryError
          message="Não foi possível carregar os produtos para o resumo de estoque."
          retry={() => productsQuery.refetch()}
        />
      )}
      <section className="panel stock-entry-panel">
        <div className="product-section-heading">
          <div>
            <span className="eyebrow">RECEBIMENTO DE MERCADORIA</span>
            <h2>Registrar entrada</h2>
            <p>
              Entradas são auditadas e passam a controlar o estoque do produto
              automaticamente, inclusive quando antes estava sem controle.
            </p>
          </div>
          <span className="stock-heading-icon">
            <PackagePlus size={21} />
          </span>
        </div>
        <form className="stock-entry-form" onSubmit={submit}>
          <div className="field">
            <Label htmlFor="stock-entry-product">Produto</Label>
            <select
              className="form-select"
              id="stock-entry-product"
              value={productId}
              onChange={event => setProductId(event.target.value)}
              required
              disabled={productsQuery.isLoading || productsQuery.isError}
            >
              <option value="">Selecione um produto</option>
              {(productsQuery.data ?? []).map(product => (
                <option key={product.id} value={product.id}>
                  {product.name} · {product.barcode}
                  {product.stockQuantity === null
                    ? " · sem controle"
                    : ` · saldo ${product.stockQuantity}`}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <Label htmlFor="stock-entry-quantity">Quantidade recebida</Label>
            <Input
              id="stock-entry-quantity"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={quantity}
              onChange={event => setQuantity(event.target.value)}
              placeholder="Ex.: 24"
              required
            />
          </div>
          <div className="field">
            <Label htmlFor="stock-entry-date">Data da entrada</Label>
            <Input
              id="stock-entry-date"
              type="date"
              value={movementDate}
              onChange={event => setMovementDate(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <Label htmlFor="stock-entry-cost">
              Custo unitário (R$){" "}
              <span className="optional-label">opcional</span>
            </Label>
            <Input
              id="stock-entry-cost"
              inputMode="decimal"
              value={unitCost}
              onChange={event => setUnitCost(event.target.value)}
              placeholder="0,00"
            />
          </div>
          <div className="field">
            <Label htmlFor="stock-entry-supplier">
              Fornecedor <span className="optional-label">opcional</span>
            </Label>
            <Input
              id="stock-entry-supplier"
              value={supplier}
              onChange={event => setSupplier(event.target.value)}
              maxLength={200}
              placeholder="Nome do fornecedor"
            />
          </div>
          <div className="field">
            <Label htmlFor="stock-entry-reference">
              Nota ou referência{" "}
              <span className="optional-label">opcional</span>
            </Label>
            <Input
              id="stock-entry-reference"
              value={reference}
              onChange={event => setReference(event.target.value)}
              maxLength={200}
              placeholder="NF, pedido ou documento"
            />
          </div>
          <div className="field stock-notes-field">
            <Label htmlFor="stock-entry-notes">
              Observação <span className="optional-label">opcional</span>
            </Label>
            <textarea
              id="stock-entry-notes"
              className="stock-notes-input"
              value={notes}
              onChange={event => setNotes(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Detalhes adicionais sobre o recebimento"
            />
          </div>
          <div className="stock-form-actions">
            <Button
              className="primary-button"
              disabled={
                entry.isPending ||
                productsQuery.isLoading ||
                !productsQuery.data?.length
              }
            >
              <PackagePlus size={17} />
              {entry.isPending ? "Registrando entrada…" : "Confirmar entrada"}
            </Button>
            <small>
              Em caso de falha de confirmação, reenviar com segurança não
              duplica a entrada.
            </small>
          </div>
        </form>
      </section>
      <section className="panel stock-history-panel">
        <div className="product-section-heading">
          <div>
            <span className="eyebrow">TRILHA DE MOVIMENTAÇÕES</span>
            <h2>Histórico de estoque</h2>
            <p>Até 300 movimentos recentes, incluindo entradas e ajustes.</p>
          </div>
        </div>
        {history.isLoading && (
          <div className="product-empty-state">
            Carregando movimentos de estoque…
          </div>
        )}
        {history.isError && (
          <QueryError
            message="Não foi possível carregar o histórico de estoque."
            retry={() => history.refetch()}
          />
        )}
        {!history.isLoading && !history.isError && (
          <div
            className="table-scroll"
            role="region"
            aria-label="Histórico de movimentos de estoque"
            tabIndex={0}
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Tipo</th>
                  <th>Produto</th>
                  <th>Variação</th>
                  <th>Saldo antes → depois</th>
                  <th>Responsável</th>
                  <th>Fornecedor / referência</th>
                  <th>Custo un.</th>
                </tr>
              </thead>
              <tbody>
                {history.data?.map(move => (
                  <tr key={move.id}>
                    <td>
                      {new Date(
                        `${move.movementDate}T12:00:00`
                      ).toLocaleDateString("pt-BR")}
                    </td>
                    <td>
                      <span
                        className={`status-badge ${move.quantityDelta > 0 ? "success" : "neutral"}`}
                      >
                        {stockMovementLabels[move.movementType] ??
                          move.movementType}
                      </span>
                    </td>
                    <td>
                      <strong>{move.productName}</strong>
                      <small className="product-table-sub">
                        {move.barcode}
                      </small>
                    </td>
                    <td
                      className={
                        move.quantityDelta > 0
                          ? "stock-delta-positive"
                          : "stock-delta-negative"
                      }
                    >
                      {move.quantityDelta > 0 ? "+" : ""}
                      {move.quantityDelta} un.
                    </td>
                    <td>
                      {move.stockBefore ?? "—"} → {move.stockAfter ?? "—"}
                    </td>
                    <td>{move.createdByName || "—"}</td>
                    <td>
                      {[move.supplier, move.reference]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                      {move.notes && (
                        <small className="product-table-sub">
                          {move.notes}
                        </small>
                      )}
                    </td>
                    <td>
                      {move.unitCostCents == null
                        ? "—"
                        : money(move.unitCostCents)}
                    </td>
                  </tr>
                ))}
                {!history.data?.length && (
                  <tr>
                    <td colSpan={8}>
                      Ainda não há movimentos de estoque registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function ProductOverview({ period }: { period: SharedPeriod }) {
  const query = trpc.products.report.useQuery(
    { from: period.from || undefined, to: period.to || undefined },
    { enabled: !period.invalid }
  );
  const rows = query.data?.sales ?? [];
  const totals = useMemo(() => {
    const byDate = new Map<
      string,
      { date: string; salesCents: number; units: number }
    >();
    const byProduct = new Map<
      string,
      { name: string; quantity: number; salesCents: number }
    >();
    let salesCents = 0;
    let units = 0;
    let commissionCents = 0;
    const saleIds = new Set<number>();
    for (const row of rows) {
      const item = row.item;
      salesCents += item.totalCents;
      units += item.quantity;
      commissionCents += row.commissionCents;
      saleIds.add(row.id);
      const dateRow = byDate.get(row.date) ?? {
        date: row.date,
        salesCents: 0,
        units: 0,
      };
      dateRow.salesCents += item.totalCents;
      dateRow.units += item.quantity;
      byDate.set(row.date, dateRow);
      const name = item.nameSnapshot;
      const productRow = byProduct.get(name) ?? {
        name,
        quantity: 0,
        salesCents: 0,
      };
      productRow.quantity += item.quantity;
      productRow.salesCents += item.totalCents;
      byProduct.set(name, productRow);
    }
    return {
      salesCents,
      units,
      salesCount: saleIds.size,
      commissionCents,
      chart: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
      ranking: [...byProduct.values()]
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 8),
    };
  }, [rows]);
  return (
    <div className="management-workspace overview-workspace">
      <div className="product-section-heading">
        <div>
          <span className="eyebrow">RESUMO DA OPERAÇÃO</span>
          <h2>Visão geral de produtos</h2>
          <p>Vendas, unidades e comissões no período selecionado.</p>
        </div>
      </div>
      <PeriodControls period={period} />
      {query.isLoading && !period.invalid && (
        <div className="product-empty-state">
          Carregando indicadores e vendas do período…
        </div>
      )}
      {query.isError && (
        <QueryError
          message="Não foi possível carregar a visão geral de produtos."
          retry={() => query.refetch()}
        />
      )}
      {query.data && !query.isError && !period.invalid && (
        <>
          <div className="stats-grid overview-stats">
            <article className="stat-card">
              <span>Vendas de produtos</span>
              <strong>{money(totals.salesCents)}</strong>
            </article>
            <article className="stat-card">
              <span>Unidades vendidas</span>
              <strong>{totals.units.toLocaleString("pt-BR")}</strong>
            </article>
            <article className="stat-card">
              <span>Vendas registradas</span>
              <strong>{totals.salesCount.toLocaleString("pt-BR")}</strong>
            </article>
            <article className="stat-card stat-card-yellow">
              <span>Comissões</span>
              <strong>{money(totals.commissionCents)}</strong>
            </article>
          </div>
          {rows.length === 0 ? (
            <div className="product-empty-state">
              Nenhuma venda de produto neste período. Quando houver vendas, os
              gráficos e o ranking aparecerão aqui.
            </div>
          ) : (
            <div className="overview-chart-grid">
              <section className="panel product-chart-panel">
                <div className="chart-heading">
                  <div>
                    <span className="eyebrow">EVOLUÇÃO DIÁRIA</span>
                    <h3>Vendas por data</h3>
                  </div>
                  <strong>{money(totals.salesCents)}</strong>
                </div>
                <div className="product-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={totals.chart}
                      margin={{ top: 12, right: 8, left: 0, bottom: 2 }}
                    >
                      <CartesianGrid stroke="#edf1f6" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={value =>
                          new Date(`${value}T12:00:00`).toLocaleDateString(
                            "pt-BR",
                            { day: "2-digit", month: "2-digit" }
                          )
                        }
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: "#738096", fontSize: 11 }}
                      />
                      <YAxis
                        tickFormatter={value => `R$${Math.round(value / 100)}`}
                        width={52}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: "#738096", fontSize: 11 }}
                      />
                      <Tooltip
                        labelFormatter={value =>
                          new Date(`${value}T12:00:00`).toLocaleDateString(
                            "pt-BR"
                          )
                        }
                        formatter={(value: number) => [money(value), "Vendas"]}
                      />
                      <Bar
                        dataKey="salesCents"
                        name="Vendas"
                        fill="#315b96"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={42}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
              <section className="panel product-ranking-panel">
                <div className="chart-heading">
                  <div>
                    <span className="eyebrow">DESTAQUES</span>
                    <h3>Mais vendidos</h3>
                  </div>
                </div>
                <ol className="product-ranking-list">
                  {totals.ranking.map((product, index) => (
                    <li key={product.name}>
                      <span className="ranking-index">{index + 1}</span>
                      <span className="ranking-product">
                        <strong>{product.name}</strong>
                        <small>
                          {product.quantity}{" "}
                          {product.quantity === 1 ? "unidade" : "unidades"} ·{" "}
                          {money(product.salesCents)}
                        </small>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SalesAndCommissions({ period }: { period: SharedPeriod }) {
  const query = trpc.products.report.useQuery(
    { from: period.from || undefined, to: period.to || undefined },
    { enabled: !period.invalid }
  );
  const commission = trpc.products.commissionStatus.useQuery();
  const utils = trpc.useUtils();
  const cancel = trpc.products.cancel.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.products.report.invalidate(),
        utils.products.myDashboard.invalidate(),
        utils.products.slot.invalidate(),
        utils.products.list.invalidate(),
        utils.products.stockHistory.invalidate(),
      ]);
      toast.success("Venda cancelada com justificativa e trilha de auditoria.");
    },
    onError: error => toast.error(error.message),
  });
  const setEnabled = trpc.products.setCommissionsEnabled.useMutation({
    onSuccess: async () => {
      await utils.products.commissionStatus.invalidate();
      toast.success(
        "Configuração de comissão atualizada. Vendas passadas permanecem inalteradas."
      );
    },
    onError: error => toast.error(error.message),
  });
  const totalSales =
    query.data?.sellers.reduce((sum, seller) => sum + seller.salesCents, 0) ??
    0;
  const totalCommission =
    query.data?.sellers.reduce(
      (sum, seller) => sum + seller.commissionCents,
      0
    ) ?? 0;
  return (
    <div className="management-workspace commission-report-workspace">
      <div className="product-section-heading">
        <div>
          <span className="eyebrow">ANÁLISE GERENCIAL</span>
          <h2>Vendas e comissões</h2>
          <p>
            Comissões congeladas em cada venda, agrupadas pelo funcionário
            vinculado à conta no momento do registro.
          </p>
        </div>
      </div>
      <PeriodControls period={period} />
      <div className="panel commission-switch-panel">
        <div>
          <span className="eyebrow">CONFIGURAÇÃO POR UNIDADE</span>
          <h3>Comissões de produtos</h3>
          <p>
            Ao ativar, aplica-se às próximas vendas. Registros passados
            permanecem inalterados.
          </p>
        </div>
        <label className="switch-control">
          <input
            type="checkbox"
            checked={commission.data?.enabled ?? false}
            disabled={
              commission.isLoading || commission.isError || setEnabled.isPending
            }
            onChange={event =>
              setEnabled.mutate({ enabled: event.target.checked })
            }
          />
          <span>
            {commission.isLoading
              ? "Carregando…"
              : commission.isError
                ? "Indisponível"
                : commission.data?.enabled
                  ? "Ativada"
                  : "Desativada"}
          </span>
        </label>
      </div>
      {query.isLoading && !period.invalid && (
        <div className="product-empty-state">
          Carregando vendas e comissões…
        </div>
      )}
      {query.isError && (
        <QueryError
          message="Relatório indisponível."
          retry={() => query.refetch()}
        />
      )}
      {query.data && !query.isError && !period.invalid && (
        <>
          <div className="stats-grid report-stats">
            <article className="stat-card">
              <span>Vendas de produtos</span>
              <strong>{money(totalSales)}</strong>
            </article>
            <article className="stat-card stat-card-yellow">
              <span>Comissões registradas</span>
              <strong>{money(totalCommission)}</strong>
            </article>
          </div>
          <section className="panel">
            <div className="product-section-heading">
              <div>
                <h3>Resultado por vendedor</h3>
                <p>Totais consolidados no período.</p>
              </div>
            </div>
            <div
              className="table-scroll"
              role="region"
              aria-label="Resumo de vendas e comissões por vendedor"
              tabIndex={0}
            >
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vendedor</th>
                    <th>Unidades</th>
                    <th>Vendas</th>
                    <th>Comissões</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.sellers.map(seller => (
                    <tr key={seller.employeeId}>
                      <td>
                        <strong>{seller.sellerName}</strong>
                      </td>
                      <td>{seller.quantity}</td>
                      <td>{money(seller.salesCents)}</td>
                      <td>{money(seller.commissionCents)}</td>
                    </tr>
                  ))}
                  {query.data.sellers.length === 0 && (
                    <tr>
                      <td colSpan={4}>Nenhuma venda de produto no período.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <div className="product-section-heading">
              <div>
                <h3>Vendas registradas no período</h3>
                <p>O total apresentado corresponde ao item desta linha.</p>
              </div>
            </div>
            <div
              className="table-scroll"
              role="region"
              aria-label="Itens de vendas de produtos"
              tabIndex={0}
            >
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Data / turno</th>
                    <th>Vendedor</th>
                    <th>Produto</th>
                    <th>Qtd.</th>
                    <th>Total</th>
                    <th>Comissão</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.sales.map((row, index) => (
                    <tr key={`${row.id}-${row.item.id}-${index}`}>
                      <td>
                        {new Date(`${row.date}T12:00:00`).toLocaleDateString(
                          "pt-BR"
                        )}{" "}
                        ·{" "}
                        {
                          shiftOptions.find(item => item.value === row.shift)
                            ?.label
                        }
                      </td>
                      <td>{row.sellerName}</td>
                      <td>
                        <strong>{row.item.nameSnapshot}</strong>
                        <small className="product-table-sub">
                          {row.item.barcodeSnapshot}
                        </small>
                      </td>
                      <td>{row.item.quantity}</td>
                      <td>{money(row.item.totalCents)}</td>
                      <td>{money(row.commissionCents)}</td>
                      <td>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={cancel.isPending}
                          onClick={() => {
                            const reason = window.prompt(
                              "Informe o motivo obrigatório do cancelamento (mínimo 5 caracteres):"
                            );
                            if (reason && reason.trim().length >= 5)
                              cancel.mutate({ id: row.id, reason });
                            else if (reason !== null)
                              toast.error(
                                "O motivo deve ter pelo menos 5 caracteres."
                              );
                          }}
                        >
                          Cancelar
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {query.data.sales.length === 0 && (
                    <tr>
                      <td colSpan={7}>
                        Nenhuma venda registrada neste período.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function SalesGoalRow({
  goal,
  month,
}: {
  goal: {
    employeeId: number;
    employeeName: string;
    targetCents: number | null;
    salesCents: number;
  };
  month: string;
}) {
  const utils = trpc.useUtils();
  const [value, setValue] = useState(
    goal.targetCents === null
      ? ""
      : (goal.targetCents / 100).toFixed(2).replace(".", ",")
  );
  const mutation = trpc.products.setSalesGoal.useMutation({
    onSuccess: async () => {
      await utils.products.salesGoals.invalidate({ month });
      toast.success(`Meta mensal salva para ${goal.employeeName}.`);
    },
    onError: error => toast.error(error.message),
  });
  const save = () => {
    const targetCents = parseCurrencyCents(value);
    if (targetCents === null || targetCents < 0) {
      toast.error("Informe uma meta válida em reais.");
      return;
    }
    mutation.mutate({ employeeId: goal.employeeId, month, targetCents });
  };

  useEffect(() => {
    setValue(
      goal.targetCents === null
        ? ""
        : (goal.targetCents / 100).toFixed(2).replace(".", ",")
    );
  }, [goal.targetCents, month]);

  return (
    <tr>
      <td>
        <strong>{goal.employeeName}</strong>
      </td>
      <td>
        <div className="sales-goal-edit">
          <Input
            aria-label={`Meta mensal de ${goal.employeeName} em reais`}
            inputMode="decimal"
            value={value}
            onChange={event => setValue(event.target.value)}
            placeholder="0,00"
            disabled={mutation.isPending}
          />
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={save}
          >
            {mutation.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </td>
      <td>
        <strong className="sales-goal-realized">
          {money(goal.salesCents)}
        </strong>
      </td>
      <td>
        {goal.targetCents === null ? (
          <span className="status-badge neutral">Não definida</span>
        ) : (
          money(goal.targetCents)
        )}
      </td>
    </tr>
  );
}

function SalesGoals() {
  const [month, setMonth] = useState(() =>
    businessDateInSaoPaulo().slice(0, 7)
  );
  const query = trpc.products.salesGoals.useQuery({ month });
  const chartData = (query.data ?? []).map(goal => ({
    employeeName: goal.employeeName,
    salesCents: goal.salesCents,
    targetCents: goal.targetCents ?? 0,
  }));
  const targetCount = chartData.filter(goal => goal.targetCents > 0).length;
  const reachedCount = chartData.filter(
    goal => goal.targetCents > 0 && goal.salesCents >= goal.targetCents
  ).length;
  const compactMoney = (value: number) => {
    const reais = value / 100;
    return reais >= 1_000
      ? `R$${(reais / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`
      : `R$${Math.round(reais).toLocaleString("pt-BR")}`;
  };
  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString(
    "pt-BR",
    {
      month: "long",
      year: "numeric",
    }
  );
  return (
    <div className="management-workspace sales-goals-workspace">
      <section className="panel">
        <div className="product-section-heading">
          <div>
            <span className="eyebrow">ACOMPANHAMENTO INDIVIDUAL</span>
            <h2>Metas mensais de vendas</h2>
            <p>
              Defina o valor de vendas de produtos esperado para cada frentista.
              Cada pessoa acompanha apenas a própria meta e o próprio resultado.
            </p>
          </div>
          <Target size={22} aria-hidden="true" />
        </div>
        <div className="field sales-goal-month-field">
          <Label htmlFor="sales-goal-month">Mês das metas</Label>
          <Input
            id="sales-goal-month"
            type="month"
            value={month}
            onChange={event => {
              if (event.target.value) setMonth(event.target.value);
            }}
          />
        </div>
        <p className="sales-goal-period-label">
          Configurando metas para {monthLabel}.
        </p>
        {query.data?.length ? (
          <section
            className="sales-goals-chart-panel"
            aria-label="Comparação entre vendas realizadas e metas"
          >
            <div className="sales-goals-chart-heading">
              <div>
                <span className="eyebrow">DESEMPENHO DA EQUIPE</span>
                <h3>Vendido x meta</h3>
                <p>
                  Comparação do total vendido com a meta individual em{" "}
                  {monthLabel}.
                </p>
              </div>
              <div className="goal-chart-summary">
                <strong>
                  {targetCount ? reachedCount : "—"}
                  {targetCount > 0 && <small>/{targetCount}</small>}
                </strong>
                <span>
                  {targetCount
                    ? "metas atingidas"
                    : "defina metas para comparar"}
                </span>
              </div>
            </div>
            <div
              className="sales-goals-chart-legend"
              aria-label="Legenda do gráfico"
            >
              <span>
                <i className="legend-dot actual" />
                Vendido
              </span>
              <span>
                <i className="legend-dot target" />
                Meta
              </span>
            </div>
            <div className="sales-goals-chart-scroll">
              <div
                className="sales-goals-chart-wrap"
                style={{ height: `${Math.max(220, chartData.length * 48)}px` }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 5, right: 16, left: 4, bottom: 2 }}
                    barCategoryGap={12}
                  >
                    <CartesianGrid
                      strokeDasharray="3 4"
                      horizontal={false}
                      stroke="#e9eef4"
                    />
                    <XAxis
                      type="number"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: "#78869a" }}
                      tickFormatter={value => compactMoney(Number(value))}
                    />
                    <YAxis
                      type="category"
                      dataKey="employeeName"
                      axisLine={false}
                      tickLine={false}
                      width={112}
                      tick={{ fontSize: 11, fill: "#58677c" }}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        money(Number(value)),
                        name,
                      ]}
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid #e4eaf1",
                        boxShadow: "0 8px 22px #20334c16",
                      }}
                    />
                    <Bar
                      dataKey="targetCents"
                      name="Meta mensal"
                      fill="#d5e0ee"
                      radius={[0, 5, 5, 0]}
                      maxBarSize={15}
                    />
                    <Bar
                      dataKey="salesCents"
                      name="Vendido no mês"
                      fill="#318b68"
                      radius={[0, 5, 5, 0]}
                      maxBarSize={15}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        ) : null}
        {query.isLoading ? (
          <div className="product-empty-state">Carregando frentistas…</div>
        ) : query.isError ? (
          <QueryError
            message="Não foi possível carregar as metas."
            retry={() => query.refetch()}
          />
        ) : query.data?.length ? (
          <div
            className="table-scroll"
            role="region"
            aria-label="Metas mensais dos frentistas"
            tabIndex={0}
          >
            <table className="data-table sales-goals-table">
              <thead>
                <tr>
                  <th>Frentista</th>
                  <th>Definir meta mensal (R$)</th>
                  <th>Vendido no mês</th>
                  <th>Meta atual</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map(goal => (
                  <SalesGoalRow
                    key={goal.employeeId}
                    goal={goal}
                    month={month}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="product-empty-state">
            Não há frentistas ativos com conta vinculada nesta unidade.
          </div>
        )}
      </section>
    </div>
  );
}

export default function ProductSalesPage({
  user,
  management,
}: {
  user: User;
  management: boolean;
}) {
  const [activeTab, setActiveTab] = useState<
    "overview" | "catalog" | "stock" | "sales" | "goals"
  >("overview");
  const [preset, setPreset] = useState<PeriodPreset>("month");
  const [customFrom, setCustomFrom] = useState(() => businessDateInSaoPaulo());
  const [customTo, setCustomTo] = useState(() => businessDateInSaoPaulo());
  const today = businessDateInSaoPaulo();
  const from =
    preset === "custom"
      ? customFrom
      : preset === "today"
        ? today
        : preset === "7days"
          ? shiftCalendarDate(today, -6)
          : `${today.slice(0, 7)}-01`;
  const to = preset === "custom" ? customTo : today;
  const period: SharedPeriod = {
    preset,
    setPreset: value => setPreset(value),
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    from,
    to,
    invalid: !from || !to || from > to,
  };
  if (!management)
    return (
      <div className="product-sales-workspace">
        <div className="product-page-header">
          <div>
            <span className="eyebrow">VENDA RÁPIDA</span>
            <h1>Nova venda</h1>
            <p>Adicione os produtos, confira o total e finalize.</p>
          </div>
        </div>
        <SaleRegister user={user} />
      </div>
    );
  const tabs = [
    { id: "overview", label: "Visão geral", icon: ChartNoAxesCombined },
    { id: "catalog", label: "Catálogo", icon: ClipboardList },
    { id: "stock", label: "Estoque e entradas", icon: Boxes },
    { id: "sales", label: "Vendas e comissões", icon: ShoppingCart },
    { id: "goals", label: "Metas", icon: Target },
  ] as const;
  return (
    <div className="product-sales-workspace">
      <div className="product-page-header">
        <div>
          <span className="eyebrow">PRODUTOS · OPERAÇÃO E GESTÃO</span>
          <h1>Produtos</h1>
          <p>
            Catálogo, estoque e desempenho das vendas em uma visão organizada.
          </p>
        </div>
        <Link href="/registrar-venda" className="product-register-sale">
          <ShoppingCart size={17} /> Registrar venda
        </Link>
      </div>
      <nav className="product-management-tabs" aria-label="Seções de produtos">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            className={activeTab === id ? "active" : ""}
            aria-current={activeTab === id ? "page" : undefined}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={17} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <section
        className="product-tab-content"
        key={activeTab}
        aria-label={`Seção ${tabs.find(tab => tab.id === activeTab)?.label ?? "Produtos"}`}
      >
        {activeTab === "overview" && <ProductOverview period={period} />}
        {activeTab === "catalog" && <CatalogManager />}
        {activeTab === "stock" && <StockManagement />}
        {activeTab === "sales" && <SalesAndCommissions period={period} />}
        {activeTab === "goals" && <SalesGoals />}
      </section>
    </div>
  );
}
