import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { businessDateInSaoPaulo, lastDayOfMonth } from "@shared/businessDate";
import {
  dashboardRangeDates,
  type DashboardRange,
} from "@shared/dashboardPeriod";
import { dashboardMonthlyComparisonDates } from "@shared/dashboardMonthlyComparison";
import { buildMonthlyRevenueComparison } from "@shared/monthlyRevenueComparison";
import { parseCurrencyCents } from "@shared/currency";
import { formatCpf, normalizeCpf } from "@shared/cpf";
import { calculateSalaryReceiptAmounts } from "@shared/salaryReceipt";
import { buildSalesGoalTrend } from "@shared/productSales";
import { calculateClosureDifferenceCents } from "@shared/closureFinancials";
import { parseReadingMilli } from "@shared/closureReadings";
import { FuelTypeBadge } from "@/components/FuelType";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  openClosurePrintWindow,
  type ClosurePrintInput,
} from "@/lib/closurePrint";
import QueryError from "@/components/QueryError";
import MonthlyRevenueChart from "@/components/MonthlyRevenueChart";
import { exportReportXlsx } from "@/lib/reportExport";
import {
  clearOfflineDraft,
  readOfflineDraft,
  saveOfflineDraft,
} from "@/lib/offlineDraft";
import {
  toClosureParticipantPayload,
  toggleClosureParticipant,
} from "@/lib/closureParticipants";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Banknote,
  Barcode,
  Bell,
  Check,
  CheckCircle2,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Clock3,
  Download,
  FileBarChart2,
  FileCheck2,
  Fuel,
  Gauge,
  History,
  Home as HomeIcon,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  Share2,
  ShoppingCart,
  Settings,
  ShieldCheck,
  Target,
  UserCog,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import TankStockOverview from "@/components/TankStockOverview";

const StockPage = lazy(() => import("@/pages/StockPage"));
const DiscrepanciesPage = lazy(() => import("@/pages/DiscrepanciesPage"));
const ProductSalesPage = lazy(() => import("@/pages/ProductSalesPage"));
const ProductCatalogPage = lazy(() => import("@/pages/ProductCatalogPage"));

type User = {
  id: number;
  unitId: number;
  username: string;
  fullName: string;
  role: "frentista" | "gerente" | "administrador";
  active: boolean;
};
const brl = (cents: number) =>
  ((cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
const liters = (n: number) =>
  `${(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })} L`;
const shiftLabel = (s: string) =>
  (
    ({ manha: "Manhã", tarde: "Tarde", noite: "Noite" }) as Record<
      string,
      string
    >
  )[s] ?? s;
const resultLabel = (s: string) =>
  (
    ({
      conferido: "Conferido",
      sobra: "Sobra",
      falta: "Falta",
      pendente: "Pendente",
    }) as Record<string, string>
  )[s] ?? s;
const statusLabel = (s: string) =>
  (
    ({
      rascunho: "Em preenchimento",
      aguardando_conferencia: "Aguardando conferência",
      finalizado: "Finalizado",
      reaberto: "Reaberto",
      nao_iniciado: "Não iniciado",
    }) as Record<string, string>
  )[s] ?? s;
const dateToday = () => businessDateInSaoPaulo();
const dateLabel = (s: string) =>
  new Date(`${s}T12:00:00`).toLocaleDateString("pt-BR");
const toCents = (value: string) => {
  const n = Number(value.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const inputCurrency = (cents: number) =>
  ((cents || 0) / 100).toFixed(2).replace(".", ",");
const nav = [
  {
    href: "/",
    label: "Visão geral",
    icon: Gauge,
    roles: ["frentista", "gerente", "administrador"],
  },
  {
    href: "/fechamento/novo",
    label: "Novo fechamento",
    icon: Plus,
    roles: ["frentista", "gerente", "administrador"],
  },
  {
    href: "/registrar-venda",
    label: "Vender produtos",
    icon: Barcode,
    roles: ["frentista", "gerente", "administrador"],
  },
  {
    href: "/consulta-estoque",
    label: "Consulta de estoque",
    icon: Package,
    roles: ["frentista"],
  },
  {
    href: "/produtos",
    label: "Produtos e comissões",
    icon: Barcode,
    roles: ["gerente", "administrador"],
  },
  {
    href: "/historico",
    label: "Histórico",
    icon: History,
    roles: ["frentista", "gerente", "administrador"],
  },
  {
    href: "/estoque",
    label: "Estoque e tanques",
    icon: Fuel,
    roles: ["gerente", "administrador"],
  },
  {
    href: "/divergencias",
    label: "Controle de divergências",
    icon: CircleAlert,
    roles: ["frentista", "gerente", "administrador"],
  },
  {
    href: "/relatorios",
    label: "Relatórios",
    icon: FileBarChart2,
    roles: ["gerente", "administrador"],
  },
  {
    href: "/funcionarios",
    label: "Funcionários",
    icon: Users,
    roles: ["gerente", "administrador"],
  },
  {
    href: "/usuarios",
    label: "Usuários e permissões",
    icon: UserCog,
    roles: ["administrador"],
  },
  {
    href: "/configuracoes",
    label: "Configurações",
    icon: Settings,
    roles: ["administrador"],
  },
  {
    href: "/auditoria",
    label: "Auditoria",
    icon: ShieldCheck,
    roles: ["administrador"],
  },
];
type NavItem = (typeof nav)[number];
type NavigationEntry = NavItem | NavGroup;
type NavGroup = {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavigationEntry[];
};
type NavigationSection = {
  id: string;
  label: string;
  items: NavigationEntry[];
};
const navItem = (href: string) => nav.find(item => item.href === href)!;
const navigationSections: NavigationSection[] = [
  {
    id: "routine",
    label: "ROTINA",
    items: [
      navItem("/fechamento/novo"),
      navItem("/registrar-venda"),
      navItem("/consulta-estoque"),
      {
        id: "closure-follow-up",
        label: "Fechamentos e conferência",
        icon: FileCheck2,
        items: [navItem("/historico"), navItem("/divergencias")],
      },
    ],
  },
  {
    id: "management",
    label: "GESTÃO",
    items: [
      navItem("/produtos"),
      navItem("/estoque"),
      navItem("/relatorios"),
      {
        id: "team-access",
        label: "Equipe e acessos",
        icon: Users,
        items: [navItem("/funcionarios"), navItem("/usuarios")],
      },
      {
        id: "unit-audit",
        label: "Unidade e auditoria",
        icon: Settings,
        items: [navItem("/configuracoes"), navItem("/auditoria")],
      },
    ],
  },
];
const isNavGroup = (entry: NavigationEntry): entry is NavGroup =>
  "items" in entry;
const isNavHrefActive = (href: string, location: string) => {
  const path = location.split(/[?#]/, 1)[0];
  return (
    path === href ||
    (href !== "/" && path.startsWith(`${href}/`)) ||
    (href === "/fechamento/novo" && path.startsWith("/fechamento"))
  );
};
const isNavigationEntryVisible = (
  entry: NavigationEntry,
  role: User["role"]
): boolean =>
  isNavGroup(entry)
    ? entry.items.some(child => isNavigationEntryVisible(child, role))
    : entry.roles.includes(role);
const isNavigationEntryActive = (
  entry: NavigationEntry,
  location: string
): boolean =>
  isNavGroup(entry)
    ? entry.items.some(child => isNavigationEntryActive(child, location))
    : isNavHrefActive(entry.href, location);
const activeGroupIds = (entry: NavigationEntry, location: string): string[] => {
  if (!isNavGroup(entry) || !isNavigationEntryActive(entry, location))
    return [];
  return [
    entry.id,
    ...entry.items.flatMap(child => activeGroupIds(child, location)),
  ];
};
const activeSectionGroupIds = (
  section: NavigationSection,
  location: string
) => {
  if (!section.items.some(item => isNavigationEntryActive(item, location)))
    return [];
  return [
    section.id,
    ...section.items.flatMap(entry => activeGroupIds(entry, location)),
  ];
};
const roleLabel = (r: string) =>
  (
    ({
      frentista: "Frentista",
      gerente: "Gerente",
      administrador: "Administrador",
    }) as Record<string, string>
  )[r] ?? r;

export default function Home({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => Promise<void>;
}) {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [expandedNavGroups, setExpandedNavGroups] = useState<
    Record<string, boolean>
  >({
    routine: true,
  });
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    if (!mobileOpen && !moreOpen) return;
    const closeMenusOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", closeMenusOnEscape);
    return () => window.removeEventListener("keydown", closeMenusOnEscape);
  }, [mobileOpen, moreOpen]);
  const settings = trpc.settings.get.useQuery();
  const offlineSync = trpc.closures.saveDraft.useMutation();
  const syncLock = useRef(false);
  const utils = trpc.useUtils();
  useEffect(() => {
    const syncQueued = async () => {
      if (!navigator.onLine || syncLock.current) return;
      const payload = readOfflineDraft(user.id);
      if (!payload) return;
      syncLock.current = true;
      try {
        await offlineSync.mutateAsync(payload);
        clearOfflineDraft(user.id);
        await Promise.all([
          utils.closures.list.invalidate(),
          utils.closures.listPage.invalidate(),
        ]);
        toast.success("Rascunho offline sincronizado com o servidor.");
      } catch (error: any) {
        toast.error(
          error.message ??
            "O rascunho local foi mantido; tente sincronizar novamente."
        );
      } finally {
        syncLock.current = false;
      }
    };
    const on = () => {
        setOnline(true);
        if ("serviceWorker" in navigator) {
          void navigator.serviceWorker
            .getRegistration()
            .then(registration => registration?.update())
            .catch(() => {});
        }
        void syncQueued();
      },
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then(registration => registration.update())
        .catch(() => {});
    if (navigator.onLine) void syncQueued();
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [user.id, offlineSync.mutateAsync, utils]);
  const permitted = nav.filter(n => n.roles.includes(user.role));
  const visibleNavigationSections = useMemo(
    () =>
      navigationSections
        .map(section => ({
          ...section,
          items: section.items.filter(item =>
            isNavigationEntryVisible(item, user.role)
          ),
        }))
        .filter(section => section.items.length > 0),
    [user.role]
  );
  const activeNavGroups = useMemo(
    () =>
      visibleNavigationSections.flatMap(section =>
        activeSectionGroupIds(section, location)
      ),
    [visibleNavigationSections, location]
  );
  useEffect(() => {
    if (activeNavGroups.length === 0) return;
    setExpandedNavGroups(current => {
      if (activeNavGroups.every(id => current[id])) return current;
      return {
        ...current,
        ...Object.fromEntries(activeNavGroups.map(id => [id, true])),
      };
    });
  }, [activeNavGroups]);
  const toggleNavGroup = (id: string) =>
    setExpandedNavGroups(current => ({ ...current, [id]: !current[id] }));
  const renderNavEntry = (entry: NavigationEntry): React.ReactNode => {
    if (isNavGroup(entry)) {
      const Icon = entry.icon;
      const open = Boolean(expandedNavGroups[entry.id]);
      const active = isNavigationEntryActive(entry, location);
      const visibleItems = entry.items.filter(item =>
        isNavigationEntryVisible(item, user.role)
      );
      return (
        <div className="nav-group" key={entry.id}>
          <button
            type="button"
            className={`nav-group-toggle ${active ? "active" : ""}`}
            aria-expanded={open}
            aria-controls={`nav-group-${entry.id}`}
            onClick={() => toggleNavGroup(entry.id)}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{entry.label}</span>
            <ChevronDown
              className={`nav-group-chevron ${open ? "open" : ""}`}
              size={15}
              aria-hidden="true"
            />
          </button>
          <div
            id={`nav-group-${entry.id}`}
            className="nav-group-items"
            hidden={!open}
          >
            {visibleItems.map(renderNavEntry)}
          </div>
        </div>
      );
    }
    const Icon = entry.icon;
    const active = isNavHrefActive(entry.href, location);
    const primaryAction = ["/fechamento/novo", "/registrar-venda"].includes(
      entry.href
    );
    return (
      <Link
        key={entry.href}
        href={entry.href}
        className={`nav-link ${active ? "active" : ""} ${primaryAction ? "nav-link-primary-action" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => {
          setMobileOpen(false);
          setMoreOpen(false);
        }}
      >
        <Icon size={18} aria-hidden="true" />
        <span>{entry.label}</span>
        {active && <span className="active-mark" />}
      </Link>
    );
  };
  const renderSection = (section: NavigationSection) => {
    const open = Boolean(expandedNavGroups[section.id]);
    const active = section.items.some(item =>
      isNavigationEntryActive(item, location)
    );
    return (
      <div className="nav-section" key={section.id}>
        <button
          type="button"
          className={`nav-caption nav-section-toggle ${section.id === "management" ? "nav-caption-secondary" : ""} ${active ? "has-active" : ""}`}
          aria-expanded={open}
          aria-controls={`nav-section-${section.id}`}
          onClick={() => toggleNavGroup(section.id)}
        >
          <span>{section.label}</span>
          <ChevronDown
            className={`nav-section-chevron ${open ? "open" : ""}`}
            size={15}
            aria-hidden="true"
          />
        </button>
        <nav
          id={`nav-section-${section.id}`}
          className="side-nav"
          aria-label={section.label === "ROTINA" ? "Rotina" : "Gestão"}
          hidden={!open}
        >
          {section.items.map(renderNavEntry)}
        </nav>
      </div>
    );
  };
  const mobileNavItems =
    user.role === "frentista"
      ? [
          { href: "/", label: "Início", icon: HomeIcon },
          { href: "/historico", label: "Fechamentos", icon: History },
          { href: "/fechamento/novo", label: "Fechar", icon: Plus },
          { href: "/registrar-venda", label: "Vender", icon: Barcode },
          { href: "/divergencias", label: "Minhas", icon: CircleAlert },
        ]
      : [
          { href: "/", label: "Início", icon: HomeIcon },
          { href: "/historico", label: "Fechamentos", icon: History },
          { href: "/fechamento/novo", label: "Novo", icon: Plus },
          { href: "/registrar-venda", label: "Produtos", icon: Barcode },
          { href: "/estoque", label: "Estoque", icon: Fuel },
        ];
  const mobileNavHrefs = new Set(mobileNavItems.map(item => item.href));
  const moreNavActive = permitted.some(
    item =>
      isNavHrefActive(item.href, location) && !mobileNavHrefs.has(item.href)
  );
  const pageTitle =
    permitted.find(n => n.href === location)?.label ??
    (location === "/registrar-venda"
      ? "Registrar venda"
      : location === "/produtos"
        ? "Produtos e comissões"
        : location.startsWith("/fechamento/editar")
          ? "Editar fechamento"
          : location.startsWith("/fechamento")
            ? "Novo fechamento"
            : "Visão geral");
  const editMatch = location.match(/^\/fechamento\/editar\/(\d+)$/);
  let content: React.ReactNode;
  if (location === "/registrar-venda")
    content = <ProductSalesPage user={user} management={false} />;
  else if (location === "/consulta-estoque" && user.role === "frentista")
    content = <ProductCatalogPage />;
  else if (location === "/produtos" && user.role !== "frentista")
    content = <ProductSalesPage user={user} management />;
  else if (location === "/fechamento/novo")
    content = <ClosureForm user={user} />;
  else if (editMatch)
    content = <ClosureForm user={user} closureId={Number(editMatch[1])} />;
  else if (location === "/historico") content = <HistoryPage user={user} />;
  else if (location === "/estoque" && user.role === "frentista")
    content = (
      <PageHeading
        eyebrow="ACESSO RESTRITO"
        title="Estoque e tanques"
        description="O estoque geral está disponível somente para gerentes e administradores."
      />
    );
  else if (location === "/estoque") content = <StockPage user={user} />;
  else if (location === "/divergencias")
    content = <DiscrepanciesPage user={user} />;
  else if (location === "/relatorios" && user.role !== "frentista")
    content = <ReportsPage />;
  else if (location === "/funcionarios" && user.role !== "frentista")
    content = <EmployeesPage />;
  else if (location === "/usuarios" && user.role === "administrador")
    content = <UsersPage />;
  else if (location === "/configuracoes" && user.role === "administrador")
    content = <SettingsPage />;
  else if (location === "/auditoria" && user.role === "administrador")
    content = <AuditPage />;
  else content = <Dashboard user={user} />;
  return (
    <div className="app-shell redesign-shell">
      <aside
        id="app-sidebar"
        className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}
        aria-label="Navegação principal"
      >
        <div className="sidebar-brand">
          <img src="/logo-jsampaio-640.png" alt="J Sampaio Postos" />
          <button
            className="icon-button sidebar-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar menu"
          >
            <X size={18} />
          </button>
        </div>
        <div className="unit-pill">
          <span className="unit-dot" />{" "}
          {settings.data?.unit?.tradeName ?? "J SAMPAIO POSTOS"}
          <ChevronDown size={14} />
        </div>
        {permitted
          .filter(item => item.href === "/")
          .map(item => renderNavEntry(item))}
        {visibleNavigationSections.map(renderSection)}
        <div className="sidebar-bottom">
          <div
            className={`connection-chip ${online ? "online" : "offline"}`}
            role="status"
            aria-live="polite"
            aria-label="Estado da rede do dispositivo"
          >
            <span />
            {online ? "Rede disponível" : "Sem conexão"}
            <span className="connection-note">
              {online
                ? "O navegador detecta uma conexão de rede"
                : "Rascunhos temporários nesta aba"}
            </span>
          </div>
          <div className="user-mini">
            <div className="avatar-initials">
              {user.fullName
                .split(" ")
                .map(s => s[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </div>
            <div className="user-mini-info">
              <strong>{user.fullName}</strong>
              <small>{roleLabel(user.role)}</small>
            </div>
            <button
              className="icon-button logout-button"
              title="Sair"
              aria-label="Sair da conta"
              onClick={() => {
                if (window.confirm("Deseja realmente encerrar sua sessão?"))
                  void onLogout().catch(() =>
                    toast.error("Não foi possível encerrar a sessão.")
                  );
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <button
          className="mobile-scrim"
          aria-label="Fechar navegação"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            onClick={() => setMobileOpen(value => !value)}
            aria-expanded={mobileOpen}
            aria-controls="app-sidebar"
            aria-label={mobileOpen ? "Fechar menu" : "Abrir menu"}
          >
            <Menu size={20} />
          </button>
          <img
            className="topbar-mobile-logo"
            src="/logo-jsampaio-256.png"
            alt="J Sampaio Postos"
          />
          <div className="breadcrumb">
            <span>J Sampaio Postos</span>
            <ChevronRight size={14} />
            <strong>{pageTitle}</strong>
          </div>
          <div className="topbar-actions">
            <span
              className={`network-status ${online ? "" : "network-offline"}`}
              aria-label={online ? "Rede disponível" : "Dispositivo sem rede"}
            >
              <i aria-hidden="true" />
              {online ? "Online" : "Offline"}
            </span>
            <button
              className="icon-button"
              title="Notificações"
              aria-label="Notificações"
            >
              <Bell size={18} />
            </button>
            <div className="topbar-date">
              {new Date().toLocaleDateString("pt-BR", {
                weekday: "short",
                day: "2-digit",
                month: "short",
              })}
            </div>
          </div>
        </header>
        <div className="page-content redesign-page-content">
          <Suspense
            fallback={
              <div className="table-loading" role="status">
                Carregando tela…
              </div>
            }
          >
            {content}
          </Suspense>
        </div>
      </main>
      <nav className="mobile-bottom-nav" aria-label="Navegação móvel principal">
        {mobileNavItems.map(item => {
          const Icon = item.icon;
          const active =
            location === item.href ||
            (item.href === "/fechamento/novo" &&
              location.startsWith("/fechamento")) ||
            (item.href === "/estoque" && location.startsWith("/estoque"));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={active ? "selected" : ""}
              aria-current={active ? "page" : undefined}
              onClick={() => setMoreOpen(false)}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className={moreOpen || moreNavActive ? "selected" : ""}
          aria-expanded={moreOpen}
          aria-controls="mobile-more-menu"
          aria-label={moreOpen ? "Fechar mais opções" : "Abrir mais opções"}
          onClick={() => setMoreOpen(value => !value)}
        >
          <MoreHorizontal size={19} aria-hidden="true" />
          <span>Mais</span>
        </button>
        {moreOpen && (
          <div
            id="mobile-more-menu"
            className="mobile-more-menu"
            role="region"
            aria-label="Mais opções de navegação"
          >
            {permitted
              .filter(item => !mobileNavHrefs.has(item.href))
              .map(item => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      isNavHrefActive(item.href, location) ? "active" : ""
                    }
                    aria-current={
                      isNavHrefActive(item.href, location) ? "page" : undefined
                    }
                    onClick={() => setMoreOpen(false)}
                  >
                    <Icon size={17} aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
          </div>
        )}
      </nav>
    </div>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="heading-action">{action}</div>}
    </div>
  );
}
function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "navy",
  valueClassName = "",
}: {
  label: string;
  value: string;
  sub?: string;
  icon: any;
  tone?: string;
  valueClassName?: string;
}) {
  return (
    <article className={`stat-card stat-card-${tone}`}>
      <div className={`stat-icon ${tone}`}>
        <Icon size={19} />
      </div>
      <div className="stat-copy">
        <span>{label}</span>
        <strong className={valueClassName}>{value}</strong>
        {sub && <small>{sub}</small>}
      </div>
    </article>
  );
}
function EmptyPanel({
  icon: Icon,
  title,
  detail,
  action,
}: {
  icon: any;
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-panel">
      <div className="empty-icon">
        <Icon size={22} />
      </div>
      <strong>{title}</strong>
      <p>{detail}</p>
      {action}
    </div>
  );
}

function FrontlineSalesDashboard() {
  const query = trpc.products.myDashboard.useQuery();
  const summary = query.data;
  const progress = summary?.targetCents
    ? Math.min(100, (summary.salesCents / summary.targetCents) * 100)
    : 0;
  const monthLabel = summary
    ? new Date(`${summary.month}-01T12:00:00`).toLocaleDateString("pt-BR", {
        month: "long",
        year: "numeric",
      })
    : "este mês";
  const daysInMonth = summary
    ? Number(lastDayOfMonth(`${summary.month}-01`).slice(-2))
    : 0;
  const salesChart = summary
    ? buildSalesGoalTrend(summary.dailySales, summary.targetCents, daysInMonth)
    : [];
  const chartMoney = (value: number) => {
    const dollars = value / 100;
    return dollars >= 1_000
      ? `R$ ${(dollars / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`
      : `R$ ${dollars.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
  };

  return (
    <section
      className="frontline-sales-panel panel"
      aria-label="Minhas vendas e meta mensal"
    >
      <div className="product-section-heading">
        <div>
          <span className="eyebrow">
            MEU DESEMPENHO · {monthLabel.toLocaleUpperCase("pt-BR")}
          </span>
          <h2>Minhas vendas de produtos</h2>
          <p>
            Acompanhe suas vendas, comissões e o progresso da sua meta mensal.
          </p>
        </div>
        <ChartNoAxesCombined size={22} aria-hidden="true" />
      </div>
      {query.isLoading ? (
        <div className="product-empty-state">
          Carregando seu resumo de vendas…
        </div>
      ) : query.isError ? (
        <QueryError
          message="Não foi possível carregar suas vendas e sua meta."
          retry={() => query.refetch()}
        />
      ) : summary ? (
        <>
          {!summary.employeeLinked && (
            <div className="inline-alert" role="status">
              Sua conta ainda não está vinculada a um funcionário ativo. Peça ao
              gerente para conferir o cadastro.
            </div>
          )}
          <div className="stats-grid frontline-sales-stats">
            <StatCard
              icon={ShoppingCart}
              label="Vendas no mês"
              value={brl(summary.salesCents)}
              tone="blue"
              sub={`${summary.salesCount} ${summary.salesCount === 1 ? "venda" : "vendas"}`}
            />
            <StatCard
              icon={Wallet}
              label="Minha comissão"
              value={brl(summary.commissionCents)}
              tone="green"
              sub="Comissões registradas nas vendas"
            />
            <StatCard
              icon={Package}
              label="Unidades vendidas"
              value={summary.units.toLocaleString("pt-BR")}
              tone="yellow"
              sub="Produtos vendidos neste mês"
            />
          </div>
          <div className="frontline-goal-card">
            <div className="frontline-goal-heading">
              <div>
                <span className="eyebrow">META DO MÊS</span>
                <h3>
                  {summary.targetCents > 0
                    ? brl(summary.targetCents)
                    : "Meta ainda não definida"}
                </h3>
              </div>
              <Target size={22} aria-hidden="true" />
            </div>
            {summary.targetCents > 0 ? (
              <>
                <div
                  className="frontline-goal-progress"
                  role="progressbar"
                  aria-label="Progresso da meta mensal"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                >
                  <span style={{ width: `${progress}%` }} />
                </div>
                <div className="frontline-goal-details">
                  <span>
                    {Math.round(progress)}% alcançado ·{" "}
                    {brl(summary.salesCents)} vendidos
                  </span>
                  <strong>
                    {summary.remainingCents > 0
                      ? `Faltam ${brl(summary.remainingCents)}`
                      : "Meta atingida"}
                  </strong>
                </div>
                {summary.remainingCents > 0 && summary.daysRemaining > 0 && (
                  <p className="frontline-goal-daily">
                    Para alcançar a meta, faltam em média{" "}
                    <strong>{brl(summary.dailyRequiredCents)} por dia</strong>{" "}
                    nos {summary.daysRemaining}{" "}
                    {summary.daysRemaining === 1
                      ? "dia restante"
                      : "dias restantes"}
                    , contando hoje.
                  </p>
                )}
              </>
            ) : (
              <p className="frontline-goal-daily">
                O gerente ou administrador ainda não definiu sua meta para este
                mês.
              </p>
            )}
          </div>
          {summary.employeeLinked && salesChart.length > 0 && (
            <section
              className="frontline-sales-chart"
              aria-label="Gráfico das vendas acumuladas no mês"
            >
              <div className="frontline-chart-heading">
                <div>
                  <span className="eyebrow">EVOLUÇÃO NO MÊS</span>
                  <h3>Vendas acumuladas</h3>
                  <p>
                    Compare seu resultado com o ritmo necessário para a meta.
                  </p>
                </div>
                <div
                  className="frontline-chart-legend"
                  aria-label="Legenda do gráfico"
                >
                  <span>
                    <i className="legend-dot actual" />
                    Vendas
                  </span>
                  {summary.targetCents > 0 && (
                    <span>
                      <i className="legend-dot expected" />
                      Ritmo da meta
                    </span>
                  )}
                </div>
              </div>
              <div className="frontline-chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={salesChart}
                    margin={{ top: 12, right: 10, left: 2, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="frontlineSalesFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#2e6b9b"
                          stopOpacity={0.22}
                        />
                        <stop
                          offset="95%"
                          stopColor="#2e6b9b"
                          stopOpacity={0.01}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 4"
                      vertical={false}
                      stroke="#e9eef4"
                    />
                    <XAxis
                      dataKey="day"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "#78869a" }}
                      tickFormatter={value => `${value}`}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: "#78869a" }}
                      tickFormatter={value => chartMoney(Number(value))}
                      width={64}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        brl(Number(value)),
                        name,
                      ]}
                      labelFormatter={value => `Dia ${value}`}
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid #e4eaf1",
                        boxShadow: "0 8px 22px #20334c16",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="cumulativeSalesCents"
                      name="Vendas acumuladas"
                      stroke="#2e6b9b"
                      strokeWidth={3}
                      fill="url(#frontlineSalesFill)"
                      activeDot={{ r: 5 }}
                    />
                    {summary.targetCents > 0 && (
                      <Line
                        type="monotone"
                        dataKey="expectedSalesCents"
                        name="Ritmo esperado"
                        stroke="#d49c1f"
                        strokeWidth={2}
                        strokeDasharray="6 5"
                        dot={false}
                        connectNulls
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </>
      ) : null}
    </section>
  );
}

function Dashboard({ user }: { user: User }) {
  const [range, setRange] = useState<DashboardRange>("month");
  const [customFrom, setCustomFrom] = useState(dateToday());
  const [customTo, setCustomTo] = useState(dateToday());
  const today = dateToday();
  const { from, to, validCustomRange } = dashboardRangeDates(
    range,
    today,
    customFrom,
    customTo
  );
  const monthlyComparisonMode = range === "month" || range === "previousMonth";
  const monthlyComparisonDates = monthlyComparisonMode
    ? dashboardMonthlyComparisonDates(range, today)
    : undefined;
  const monthStart = `${today.slice(0, 7)}-01`;
  const comparisonRange = monthlyComparisonDates
    ? {
        from: monthlyComparisonDates.comparison.from,
        to: monthlyComparisonDates.comparison.to,
      }
    : { from: monthStart, to: today };
  const comparisonAnalytics = trpc.analytics.dashboard.useQuery(
    comparisonRange,
    {
      enabled: user.role !== "frentista" && monthlyComparisonMode,
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: "always",
    }
  );
  const analytics = trpc.analytics.dashboard.useQuery(
    { from, to },
    {
      enabled: user.role !== "frentista" && validCustomRange,
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: "always",
    }
  );
  const own = trpc.closures.list.useQuery(undefined, {
    enabled: user.role === "frentista",
  });
  if (user.role === "frentista")
    return (
      <div className="dashboard-workspace frontline-dashboard">
        <PageHeading
          eyebrow="ÁREA OPERACIONAL"
          title="Área do frentista"
          description="Fechamentos, vendas e acompanhamento do mês."
        />
        <section className="frontline-actions" aria-label="Ações principais">
          <Link
            href="/fechamento/novo"
            className="frontline-action-card frontline-action-closure"
          >
            <span className="frontline-action-icon">
              <ClipboardList size={23} />
            </span>
            <span className="frontline-action-copy">
              <strong>Novo fechamento</strong>
              <small>Registrar leituras e recebimentos</small>
            </span>
            <ArrowRight size={20} aria-hidden="true" />
          </Link>
          <Link
            href="/registrar-venda"
            className="frontline-action-card frontline-action-sale"
          >
            <span className="frontline-action-icon">
              <Barcode size={23} />
            </span>
            <span className="frontline-action-copy">
              <strong>Nova venda</strong>
              <small>Escanear ou pesquisar produto</small>
            </span>
            <ArrowRight size={20} aria-hidden="true" />
          </Link>
        </section>
        <FrontlineSalesDashboard />
        <section className="section-block">
          <SectionTitle
            title="Meus fechamentos recentes"
            action={
              <Link href="/historico" className="inline-link">
                Ver histórico <ArrowRight size={15} />
              </Link>
            }
          />
          <ClosureTable
            rows={own.data ?? []}
            loading={own.isLoading}
            error={own.isError}
            retry={() => own.refetch()}
            compact
          />
        </section>
      </div>
    );
  const data = validCustomRange ? analytics.data : undefined;
  const metricsUnavailable =
    analytics.isLoading || analytics.isError || !validCustomRange;
  const totals = data?.totals;
  const currentMonthRows = data?.byDay ?? [];
  const previousMonthRows = comparisonAnalytics.data?.byDay ?? [];
  const chartSelectedMonthLabel = monthlyComparisonDates
    ? new Date(
        `${monthlyComparisonDates.selected.from}T12:00:00`
      ).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
    : "";
  const chartComparisonMonthLabel = monthlyComparisonDates
    ? new Date(
        `${monthlyComparisonDates.comparison.from}T12:00:00`
      ).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
    : "";
  const monthlyComparisonChart =
    monthlyComparisonDates && data
      ? buildMonthlyRevenueComparison(
          monthlyComparisonDates.selected.from,
          monthlyComparisonDates.comparison.from,
          monthlyComparisonDates.selected.asOf,
          currentMonthRows,
          previousMonthRows,
          range === "month" ? data.totals.todaySalesCents : undefined
        )
      : undefined;
  const monthLabel = new Date(`${monthStart}T12:00:00`).toLocaleDateString(
    "pt-BR",
    { month: "long", year: "numeric" }
  );
  const periodTitle = (
    {
      today: "Hoje",
      yesterday: "Ontem",
      "7": "Últimos 7 dias",
      "30": "Últimos 30 dias",
      month: "Este mês",
      previousMonth: "Mês anterior",
      custom: "Período selecionado",
    } as Record<DashboardRange, string>
  )[range];
  const periodDates =
    range === "month" ? monthLabel : `${dateLabel(from)} a ${dateLabel(to)}`;
  const periodSalesLabel =
    range === "month"
      ? "Faturamento do mês"
      : range === "previousMonth"
        ? "Faturamento do mês anterior"
        : range === "today"
          ? "Faturamento de hoje"
          : range === "yesterday"
            ? "Faturamento de ontem"
            : "Faturamento no período";
  const periodLitersLabel =
    range === "month"
      ? "Litros vendidos no mês"
      : range === "previousMonth"
        ? "Litros vendidos no mês anterior"
        : range === "today"
          ? "Litros vendidos hoje"
          : range === "yesterday"
            ? "Litros vendidos ontem"
            : "Litros vendidos no período";
  const chart =
    data?.byDay.map(row => ({
      ...row,
      label: new Date(`${row.date}T12:00:00`).toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "short",
      }),
    })) ?? [];
  const chartUnavailable = metricsUnavailable;
  const chartHasData = monthlyComparisonChart
    ? monthlyComparisonChart.some(
        point =>
          (point.currentMonthSalesCents ?? 0) > 0 ||
          (point.previousMonthSalesCents ?? 0) > 0
      )
    : chart.length > 0;
  const chartCurrentMonthTotal =
    monthlyComparisonChart?.reduce(
      (sum, point) => sum + (point.currentMonthSalesCents ?? 0),
      0
    ) ?? chart.reduce((sum, row) => sum + row.salesCents, 0);
  const chartPreviousMonthTotal =
    monthlyComparisonChart?.reduce(
      (sum, point) => sum + (point.previousMonthSalesCents ?? 0),
      0
    ) ?? 0;
  const chartAccessibleSummary = monthlyComparisonChart
    ? `Faturamento no mês selecionado, ${chartSelectedMonthLabel}: ${brl(chartCurrentMonthTotal)}. Comparativo, ${chartComparisonMonthLabel}: ${brl(chartPreviousMonthTotal)}.`
    : `Faturamento total no período selecionado: ${brl(chartCurrentMonthTotal)}.`;
  const shortage = totals?.shortageCents ?? 0;
  const periodLabel =
    (
      {
        today: "hoje",
        yesterday: "ontem",
        "7": "últimos 7 dias",
        "30": "últimos 30 dias",
        month: "mês atual",
        previousMonth: "mês anterior",
        custom: "período personalizado",
      } as Record<string, string>
    )[range] ?? "período selecionado";
  const pie = data
    ? Object.entries(data.paymentStats)
        .map(([name, value]) => ({
          name: (
            {
              dinheiro: "Dinheiro",
              pix: "PIX",
              debito: "Débito",
              credito: "Crédito",
            } as Record<string, string>
          )[name],
          value,
        }))
        .filter(x => x.value > 0)
    : [];
  const colors = ["#173b7a", "#eab308", "#3aa675", "#fa9341"];
  return (
    <div className="dashboard-workspace management-dashboard">
      <PageHeading
        eyebrow="PAINEL DE OPERAÇÃO"
        title="Visão geral"
        description="Acompanhe o faturamento, os litros vendidos, o andamento dos turnos e as formas de recebimento no período escolhido."
        action={
          <div className="heading-actions">
            <Label htmlFor="dashboard-range" className="sr-only">
              Período do dashboard
            </Label>
            <select
              id="dashboard-range"
              className="select-control"
              value={range}
              onChange={e => setRange(e.target.value as DashboardRange)}
            >
              <option value="today">Hoje</option>
              <option value="yesterday">Ontem</option>
              <option value="7">Últimos 7 dias</option>
              <option value="30">Últimos 30 dias</option>
              <option value="month">Mês atual</option>
              <option value="previousMonth">Mês anterior</option>
              <option value="custom">Período personalizado</option>
            </select>
            <button
              className="icon-button refresh-button"
              title="Atualizar"
              aria-label="Atualizar indicadores"
              onClick={() => {
                void analytics.refetch();
                if (monthlyComparisonMode) void comparisonAnalytics.refetch();
              }}
              disabled={!validCustomRange}
            >
              <Activity size={18} />
            </button>
          </div>
        }
      />
      {analytics.isError && (
        <QueryError
          message="Não foi possível carregar os indicadores e gráficos do período. Tente novamente."
          retry={() => analytics.refetch()}
        />
      )}
      {monthlyComparisonMode && comparisonAnalytics.isError && (
        <QueryError
          message="Não foi possível carregar os dados do mês comparativo. Tente novamente."
          retry={() => comparisonAnalytics.refetch()}
        />
      )}
      {range === "custom" && (
        <div className="custom-period-controls">
          <div className="field">
            <Label htmlFor="dashboard-period-from">De</Label>
            <Input
              id="dashboard-period-from"
              type="date"
              value={customFrom}
              max={today}
              onChange={event => setCustomFrom(event.target.value)}
            />
          </div>
          <div className="field">
            <Label htmlFor="dashboard-period-to">Até</Label>
            <Input
              id="dashboard-period-to"
              type="date"
              value={customTo}
              max={today}
              onChange={event => setCustomTo(event.target.value)}
            />
          </div>
          {!validCustomRange && (
            <p className="inline-alert warning-alert" role="alert">
              Informe um período válido, com a data inicial igual ou anterior à
              final.
            </p>
          )}
        </div>
      )}
      <div className="dashboard-metric-groups">
        <section
          className="dashboard-metric-group"
          aria-labelledby="metrics-period-title"
        >
          <div className="dashboard-metric-heading">
            <h2 id="metrics-period-title">{periodTitle}</h2>
            <span>{periodDates}</span>
          </div>
          <div className="stats-grid">
            <StatCard
              label={periodSalesLabel}
              value={
                metricsUnavailable ? "—" : brl(totals?.monthSalesCents ?? 0)
              }
              icon={Wallet}
              tone="yellow"
            />
            <StatCard
              label={periodLitersLabel}
              value={
                metricsUnavailable ? "—" : liters(totals?.monthLiters ?? 0)
              }
              icon={Fuel}
              tone="blue"
            />
          </div>
        </section>
        {range !== "today" && (
          <section
            className="dashboard-metric-group"
            aria-labelledby="metrics-today-title"
          >
            <div className="dashboard-metric-heading">
              <h2 id="metrics-today-title">Hoje</h2>
              <span>{dateLabel(today)}</span>
            </div>
            <div className="stats-grid">
              <StatCard
                label="Faturamento do dia"
                value={
                  metricsUnavailable ? "—" : brl(totals?.todaySalesCents ?? 0)
                }
                icon={Banknote}
                tone="navy"
              />
              <StatCard
                label="Litros vendidos hoje"
                value={
                  metricsUnavailable ? "—" : liters(totals?.todayLiters ?? 0)
                }
                icon={Fuel}
                tone="blue"
              />
            </div>
          </section>
        )}
      </div>
      <section
        className={`balance-highlight ${
          metricsUnavailable
            ? "unavailable"
            : shortage > 0
              ? "has-shortage"
              : "no-shortage"
        }`}
        aria-label="Faltas registradas nos fechamentos"
      >
        <div className="discrepancy-summary-copy">
          <span className="eyebrow">
            FALTAS REGISTRADAS · {periodLabel.toLocaleUpperCase("pt-BR")}
          </span>
        </div>
        <strong>{metricsUnavailable ? "—" : brl(shortage)}</strong>
        <Link href="/divergencias" className="balance-detail-link">
          Ver controle de divergências{" "}
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </section>
      <TankStockOverview />
      <div className="dashboard-grid">
        <section className="panel chart-panel">
          <SectionTitle
            title={
              monthlyComparisonMode
                ? "Comparativo de faturamento"
                : "Evolução do faturamento"
            }
            subtitle={
              monthlyComparisonMode
                ? `${chartSelectedMonthLabel} × ${chartComparisonMonthLabel} · por dia do mês`
                : "Vendas registradas no período selecionado"
            }
          />
          {!chartUnavailable && chartHasData && (
            <p className="sr-only" role="note">
              {chartAccessibleSummary}
            </p>
          )}
          {chartUnavailable ? (
            <div className="query-data-state" role="status">
              {analytics.isLoading || comparisonAnalytics.isLoading
                ? "Carregando dados do período…"
                : "Dados indisponíveis por falha na consulta."}
            </div>
          ) : chartHasData ? (
            monthlyComparisonChart ? (
              <MonthlyRevenueChart
                data={monthlyComparisonChart}
                selectedMonthLabel={chartSelectedMonthLabel}
                comparisonMonthLabel={chartComparisonMonthLabel}
              />
            ) : (
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chart}
                    margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="revenueFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#183b78"
                          stopOpacity={0.2}
                        />
                        <stop
                          offset="95%"
                          stopColor="#183b78"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#e9edf3"
                    />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "#7b8492" }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: "#7b8492" }}
                      tickFormatter={n => `R$${Math.round(n / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(v: any) => brl(Number(v))}
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid #e6eaf0",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="salesCents"
                      name="Faturamento"
                      stroke="#183b78"
                      strokeWidth={2.5}
                      fill="url(#revenueFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )
          ) : (
            <EmptyPanel
              icon={Activity}
              title={
                monthlyComparisonMode
                  ? "Sem vendas nos meses comparados"
                  : "Sem vendas no período"
              }
              detail={
                monthlyComparisonMode
                  ? "Não há vendas registradas no mês atual nem no mês anterior."
                  : "Não há fechamentos finalizados nem vendas de produtos registradas neste período."
              }
            />
          )}
        </section>
        <section className="panel shift-panel">
          <SectionTitle
            title="Acompanhamento dos turnos"
            subtitle={dateLabel(today)}
          />
          <div className="shift-list">
            {metricsUnavailable ? (
              <div className="query-data-state" role="status">
                {analytics.isLoading
                  ? "Carregando turnos…"
                  : "Turnos indisponíveis por falha na consulta."}
              </div>
            ) : (
              (
                data?.shifts ??
                ["manha", "tarde", "noite"].map(shift => ({
                  shift,
                  status: "nao_iniciado",
                  result: "pendente",
                }))
              ).map((s: any) => (
                <div className="shift-row" key={s.shift}>
                  <div
                    className={`shift-icon ${s.status === "finalizado" ? "done" : s.status === "aguardando_conferencia" ? "waiting" : ""}`}
                  >
                    {s.status === "finalizado" ? (
                      <Check size={17} />
                    ) : (
                      <Clock3 size={17} />
                    )}
                  </div>
                  <div className="shift-main">
                    <strong>{shiftLabel(s.shift)}</strong>
                    <small>
                      {s.status === "finalizado"
                        ? resultLabel(s.result)
                        : statusLabel(s.status)}
                    </small>
                  </div>
                  <span
                    className={`status-badge ${s.status === "finalizado" ? "success" : s.status === "aguardando_conferencia" ? "warning" : "neutral"}`}
                  >
                    {statusLabel(s.status)}
                  </span>
                </div>
              ))
            )}
          </div>
          <Link href="/historico" className="panel-footer-link">
            Ver fechamentos <ArrowRight size={15} />
          </Link>
        </section>
        <section className="panel fuel-panel">
          <SectionTitle
            title="Vendas por combustível"
            subtitle="Volume e faturamento"
          />
          {metricsUnavailable ? (
            <div className="query-data-state" role="status">
              {analytics.isLoading
                ? "Carregando vendas…"
                : "Vendas indisponíveis por falha na consulta."}
            </div>
          ) : data && Object.values(data.fuelStats).some(v => v.liters > 0) ? (
            <div className="fuel-bars">
              {Object.entries(data.fuelStats).map(([key, val]) => (
                <div className="fuel-item" key={key}>
                  <div className="fuel-item-head">
                    <span>
                      <FuelTypeBadge fuelType={key} />
                    </span>
                    <strong>{liters(val.liters)}</strong>
                  </div>
                  <div className="meter">
                    <span
                      style={{
                        width: `${Math.min(100, Math.max(4, (val.liters / (data.totals.monthLiters || 1)) * 100))}%`,
                      }}
                    />
                  </div>
                  <small>{brl(val.valueCents)}</small>
                </div>
              ))}
            </div>
          ) : (
            <EmptyPanel
              icon={Fuel}
              title="Sem vendas registradas"
              detail="O comparativo será calculado a partir das leituras dos bicos."
            />
          )}
        </section>
        <section className="panel payment-panel">
          <SectionTitle
            title="Formas de recebimento"
            subtitle="Distribuição no período"
          />
          {metricsUnavailable ? (
            <div className="query-data-state" role="status">
              {analytics.isLoading
                ? "Carregando recebimentos…"
                : "Recebimentos indisponíveis por falha na consulta."}
            </div>
          ) : pie.length ? (
            <>
              <div className="payment-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pie}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="52%"
                      outerRadius="78%"
                      paddingAngle={4}
                    >
                      {pie.map((entry, index) => (
                        <Cell
                          key={entry.name}
                          fill={colors[index % colors.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: any) => brl(Number(v))} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="payment-total">
                  <strong>{brl(totals?.monthReceivedCents ?? 0)}</strong>
                  <small>recebido</small>
                </div>
              </div>
              <div
                className="legend-list"
                role="list"
                aria-label="Valores por forma de recebimento"
              >
                {pie.map((p, i) => (
                  <div key={p.name} role="listitem">
                    <span>
                      <i style={{ background: colors[i % colors.length] }} />
                      {p.name}
                    </span>
                    <strong>{brl(p.value)}</strong>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <EmptyPanel
              icon={Wallet}
              title="Sem recebimentos no período"
              detail="Os valores serão exibidos após o primeiro fechamento."
            />
          )}
        </section>
      </div>
    </div>
  );
}
function SectionTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <small>{subtitle}</small>}
      </div>
      {action}
    </div>
  );
}

function ClosureForm({ user, closureId }: { user: User; closureId?: number }) {
  const [step, setStep] = useState(1);
  const [closureDate, setClosureDate] = useState(dateToday());
  const [shift, setShift] = useState("manha");
  const [employeeId, setEmployeeId] = useState("");
  const [responsibleName, setResponsibleName] = useState(user.fullName);
  const [notes, setNotes] = useState("");
  const [notesReceiptsValue, setNotesReceiptsValue] = useState("");
  const [employeeConfirmed, setEmployeeConfirmed] = useState(false);
  const [responsibleConfirmed, setResponsibleConfirmed] = useState(false);
  const [participants, setParticipants] = useState<
    Array<{ employeeId: number; sharePercent: string }>
  >([]);
  const [readings, setReadings] = useState<
    Record<
      number,
      {
        initial: string;
        final: string;
        nonSaleLiters?: string;
        nonSaleReason?: string;
      }
    >
  >({});
  const [paymentValues, setPaymentValues] = useState({
    dinheiro: "",
    pix: "",
    debito: "",
    credito: "",
  });
  const [changeReason, setChangeReason] = useState("");
  const [loadedClosureId, setLoadedClosureId] = useState<number | null>(null);
  const initialParticipantSelection = useRef(false);
  const pumps = trpc.settings.pumps.useQuery();
  const readingBaseline = trpc.closures.readingBaseline.useQuery(
    {
      closureDate,
      shift: shift as "manha" | "tarde" | "noite",
    },
    { enabled: !closureId }
  );
  const productSlot = trpc.products.slot.useQuery(
    {
      date: closureDate,
      shift: shift as "manha" | "tarde" | "noite",
    },
    { refetchInterval: 10_000 }
  );
  const staff = trpc.employees.list.useQuery();
  const participantOptions = trpc.employees.participantOptions.useQuery();
  const utils = trpc.useUtils();
  const save = trpc.closures.saveDraft.useMutation();
  const finalize = trpc.closures.finalize.useMutation();
  const editing = trpc.closures.detail.useQuery(
    { id: closureId ?? 0 },
    { enabled: Boolean(closureId) }
  );
  useEffect(() => {
    if (
      closureId ||
      initialParticipantSelection.current ||
      staff.isLoading ||
      staff.isError ||
      participantOptions.isLoading ||
      participantOptions.isError
    )
      return;
    const available = (staff.data ?? []).filter(e => e.active);
    const employee =
      available.find(e => e.linkedUserId === user.id) ?? available[0];
    if (employee) {
      setEmployeeId(String(employee.id));
      setParticipants([{ employeeId: employee.id, sharePercent: "100" }]);
    }
    initialParticipantSelection.current = true;
  }, [
    closureId,
    staff.data,
    staff.isLoading,
    staff.isError,
    participantOptions.isLoading,
    participantOptions.isError,
    user.id,
  ]);
  useEffect(() => {
    const saved = editing.data;
    if (!closureId || !saved || loadedClosureId === closureId) return;
    setClosureDate(saved.closureDate);
    setShift(saved.shift);
    setEmployeeId(String(saved.employeeId));
    setParticipants(
      (saved.participants?.length
        ? saved.participants
        : [{ employeeId: saved.employeeId, sharePercent: 100 }]
      ).map((item: any) => ({
        employeeId: item.employeeId,
        sharePercent:
          (saved.participants?.length ?? 0) <= 1
            ? "100"
            : String(item.sharePercent),
      }))
    );
    setResponsibleName(saved.responsibleName);
    setNotes(saved.notes ?? "");
    setNotesReceiptsValue(
      saved.notesReceiptsCents ? inputCurrency(saved.notesReceiptsCents) : ""
    );
    setEmployeeConfirmed(saved.employeeConfirmed);
    setResponsibleConfirmed(saved.responsibleConfirmed);
    setReadings(
      Object.fromEntries(
        saved.nozzles.map((n: any) => [
          n.pumpId,
          {
            initial: String(n.initialReading),
            final: String(n.finalReading),
            nonSaleLiters: String(n.nonSaleLiters ?? "0"),
            nonSaleReason: n.nonSaleReason ?? "",
          },
        ])
      )
    );
    setPaymentValues({
      dinheiro: inputCurrency(
        saved.payments.find((p: any) => p.method === "dinheiro")?.amountCents ??
          0
      ),
      pix: inputCurrency(
        saved.payments.find((p: any) => p.method === "pix")?.amountCents ?? 0
      ),
      debito: inputCurrency(
        saved.payments.find((p: any) => p.method === "debito")?.amountCents ?? 0
      ),
      credito: inputCurrency(
        saved.payments.find((p: any) => p.method === "credito")?.amountCents ??
          0
      ),
    });
    setLoadedClosureId(closureId);
  }, [closureId, editing.data, loadedClosureId]);
  const baselineByPump = new Map(
    (readingBaseline.data ?? []).map(item => [item.pumpId, item])
  );
  const canRecordNonSale =
    user.role === "gerente" || user.role === "administrador";
  const calculated = (pumps.data ?? []).map(p => {
    const v = readings[p.id] ?? {
      initial: closureId
        ? ""
        : String(baselineByPump.get(p.id)?.finalReading ?? ""),
      final: "",
    };
    const initialMilli = parseReadingMilli(v.initial);
    const finalMilli = parseReadingMilli(v.final);
    const litersMilli =
      initialMilli !== null && finalMilli !== null && finalMilli >= initialMilli
        ? finalMilli - initialMilli
        : null;
    const nonSaleMilli = v.nonSaleLiters?.trim()
      ? parseReadingMilli(v.nonSaleLiters)
      : 0;
    const billableMilli =
      litersMilli !== null &&
      nonSaleMilli !== null &&
      nonSaleMilli <= litersMilli
        ? litersMilli - nonSaleMilli
        : null;
    const priceCents = closureId
      ? (editing.data?.nozzles.find((n: any) => n.pumpId === p.id)
          ?.priceCents ?? p.priceCents)
      : p.priceCents;
    return {
      ...p,
      priceCents,
      initialInput: v.initial,
      finalInput: v.final,
      initialMilli,
      finalMilli,
      nonSaleMilli,
      nonSaleReason: v.nonSaleReason ?? "",
      liters: litersMilli === null ? null : litersMilli / 1000,
      billableLiters: billableMilli === null ? null : billableMilli / 1000,
      valueCents:
        billableMilli === null
          ? null
          : Math.round((billableMilli * priceCents) / 1000),
    };
  });
  const readingsComplete =
    calculated.length > 0 && calculated.every(p => p.liters !== null);
  const salesCents = calculated.reduce((s, p) => s + (p.valueCents ?? 0), 0);
  const payments = ["dinheiro", "pix", "debito", "credito"].map(method => ({
    method: method as keyof typeof paymentValues,
    amountCents: parseCurrencyCents(
      paymentValues[method as keyof typeof paymentValues]
    ),
  }));
  const paymentPayload = payments.flatMap(payment =>
    payment.amountCents === null
      ? []
      : [{ method: payment.method, amountCents: payment.amountCents }]
  );
  const paymentsComplete = paymentPayload.length === payments.length;
  const productSalesCents =
    productSlot.data?.totalCents ?? editing.data?.productSalesCents ?? 0;
  const receivedCents = paymentsComplete
    ? paymentPayload.reduce((sum, payment) => sum + payment.amountCents, 0)
    : null;
  const notesReceiptsCents = notesReceiptsValue.trim()
    ? parseCurrencyCents(notesReceiptsValue)
    : 0;
  const notesReceiptsValid =
    notesReceiptsCents !== null &&
    receivedCents !== null &&
    notesReceiptsCents <= receivedCents;
  const difference =
    readingsComplete && receivedCents !== null && notesReceiptsValid
      ? calculateClosureDifferenceCents({
          receivedCents,
          notesReceiptsCents,
          salesCents,
          productSalesCents,
        })
      : null;
  const pendingFinancialsLabel = readingsComplete
    ? "Aguardando recebimentos"
    : "Aguardando leituras";
  const handleReading = (
    id: number,
    field: "initial" | "final",
    value: string
  ) =>
    setReadings(old => ({
      ...old,
      [id]: {
        ...(old[id] ?? {
          initial: closureId
            ? ""
            : String(baselineByPump.get(id)?.finalReading ?? ""),
          final: "",
        }),
        [field]: value,
      },
    }));
  const handleNonSale = (
    id: number,
    field: "nonSaleLiters" | "nonSaleReason",
    value: string
  ) =>
    setReadings(old => ({
      ...old,
      [id]: {
        ...(old[id] ?? {
          initial: closureId
            ? ""
            : String(baselineByPump.get(id)?.finalReading ?? ""),
          final: "",
        }),
        [field]: value,
      },
    }));
  const toggleParticipant = (id: number, selected: boolean) => {
    setParticipants(current => toggleClosureParticipant(current, id, selected));
    if (user.role === "frentista") return;
    setEmployeeId(currentEmployeeId => {
      if (selected) return currentEmployeeId || String(id);
      if (Number(currentEmployeeId) !== id) return currentEmployeeId;
      const next = participants.filter(person => person.employeeId !== id);
      return next[0] ? String(next[0].employeeId) : "";
    });
  };
  const updateParticipantShare = (id: number, sharePercent: string) =>
    setParticipants(current =>
      current.map(person =>
        person.employeeId === id ? { ...person, sharePercent } : person
      )
    );
  const submit = async (send: boolean) => {
    if (productSlot.isLoading || productSlot.isError) {
      toast.error(
        "Não foi possível consultar as vendas de produtos deste turno; tente novamente antes de salvar."
      );
      void productSlot.refetch();
      return;
    }
    if (requiredDataUnavailable) {
      toast.error(
        "Os cadastros necessários não foram carregados; tente novamente antes de salvar."
      );
      return;
    }
    if (!closureId && user.role === "frentista" && readingBaseline.isError) {
      toast.error(
        "Não foi possível consultar as leituras anteriores. Tente novamente antes de salvar."
      );
      setStep(2);
      return;
    }
    if (
      closureId &&
      editing.data?.status === "reaberto" &&
      changeReason.trim().length < 5
    ) {
      toast.error(
        "Informe uma justificativa com pelo menos 5 caracteres para a correção."
      );
      setStep(4);
      return;
    }
    if (!participants.length || !employeeId) {
      toast.error(
        user.role === "frentista"
          ? "Cadastre ou vincule seu funcionário antes de continuar."
          : "Selecione pelo menos um frentista."
      );
      setStep(1);
      return;
    }
    const participantPayload = toClosureParticipantPayload(participants);
    if (
      !participantPayload.length ||
      !participantPayload.some(
        person => person.employeeId === Number(employeeId)
      ) ||
      participantPayload.some(
        person =>
          !Number.isInteger(person.sharePercent) ||
          person.sharePercent < 1 ||
          person.sharePercent > 100
      ) ||
      participantPayload.reduce(
        (sum, person) => sum + person.sharePercent,
        0
      ) !== 100
    ) {
      toast.error(
        "Defina os percentuais dos frentistas selecionados, totalizando 100%."
      );
      setStep(1);
      return;
    }
    if (
      calculated.some(n => n.initialMilli === null || n.finalMilli === null)
    ) {
      const missingBase =
        user.role === "frentista" &&
        !closureId &&
        calculated.some(n => !baselineByPump.has(n.id));
      toast.error(
        missingBase
          ? "Não há leitura anterior para um ou mais bicos. Solicite ao gerente a inicialização da base."
          : "Preencha uma leitura inicial e final válida para cada bico. Use até três casas decimais."
      );
      setStep(2);
      return;
    }
    if (
      calculated.some(
        n =>
          n.finalMilli !== null &&
          n.initialMilli !== null &&
          n.finalMilli < n.initialMilli
      )
    ) {
      toast.error("A leitura final não pode ser menor que a inicial.");
      setStep(2);
      return;
    }
    if (
      canRecordNonSale &&
      calculated.some(
        nozzle =>
          nozzle.nonSaleMilli === null ||
          (nozzle.liters !== null &&
            nozzle.nonSaleMilli > Math.round(nozzle.liters * 1000)) ||
          (nozzle.nonSaleMilli > 0 && nozzle.nonSaleReason.trim().length < 5)
      )
    ) {
      toast.error(
        "Confira os litros não vendidos: não podem superar o volume medido e exigem um motivo de pelo menos 5 caracteres."
      );
      setStep(2);
      return;
    }
    if (!paymentsComplete) {
      toast.error(
        "Informe um valor válido em cada modalidade; digite 0,00 quando não houver recebimento."
      );
      setStep(3);
      return;
    }
    if (!notesReceiptsValid || notesReceiptsCents === null) {
      toast.error(
        "Informe um valor válido para notas recebidas, sem superar o total dos meios de pagamento."
      );
      setStep(3);
      return;
    }
    if (send && (!employeeConfirmed || !responsibleConfirmed)) {
      toast.error("Confirme as responsabilidades na etapa final.");
      setStep(4);
      return;
    }
    const payload = {
      ...(closureId
        ? {
            closureId,
            ...(editing.data?.status === "reaberto" ? { changeReason } : {}),
          }
        : {}),
      closureDate,
      shift: shift as any,
      employeeId: Number(employeeId),
      participants: participantPayload,
      responsibleName,
      notes,
      notesReceiptsCents,
      employeeConfirmed,
      responsibleConfirmed,
      nozzles: calculated.map(n => ({
        pumpId: n.id,
        initialReading: n.initialInput,
        finalReading: n.finalInput,
        ...(canRecordNonSale
          ? {
              nonSaleLiters: ((n.nonSaleMilli ?? 0) / 1000).toFixed(3),
              nonSaleReason: n.nonSaleReason,
            }
          : {}),
      })),
      payments: paymentPayload,
    };
    if (!navigator.onLine) {
      const stored = saveOfflineDraft(user.id, payload);
      if (!stored)
        toast.error(
          "O navegador bloqueou o armazenamento local; o rascunho não foi guardado."
        );
      else
        toast.warning(
          send
            ? "Rascunho guardado somente nesta aba. A finalização exige conexão e ainda não foi enviada."
            : "Rascunho guardado temporariamente nesta aba; será sincronizado ao reconectar."
        );
      return;
    }
    try {
      const saved = await save.mutateAsync(payload);
      clearOfflineDraft(user.id);
      await Promise.all([
        utils.closures.list.invalidate(),
        utils.closures.listPage.invalidate(),
      ]);
      if (send) {
        const outcome = await finalize.mutateAsync({ id: saved.id });
        await Promise.all([
          utils.closures.list.invalidate(),
          utils.closures.listPage.invalidate(),
          utils.closures.readingBaseline.invalidate(),
          utils.inventory.dashboard.invalidate(),
          utils.analytics.dashboard.invalidate(),
        ]);
        toast.success(
          outcome.status === "finalizado"
            ? "Fechamento finalizado e registrado."
            : "Fechamento enviado para conferência gerencial."
        );
        location.href = `/historico?fechamento=${saved.id}`;
      } else toast.success("Rascunho salvo no servidor.");
    } catch (error: any) {
      if (!navigator.onLine) {
        const stored = saveOfflineDraft(user.id, payload);
        if (stored)
          toast.warning(
            send
              ? "Sem conexão: rascunho guardado somente nesta aba. A finalização ainda não foi enviada."
              : "Sem conexão: rascunho guardado temporariamente nesta aba e será sincronizado ao reconectar."
          );
        else
          toast.error(
            "Sem conexão e sem armazenamento local disponível; o rascunho não foi guardado."
          );
        return;
      }
      toast.error(error.message ?? "Não foi possível salvar o fechamento.");
    }
  };
  const requiredDataUnavailable =
    pumps.isLoading ||
    pumps.isError ||
    staff.isLoading ||
    staff.isError ||
    participantOptions.isLoading ||
    participantOptions.isError;
  const busy = save.isPending || finalize.isPending || requiredDataUnavailable;
  if (closureId && editing.isLoading)
    return (
      <>
        <PageHeading
          eyebrow="REGISTRO OPERACIONAL"
          title="Carregando fechamento"
        />
        <div className="panel table-loading">
          Carregando dados e preços históricos…
        </div>
      </>
    );
  if (closureId && editing.isError)
    return (
      <>
        <PageHeading
          eyebrow="REGISTRO OPERACIONAL"
          title="Fechamento indisponível"
          description="A consulta falhou; o registro não foi tratado como inexistente."
        />
        <QueryError retry={() => editing.refetch()} />
      </>
    );
  if (closureId && !editing.data)
    return (
      <>
        <PageHeading
          eyebrow="REGISTRO OPERACIONAL"
          title="Fechamento indisponível"
          description="Não foi possível localizar este registro."
        />
        <div className="panel inline-alert">
          Verifique o acesso ou volte ao histórico.
        </div>
      </>
    );
  if (
    closureId &&
    editing.data &&
    (!(["reaberto", "rascunho"] as string[]).includes(editing.data.status) ||
      (user.role === "frentista" &&
        (editing.data.status !== "rascunho" ||
          editing.data.createdBy !== user.id)))
  )
    return (
      <>
        <PageHeading
          eyebrow="REGISTRO OPERACIONAL"
          title="Edição não permitida"
          description="Este fechamento não pode ser continuado por esta conta."
        />
      </>
    );
  return (
    <div className="closure-workspace">
      <PageHeading
        eyebrow="ROTINA OPERACIONAL"
        title={
          closureId
            ? editing.data?.status === "rascunho"
              ? "Continuar rascunho"
              : "Editar fechamento"
            : "Novo fechamento"
        }
        description={
          closureId
            ? editing.data?.status === "rascunho"
              ? "Retome o preenchimento e finalize ou salve novamente como rascunho."
              : "Corrija o registro reaberto. O preço e a tolerância históricos são preservados."
            : "Preencha os dados do turno em quatro etapas. Os cálculos são atualizados automaticamente."
        }
      />
      {(pumps.isError ||
        staff.isError ||
        participantOptions.isError ||
        (!closureId &&
          user.role === "frentista" &&
          readingBaseline.isError)) && (
        <QueryError
          message={
            !closureId && user.role === "frentista" && readingBaseline.isError
              ? "Não foi possível carregar a leitura anterior; tente novamente para continuar."
              : "Não foi possível carregar cadastros ou bicos necessários ao fechamento."
          }
          retry={() =>
            void Promise.all([
              pumps.refetch(),
              staff.refetch(),
              participantOptions.refetch(),
              !closureId && user.role === "frentista"
                ? readingBaseline.refetch()
                : Promise.resolve(),
            ])
          }
        />
      )}
      <nav className="wizard-progress" aria-label="Etapas do fechamento">
        {["Identificação", "Leituras", "Recebimentos", "Revisão"].map(
          (label, index) => (
            <button
              key={label}
              type="button"
              aria-current={step === index + 1 ? "step" : undefined}
              aria-label={`${step > index + 1 ? "Etapa concluída" : step === index + 1 ? "Etapa atual" : "Etapa"}: ${label}`}
              disabled={index + 1 >= step}
              className={`wizard-step ${step === index + 1 ? "current" : step > index + 1 ? "complete" : ""}`}
              onClick={() => index + 1 < step && setStep(index + 1)}
            >
              <span>{step > index + 1 ? <Check size={14} /> : index + 1}</span>
              <small>{label}</small>
            </button>
          )
        )}
      </nav>
      <div
        className={`closure-layout ${step <= 2 ? "" : "closure-layout-focused"}`}
      >
        <div className="closure-main panel">
          {step === 1 && (
            <>
              <div className="form-section-heading">
                <span>01</span>
                <div>
                  <h2>Identificação do fechamento</h2>
                  <p>Defina a data, o turno e as pessoas responsáveis.</p>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <Label htmlFor="closure-date">Data</Label>
                  <Input
                    id="closure-date"
                    type="date"
                    value={closureDate}
                    onChange={e => {
                      setClosureDate(e.target.value);
                      if (!closureId) setReadings({});
                    }}
                    max={dateToday()}
                  />
                </div>
                <div className="field">
                  <Label htmlFor="closure-shift">Turno</Label>
                  <select
                    id="closure-shift"
                    className="form-select"
                    value={shift}
                    onChange={e => {
                      setShift(e.target.value);
                      if (!closureId) setReadings({});
                    }}
                  >
                    <option value="manha">Manhã</option>
                    <option value="tarde">Tarde</option>
                    <option value="noite">Noite</option>
                  </select>
                </div>
                <div className="field participant-editor">
                  <Label id="closure-participants-label">
                    Frentistas participantes
                  </Label>
                  <div
                    className="participant-checkbox-list"
                    role="group"
                    aria-labelledby="closure-participants-label"
                  >
                    {(participantOptions.data ?? []).map(person => (
                      <label className="participant-checkbox" key={person.id}>
                        <input
                          type="checkbox"
                          checked={participants.some(
                            item => item.employeeId === person.id
                          )}
                          disabled={
                            user.role === "frentista" &&
                            person.id === Number(employeeId)
                          }
                          onChange={event =>
                            toggleParticipant(person.id, event.target.checked)
                          }
                        />
                        <span>{person.fullName}</span>
                      </label>
                    ))}
                  </div>
                  {participants.length === 0 && (
                    <small>
                      Selecione pelo menos um frentista para o fechamento.
                    </small>
                  )}
                  {participants.length === 1 && (
                    <small>
                      {participantOptions.data?.find(
                        item => item.id === participants[0].employeeId
                      )?.fullName ?? "O único frentista selecionado"}{" "}
                      fica com 100% automaticamente.
                    </small>
                  )}
                  {participants.length > 1 && (
                    <>
                      <small>
                        Defina o percentual de cada frentista selecionado; a
                        soma deve totalizar 100%.
                      </small>
                      <div className="participant-share-list">
                        {participants.map(person => (
                          <label
                            className="participant-share-row"
                            key={person.employeeId}
                          >
                            <span>
                              {participantOptions.data?.find(
                                item => item.id === person.employeeId
                              )?.fullName ?? "Funcionário"}
                            </span>
                            <div>
                              <Input
                                type="number"
                                inputMode="numeric"
                                min="1"
                                max="100"
                                step="1"
                                value={person.sharePercent}
                                onChange={event =>
                                  updateParticipantShare(
                                    person.employeeId,
                                    event.target.value
                                  )
                                }
                                aria-label={`Percentual de participação de ${participantOptions.data?.find(item => item.id === person.employeeId)?.fullName ?? "funcionário"}`}
                              />
                              <small>%</small>
                            </div>
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                  {user.role === "frentista" && (
                    <small>
                      Os envolvidos registrados por frentistas são uma proposta;
                      só passam a valer após revisão e confirmação do gerente,
                      sem presumir culpa.
                    </small>
                  )}
                </div>
                <div className="field">
                  <Label htmlFor="closure-responsible">
                    Responsável pelo fechamento
                  </Label>
                  <Input
                    id="closure-responsible"
                    value={responsibleName}
                    onChange={e => setResponsibleName(e.target.value)}
                    maxLength={160}
                  />
                </div>
              </div>
              {!staff.isLoading &&
                !staff.isError &&
                !staff.data?.some(e => e.active) && (
                  <div className="inline-alert">
                    <CircleAlert size={17} />
                    Nenhum funcionário ativo está vinculado. Solicite ao gerente
                    que cadastre seu vínculo.
                  </div>
                )}
            </>
          )}
          {step === 2 && (
            <>
              <div className="form-section-heading">
                <span>02</span>
                <div>
                  <h2>Leitura dos bicos</h2>
                  <p>
                    Informe os totalizadores inicial e final. Litros e valores
                    são calculados com o preço vigente.
                  </p>
                </div>
              </div>
              {!closureId &&
                !readingBaseline.isLoading &&
                (pumps.data ?? []).some(p => !baselineByPump.has(p.id)) && (
                  <div className="inline-alert warning-alert">
                    <CircleAlert size={17} />
                    {user.role === "frentista"
                      ? "Um ou mais bicos ainda não têm leitura anterior finalizada. Peça ao gerente para estabelecer a leitura-base."
                      : "Um ou mais bicos não têm leitura finalizada anterior. Confira e informe manualmente a leitura inicial para estabelecer a base."}
                  </div>
                )}
              {!closureId && readingBaseline.isError && (
                <div className="inline-alert warning-alert">
                  <CircleAlert size={17} />A consulta da leitura anterior
                  falhou. Tente novamente antes de usar uma base histórica.
                </div>
              )}
              <div
                className="nozzle-table-wrap"
                role="region"
                aria-label="Tabela de leituras dos bicos; deslize horizontalmente para ver todas as colunas"
                tabIndex={0}
              >
                <table className="data-table nozzle-table">
                  <thead>
                    <tr>
                      <th>Bico / combustível</th>
                      <th>Leitura inicial</th>
                      <th>Leitura final</th>
                      <th>
                        {user.role === "frentista"
                          ? "Litros vendidos"
                          : "Litros medidos"}
                      </th>
                      {canRecordNonSale && <th>Não vendidos</th>}
                      {canRecordNonSale && <th>Litros faturados</th>}
                      <th>Preço/L</th>
                      <th>Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(pumps.data ?? []).map(p => {
                      const v = readings[p.id] ?? {
                        initial: closureId
                          ? ""
                          : String(
                              baselineByPump.get(p.id)?.finalReading ?? ""
                            ),
                        final: "",
                      };
                      const baseline = baselineByPump.get(p.id);
                      const calc = calculated.find(n => n.id === p.id)!;
                      return (
                        <tr key={p.id}>
                          <td data-label="Bico / combustível">
                            <strong>{p.number}</strong>
                            <FuelTypeBadge fuelType={p.fuelType} />
                          </td>
                          <td data-label="Leitura inicial">
                            <Input
                              inputMode="decimal"
                              value={v.initial}
                              readOnly={user.role === "frentista"}
                              placeholder={
                                user.role === "frentista"
                                  ? "Aguardando leitura-base"
                                  : "Informe a leitura inicial"
                              }
                              onChange={e =>
                                handleReading(p.id, "initial", e.target.value)
                              }
                              aria-label={`Leitura inicial ${p.number}`}
                              aria-describedby={`reading-origin-${p.id}`}
                            />
                            <small
                              className="reading-origin"
                              id={`reading-origin-${p.id}`}
                            >
                              {closureId
                                ? user.role === "frentista"
                                  ? "Leitura registrada no rascunho; não editável."
                                  : "Leitura inicial registrada no fechamento."
                                : baseline
                                  ? `Base: ${dateLabel(baseline.closureDate)} · ${shiftLabel(baseline.shift)}`
                                  : user.role === "frentista"
                                    ? "Sem base anterior; solicite ao gerente."
                                    : "Sem histórico; informe a base inicial."}
                            </small>
                          </td>
                          <td data-label="Leitura final">
                            <Input
                              inputMode="decimal"
                              value={v.final}
                              placeholder="Informe a leitura final"
                              onChange={e =>
                                handleReading(p.id, "final", e.target.value)
                              }
                              aria-label={`Leitura final ${p.number}`}
                            />
                          </td>
                          <td
                            data-label={
                              canRecordNonSale
                                ? "Litros medidos"
                                : "Litros vendidos"
                            }
                            className="tabular"
                          >
                            {calc.liters === null ? "—" : liters(calc.liters)}
                          </td>
                          {canRecordNonSale && (
                            <td data-label="Litros não vendidos">
                              <Input
                                inputMode="decimal"
                                value={v.nonSaleLiters ?? ""}
                                placeholder="0,000"
                                onChange={event =>
                                  handleNonSale(
                                    p.id,
                                    "nonSaleLiters",
                                    event.target.value
                                  )
                                }
                                aria-label={`Litros não vendidos no bico ${p.number}`}
                              />
                              <Input
                                value={v.nonSaleReason ?? ""}
                                placeholder="Motivo, se houver"
                                maxLength={1000}
                                onChange={event =>
                                  handleNonSale(
                                    p.id,
                                    "nonSaleReason",
                                    event.target.value
                                  )
                                }
                                aria-label={`Motivo dos litros não vendidos no bico ${p.number}`}
                              />
                            </td>
                          )}
                          {canRecordNonSale && (
                            <td
                              data-label="Litros faturados"
                              className="tabular"
                            >
                              {calc.billableLiters === null
                                ? "—"
                                : liters(calc.billableLiters)}
                            </td>
                          )}
                          <td data-label="Preço por litro" className="tabular">
                            {brl(p.priceCents)}
                          </td>
                          <td
                            data-label="Valor vendido"
                            className="tabular strong"
                          >
                            {calc.valueCents === null
                              ? "—"
                              : brl(calc.valueCents)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>TOTAL GERAL</td>
                      <td>
                        {readingsComplete
                          ? liters(
                              calculated.reduce(
                                (sum, item) => sum + (item.liters ?? 0),
                                0
                              )
                            )
                          : "—"}
                      </td>
                      {canRecordNonSale && (
                        <>
                          <td>
                            {readingsComplete
                              ? liters(
                                  calculated.reduce(
                                    (sum, item) =>
                                      sum + (item.nonSaleMilli ?? 0) / 1000,
                                    0
                                  )
                                )
                              : "—"}
                          </td>
                          <td>
                            {readingsComplete
                              ? liters(
                                  calculated.reduce(
                                    (sum, item) =>
                                      sum + (item.billableLiters ?? 0),
                                    0
                                  )
                                )
                              : "—"}
                          </td>
                        </>
                      )}
                      <td>—</td>
                      <td>{readingsComplete ? brl(salesCents) : "—"}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {(pumps.data ?? []).some(p => p.priceCents === 0) && (
                <div className="inline-alert warning-alert">
                  <CircleAlert size={17} />
                  Há preço zerado ou ainda não configurado. O administrador deve
                  cadastrar o preço vigente antes da finalização.
                </div>
              )}
            </>
          )}
          {step === 3 && (
            <>
              <div className="form-section-heading">
                <span>03</span>
                <div>
                  <h2>Recebimentos</h2>
                  <p>Informe os recebimentos do turno por modalidade.</p>
                </div>
              </div>
              <div className="payment-input-grid">
                {(
                  [
                    ["dinheiro", "Dinheiro", "R$"],
                    ["pix", "PIX", "◇"],
                    ["debito", "Débito", "▤"],
                    ["credito", "Crédito", "▣"],
                  ] as const
                ).map(([key, label, icon]) => (
                  <div className="payment-input-card" key={key}>
                    <span className={`payment-method-icon ${key}`}>{icon}</span>
                    <div className="field">
                      <Label htmlFor={`pay-${key}`}>{label}</Label>
                      <div className="currency-input">
                        <span>R$</span>
                        <Input
                          id={`pay-${key}`}
                          inputMode="decimal"
                          value={paymentValues[key]}
                          placeholder="0,00"
                          aria-describedby="payment-values-help"
                          onChange={e =>
                            setPaymentValues(old => ({
                              ...old,
                              [key]: e.target.value,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="payment-values-help" id="payment-values-help">
                Preencha as quatro modalidades; digite 0,00 nas que não tiveram
                recebimento.
              </p>
              <div className="field">
                <Label htmlFor="notes-receipts">
                  Notas/faturas anteriores recebidas agora
                </Label>
                <div className="currency-input">
                  <span>R$</span>
                  <Input
                    id="notes-receipts"
                    inputMode="decimal"
                    value={notesReceiptsValue}
                    placeholder="0,00"
                    aria-describedby="notes-receipts-help"
                    onChange={event =>
                      setNotesReceiptsValue(event.target.value)
                    }
                  />
                </div>
                <small id="notes-receipts-help">
                  Informe somente o valor já incluído nas quatro modalidades
                  acima. Ele será separado das vendas deste turno no cálculo da
                  diferença; não some esse valor novamente.
                </small>
                {notesReceiptsCents === null && notesReceiptsValue.trim() && (
                  <small className="text-danger" role="alert">
                    Informe um valor válido, como 25,00.
                  </small>
                )}
                {receivedCents !== null &&
                  notesReceiptsCents !== null &&
                  notesReceiptsCents > receivedCents && (
                    <small className="text-danger" role="alert">
                      Esse valor não pode superar o total dos meios de
                      pagamento.
                    </small>
                  )}
              </div>
              <div className="receipt-total">
                <span>Total recebido</span>
                <strong>
                  {receivedCents === null
                    ? "Modalidades pendentes"
                    : brl(receivedCents)}
                </strong>
              </div>
              <div className="receipt-total">
                <span>Desse total, notas recebidas</span>
                <strong>
                  {notesReceiptsCents === null
                    ? "Valor inválido"
                    : brl(notesReceiptsCents)}
                </strong>
              </div>
              <div
                className={`difference-callout ${difference === null ? "incomplete" : difference === 0 ? "balanced" : difference > 0 ? "surplus" : "shortage"}`}
              >
                <div>
                  <span>Diferença em relação às vendas</span>
                  <strong>
                    {difference !== null
                      ? `${difference > 0 ? "+" : ""}${brl(difference)}`
                      : readingsComplete
                        ? receivedCents !== null && !notesReceiptsValid
                          ? "Confira o valor das notas recebidas."
                          : "Preencha os recebimentos para calcular."
                        : "Complete as leituras e os recebimentos para calcular."}
                  </strong>
                </div>
                {difference !== null ? (
                  <span className="result-pill">
                    {resultLabel(
                      difference === 0
                        ? "conferido"
                        : difference > 0
                          ? "sobra"
                          : "falta"
                    )}
                  </span>
                ) : (
                  <span className="result-pill">{pendingFinancialsLabel}</span>
                )}
              </div>
            </>
          )}
          {step === 4 && (
            <>
              <div className="form-section-heading">
                <span>04</span>
                <div>
                  <h2>Observações e revisão</h2>
                  <p>
                    Registre ocorrências e confirme as responsabilidades antes
                    de enviar.
                  </p>
                </div>
              </div>
              {closureId && editing.data?.status === "reaberto" && (
                <div className="field">
                  <Label htmlFor="closure-change-reason">
                    Justificativa obrigatória da correção
                  </Label>
                  <textarea
                    id="closure-change-reason"
                    className="form-textarea"
                    value={changeReason}
                    onChange={e => setChangeReason(e.target.value)}
                    maxLength={1000}
                    minLength={5}
                    required
                    rows={2}
                    placeholder="Explique por que o fechamento está sendo corrigido…"
                  />
                </div>
              )}
              <div className="field">
                <Label htmlFor="closure-notes">
                  Observações, ocorrências e justificativas
                </Label>
                <textarea
                  id="closure-notes"
                  className="form-textarea"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  maxLength={4000}
                  rows={4}
                  placeholder="Registre informações relevantes sobre o turno…"
                />
                <small>{notes.length}/4000 caracteres</small>
              </div>
              <div className="review-card">
                <div className="review-row">
                  <span>Data e turno</span>
                  <strong>
                    {dateLabel(closureDate)} · {shiftLabel(shift)}
                  </strong>
                </div>
                <div className="review-row">
                  <span>
                    {participants.length > 1
                      ? "Frentistas e rateio"
                      : "Frentista selecionado"}
                  </span>
                  <strong>
                    {participants
                      .map(
                        person =>
                          `${participantOptions.data?.find(e => e.id === person.employeeId)?.fullName ?? "Funcionário"}: ${participants.length === 1 ? "100" : person.sharePercent || "—"}%`
                      )
                      .join(" · ") || "—"}
                  </strong>
                </div>
                <div className="review-row">
                  <span>Responsável pelo fechamento</span>
                  <strong>{responsibleName || "—"}</strong>
                </div>
                <div className="review-divider" />
                <div className="review-row">
                  <span>Total de vendas</span>
                  <strong>
                    {readingsComplete ? brl(salesCents) : "Leituras pendentes"}
                  </strong>
                </div>
                <div className="review-row">
                  <span>Total recebido</span>
                  <strong>
                    {receivedCents === null
                      ? "Modalidades pendentes"
                      : brl(receivedCents)}
                  </strong>
                </div>
                <div className="review-row">
                  <span>Notas/faturas anteriores (incluídas acima)</span>
                  <strong>
                    {notesReceiptsCents === null
                      ? "Valor inválido"
                      : brl(notesReceiptsCents)}
                  </strong>
                </div>
                <div className="review-row">
                  <span>Diferença</span>
                  <strong
                    className={
                      difference === null
                        ? ""
                        : difference > 0
                          ? "text-warning"
                          : difference < 0
                            ? "text-danger"
                            : "text-success"
                    }
                  >
                    {difference !== null
                      ? `${difference > 0 ? "+" : ""}${brl(difference)} · ${resultLabel(difference === 0 ? "conferido" : difference > 0 ? "sobra" : "falta")}`
                      : pendingFinancialsLabel}
                  </strong>
                </div>
              </div>
              <label className="confirm-check">
                <input
                  type="checkbox"
                  checked={employeeConfirmed}
                  onChange={e => setEmployeeConfirmed(e.target.checked)}
                />
                <span>
                  <strong>Confirmo como frentista responsável</strong>
                  <small>
                    Declaro que as leituras e informações do turno foram
                    registradas por mim.
                  </small>
                </span>
              </label>
              <label className="confirm-check">
                <input
                  type="checkbox"
                  checked={responsibleConfirmed}
                  onChange={e => setResponsibleConfirmed(e.target.checked)}
                />
                <span>
                  <strong>Confirmo como responsável pelo fechamento</strong>
                  <small>
                    Declaro que revisei os dados e os recebimentos informados.
                  </small>
                </span>
              </label>
            </>
          )}
          <div className="wizard-footer">
            <Button
              variant="outline"
              disabled={step === 1}
              onClick={() => setStep(s => Math.max(1, s - 1))}
            >
              <ArrowLeft size={16} /> Voltar
            </Button>
            <div className="wizard-actions">
              <Button
                variant="outline"
                disabled={
                  busy ||
                  (editing.data?.status === "reaberto" &&
                    changeReason.trim().length < 5)
                }
                onClick={() => submit(false)}
              >
                Salvar rascunho
              </Button>
              {step < 4 ? (
                <Button
                  className="primary-button"
                  onClick={() => setStep(s => Math.min(4, s + 1))}
                >
                  Continuar para{" "}
                  {(["Leituras", "Recebimentos", "Revisão"] as const)[step - 1]}{" "}
                  <ArrowRight size={16} />
                </Button>
              ) : (
                <Button
                  className="primary-button"
                  disabled={
                    busy ||
                    !employeeConfirmed ||
                    !responsibleConfirmed ||
                    !employeeId ||
                    (editing.data?.status === "reaberto" &&
                      changeReason.trim().length < 5)
                  }
                  onClick={() => submit(true)}
                >
                  <CheckCircle2 size={16} />
                  {busy ? "Salvando…" : "Finalizar fechamento"}
                </Button>
              )}
            </div>
          </div>
        </div>
        {step <= 2 && (
          <aside className="closure-summary">
            <div className="panel summary-card">
              <span className="eyebrow">RESUMO EM TEMPO REAL</span>
              <h3>{dateLabel(closureDate)}</h3>
              <div className="summary-shift">
                <Clock3 size={15} />
                {shiftLabel(shift)}
              </div>
              <div className="summary-separator" />
              <div className="summary-value">
                <span>Vendas de combustível</span>
                <strong>
                  {readingsComplete ? brl(salesCents) : "Leituras pendentes"}
                </strong>
              </div>
              <div className="summary-value">
                <span>Produtos vendidos</span>
                <strong>
                  {productSlot.isLoading || productSlot.isError
                    ? "Consulta indisponível"
                    : brl(productSalesCents)}
                </strong>
              </div>
              <div className="product-slot-lines">
                {productSlot.data?.items.map(({ item }, index) => (
                  <div key={`${item.id}-${index}`}>
                    <span>
                      {item.nameSnapshot} × {item.quantity}
                    </span>
                    <strong>{brl(item.totalCents)}</strong>
                  </div>
                ))}
                {!productSlot.isLoading &&
                  !productSlot.isError &&
                  !productSlot.data?.items.length && (
                    <small>Nenhuma venda de produto neste turno.</small>
                  )}
              </div>
              <div className="summary-value summary-expected-total">
                <span>Total esperado</span>
                <strong>
                  {readingsComplete &&
                  !productSlot.isLoading &&
                  !productSlot.isError
                    ? brl(salesCents + productSalesCents)
                    : "Valores pendentes"}
                </strong>
              </div>
              <div className="summary-value">
                <span>Total recebido</span>
                <strong>
                  {receivedCents === null
                    ? "Modalidades pendentes"
                    : brl(receivedCents)}
                </strong>
              </div>
              <div className="summary-value">
                <span>Diferença</span>
                <strong
                  className={
                    difference === null
                      ? ""
                      : difference === 0
                        ? "text-success"
                        : difference > 0
                          ? "text-warning"
                          : "text-danger"
                  }
                >
                  {difference !== null
                    ? `${difference > 0 ? "+" : ""}${brl(difference)}`
                    : pendingFinancialsLabel}
                </strong>
              </div>
              <div
                className={`summary-result ${difference === null ? "incomplete" : difference === 0 ? "success" : difference > 0 ? "warning" : "danger"}`}
              >
                <span />
                {difference !== null
                  ? resultLabel(
                      difference === 0
                        ? "conferido"
                        : difference > 0
                          ? "sobra"
                          : "falta"
                    )
                  : "Aguardando leituras"}
              </div>
              <small className="summary-footnote">
                Rascunhos só são considerados gravados após confirmação do
                servidor.
              </small>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function ClosureTable({
  rows,
  loading,
  compact = false,
  error = false,
  retry,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: {
  rows: any[];
  loading: boolean;
  compact?: boolean;
  error?: boolean;
  retry?: () => unknown;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [resultFilter, setResultFilter] = useState("all");
  const normalizedSearch = search.trim().toLocaleLowerCase("pt-BR");
  const searchableRows = useMemo(
    () =>
      rows.map(row => ({
        row,
        searchText:
          `${row.employeeName ?? ""} ${row.responsibleName ?? ""} ${row.closureDate ?? ""} ${row.closureDate ? dateLabel(row.closureDate) : ""}`.toLocaleLowerCase(
            "pt-BR"
          ),
      })),
    [rows]
  );
  const filtered = useMemo(
    () =>
      searchableRows
        .filter(({ row, searchText }) => {
          const matchesSearch = searchText.includes(normalizedSearch);
          const matchesResult =
            resultFilter === "all" ||
            (resultFilter === "aguardando_conferencia" &&
              row.status === "aguardando_conferencia") ||
            (resultFilter === "rascunho" && row.status === "rascunho") ||
            (resultFilter === "reaberto" && row.status === "reaberto") ||
            row.result === resultFilter;
          return matchesSearch && matchesResult;
        })
        .map(({ row }) => row),
    [normalizedSearch, resultFilter, searchableRows]
  );
  return (
    <div className="panel table-panel">
      {!compact && (
        <div className="table-toolbar">
          <div className="search-field">
            <Search size={16} />
            <Input
              aria-label="Buscar fechamentos por data, frentista ou responsável"
              placeholder="Buscar por data, frentista ou responsável"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <select
            className="select-control"
            aria-label="Filtrar situação"
            value={resultFilter}
            onChange={e => setResultFilter(e.target.value)}
          >
            <option value="all">Todas as situações</option>
            <option value="conferido">Conferido</option>
            <option value="sobra">Sobra</option>
            <option value="falta">Falta</option>
            <option value="aguardando_conferencia">
              Aguardando conferência
            </option>
            <option value="rascunho">Em preenchimento</option>
            <option value="reaberto">Reaberto</option>
          </select>
        </div>
      )}
      {error ? (
        <QueryError retry={retry} />
      ) : loading ? (
        <div className="table-loading">Carregando fechamentos…</div>
      ) : filtered.length ? (
        <div
          className="table-scroll"
          role="region"
          aria-label="Fechamentos; em telas estreitas os dados são organizados em cartões"
          tabIndex={0}
        >
          <table className="data-table closure-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Turno</th>
                <th>Frentista</th>
                <th>Vendas de combustível</th>
                <th>Vendas de produtos</th>
                <th>Recebido</th>
                <th>Notas recebidas</th>
                <th>Diferença</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map(row => (
                <tr key={row.id}>
                  <td data-label="Data">{dateLabel(row.closureDate)}</td>
                  <td data-label="Turno">{shiftLabel(row.shift)}</td>
                  <td data-label="Frentista">{row.employeeName}</td>
                  <td
                    data-label="Vendas de combustível"
                    className="tabular strong"
                  >
                    {brl(row.salesCents ?? 0)}
                  </td>
                  <td data-label="Vendas de produtos" className="tabular">
                    {brl(row.productSalesCents ?? 0)}
                  </td>
                  <td data-label="Recebido" className="tabular">
                    {brl(row.receivedCents)}
                  </td>
                  <td data-label="Notas recebidas" className="tabular">
                    {brl(row.notesReceiptsCents ?? 0)}
                  </td>
                  <td
                    data-label="Diferença"
                    className={`tabular ${row.differenceCents > 0 ? "text-warning" : row.differenceCents < 0 ? "text-danger" : ""}`}
                  >
                    {row.differenceCents > 0 ? "+" : ""}
                    {brl(row.differenceCents)}
                  </td>
                  <td data-label="Situação">
                    <span
                      className={`status-badge ${row.deletedAt ? "neutral" : row.status === "finalizado" ? (row.result === "conferido" ? "success" : "danger") : row.status === "aguardando_conferencia" ? "warning" : "neutral"}`}
                    >
                      {row.deletedAt
                        ? "Arquivado"
                        : row.status === "aguardando_conferencia"
                          ? "Aguardando"
                          : row.status === "rascunho"
                            ? "Rascunho"
                            : row.status === "reaberto"
                              ? "Reaberto"
                              : resultLabel(row.result)}
                    </span>
                  </td>
                  <td data-label="Ações">
                    <button
                      className="table-action"
                      onClick={() =>
                        (window.location.href = `/historico?fechamento=${row.id}`)
                      }
                    >
                      Detalhes <ChevronRight size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyPanel
          icon={History}
          title="Nenhum fechamento encontrado"
          detail="Ajuste a busca ou inicie um novo fechamento para preencher o histórico."
        />
      )}
      {hasMore && onLoadMore && !compact && (
        <p className="table-search-note" role="status">
          Busca e situação filtram os registros carregados. Carregue mais para
          ampliar os resultados.
        </p>
      )}
      {hasMore && onLoadMore && (
        <div className="table-load-more">
          <Button
            type="button"
            variant="outline"
            disabled={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore ? "Carregando…" : "Carregar mais registros"}
          </Button>
        </div>
      )}
    </div>
  );
}

type ConfirmedParticipant = { employeeId: number; sharePercent: number };
type ParticipantOption = { id: number; fullName: string };

function HistoryPage({ user }: { user: User }) {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<number | null>(
    new URLSearchParams(location.search).get("fechamento")
      ? Number(new URLSearchParams(location.search).get("fechamento"))
      : null
  );
  const [showArchived, setShowArchived] = useState(false);
  const invalidPeriod = Boolean(from && to && from > to);
  const query = trpc.closures.listPage.useInfiniteQuery(
    {
      from: from || undefined,
      to: to || undefined,
      includeArchived: user.role === "administrador" && showArchived,
      limit: 50,
    },
    {
      enabled: !invalidPeriod,
      getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
      retry: false,
    }
  );
  const rows = invalidPeriod
    ? []
    : (query.data?.pages.flatMap(page => page.items) ?? []);
  const detail = trpc.closures.detail.useQuery(
    { id: selected ?? 0 },
    { enabled: Boolean(selected) }
  );
  const participantOptions = trpc.employees.participantOptions.useQuery(
    undefined,
    { enabled: user.role !== "frentista" }
  );
  const updateProductQuantity = trpc.products.updateSaleQuantity.useMutation({
    onSuccess: async result => {
      await Promise.all([
        query.refetch(),
        detail.refetch(),
        utils.products.slot.invalidate(),
        utils.products.report.invalidate(),
        utils.closures.list.invalidate(),
        utils.closures.listPage.invalidate(),
        utils.inventory.dashboard.invalidate(),
        utils.analytics.dashboard.invalidate(),
      ]);
      if (result.changed)
        toast.success(
          "Quantidade atualizada; estoque e totais do fechamento recalculados e auditados."
        );
    },
    onError: error => toast.error(error.message),
  });
  const confirm = trpc.closures.confirm.useMutation({
    onSuccess: async () => {
      await Promise.all([
        query.refetch(),
        detail.refetch(),
        utils.closures.readingBaseline.invalidate(),
        utils.inventory.dashboard.invalidate(),
        utils.analytics.dashboard.invalidate(),
      ]);
      toast.success("Fechamento conferido após revisão explícita do rateio.");
    },
    onError: error => toast.error(error.message),
  });
  const reopen = trpc.closures.reopen.useMutation({
    onSuccess: async () => {
      await Promise.all([
        query.refetch(),
        detail.refetch(),
        utils.closures.readingBaseline.invalidate(),
        utils.inventory.dashboard.invalidate(),
        utils.analytics.dashboard.invalidate(),
      ]);
    },
    onError: error => toast.error(error.message),
  });
  const archive = trpc.closures.archiveDraft.useMutation({
    onSuccess: async () => {
      await Promise.all([
        query.refetch(),
        utils.closures.list.invalidate(),
        utils.analytics.dashboard.invalidate(),
      ]);
      setSelected(null);
      setLocation("/historico");
      toast.success("Rascunho arquivado. Os dados foram preservados.");
    },
    onError: error => toast.error(error.message),
  });
  const restore = trpc.closures.restoreDraft.useMutation({
    onSuccess: async () => {
      await Promise.all([query.refetch(), utils.closures.list.invalidate()]);
      setSelected(null);
      setLocation("/historico");
      toast.success("Rascunho restaurado ao histórico ativo.");
    },
    onError: error => toast.error(error.message),
  });
  const confirmClosure = (
    participants: ConfirmedParticipant[],
    nonSaleAdjustments: Array<{
      pumpId: number;
      nonSaleLiters: string;
      nonSaleReason: string;
    }>
  ) => {
    if (selected)
      confirm.mutate({ id: selected, participants, nonSaleAdjustments });
  };
  return (
    <div className="history-workspace">
      <PageHeading
        eyebrow="REGISTROS OPERACIONAIS"
        title="Histórico de fechamentos"
        description="Consulte turnos, diferenças e responsáveis registrados."
      />
      <div className="filter-strip">
        <div className="field">
          <Label htmlFor="history-from">De</Label>
          <Input
            id="history-from"
            type="date"
            value={from}
            onChange={event => setFrom(event.target.value)}
          />
        </div>
        <div className="field">
          <Label htmlFor="history-to">Até</Label>
          <Input
            id="history-to"
            type="date"
            value={to}
            onChange={event => setTo(event.target.value)}
          />
        </div>
        {user.role === "administrador" && (
          <label className="archive-filter">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={event => setShowArchived(event.target.checked)}
            />
            <span>Mostrar rascunhos arquivados</span>
          </label>
        )}
        <Button
          variant="outline"
          onClick={() => {
            setFrom("");
            setTo("");
          }}
        >
          Limpar filtros
        </Button>
        <span className="filter-count" aria-live="polite">
          {invalidPeriod
            ? "Período inválido"
            : query.isError
              ? "—"
              : `${rows.length} registros carregados`}
          {showArchived ? " arquivados" : " ativos"}
        </span>
      </div>
      {invalidPeriod ? (
        <div className="inline-alert" role="alert">
          A data inicial não pode ser posterior à data final.
        </div>
      ) : (
        <ClosureTable
          rows={rows}
          loading={query.isLoading}
          error={query.isError}
          retry={() => query.refetch()}
          hasMore={query.hasNextPage}
          loadingMore={query.isFetchingNextPage}
          onLoadMore={() => void query.fetchNextPage()}
        />
      )}
      {selected && (
        <DetailModal
          closure={detail.data}
          loading={detail.isLoading}
          error={detail.isError}
          retry={() => detail.refetch()}
          onClose={() => {
            setSelected(null);
            setLocation("/historico");
          }}
          onConfirm={
            user.role === "gerente" || user.role === "administrador"
              ? confirmClosure
              : undefined
          }
          confirmBusy={confirm.isPending}
          participantOptions={participantOptions.data ?? []}
          onUpdateProductSale={
            user.role !== "frentista"
              ? input => updateProductQuantity.mutate(input)
              : undefined
          }
          productQuantityBusy={updateProductQuantity.isPending}
          onReopen={
            user.role === "administrador"
              ? () => {
                  const reason = window.prompt(
                    "Justificativa obrigatória para reabertura:"
                  );
                  if (reason) reopen.mutate({ id: selected, reason });
                }
              : undefined
          }
          onEdit={
            user.role !== "frentista" && detail.data?.status === "reaberto"
              ? () => setLocation(`/fechamento/editar/${selected}`)
              : undefined
          }
          onResumeDraft={
            detail.data?.status === "rascunho" &&
            !detail.data?.deletedAt &&
            (user.role !== "frentista" || detail.data.createdBy === user.id)
              ? () => setLocation(`/fechamento/editar/${selected}`)
              : undefined
          }
          onArchive={
            user.role === "administrador"
              ? (reason, confirmation) =>
                  archive.mutate({ id: selected, reason, confirmation })
              : undefined
          }
          archiveBusy={archive.isPending}
          onRestore={
            user.role === "administrador"
              ? reason => restore.mutate({ id: selected, reason })
              : undefined
          }
          restoreBusy={restore.isPending}
        />
      )}
    </div>
  );
}

function DetailModal({
  closure,
  loading,
  error = false,
  retry,
  onClose,
  onConfirm,
  onUpdateProductSale,
  productQuantityBusy = false,
  confirmBusy = false,
  participantOptions = [],
  onReopen,
  onEdit,
  onResumeDraft,
  onArchive,
  archiveBusy = false,
  onRestore,
  restoreBusy = false,
}: {
  closure: any;
  loading: boolean;
  error?: boolean;
  retry?: () => unknown;
  onClose: () => void;
  onConfirm?: (
    participants: ConfirmedParticipant[],
    nonSaleAdjustments: Array<{
      pumpId: number;
      nonSaleLiters: string;
      nonSaleReason: string;
    }>
  ) => void;
  onUpdateProductSale?: (input: {
    itemId: number;
    quantity: number;
    reason: string;
  }) => void;
  productQuantityBusy?: boolean;
  confirmBusy?: boolean;
  participantOptions?: ParticipantOption[];
  onReopen?: () => void;
  onEdit?: () => void;
  onResumeDraft?: () => void;
  onArchive?: (reason: string, confirmation: "EXCLUIR") => void;
  archiveBusy?: boolean;
  onRestore?: (reason: string) => void;
  restoreBusy?: boolean;
}) {
  const [shareBusy, setShareBusy] = useState(false);
  const [archiveAction, setArchiveAction] = useState<
    "archive" | "restore" | null
  >(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [archiveConfirmation, setArchiveConfirmation] = useState("");
  const [productQuantityDrafts, setProductQuantityDrafts] = useState<
    Record<number, string>
  >({});
  const [nonSaleDrafts, setNonSaleDrafts] = useState<
    Record<number, { liters: string; reason: string }>
  >({});
  const [participants, setParticipants] = useState<
    Array<{ employeeId: number; sharePercent: string }>
  >([]);
  const [newParticipantId, setNewParticipantId] = useState("");
  const [rateioReviewed, setRateioReviewed] = useState(false);
  useEffect(() => {
    if (!closure) return;
    setParticipants(
      (closure.participants ?? []).map((person: any) => ({
        employeeId: person.employeeId,
        sharePercent: String(person.sharePercent),
      }))
    );
    setNewParticipantId("");
    setRateioReviewed(false);
    setProductQuantityDrafts({});
    setNonSaleDrafts(
      Object.fromEntries(
        (closure.nozzles ?? []).map((nozzle: any) => [
          nozzle.pumpId,
          {
            liters: String(nozzle.nonSaleLiters ?? "0"),
            reason: nozzle.nonSaleReason ?? "",
          },
        ])
      )
    );
  }, [closure?.id, closure?.participants, closure?.revision]);
  const allocationTotal = participants.reduce(
    (sum, person) => sum + (Number(person.sharePercent) || 0),
    0
  );
  const allocationValid = Boolean(
    closure &&
      participants.length > 0 &&
      participants.some(person => person.employeeId === closure.employeeId) &&
      participants.every(
        person =>
          Number.isInteger(Number(person.sharePercent)) &&
          Number(person.sharePercent) >= 1 &&
          Number(person.sharePercent) <= 100
      ) &&
      allocationTotal === 100
  );
  const addParticipant = () => {
    const employeeId = Number(newParticipantId);
    if (
      !employeeId ||
      participants.some(person => person.employeeId === employeeId)
    )
      return;
    setParticipants(current => [...current, { employeeId, sharePercent: "" }]);
    setNewParticipantId("");
    setRateioReviewed(false);
  };
  const actShare = async () => {
    if (!closure) return;
    setShareBusy(true);
    try {
      const { shareClosurePdf } = await import("@/lib/closurePdf");
      const result = await shareClosurePdf(closure);
      toast.success(
        result === "shared"
          ? "Compartilhamento aberto. Confirme o envio no aplicativo escolhido."
          : "PDF baixado; o WhatsApp foi aberto com a mensagem pronta. Anexe o arquivo baixado."
      );
    } catch (error: any) {
      if (error?.name !== "AbortError")
        toast.error("Não foi possível gerar ou compartilhar o PDF.");
    } finally {
      setShareBusy(false);
    }
  };
  const confirmAllocation = () => {
    if (!onConfirm) return;
    if (!rateioReviewed) {
      toast.error(
        "Marque a confirmação após revisar os envolvidos e o rateio."
      );
      return;
    }
    if (!allocationValid) {
      toast.error(
        "O rateio confirmado deve incluir o frentista principal e totalizar 100%."
      );
      return;
    }
    const nonSaleAdjustments = (closure?.nozzles ?? []).map((nozzle: any) => {
      const draft = nonSaleDrafts[nozzle.pumpId] ?? {
        liters: String(nozzle.nonSaleLiters ?? "0"),
        reason: nozzle.nonSaleReason ?? "",
      };
      return {
        pumpId: nozzle.pumpId,
        nonSaleLiters: draft.liters.trim() || "0",
        nonSaleReason: draft.reason.trim(),
      };
    });
    const invalidAdjustment = (closure?.nozzles ?? []).some((nozzle: any) => {
      const draft = nonSaleDrafts[nozzle.pumpId] ?? {
        liters: String(nozzle.nonSaleLiters ?? "0"),
        reason: nozzle.nonSaleReason ?? "",
      };
      const nonSaleMilli = parseReadingMilli(draft.liters.trim() || "0");
      const totalMilli = parseReadingMilli(String(nozzle.liters));
      return (
        nonSaleMilli === null ||
        totalMilli === null ||
        nonSaleMilli > totalMilli ||
        (nonSaleMilli > 0 && draft.reason.trim().length < 5)
      );
    });
    if (invalidAdjustment) {
      toast.error(
        "Os litros não vendidos devem ser válidos, não superar o medido e ter um motivo de pelo menos 5 caracteres."
      );
      return;
    }
    onConfirm(
      participants.map(person => ({
        employeeId: person.employeeId,
        sharePercent: Number(person.sharePercent),
      })),
      nonSaleAdjustments
    );
  };
  const canEditProductQuantities = Boolean(
    onUpdateProductSale && closure?.status === "aguardando_conferencia"
  );
  return (
    <>
      <div className="modal-backdrop" onClick={onClose}>
        <div
          className="detail-modal"
          onClick={event => event.stopPropagation()}
        >
          <div className="modal-header">
            <div>
              <span className="eyebrow">DETALHES DO TURNO</span>
              <h2>Fechamento</h2>
            </div>
            <button
              className="icon-button"
              aria-label="Fechar detalhes do fechamento"
              onClick={onClose}
            >
              <X size={19} />
            </button>
          </div>
          {loading ? (
            <p>Carregando detalhes…</p>
          ) : error ? (
            <QueryError retry={retry} />
          ) : (
            closure && (
              <>
                <div className="detail-top">
                  <strong>
                    {dateLabel(closure.closureDate)} ·{" "}
                    {shiftLabel(closure.shift)}
                  </strong>
                  <span
                    className={`status-badge ${closure.result === "conferido" ? "success" : closure.result === "pendente" ? "warning" : "danger"}`}
                  >
                    {resultLabel(closure.result)}
                  </span>
                </div>
                <div className="detail-meta">
                  <span>
                    Frentista<strong>{closure.employeeName}</strong>
                  </span>
                  <span>
                    Responsável<strong>{closure.responsibleName}</strong>
                  </span>
                  <span>
                    Status
                    <strong>
                      {closure.deletedAt
                        ? "Arquivado"
                        : statusLabel(closure.status)}
                    </strong>
                  </span>
                </div>
                <div
                  className="table-scroll"
                  role="region"
                  aria-label="Tabela de detalhes do fechamento; deslize horizontalmente para ver todas as colunas"
                  tabIndex={0}
                >
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Bico</th>
                        <th>Combustível</th>
                        <th>Inicial</th>
                        <th>Final</th>
                        <th>Litros medidos</th>
                        <th>Não vendidos</th>
                        <th>Litros faturados</th>
                        <th>Preço</th>
                        <th>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {closure.nozzles?.map((nozzle: any) => {
                        const nonSaleInput =
                          nonSaleDrafts[nozzle.pumpId]?.liters ??
                          String(nozzle.nonSaleLiters ?? "0");
                        const nonSaleMilli = parseReadingMilli(nonSaleInput);
                        const measuredMilli = parseReadingMilli(
                          String(nozzle.liters)
                        );
                        const billedMilli =
                          nonSaleMilli !== null && measuredMilli !== null
                            ? Math.max(0, measuredMilli - nonSaleMilli)
                            : null;
                        return (
                          <tr key={nozzle.id}>
                            <td>{nozzle.pumpNumber}</td>
                            <td>
                              <FuelTypeBadge fuelType={nozzle.fuelType} />
                            </td>
                            <td>{nozzle.initialReading}</td>
                            <td>{nozzle.finalReading}</td>
                            <td>{liters(Number(nozzle.liters))}</td>
                            <td>
                              {onConfirm &&
                              closure.status === "aguardando_conferencia" ? (
                                <div className="non-sale-review-fields">
                                  <Input
                                    inputMode="decimal"
                                    value={nonSaleInput}
                                    disabled={confirmBusy}
                                    aria-label={`Litros não vendidos do bico ${nozzle.pumpNumber}`}
                                    onChange={event =>
                                      setNonSaleDrafts(current => ({
                                        ...current,
                                        [nozzle.pumpId]: {
                                          liters: event.target.value,
                                          reason:
                                            current[nozzle.pumpId]?.reason ??
                                            nozzle.nonSaleReason ??
                                            "",
                                        },
                                      }))
                                    }
                                  />
                                  <Input
                                    value={
                                      nonSaleDrafts[nozzle.pumpId]?.reason ??
                                      nozzle.nonSaleReason ??
                                      ""
                                    }
                                    placeholder="Motivo (mín. 5 caracteres)"
                                    maxLength={1000}
                                    disabled={confirmBusy}
                                    aria-label={`Motivo dos litros não vendidos do bico ${nozzle.pumpNumber}`}
                                    onChange={event =>
                                      setNonSaleDrafts(current => ({
                                        ...current,
                                        [nozzle.pumpId]: {
                                          liters:
                                            current[nozzle.pumpId]?.liters ??
                                            String(nozzle.nonSaleLiters ?? "0"),
                                          reason: event.target.value,
                                        },
                                      }))
                                    }
                                  />
                                </div>
                              ) : (
                                <>
                                  {liters(Number(nozzle.nonSaleLiters ?? 0))}
                                  {nozzle.nonSaleReason && (
                                    <small>{nozzle.nonSaleReason}</small>
                                  )}
                                </>
                              )}
                            </td>
                            <td>
                              {billedMilli === null
                                ? "—"
                                : liters(billedMilli / 1000)}
                            </td>
                            <td>{brl(nozzle.priceCents)}</td>
                            <td>
                              {billedMilli === null
                                ? "—"
                                : brl(
                                    Math.round(
                                      (billedMilli *
                                        Number(nozzle.priceCents)) /
                                        1000
                                    )
                                  )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <section className="detail-product-sales">
                  <div className="detail-product-sales-heading">
                    <strong>Produtos vendidos</strong>
                    <b>{brl(closure.productSalesCents ?? 0)}</b>
                  </div>
                  {canEditProductQuantities && (
                    <p className="product-detail-review-note">
                      Confira as quantidades. Ajustes recalculam valores e
                      estoque e ficam registrados na auditoria.
                    </p>
                  )}
                  {closure.productSales?.length ? (
                    <div
                      className="table-scroll"
                      role="region"
                      aria-label="Itens vendidos no turno"
                      tabIndex={0}
                    >
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Produto</th>
                            <th>Código</th>
                            <th>Qtd.</th>
                            <th>Preço aplicado</th>
                            <th>Total</th>
                            <th>Vendedor</th>
                            {canEditProductQuantities && <th>Ajustar</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {closure.productSales.map(
                            (entry: any, index: number) => {
                              const canEditEntry =
                                canEditProductQuantities && !entry.canceledAt;
                              const quantityText =
                                productQuantityDrafts[entry.item.id] ??
                                String(entry.item.quantity);
                              const quantity = Number(quantityText);
                              return (
                                <tr
                                  key={`${entry.id}-${entry.item.id}-${index}`}
                                  className={
                                    entry.canceledAt
                                      ? "product-sale-canceled"
                                      : ""
                                  }
                                >
                                  <td>
                                    {entry.item.nameSnapshot}
                                    {entry.canceledAt && (
                                      <small>Venda cancelada</small>
                                    )}
                                  </td>
                                  <td>{entry.item.barcodeSnapshot}</td>
                                  <td>
                                    {canEditEntry ? (
                                      <Input
                                        className="product-quantity-edit"
                                        type="number"
                                        inputMode="numeric"
                                        min="1"
                                        max="10000"
                                        step="1"
                                        value={quantityText}
                                        aria-label={`Quantidade vendida de ${entry.item.nameSnapshot}`}
                                        disabled={productQuantityBusy}
                                        onChange={event =>
                                          setProductQuantityDrafts(current => ({
                                            ...current,
                                            [entry.item.id]: event.target.value,
                                          }))
                                        }
                                      />
                                    ) : (
                                      entry.item.quantity
                                    )}
                                  </td>
                                  <td>{brl(entry.item.unitPriceCents)}</td>
                                  <td>{brl(entry.item.totalCents)}</td>
                                  <td>{entry.sellerName ?? "—"}</td>
                                  {canEditProductQuantities && (
                                    <td>
                                      {canEditEntry && (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          disabled={
                                            productQuantityBusy ||
                                            !Number.isSafeInteger(quantity) ||
                                            quantity < 1 ||
                                            quantity > 10_000 ||
                                            quantity === entry.item.quantity
                                          }
                                          onClick={() => {
                                            if (
                                              !Number.isSafeInteger(quantity) ||
                                              quantity < 1 ||
                                              quantity > 10_000
                                            ) {
                                              toast.error(
                                                "Informe uma quantidade inteira entre 1 e 10.000."
                                              );
                                              return;
                                            }
                                            const reason = window.prompt(
                                              `Motivo obrigatório para corrigir a quantidade de ${entry.item.nameSnapshot} (mínimo 5 caracteres):`
                                            );
                                            if (reason === null) return;
                                            if (reason.trim().length < 5) {
                                              toast.error(
                                                "O motivo deve ter pelo menos 5 caracteres."
                                              );
                                              return;
                                            }
                                            onUpdateProductSale?.({
                                              itemId: entry.item.id,
                                              quantity,
                                              reason: reason.trim(),
                                            });
                                          }}
                                        >
                                          Salvar
                                        </Button>
                                      )}
                                    </td>
                                  )}
                                </tr>
                              );
                            }
                          )}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="product-detail-empty">
                      Nenhuma venda de produto neste fechamento.
                    </p>
                  )}
                </section>
                <div className="detail-payments">
                  <strong>Recebimentos</strong>
                  {closure.payments?.map((payment: any) => (
                    <div key={payment.id}>
                      <span>
                        {
                          (
                            {
                              dinheiro: "Dinheiro",
                              pix: "PIX",
                              debito: "Débito",
                              credito: "Crédito",
                            } as any
                          )[payment.method]
                        }
                      </span>
                      <b>{brl(payment.amountCents)}</b>
                    </div>
                  ))}
                </div>
                <div className="detail-totals">
                  <div>
                    <span>Vendas de combustível</span>
                    <b>{brl(closure.salesCents)}</b>
                  </div>
                  <div>
                    <span>Vendas de produtos</span>
                    <b>{brl(closure.productSalesCents ?? 0)}</b>
                  </div>
                  <div>
                    <span>Total esperado</span>
                    <b>
                      {brl(
                        closure.salesCents + (closure.productSalesCents ?? 0)
                      )}
                    </b>
                  </div>
                  <div>
                    <span>Recebido</span>
                    <b>{brl(closure.receivedCents)}</b>
                  </div>
                  <div>
                    <span>Notas/faturas anteriores recebidas</span>
                    <b>{brl(closure.notesReceiptsCents ?? 0)}</b>
                  </div>
                  <div>
                    <span>Diferença</span>
                    <b>{brl(closure.differenceCents)}</b>
                  </div>
                </div>
                {closure.participants?.length > 0 && (
                  <div className="notes-box">
                    <strong>Participantes informados</strong>
                    <p>
                      {closure.participants
                        .map(
                          (person: any) =>
                            `${person.employeeName}: ${person.sharePercent}%`
                        )
                        .join(" · ")}
                    </p>
                  </div>
                )}
                {closure.notes && (
                  <div className="notes-box">
                    <strong>Observações</strong>
                    <p>{closure.notes}</p>
                  </div>
                )}
                {onConfirm && closure.status === "aguardando_conferencia" && (
                  <section className="allocation-review-box">
                    <div>
                      <strong>
                        Revisão gerencial dos envolvidos e do rateio
                      </strong>
                      <p>
                        A proposta registrada no fechamento não é imputação
                        aprovada. Revise e confirme os percentuais nesta etapa
                        antes de finalizar.
                      </p>
                    </div>
                    <div className="allocation-review-add">
                      <select
                        className="form-select"
                        aria-label="Adicionar funcionário ao rateio"
                        value={newParticipantId}
                        onChange={event =>
                          setNewParticipantId(event.target.value)
                        }
                      >
                        <option value="">Adicionar funcionário</option>
                        {participantOptions
                          .filter(
                            person =>
                              !participants.some(
                                item => item.employeeId === person.id
                              )
                          )
                          .map(person => (
                            <option key={person.id} value={person.id}>
                              {person.fullName}
                            </option>
                          ))}
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!newParticipantId}
                        onClick={addParticipant}
                      >
                        Adicionar
                      </Button>
                    </div>
                    <div className="allocation-share-list">
                      {participants.map(person => (
                        <div
                          className="allocation-share-row"
                          key={person.employeeId}
                        >
                          <span>
                            {participantOptions.find(
                              item => item.id === person.employeeId
                            )?.fullName ??
                              closure.participants?.find(
                                (item: any) =>
                                  item.employeeId === person.employeeId
                              )?.employeeName ??
                              "Funcionário"}
                            {person.employeeId === closure.employeeId
                              ? " · principal"
                              : ""}
                          </span>
                          <div>
                            <Input
                              type="number"
                              inputMode="numeric"
                              min="1"
                              max="100"
                              step="1"
                              value={person.sharePercent}
                              aria-label={`Percentual de ${participantOptions.find(item => item.id === person.employeeId)?.fullName ?? "funcionário"}`}
                              onChange={event => {
                                setParticipants(current =>
                                  current.map(item =>
                                    item.employeeId === person.employeeId
                                      ? {
                                          ...item,
                                          sharePercent: event.target.value,
                                        }
                                      : item
                                  )
                                );
                                setRateioReviewed(false);
                              }}
                            />{" "}
                            <small>%</small>
                            {person.employeeId !== closure.employeeId && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setParticipants(current =>
                                    current.filter(
                                      item =>
                                        item.employeeId !== person.employeeId
                                    )
                                  );
                                  setRateioReviewed(false);
                                }}
                              >
                                Remover
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="allocation-review-total">
                      Total do rateio:{" "}
                      <strong
                        className={
                          allocationTotal === 100
                            ? "text-success"
                            : "text-danger"
                        }
                      >
                        {allocationTotal}%
                      </strong>
                    </div>
                    <label className="allocation-reviewed">
                      <input
                        type="checkbox"
                        checked={rateioReviewed}
                        onChange={event =>
                          setRateioReviewed(event.target.checked)
                        }
                      />
                      <span>
                        Revisei os funcionários envolvidos e confirmo
                        explicitamente este rateio para a análise da
                        divergência.
                      </span>
                    </label>
                  </section>
                )}
                <div className="modal-actions">
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (!openClosurePrintWindow(closure as ClosurePrintInput))
                        toast.error(
                          "Permita a abertura da janela para imprimir o fechamento."
                        );
                    }}
                  >
                    <Printer size={16} /> Imprimir
                  </Button>
                  <Button
                    variant="outline"
                    disabled={shareBusy}
                    onClick={actShare}
                  >
                    <Download size={16} />{" "}
                    {shareBusy ? "Preparando…" : "Gerar PDF / WhatsApp"}
                  </Button>
                  {onConfirm && closure.status === "aguardando_conferencia" && (
                    <Button
                      className="primary-button"
                      disabled={confirmBusy}
                      onClick={confirmAllocation}
                    >
                      <BadgeCheck size={16} />
                      {confirmBusy
                        ? "Conferindo…"
                        : "Confirmar rateio e conferir"}
                    </Button>
                  )}
                  {onReopen &&
                    (closure.status === "finalizado" ||
                      closure.status === "aguardando_conferencia") && (
                      <Button variant="outline" onClick={onReopen}>
                        {closure.status === "aguardando_conferencia"
                          ? "Retornar para revisão"
                          : "Reabrir"}
                      </Button>
                    )}
                  {onEdit && closure.status === "reaberto" && (
                    <Button className="primary-button" onClick={onEdit}>
                      Editar correção
                    </Button>
                  )}
                  {onResumeDraft && closure.status === "rascunho" && (
                    <Button className="primary-button" onClick={onResumeDraft}>
                      Continuar rascunho
                    </Button>
                  )}
                  {onArchive &&
                    closure.status === "rascunho" &&
                    !closure.deletedAt &&
                    !closure.finalizedAt &&
                    !closure.reopenedAt && (
                      <Button
                        variant="outline"
                        disabled={archiveBusy}
                        onClick={() => {
                          setArchiveReason("");
                          setArchiveConfirmation("");
                          setArchiveAction("archive");
                        }}
                      >
                        Arquivar rascunho
                      </Button>
                    )}
                  {onRestore && closure.deletedAt && (
                    <Button
                      variant="outline"
                      disabled={restoreBusy}
                      onClick={() => {
                        setArchiveReason("");
                        setArchiveConfirmation("");
                        setArchiveAction("restore");
                      }}
                    >
                      Restaurar rascunho
                    </Button>
                  )}
                </div>
              </>
            )
          )}
        </div>
      </div>
      <AlertDialog
        open={archiveAction !== null}
        onOpenChange={open => {
          if (!open && !archiveBusy && !restoreBusy) setArchiveAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {archiveAction === "archive"
                ? "Arquivar rascunho?"
                : "Restaurar rascunho?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {archiveAction === "archive"
                ? "O registro e seus detalhes serão preservados e poderão ser restaurados por um administrador. Fechamentos finalizados, reabertos ou vinculados não são elegíveis."
                : "O rascunho voltará ao histórico ativo. A restauração será recusada se já existir outro fechamento ativo para a mesma data e turno."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="field">
            <Label htmlFor="closure-archive-reason">Motivo obrigatório</Label>
            <Input
              id="closure-archive-reason"
              autoComplete="off"
              required
              value={archiveReason}
              onChange={event => setArchiveReason(event.target.value)}
              aria-describedby="closure-archive-reason-help"
              disabled={archiveBusy || restoreBusy}
            />
            <small id="closure-archive-reason-help">
              Informe ao menos 5 caracteres para registrar a justificativa na
              auditoria.
            </small>
          </div>
          {archiveAction === "archive" && (
            <div className="field">
              <Label htmlFor="closure-archive-confirmation">
                Digite EXCLUIR para confirmar
              </Label>
              <Input
                id="closure-archive-confirmation"
                autoComplete="off"
                required
                value={archiveConfirmation}
                onChange={event => setArchiveConfirmation(event.target.value)}
                disabled={archiveBusy}
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={archiveBusy || restoreBusy}
              onClick={() => setArchiveAction(null)}
            >
              Cancelar
            </AlertDialogCancel>
            <Button
              className="primary-button"
              disabled={
                archiveBusy ||
                restoreBusy ||
                archiveReason.trim().length < 5 ||
                (archiveAction === "archive" &&
                  archiveConfirmation !== "EXCLUIR")
              }
              onClick={() => {
                const reason = archiveReason.trim();
                if (reason.length < 5) {
                  toast.error("Informe um motivo com pelo menos 5 caracteres.");
                  return;
                }
                if (archiveAction === "archive") {
                  if (archiveConfirmation !== "EXCLUIR") {
                    toast.error('Digite exatamente "EXCLUIR" para confirmar.');
                    return;
                  }
                  onArchive?.(reason, "EXCLUIR");
                } else if (archiveAction === "restore") {
                  onRestore?.(reason);
                }
              }}
            >
              {archiveBusy || restoreBusy
                ? "Processando…"
                : archiveAction === "archive"
                  ? "Arquivar rascunho"
                  : "Restaurar rascunho"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
function ReportsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const invalidPeriod = Boolean(from && to && from > to);
  const query = trpc.analytics.report.useQuery(
    {
      from: from || undefined,
      to: to || undefined,
    },
    { enabled: !invalidPeriod }
  );
  const completed =
    query.data?.filter(row => row.status === "finalizado") ?? [];
  const ready = !invalidPeriod && !query.isLoading && !query.isError;
  const fuelSales = completed.reduce((sum, row) => sum + row.salesCents, 0);
  const productSales = completed.reduce(
    (sum, row) => sum + (row.productSalesCents ?? 0),
    0
  );
  const sales = fuelSales + productSales;
  const receipts = completed.reduce((sum, row) => sum + row.receivedCents, 0);
  const notesReceipts = completed.reduce(
    (sum, row) => sum + (row.notesReceiptsCents ?? 0),
    0
  );
  const salesReceipts = receipts - notesReceipts;
  const discrepancies = completed.filter(
    row => row.result === "sobra" || row.result === "falta"
  );

  return (
    <div className="management-workspace reports-workspace">
      <PageHeading
        eyebrow="ANÁLISE GERENCIAL"
        title="Relatórios"
        description="Dados reais dos fechamentos finalizados, filtrados pelo período selecionado."
        action={
          <div className="heading-actions">
            <Button
              variant="outline"
              disabled={!ready}
              onClick={() =>
                exportReportXlsx(completed).catch(() =>
                  toast.error("Falha ao criar Excel.")
                )
              }
            >
              <Download size={16} /> Exportar Excel
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer size={16} /> Imprimir
            </Button>
          </div>
        }
      />
      <div className="filter-strip">
        <div className="field">
          <Label htmlFor="report-from">De</Label>
          <Input
            id="report-from"
            type="date"
            value={from}
            onChange={event => setFrom(event.target.value)}
          />
        </div>
        <div className="field">
          <Label htmlFor="report-to">Até</Label>
          <Input
            id="report-to"
            type="date"
            value={to}
            onChange={event => setTo(event.target.value)}
          />
        </div>
        <span className="filter-count">
          {invalidPeriod
            ? "Período inválido"
            : query.isLoading
              ? "Carregando…"
              : query.isError
                ? "—"
                : `${completed.length} fechamentos finalizados`}
        </span>
        <p className="active-filter-summary" role="status" aria-live="polite">
          Período aplicado:{" "}
          {from && to
            ? `de ${dateLabel(from)} a ${dateLabel(to)}`
            : from
              ? `a partir de ${dateLabel(from)}`
              : to
                ? `até ${dateLabel(to)}`
                : "todos os períodos"}
        </p>
      </div>
      {invalidPeriod && (
        <div className="inline-alert" role="alert">
          A data inicial não pode ser posterior à data final.
        </div>
      )}
      {query.isError && !invalidPeriod && (
        <QueryError
          message="O relatório não foi carregado; os totais não representam ausência de registros."
          retry={() => query.refetch()}
        />
      )}
      <div className="stats-grid report-stats">
        <StatCard
          label="Vendas de combustível"
          value={ready ? brl(fuelSales) : "—"}
          icon={Banknote}
        />
        <StatCard
          label="Vendas de produtos"
          value={ready ? brl(productSales) : "—"}
          icon={Barcode}
          tone="blue"
        />
        <StatCard
          label="Total esperado"
          value={ready ? brl(sales) : "—"}
          icon={Activity}
          tone="yellow"
        />
        <StatCard
          label="Recebimentos totais"
          value={ready ? brl(receipts) : "—"}
          icon={Wallet}
          tone="green"
        />
        <StatCard
          label="Notas recebidas"
          value={ready ? brl(notesReceipts) : "—"}
          icon={FileCheck2}
          tone="blue"
        />
        <StatCard
          label="Diferença líquida"
          value={ready ? brl(salesReceipts - sales) : "—"}
          icon={Activity}
          tone={salesReceipts >= sales ? "yellow" : "red"}
        />
        <StatCard
          label="Fechamentos"
          value={ready ? String(completed.length) : "—"}
          icon={FileCheck2}
          tone="blue"
        />
      </div>
      <div className="panel report-summary">
        <SectionTitle
          title="Resumo por turno"
          subtitle="Fechamentos finalizados"
        />
        {!ready ? (
          <div className="query-data-state" role="status">
            {query.isLoading
              ? "Carregando dados do relatório…"
              : invalidPeriod
                ? "Corrija o intervalo para consultar o resumo."
                : "Resumo indisponível por falha na consulta."}
          </div>
        ) : (
          <div
            className="table-scroll"
            role="region"
            aria-label="Resumo por turno"
            tabIndex={0}
          >
            <table className="data-table report-shift-table">
              <thead>
                <tr>
                  <th scope="col">Turno</th>
                  <th scope="col">Fechamentos</th>
                  <th scope="col">Vendas</th>
                  <th scope="col">Recebido</th>
                  <th scope="col">Notas recebidas</th>
                  <th scope="col">Sobra</th>
                  <th scope="col">Falta</th>
                </tr>
              </thead>
              <tbody>
                {["manha", "tarde", "noite"].map(shift => {
                  const group = completed.filter(row => row.shift === shift);
                  return (
                    <tr key={shift}>
                      <td data-label="Turno">{shiftLabel(shift)}</td>
                      <td data-label="Fechamentos">{group.length}</td>
                      <td data-label="Vendas">
                        {brl(
                          group.reduce(
                            (sum, row) =>
                              sum +
                              row.salesCents +
                              (row.productSalesCents ?? 0),
                            0
                          )
                        )}
                      </td>
                      <td data-label="Recebido">
                        {brl(
                          group.reduce((sum, row) => sum + row.receivedCents, 0)
                        )}
                      </td>
                      <td data-label="Notas recebidas">
                        {brl(
                          group.reduce(
                            (sum, row) => sum + (row.notesReceiptsCents ?? 0),
                            0
                          )
                        )}
                      </td>
                      <td data-label="Sobra">
                        {brl(
                          group
                            .filter(row => row.result === "sobra")
                            .reduce((sum, row) => sum + row.differenceCents, 0)
                        )}
                      </td>
                      <td data-label="Falta">
                        {brl(
                          Math.abs(
                            group
                              .filter(row => row.result === "falta")
                              .reduce(
                                (sum, row) => sum + row.differenceCents,
                                0
                              )
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="section-block">
        <SectionTitle
          title="Divergências do período"
          subtitle="Registro objetivo, sem presumir responsabilidade"
        />
        {invalidPeriod ? (
          <div className="panel tank-empty">
            Corrija o período para listar as divergências.
          </div>
        ) : (
          <ClosureTable
            rows={ready ? discrepancies : []}
            loading={query.isLoading}
            error={query.isError}
            retry={() => query.refetch()}
            compact
          />
        )}
      </div>
    </div>
  );
}

function EmployeesPage() {
  const query = trpc.employees.manageList.useQuery();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [employeeForm, setEmployeeForm] = useState({
    fullName: "",
    cpf: "",
    address: "",
  });
  const [receiptEmployeeId, setReceiptEmployeeId] = useState("");
  const [receiptAmount, setReceiptAmount] = useState("");
  const [receiptCommission, setReceiptCommission] = useState("");
  const [receiptDeductions, setReceiptDeductions] = useState("");
  const [receiptDeductionsDescription, setReceiptDeductionsDescription] =
    useState("");
  const [paymentDate, setPaymentDate] = useState(dateToday());
  const [historyEmployeeId, setHistoryEmployeeId] = useState<number | null>(
    null
  );
  const [isIssuing, setIsIssuing] = useState(false);
  const [uploadingSignedId, setUploadingSignedId] = useState<number | null>(
    null
  );
  const receiptHistory = trpc.salaryReceipts.list.useQuery(
    { employeeId: historyEmployeeId ?? 0 },
    { enabled: historyEmployeeId !== null }
  );
  const clearEmployeeForm = () => {
    setEditingId(null);
    setEmployeeForm({ fullName: "", cpf: "", address: "" });
  };
  const create = trpc.employees.create.useMutation({
    onSuccess: () => {
      clearEmployeeForm();
      query.refetch();
      toast.success("Funcionário cadastrado.");
    },
    onError: error => toast.error(error.message),
  });
  const updateProfile = trpc.employees.updateProfile.useMutation({
    onSuccess: () => {
      clearEmployeeForm();
      query.refetch();
      toast.success("Cadastro atualizado.");
    },
    onError: error => toast.error(error.message),
  });
  const toggle = trpc.employees.setActive.useMutation({
    onSuccess: () => query.refetch(),
    onError: error => toast.error(error.message),
  });
  const createReceipt = trpc.salaryReceipts.create.useMutation();
  const uploadTarget = trpc.salaryReceipts.uploadTarget.useMutation();
  const attachFile = trpc.salaryReceipts.attachFile.useMutation();
  const employees = query.data ?? [];
  const selectedEmployee = employees.find(
    employee => employee.id === Number(receiptEmployeeId)
  );
  const historyEmployee = employees.find(
    employee => employee.id === historyEmployeeId
  );
  const basePreviewCents = parseCurrencyCents(receiptAmount);
  const commissionPreviewCents = receiptCommission.trim()
    ? parseCurrencyCents(receiptCommission)
    : 0;
  const deductionsPreviewCents = receiptDeductions.trim()
    ? parseCurrencyCents(receiptDeductions)
    : 0;
  const receiptPreview = (() => {
    if (
      basePreviewCents === null ||
      basePreviewCents <= 0 ||
      commissionPreviewCents === null ||
      deductionsPreviewCents === null
    )
      return null;
    try {
      return calculateSalaryReceiptAmounts(
        basePreviewCents,
        commissionPreviewCents,
        deductionsPreviewCents
      ).amountCents;
    } catch {
      return null;
    }
  })();

  const receiptPdfInput = (
    receipt: NonNullable<typeof receiptHistory.data>[number]
  ) => ({
    id: receipt.id,
    paymentDate: receipt.paymentDate,
    amountCents: receipt.amountCents,
    baseAmountCents: receipt.baseAmountCents,
    commissionCents: receipt.commissionCents,
    deductionsCents: receipt.deductionsCents,
    deductionsDescription: receipt.deductionsDescription,
    employeeName: receipt.employeeNameSnapshot,
    employeeCpf: receipt.employeeCpfSnapshot,
    employeeAddress: receipt.employeeAddressSnapshot,
    employer: receipt.employer,
  });

  const shareReceipt = async (
    receipt: NonNullable<typeof receiptHistory.data>[number]
  ) => {
    try {
      const { shareSalaryReceiptPdf } = await import("@/lib/salaryReceiptPdf");
      const result = await shareSalaryReceiptPdf(receiptPdfInput(receipt));
      toast.success(
        result === "shared"
          ? "PDF pronto para compartilhar. Selecione WhatsApp na lista."
          : "PDF baixado. Abra o WhatsApp e anexe o arquivo à conversa."
      );
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível compartilhar o recibo."
      );
    }
  };

  const printReceipt = async (
    receipt: NonNullable<typeof receiptHistory.data>[number]
  ) => {
    try {
      const { printSalaryReceiptPdf } = await import("@/lib/salaryReceiptPdf");
      const result = printSalaryReceiptPdf(receiptPdfInput(receipt));
      toast.message(
        result === "opened"
          ? "Recibo aberto para impressão."
          : "O PDF foi baixado para você imprimir pelo aparelho."
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível abrir o recibo para impressão."
      );
    }
  };

  const uploadReceiptPdf = async (
    receiptId: number,
    kind: "generated" | "signed",
    file: Blob,
    fileName: string
  ) => {
    const csrf = sessionStorage.getItem("jsampaio-csrf");
    if (!csrf)
      throw new Error(
        "Atualize a página para renovar a validação de segurança."
      );
    const target = await uploadTarget.mutateAsync({
      receiptId,
      kind,
      fileName,
      contentType: "application/pdf",
      sizeBytes: file.size,
    });
    const response = await fetch(target.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "application/pdf",
        "x-csrf-token": csrf,
      },
      body: file,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(body?.error ?? "Não foi possível enviar o PDF.");
    }
    await attachFile.mutateAsync({ receiptId, kind, key: target.key });
  };

  const issueReceipt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const baseAmountCents = parseCurrencyCents(receiptAmount);
    const commissionCents = receiptCommission.trim()
      ? parseCurrencyCents(receiptCommission)
      : 0;
    const deductionsCents = receiptDeductions.trim()
      ? parseCurrencyCents(receiptDeductions)
      : 0;
    if (!selectedEmployee) {
      toast.error("Selecione um funcionário.");
      return;
    }
    if (
      baseAmountCents === null ||
      baseAmountCents <= 0 ||
      commissionCents === null ||
      deductionsCents === null
    ) {
      toast.error("Confira o salário-base, a comissão e os descontos.");
      return;
    }
    const deductionsDescription = receiptDeductionsDescription.trim();
    if (deductionsCents > 0 && !deductionsDescription) {
      toast.error("Descreva o motivo dos descontos ou ajustes.");
      return;
    }
    if (!selectedEmployee.cpf || !selectedEmployee.address) {
      toast.error("Complete o CPF e o endereço do funcionário no cadastro.");
      return;
    }
    let amounts: ReturnType<typeof calculateSalaryReceiptAmounts>;
    try {
      amounts = calculateSalaryReceiptAmounts(
        baseAmountCents,
        commissionCents,
        deductionsCents
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Confira os valores do recibo."
      );
      return;
    }
    if (!sessionStorage.getItem("jsampaio-csrf")) {
      toast.error("Atualize a página para renovar a validação de segurança.");
      return;
    }

    setIsIssuing(true);
    let receiptIdForRecovery: number | null = null;
    try {
      const receipt = await createReceipt.mutateAsync({
        employeeId: selectedEmployee.id,
        baseAmountCents: amounts.baseAmountCents,
        commissionCents: amounts.commissionCents,
        deductionsCents: amounts.deductionsCents,
        deductionsDescription: deductionsDescription || undefined,
        paymentDate,
      });
      receiptIdForRecovery = receipt.id;
      setHistoryEmployeeId(selectedEmployee.id);
      const { createSalaryReceiptPdf } = await import("@/lib/salaryReceiptPdf");
      const { doc, filename } = createSalaryReceiptPdf(
        receiptPdfInput(receipt)
      );
      const pdf = doc.output("blob");
      if (pdf.size === 0)
        throw new Error("O gerador não retornou um PDF válido.");
      await uploadReceiptPdf(receipt.id, "generated", pdf, filename);
      setReceiptAmount("");
      setReceiptCommission("");
      setReceiptDeductions("");
      setReceiptDeductionsDescription("");
      if (historyEmployeeId === selectedEmployee.id)
        await receiptHistory.refetch();
      toast.success(
        "Recibo gerado e arquivado. Use Compartilhar no WhatsApp ou Imprimir no histórico."
      );
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message
          : "Não foi possível gerar o recibo.";
      toast.error(
        receiptIdForRecovery
          ? `${detail} O recibo ficou no histórico para você tentar gerar o PDF novamente.`
          : detail
      );
    } finally {
      setIsIssuing(false);
    }
  };

  const uploadSignedReceipt = async (receiptId: number, file: File) => {
    if (
      file.type !== "application/pdf" ||
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      toast.error("Selecione um arquivo PDF assinado.");
      return;
    }
    setUploadingSignedId(receiptId);
    try {
      await uploadReceiptPdf(receiptId, "signed", file, file.name);
      if (historyEmployeeId !== null) await receiptHistory.refetch();
      toast.success("PDF assinado armazenado no histórico do funcionário.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível armazenar o PDF assinado."
      );
    } finally {
      setUploadingSignedId(null);
    }
  };

  const retryGeneratedReceipt = async (
    receipt: NonNullable<typeof receiptHistory.data>[number]
  ) => {
    try {
      const { createSalaryReceiptPdf } = await import("@/lib/salaryReceiptPdf");
      const { doc, filename } = createSalaryReceiptPdf(
        receiptPdfInput(receipt)
      );
      const pdf = doc.output("blob");
      if (pdf.size === 0)
        throw new Error("O gerador não retornou um PDF válido.");
      await uploadReceiptPdf(receipt.id, "generated", pdf, filename);
      await receiptHistory.refetch();
      toast.success(
        "PDF original armazenado. Use Compartilhar no WhatsApp ou Imprimir no histórico."
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível gerar o PDF."
      );
    }
  };

  const countLabel = query.isLoading
    ? "Carregando…"
    : query.isError
      ? "Dados indisponíveis"
      : `${employees.length} funcionários`;
  return (
    <div className="management-workspace employees-workspace">
      <PageHeading
        eyebrow="EQUIPE"
        title="Funcionários"
        description="Mantenha os dados da equipe e guarde os recibos salariais assinados."
      />
      <div className="panel inline-create">
        <div className="inline-create-copy">
          <span className="eyebrow">
            {editingId ? "ATUALIZAR CADASTRO" : "NOVO CADASTRO"}
          </span>
          <strong>
            {editingId ? "Dados do funcionário" : "Adicionar funcionário"}
          </strong>
          <small>CPF e endereço são usados no recibo salarial.</small>
        </div>
        <form
          onSubmit={event => {
            event.preventDefault();
            const payload = {
              fullName: employeeForm.fullName.trim(),
              cpf: normalizeCpf(employeeForm.cpf),
              address: employeeForm.address.trim(),
            };
            if (editingId) updateProfile.mutate({ id: editingId, ...payload });
            else create.mutate(payload);
          }}
          className="employee-profile-form"
        >
          <div className="field inline-create-field">
            <Label htmlFor="employee-name">Nome completo</Label>
            <Input
              id="employee-name"
              placeholder="Nome completo"
              value={employeeForm.fullName}
              onChange={event =>
                setEmployeeForm(current => ({
                  ...current,
                  fullName: event.target.value,
                }))
              }
              required
              minLength={2}
            />
          </div>
          <div className="field inline-create-field">
            <Label htmlFor="employee-cpf">CPF</Label>
            <Input
              id="employee-cpf"
              inputMode="numeric"
              autoComplete="off"
              placeholder="000.000.000-00"
              value={employeeForm.cpf}
              onChange={event =>
                setEmployeeForm(current => ({
                  ...current,
                  cpf: formatCpf(event.target.value),
                }))
              }
              required
              maxLength={14}
            />
          </div>
          <div className="field inline-create-field employee-address-field">
            <Label htmlFor="employee-address">Endereço completo</Label>
            <Input
              id="employee-address"
              placeholder="Rua, número, bairro, cidade/UF"
              value={employeeForm.address}
              onChange={event =>
                setEmployeeForm(current => ({
                  ...current,
                  address: event.target.value,
                }))
              }
              required
              maxLength={500}
            />
          </div>
          <Button
            className="primary-button"
            disabled={create.isPending || updateProfile.isPending}
          >
            {editingId ? <Pencil size={16} /> : <Plus size={16} />}
            {editingId ? "Salvar" : "Cadastrar"}
          </Button>
          {editingId && (
            <Button type="button" variant="outline" onClick={clearEmployeeForm}>
              Cancelar
            </Button>
          )}
        </form>
      </div>
      <section className="panel salary-receipt-panel">
        <div className="salary-receipt-heading">
          <div>
            <span className="eyebrow">RECIBO SALARIAL</span>
            <h2>Gerar PDF para assinatura</h2>
            <p>
              Gere e arquive o recibo. Depois, compartilhe pelo WhatsApp ou
              imprima; o funcionário assina no Gov.br e você anexa o PDF
              assinado aqui.
            </p>
          </div>
        </div>
        <form className="salary-receipt-form" onSubmit={issueReceipt}>
          <div className="field">
            <Label htmlFor="receipt-employee">Funcionário</Label>
            <select
              id="receipt-employee"
              className="form-select"
              value={receiptEmployeeId}
              onChange={event => setReceiptEmployeeId(event.target.value)}
              required
            >
              <option value="">Selecione um funcionário</option>
              {employees
                .filter(employee => employee.active)
                .map(employee => (
                  <option key={employee.id} value={employee.id}>
                    {employee.fullName}
                  </option>
                ))}
            </select>
          </div>
          <div className="field">
            <Label htmlFor="receipt-amount">Salário-base (R$)</Label>
            <Input
              id="receipt-amount"
              inputMode="decimal"
              placeholder="0,00"
              value={receiptAmount}
              onChange={event => setReceiptAmount(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <Label htmlFor="receipt-commission">Comissão (R$)</Label>
            <Input
              id="receipt-commission"
              inputMode="decimal"
              placeholder="0,00"
              value={receiptCommission}
              onChange={event => setReceiptCommission(event.target.value)}
            />
          </div>
          <div className="field">
            <Label htmlFor="receipt-deductions">
              Descontos ou ajustes (R$)
            </Label>
            <Input
              id="receipt-deductions"
              inputMode="decimal"
              placeholder="0,00"
              value={receiptDeductions}
              onChange={event => setReceiptDeductions(event.target.value)}
            />
          </div>
          <div className="field salary-receipt-description-field">
            <Label htmlFor="receipt-deductions-description">
              Descrição dos descontos ou ajustes
            </Label>
            <Input
              id="receipt-deductions-description"
              placeholder="Ex.: adiantamento, ajuste ou falta"
              value={receiptDeductionsDescription}
              onChange={event =>
                setReceiptDeductionsDescription(event.target.value)
              }
              maxLength={500}
              required={Boolean(deductionsPreviewCents)}
            />
          </div>
          <div className="field">
            <Label htmlFor="receipt-date">Data do pagamento</Label>
            <Input
              id="receipt-date"
              type="date"
              value={paymentDate}
              onChange={event => setPaymentDate(event.target.value)}
              required
            />
          </div>
          <div className="salary-receipt-total" aria-live="polite">
            <span>Valor líquido a pagar</span>
            <strong>
              {receiptPreview === null ? "—" : brl(receiptPreview)}
            </strong>
            <small>Salário-base + comissão − descontos/ajustes</small>
          </div>
          <Button
            className="primary-button"
            disabled={isIssuing || !employees.length}
          >
            <FileCheck2 size={16} />
            {isIssuing ? "Gerando e armazenando…" : "Gerar e arquivar PDF"}
          </Button>
        </form>
        {selectedEmployee &&
          (!selectedEmployee.cpf || !selectedEmployee.address) && (
            <p className="salary-receipt-notice">
              Complete o CPF e o endereço de {selectedEmployee.fullName} no
              cadastro antes de emitir.
            </p>
          )}
        <p className="salary-receipt-notice">
          O sistema confere o formato do PDF, mas não valida criptograficamente
          a assinatura do Gov.br. Confira a assinatura no portal oficial antes
          de arquivar.
        </p>
      </section>
      <div className="panel table-panel">
        <SectionTitle title="Equipe cadastrada" subtitle={countLabel} />
        {query.isLoading ? (
          <div className="table-loading" role="status">
            Carregando funcionários…
          </div>
        ) : query.isError ? (
          <QueryError retry={() => query.refetch()} />
        ) : query.data?.length ? (
          <div
            className="table-scroll"
            role="region"
            aria-label="Tabela de funcionários"
            tabIndex={0}
          >
            <table className="data-table employee-table">
              <thead>
                <tr>
                  <th scope="col">Nome completo</th>
                  <th scope="col">CPF</th>
                  <th scope="col">Endereço</th>
                  <th scope="col">Status</th>
                  <th scope="col">Conta vinculada</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map(employee => (
                  <tr key={employee.id}>
                    <td className="strong" data-label="Nome completo">
                      {employee.fullName}
                    </td>
                    <td data-label="CPF">
                      {employee.cpf ? formatCpf(employee.cpf) : "Não informado"}
                    </td>
                    <td data-label="Endereço">
                      {employee.address || "Não informado"}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`status-badge ${employee.active ? "success" : "neutral"}`}
                      >
                        {employee.active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td data-label="Conta vinculada">
                      {employee.linkedUserId ? "Sim" : "Não"}
                    </td>
                    <td className="employee-actions-cell" data-label="Ações">
                      <button
                        className="table-action"
                        onClick={() => {
                          setEditingId(employee.id);
                          setEmployeeForm({
                            fullName: employee.fullName,
                            cpf: employee.cpf ? formatCpf(employee.cpf) : "",
                            address: employee.address ?? "",
                          });
                        }}
                      >
                        <Pencil size={14} /> Editar
                      </button>
                      <button
                        className="table-action"
                        onClick={() => setHistoryEmployeeId(employee.id)}
                      >
                        <History size={14} /> Recibos
                      </button>
                      <button
                        className="table-action"
                        onClick={() =>
                          toggle.mutate({
                            id: employee.id,
                            active: !employee.active,
                          })
                        }
                      >
                        {employee.active ? "Desativar" : "Reativar"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyPanel
            icon={Users}
            title="Nenhum funcionário cadastrado"
            detail="Adicione os funcionários para habilitar sua seleção nos fechamentos e recibos."
          />
        )}
      </div>
      {historyEmployee && (
        <section className="panel salary-history-panel">
          <div className="salary-history-heading">
            <div>
              <span className="eyebrow">HISTÓRICO DE RECIBOS</span>
              <h2>{historyEmployee.fullName}</h2>
            </div>
            <Button
              variant="outline"
              onClick={() => setHistoryEmployeeId(null)}
            >
              Fechar
            </Button>
          </div>
          {receiptHistory.isLoading ? (
            <div className="table-loading">Carregando recibos…</div>
          ) : receiptHistory.isError ? (
            <QueryError retry={() => receiptHistory.refetch()} />
          ) : receiptHistory.data?.length ? (
            <div className="salary-history-list">
              {receiptHistory.data.map(receipt => (
                <article className="salary-history-item" key={receipt.id}>
                  <div className="salary-history-summary">
                    <strong>Líquido: {brl(receipt.amountCents)}</strong>
                    <span>{dateLabel(receipt.paymentDate)}</span>
                    <span
                      className={`status-badge ${receipt.status === "assinado" ? "success" : "neutral"}`}
                    >
                      {receipt.status === "assinado"
                        ? "Assinado"
                        : receipt.status === "aguardando_assinatura"
                          ? "Aguardando assinatura"
                          : "PDF pendente"}
                    </span>
                  </div>
                  <div className="salary-history-breakdown">
                    <span>
                      Salário-base:{" "}
                      {brl(receipt.baseAmountCents || receipt.amountCents)}
                    </span>
                    <span>Comissão: {brl(receipt.commissionCents ?? 0)}</span>
                    <span>
                      Descontos/ajustes: {brl(receipt.deductionsCents ?? 0)}
                    </span>
                    {receipt.deductionsDescription && (
                      <span className="salary-history-deduction-description">
                        {receipt.deductionsDescription}
                      </span>
                    )}
                  </div>
                  <div className="salary-history-actions">
                    {receipt.generatedFileKey && (
                      <button
                        type="button"
                        className="table-action"
                        onClick={() => void shareReceipt(receipt)}
                      >
                        <Share2 size={14} /> Compartilhar no WhatsApp
                      </button>
                    )}
                    {receipt.generatedFileKey && (
                      <button
                        type="button"
                        className="table-action"
                        onClick={() => printReceipt(receipt)}
                      >
                        <Printer size={14} /> Imprimir
                      </button>
                    )}
                    {receipt.generatedFileKey && (
                      <a
                        className="table-action"
                        href={`/api/files/${receipt.generatedFileKey}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Download size={14} /> PDF original
                      </a>
                    )}
                    {!receipt.generatedFileKey && (
                      <button
                        className="table-action"
                        onClick={() => void retryGeneratedReceipt(receipt)}
                      >
                        <FileCheck2 size={14} /> Gerar PDF
                      </button>
                    )}
                    {receipt.signedFileKey ? (
                      <a
                        className="table-action"
                        href={`/api/files/${receipt.signedFileKey}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Download size={14} /> PDF assinado
                      </a>
                    ) : receipt.generatedFileKey ? (
                      <label className="table-action salary-upload-label">
                        <FileCheck2 size={14} />
                        {uploadingSignedId === receipt.id
                          ? "Enviando…"
                          : "Anexar assinado"}
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          disabled={uploadingSignedId === receipt.id}
                          onChange={event => {
                            const file = event.target.files?.[0];
                            if (file)
                              void uploadSignedReceipt(receipt.id, file);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyPanel
              icon={History}
              title="Nenhum recibo neste histórico"
              detail="Os recibos emitidos para este funcionário aparecerão aqui."
            />
          )}
        </section>
      )}
    </div>
  );
}

function UsersPage() {
  const query = trpc.users.list.useQuery();
  const staff = trpc.employees.list.useQuery();
  const [form, setForm] = useState({
    username: "",
    fullName: "",
    password: "",
    role: "frentista" as User["role"],
    employeeId: "",
  });
  const create = trpc.users.create.useMutation({
    onSuccess: () => {
      query.refetch();
      setForm({
        username: "",
        fullName: "",
        password: "",
        role: "frentista",
        employeeId: "",
      });
      toast.success("Usuário criado.");
    },
    onError: error => toast.error(error.message),
  });
  const toggle = trpc.users.setActive.useMutation({
    onSuccess: () => query.refetch(),
  });
  const dataReady =
    !query.isLoading && !staff.isLoading && !query.isError && !staff.isError;
  const retry = () => Promise.all([query.refetch(), staff.refetch()]);
  return (
    <div className="management-workspace users-workspace">
      <PageHeading
        eyebrow="CONTROLE DE ACESSO"
        title="Usuários e permissões"
        description="Contas individuais e níveis de acesso. Senhas não são exibidas nem recuperadas."
      />
      {staff.isError && (
        <QueryError
          message="Não foi possível carregar os vínculos de funcionários; o cadastro de contas ficará indisponível até a consulta voltar."
          retry={retry}
        />
      )}
      <div className="panel user-create-panel">
        <SectionTitle
          title="Criar usuário"
          subtitle="A senha deve ter pelo menos 12 caracteres."
        />
        <form
          className="admin-form-grid"
          onSubmit={event => {
            event.preventDefault();
            if (!dataReady) return;
            create.mutate({
              username: form.username,
              fullName: form.fullName,
              password: form.password,
              role: form.role,
              employeeId: form.employeeId ? Number(form.employeeId) : undefined,
            });
          }}
        >
          <div className="field">
            <Label htmlFor="user-full-name">Nome completo</Label>
            <Input
              id="user-full-name"
              required
              value={form.fullName}
              onChange={event =>
                setForm({ ...form, fullName: event.target.value })
              }
            />
          </div>
          <div className="field">
            <Label htmlFor="user-username">Nome de usuário</Label>
            <Input
              id="user-username"
              required
              minLength={3}
              value={form.username}
              onChange={event =>
                setForm({ ...form, username: event.target.value })
              }
            />
          </div>
          <div className="field">
            <Label htmlFor="user-role">Perfil</Label>
            <select
              id="user-role"
              className="form-select"
              value={form.role}
              onChange={event =>
                setForm({ ...form, role: event.target.value as User["role"] })
              }
            >
              <option value="frentista">Frentista</option>
              <option value="gerente">Gerente</option>
              <option value="administrador">Administrador</option>
            </select>
          </div>
          <div className="field">
            <Label htmlFor="user-employee">
              Funcionário vinculado (opcional)
            </Label>
            <select
              id="user-employee"
              className="form-select"
              value={form.employeeId}
              onChange={event =>
                setForm({ ...form, employeeId: event.target.value })
              }
              disabled={!dataReady}
            >
              <option value="">Sem vínculo</option>
              {staff.data
                ?.filter(employee => !employee.linkedUserId)
                .map(employee => (
                  <option value={employee.id} key={employee.id}>
                    {employee.fullName}
                  </option>
                ))}
            </select>
          </div>
          <div className="field">
            <Label htmlFor="user-password">Senha inicial</Label>
            <Input
              id="user-password"
              required
              minLength={12}
              type="password"
              value={form.password}
              onChange={event =>
                setForm({ ...form, password: event.target.value })
              }
            />
          </div>
          <div className="admin-form-submit">
            <Button
              className="primary-button"
              disabled={create.isPending || !dataReady}
            >
              <Plus size={16} /> Criar conta
            </Button>
          </div>
        </form>
      </div>
      <div className="panel table-panel">
        <SectionTitle
          title="Contas cadastradas"
          subtitle={
            query.isLoading
              ? "Carregando…"
              : query.isError
                ? "Dados indisponíveis"
                : "Acesso individual"
          }
        />
        {query.isLoading ? (
          <div className="table-loading" role="status">
            Carregando contas…
          </div>
        ) : query.isError ? (
          <QueryError retry={retry} />
        ) : query.data?.length ? (
          <div
            className="table-scroll"
            role="region"
            aria-label="Tabela de usuários"
            tabIndex={0}
          >
            <table className="data-table user-table">
              <thead>
                <tr>
                  <th scope="col">Nome</th>
                  <th scope="col">Usuário</th>
                  <th scope="col">Perfil</th>
                  <th scope="col">Status</th>
                  <th scope="col">Último acesso</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map(user => (
                  <tr key={user.id}>
                    <td className="strong" data-label="Nome">
                      {user.fullName}
                    </td>
                    <td data-label="Usuário">{user.username}</td>
                    <td data-label="Perfil">{roleLabel(user.role)}</td>
                    <td data-label="Status">
                      <span
                        className={`status-badge ${user.active ? "success" : "neutral"}`}
                      >
                        {user.active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td data-label="Último acesso">
                      {user.lastLoginAt
                        ? new Date(user.lastLoginAt).toLocaleString("pt-BR")
                        : "Nunca"}
                    </td>
                    <td data-label="Ações">
                      <button
                        className="table-action"
                        aria-label={`${user.active ? "Desativar" : "Reativar"} conta de ${user.fullName}`}
                        onClick={() =>
                          toggle.mutate({ id: user.id, active: !user.active })
                        }
                      >
                        {user.active ? "Desativar" : "Reativar"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyPanel
            icon={UserCog}
            title="Nenhuma conta adicional"
            detail="Crie contas individuais para frentistas e gerentes."
          />
        )}
      </div>
    </div>
  );
}

function SettingsPage() {
  const query = trpc.settings.get.useQuery();
  const [form, setForm] = useState<any>(null);
  const save = trpc.settings.update.useMutation({
    onSuccess: () => {
      query.refetch();
      toast.success("Configurações e preços atualizados.");
    },
    onError: error => toast.error(error.message),
  });
  useEffect(() => {
    if (query.data && !form)
      setForm({
        legalName: query.data.unit?.legalName ?? "",
        tradeName: query.data.unit?.tradeName ?? "",
        cnpj: query.data.unit?.cnpj ?? "",
        address: query.data.unit?.address ?? "",
        city: query.data.unit?.city ?? "",
        state: query.data.unit?.state ?? "MA",
        postalCode: query.data.unit?.postalCode ?? "",
        gasoline: inputCurrency(query.data.prices.gasolina_comum),
        diesel: inputCurrency(query.data.prices.diesel_s10),
        tolerance: inputCurrency(query.data.toleranceCents),
      });
  }, [query.data, form]);
  if (query.isError)
    return (
      <div className="management-workspace settings-workspace">
        <PageHeading
          eyebrow="ADMINISTRAÇÃO"
          title="Configurações"
          description="Os valores não foram carregados; nada será presumido."
        />
        <QueryError retry={() => query.refetch()} />
      </div>
    );
  if (query.isLoading || !form)
    return (
      <div className="management-workspace settings-workspace">
        <PageHeading
          eyebrow="ADMINISTRAÇÃO"
          title="Configurações"
          description="Dados empresariais, preços vigentes e tolerância da conferência."
        />
        <div
          className="panel table-loading"
          role="status"
          aria-busy="true"
        >
          Carregando configurações…
        </div>
      </div>
    );
  return (
    <div className="management-workspace settings-workspace">
      <PageHeading
        eyebrow="ADMINISTRAÇÃO"
        title="Configurações"
        description="Preços novos não alteram os fechamentos históricos."
      />
      <form
        className="settings-form"
        onSubmit={event => {
          event.preventDefault();
          save.mutate({
            legalName: form.legalName,
            tradeName: form.tradeName,
            cnpj: form.cnpj,
            address: form.address,
            city: form.city,
            state: form.state,
            postalCode: form.postalCode,
            gasolineCents: toCents(form.gasoline),
            dieselCents: toCents(form.diesel),
            toleranceCents: toCents(form.tolerance),
          });
        }}
      >
        <div className="panel settings-panel">
          <SectionTitle
            title="Dados da empresa"
            subtitle="Identificação exibida nos PDFs e relatórios"
          />
          <div className="form-grid">
            <div className="field">
              <Label htmlFor="setting-legal-name">Razão social</Label>
              <Input
                id="setting-legal-name"
                value={form.legalName}
                onChange={event =>
                  setForm({ ...form, legalName: event.target.value })
                }
              />
            </div>
            <div className="field">
              <Label htmlFor="setting-trade-name">Nome fantasia</Label>
              <Input
                id="setting-trade-name"
                value={form.tradeName}
                onChange={event =>
                  setForm({ ...form, tradeName: event.target.value })
                }
              />
            </div>
            <div className="field">
              <Label htmlFor="setting-cnpj">CNPJ</Label>
              <Input
                id="setting-cnpj"
                value={form.cnpj}
                onChange={event =>
                  setForm({ ...form, cnpj: event.target.value })
                }
              />
            </div>
            <div className="field">
              <Label htmlFor="setting-address">Endereço</Label>
              <Input
                id="setting-address"
                value={form.address}
                onChange={event =>
                  setForm({ ...form, address: event.target.value })
                }
              />
            </div>
            <div className="field">
              <Label htmlFor="setting-city">Cidade</Label>
              <Input
                id="setting-city"
                value={form.city}
                onChange={event =>
                  setForm({ ...form, city: event.target.value })
                }
              />
            </div>
            <div className="field">
              <Label htmlFor="setting-state">UF</Label>
              <Input
                id="setting-state"
                maxLength={2}
                value={form.state}
                onChange={event =>
                  setForm({ ...form, state: event.target.value.toUpperCase() })
                }
              />
            </div>
            <div className="field">
              <Label htmlFor="setting-postal-code">CEP</Label>
              <Input
                id="setting-postal-code"
                value={form.postalCode}
                onChange={event =>
                  setForm({ ...form, postalCode: event.target.value })
                }
              />
            </div>
          </div>
        </div>
        <div className="panel settings-panel">
          <SectionTitle
            title="Operação financeira"
            subtitle="Os preços são versionados e copiados no fechamento."
          />
          <div className="form-grid">
            <div className="field">
              <Label htmlFor="setting-gasoline-price">
                <FuelTypeBadge fuelType="gasolina_comum" />
                Preço por litro
              </Label>
              <div className="currency-input">
                <span>R$</span>
                <Input
                  id="setting-gasoline-price"
                  inputMode="decimal"
                  value={form.gasoline}
                  onChange={event =>
                    setForm({ ...form, gasoline: event.target.value })
                  }
                />
              </div>
            </div>
            <div className="field">
              <Label htmlFor="setting-diesel-price">
                <FuelTypeBadge fuelType="diesel_s10" />
                Preço por litro
              </Label>
              <div className="currency-input">
                <span>R$</span>
                <Input
                  id="setting-diesel-price"
                  inputMode="decimal"
                  value={form.diesel}
                  onChange={event =>
                    setForm({ ...form, diesel: event.target.value })
                  }
                />
              </div>
            </div>
            <div className="field">
              <Label htmlFor="setting-tolerance">
                Tolerância de diferença (R$)
              </Label>
              <div className="currency-input">
                <span>R$</span>
                <Input
                  id="setting-tolerance"
                  inputMode="decimal"
                  value={form.tolerance}
                  onChange={event =>
                    setForm({ ...form, tolerance: event.target.value })
                  }
                />
              </div>
              <small>
                Diferenças dentro da tolerância serão classificadas como
                conferidas.
              </small>
            </div>
          </div>
        </div>
        <div className="settings-actions">
          <Button
            type="submit"
            className="primary-button"
            disabled={save.isPending}
            aria-busy={save.isPending}
          >
            <Check size={16} />
            {save.isPending ? "Salvando…" : "Salvar configurações"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function AuditPage() {
  const query = trpc.audit.list.useQuery();
  return (
    <div className="management-workspace audit-workspace">
      <PageHeading
        eyebrow="RASTREABILIDADE"
        title="Auditoria do sistema"
        description="Histórico de operações administrativas e eventos registrados no backend."
      />
      <div className="panel table-panel">
        <SectionTitle
          title="Eventos recentes"
          subtitle={
            query.isLoading
              ? "Carregando…"
              : query.isError
                ? "Dados indisponíveis"
                : "Até 300 eventos mais recentes"
          }
        />
        {query.isLoading ? (
          <div className="table-loading" role="status">Carregando eventos…</div>
        ) : query.isError ? (
          <QueryError retry={() => query.refetch()} />
        ) : query.data?.length ? (
          <div
            className="table-scroll"
            role="region"
            aria-label="Tabela de auditoria; deslize horizontalmente para ver todas as colunas"
            tabIndex={0}
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Data e hora</th>
                  <th scope="col">Usuário</th>
                  <th scope="col">Ação</th>
                  <th scope="col">Registro</th>
                  <th scope="col">Justificativa / detalhe</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map(row => (
                  <tr key={row.event.id}>
                    <td>
                      {new Date(row.event.createdAt).toLocaleString("pt-BR")}
                    </td>
                    <td>
                      {row.fullName}
                      <small>{row.username}</small>
                    </td>
                    <td>
                      <span className="audit-action">{row.event.action}</span>
                    </td>
                    <td>
                      {row.event.targetType} #{row.event.targetId}
                    </td>
                    <td>
                      <div className="audit-detail">
                        {row.event.reason && (
                          <p>
                            <strong>Justificativa</strong>
                            <span>{row.event.reason}</span>
                          </p>
                        )}
                        {row.event.field && (
                          <div className="audit-change">
                            <strong>{row.event.field}</strong>
                            <dl>
                              <div>
                                <dt>Anterior</dt>
                                <dd>{row.event.beforeValue ?? "—"}</dd>
                              </div>
                              <div>
                                <dt>Novo</dt>
                                <dd>{row.event.afterValue ?? "—"}</dd>
                              </div>
                            </dl>
                          </div>
                        )}
                        {!row.event.reason && !row.event.field && "—"}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyPanel
            icon={ShieldCheck}
            title="Ainda não há eventos"
            detail="Ações relevantes serão registradas com usuário e horário."
          />
        )}
      </div>
    </div>
  );
}
