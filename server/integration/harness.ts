/**
 * Harness de integração PostgreSQL para os routers tRPC.
 *
 * Uso:
 *   const h = await createIntegrationHarness();
 *   const admin = await h.bootstrapAdmin();
 *   const caller = await h.as(admin);
 *   await caller.settings.get();
 *
 * O harness usa exclusivamente PG_TEST_URL. A cada reset ele aplica a migration
 * PostgreSQL quando o schema ainda não existe ou faz TRUNCATE ... RESTART IDENTITY
 * CASCADE quando o schema já foi criado. Os callers são sempre construídos a
 * partir de createContext, com Request, Headers, cookie/Bearer e CSRF reais.
 * Use bootstrapAdmin() uma vez e login() para obter atores autenticados; createUser
 * e createEmployee ajudam a montar frentistas/gerentes para outros testes.
 */
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { parse as parseCookie } from "cookie";
import type { AppUser } from "../../drizzle/schema.pg";
import { appRouter } from "../routers";
import {
  createContext,
  type RuntimeBindings,
  type TrpcContext,
} from "../_core/context";
import { APP_SESSION_COOKIE } from "../_core/appAuth";
import { getPostgresDb, type PostgresDatabase } from "../db.pg";

export const TEST_INITIAL_ADMIN_SETUP_KEY =
  "integration-only-initial-admin-setup-key";
const TABLES = [
  "loginAttemptLimits",
  "appSessions",
  "auditEvents",
  "productStockMovements",
  "productSaleItems",
  "productSales",
  "products",
  "closureNozzles",
  "closureParticipants",
  "closurePayments",
  "closures",
  "discrepancyAllocations",
  "discrepancyCases",
  "salaryReceipts",
  "employees",
  "fuelPrices",
  "fuelPumps",
  "fuelTanks",
  "payrollAdjustmentReviews",
  "stockMovements",
  "tankMeasurements",
  "tankPumpAssignments",
  "unitSettings",
  "appUsers",
  "units",
] as const;

export type IntegrationActor = {
  user: AppUser;
  username: string;
  password: string;
  token: string;
  cookie: string;
  csrfToken: string;
  role: AppUser["role"];
};

export type IntegrationCaller = ReturnType<typeof appRouter.createCaller>;

export type CallerOptions = {
  csrfToken?: string;
  cookie?: string;
  bearer?: boolean;
  headers?: HeadersInit;
};

export type IntegrationRequest = {
  caller: IntegrationCaller;
  context: TrpcContext;
  responseHeaders: Headers;
};

function getTestUrl(connectionString = process.env.PG_TEST_URL) {
  if (!connectionString)
    throw new Error(
      "Os testes de integração exigem PG_TEST_URL apontando para o PostgreSQL de teste."
    );
  return connectionString;
}

async function applyMigration(
  client: ReturnType<typeof postgres>,
  fileName: string
) {
  const migration = readFileSync(
    new URL(`../../drizzle/pg-migrations/${fileName}`, import.meta.url),
    "utf8"
  );
  await client.begin(async transaction => {
    for (const statement of migration.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) await transaction.unsafe(trimmed);
    }
  });
}

/** Limpa apenas o banco indicado por PG_TEST_URL; nunca usa DATABASE_URL. */
export async function resetIntegrationDatabase(
  connectionString = getTestUrl()
) {
  const client = postgres(connectionString, { max: 1, connect_timeout: 10 });
  try {
    const [{ exists }] = await client.unsafe<{ exists: string | null }[]>(
      `select to_regclass('public.units') as exists`
    );
    if (!exists) {
      await applyMigration(client, "0000_initial_postgres.sql");
    }
    const [{ limiterExists }] = await client.unsafe<
      { limiterExists: string | null }[]
    >(`select to_regclass('public."loginAttemptLimits"') as "limiterExists"`);
    if (!limiterExists)
      await applyMigration(client, "0001_security_hardening.sql");
    const [{ deletedAtExists }] = await client.unsafe<
      { deletedAtExists: string | null }[]
    >(
      `select column_name as "deletedAtExists" from information_schema.columns where table_schema = 'public' and table_name = 'closures' and column_name = 'deletedAt' limit 1`
    );
    const [{ activeIndexExists }] = await client.unsafe<
      { activeIndexExists: string | null }[]
    >(
      `select to_regclass('public.closure_unit_date_shift_active_unique') as "activeIndexExists"`
    );
    if (!deletedAtExists || !activeIndexExists)
      await applyMigration(client, "0002_closure_soft_delete.sql");
    const [{ productsExists }] = await client.unsafe<
      { productsExists: string | null }[]
    >(`select to_regclass('public.products') as "productsExists"`);
    if (!productsExists) await applyMigration(client, "0003_product_sales.sql");
    const [{ stockQuantityExists }] = await client.unsafe<
      { stockQuantityExists: string | null }[]
    >(
      `select column_name as "stockQuantityExists" from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'stockQuantity' limit 1`
    );
    const [{ stockDebitedExists }] = await client.unsafe<
      { stockDebitedExists: string | null }[]
    >(
      `select column_name as "stockDebitedExists" from information_schema.columns where table_schema = 'public' and table_name = 'productSaleItems' and column_name = 'stockDebited' limit 1`
    );
    if (!stockQuantityExists || !stockDebitedExists)
      await applyMigration(
        client,
        "0004_product_stock_and_sales_corrections.sql"
      );
    const [{ productStockMovementsExists }] = await client.unsafe<
      { productStockMovementsExists: string | null }[]
    >(
      `select to_regclass('public."productStockMovements"') as "productStockMovementsExists"`
    );
    if (!productStockMovementsExists)
      await applyMigration(client, "0005_product_stock_ledger.sql");
    const [{ notesReceiptsExists }] = await client.unsafe<
      { notesReceiptsExists: string | null }[]
    >(
      `select column_name as "notesReceiptsExists" from information_schema.columns where table_schema = 'public' and table_name = 'closures' and column_name = 'notesReceiptsCents' limit 1`
    );
    if (!notesReceiptsExists)
      await applyMigration(client, "0006_closure_notes_receipts.sql");
    const [{ nonSaleLitersExists }] = await client.unsafe<
      { nonSaleLitersExists: string | null }[]
    >(
      `select column_name as "nonSaleLitersExists" from information_schema.columns where table_schema = 'public' and table_name = 'closureNozzles' and column_name = 'nonSaleLiters' limit 1`
    );
    if (!nonSaleLitersExists)
      await applyMigration(client, "0007_closure_non_sale_liters.sql");
    const [{ productSalesGoalsExists }] = await client.unsafe<
      { productSalesGoalsExists: string | null }[]
    >(
      `select to_regclass('public."productSalesGoals"') as "productSalesGoalsExists"`
    );
    if (!productSalesGoalsExists)
      await applyMigration(client, "0008_product_sales_goals.sql");
    const [{ salaryReceiptsExists }] = await client.unsafe<
      { salaryReceiptsExists: string | null }[]
    >(
      `select to_regclass('public."salaryReceipts"') as "salaryReceiptsExists"`
    );
    if (!salaryReceiptsExists)
      await applyMigration(client, "0009_salary_receipts.sql");
    const tables = TABLES.map(table => `"${table}"`).join(", ");
    await client.unsafe(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
  } finally {
    await client.end();
  }
}

function actorFromResponse(
  user: AppUser,
  username: string,
  password: string,
  csrfToken: string,
  responseHeaders: Headers
): IntegrationActor {
  const setCookie = responseHeaders.get("set-cookie") ?? "";
  const token = parseCookie(setCookie)[APP_SESSION_COOKIE];
  if (!token)
    throw new Error(
      "O router não devolveu o cookie de sessão no bootstrap/login."
    );
  return {
    user,
    username,
    password,
    token,
    cookie: `${APP_SESSION_COOKIE}=${token}`,
    csrfToken,
    role: user.role,
  };
}

export class IntegrationHarness {
  readonly connectionString: string;
  readonly db: PostgresDatabase;
  readonly env: RuntimeBindings;
  private employeeSequence = 0;

  constructor(
    connectionString = getTestUrl(),
    setupKey = TEST_INITIAL_ADMIN_SETUP_KEY
  ) {
    this.connectionString = connectionString;
    this.db = getPostgresDb({ connectionString });
    this.env = {
      PG_DATABASE_URL: connectionString,
      INITIAL_ADMIN_SETUP_KEY: setupKey,
    };
  }

  async reset() {
    await resetIntegrationDatabase(this.connectionString);
  }

  async request(
    actor?: IntegrationActor,
    options: CallerOptions = {}
  ): Promise<IntegrationRequest> {
    const headers = new Headers(options.headers);
    if (actor && options.bearer) {
      headers.set("authorization", `Bearer ${actor.token}`);
    } else if (actor) {
      headers.set("cookie", options.cookie ?? actor.cookie);
    } else if (options.cookie) {
      headers.set("cookie", options.cookie);
    }
    const csrf = options.csrfToken ?? actor?.csrfToken;
    if (csrf !== undefined) headers.set("x-csrf-token", csrf);
    const responseHeaders = new Headers();
    const req = new Request("http://integration.test/trpc", {
      method: "POST",
      headers,
    });
    const context = await createContext(
      { req, resHeaders: responseHeaders },
      this.env
    );
    return {
      caller: appRouter.createCaller(context),
      context,
      responseHeaders,
    };
  }

  async as(actor: IntegrationActor, options?: CallerOptions) {
    return (await this.request(actor, options)).caller;
  }

  async anonymous() {
    return (await this.request()).caller;
  }

  async bootstrapAdmin(input?: {
    username?: string;
    fullName?: string;
    password?: string;
    activationKey?: string;
  }) {
    const username = input?.username ?? "admin.integration";
    const password = input?.password ?? "Admin integration password 123!";
    const request = await this.request();
    const result = await request.caller.auth.bootstrap({
      activationKey: input?.activationKey ?? TEST_INITIAL_ADMIN_SETUP_KEY,
      username,
      fullName: input?.fullName ?? "Administrador de Integração",
      password,
    });
    return actorFromResponse(
      result.user as AppUser,
      username,
      password,
      result.csrfToken,
      request.responseHeaders
    );
  }

  async login(username: string, password: string) {
    const request = await this.request();
    const result = await request.caller.auth.login({ username, password });
    return actorFromResponse(
      result.user as AppUser,
      username,
      password,
      result.csrfToken,
      request.responseHeaders
    );
  }

  async createEmployee(admin: IntegrationActor, fullName: string) {
    const base = String(100_000_000 + this.employeeSequence++);
    const digits = [...base].map(Number);
    const digit = (length: number, weight: number) => {
      const total = digits
        .slice(0, length)
        .reduce((sum, value, index) => sum + value * (weight - index), 0);
      const remainder = (total * 10) % 11;
      return remainder === 10 ? 0 : remainder;
    };
    const cpf = `${base}${digit(9, 10)}${digit(10, 11)}`;
    const result = await (
      await this.as(admin)
    ).employees.create({
      fullName,
      cpf,
      address: "Rua de teste, 100, Centro, Vargem Grande/MA",
    });
    return result.id;
  }

  async createUser(
    admin: IntegrationActor,
    input: {
      username: string;
      fullName: string;
      password: string;
      role: AppUser["role"];
      employeeId?: number;
    }
  ) {
    await (await this.as(admin)).users.create(input);
    return this.login(input.username, input.password);
  }
}

export async function createIntegrationHarness(options?: {
  reset?: boolean;
  connectionString?: string;
  setupKey?: string;
}) {
  const connectionString = getTestUrl(options?.connectionString);
  const harness = new IntegrationHarness(
    connectionString,
    options?.setupKey ?? TEST_INITIAL_ADMIN_SETUP_KEY
  );
  if (options?.reset !== false) await harness.reset();
  return harness;
}

export const integrationEnabled = Boolean(process.env.PG_TEST_URL);
