import { useMemo, useState } from "react";
import { Package } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import QueryError from "@/components/QueryError";
import "@/pages/ProductSalesPage.css";

const brl = (cents: number) =>
  ((cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

export default function ProductCatalogPage() {
  const [search, setSearch] = useState("");
  const catalog = trpc.products.catalog.useQuery();
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return (catalog.data ?? []).filter(product =>
      `${product.name} ${product.brand ?? ""} ${product.category ?? ""} ${product.barcode}`
        .toLocaleLowerCase("pt-BR")
        .includes(term)
    );
  }, [catalog.data, search]);

  return (
    <div className="product-sales-workspace frontline-catalog-page">
      <header className="product-page-header">
        <div>
          <span className="eyebrow">CONSULTA RÁPIDA</span>
          <h1>Catálogo e estoque</h1>
          <p>
            Confira preço e disponibilidade dos produtos sem iniciar uma venda.
          </p>
        </div>
        <Package size={24} aria-hidden="true" />
      </header>

      <section
        className="frontline-catalog-panel panel"
        aria-label="Catálogo e estoque de produtos"
      >
        <div className="product-section-heading">
          <div>
            <span className="eyebrow">PRODUTOS ATIVOS</span>
            <h2>Consultar produtos</h2>
            <p>Pesquise pelo nome, marca, categoria ou código de barras.</p>
          </div>
        </div>

        <div className="field frontline-catalog-search">
          <Label htmlFor="frontline-catalog-search">Buscar produto</Label>
          <Input
            id="frontline-catalog-search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Nome, marca, categoria ou código"
          />
        </div>
        <p className="product-result-count" role="status" aria-live="polite">
          {catalog.isLoading
            ? "Carregando produtos…"
            : catalog.isError
              ? ""
              : `${filtered.length.toLocaleString("pt-BR")} ${filtered.length === 1 ? "produto encontrado" : "produtos encontrados"}.`}
        </p>

        {catalog.isLoading ? (
          <div className="product-empty-state">Carregando catálogo…</div>
        ) : catalog.isError ? (
          <QueryError
            message="Não foi possível carregar o catálogo."
            retry={() => catalog.refetch()}
          />
        ) : filtered.length ? (
          <div
            className="frontline-catalog-list"
            role="list"
            aria-label="Produtos encontrados"
          >
            {filtered.map(product => (
              <article
                className="frontline-catalog-item"
                key={product.id}
                role="listitem"
              >
                <div className="frontline-catalog-copy">
                  <strong>{product.name}</strong>
                  <small>
                    {[
                      product.brand,
                      product.category,
                      `Cód. ${product.barcode}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </div>
                <div className="frontline-catalog-stock">
                  <strong>{brl(product.priceCents)}</strong>
                  <span
                    className={
                      product.stockQuantity === 0 ? "out-of-stock" : ""
                    }
                  >
                    {product.stockQuantity === null
                      ? "Estoque não controlado"
                      : product.stockQuantity === 0
                        ? "Esgotado"
                        : `${product.stockQuantity.toLocaleString("pt-BR")} un. disponíveis`}
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="product-empty-state">
            {search.trim()
              ? "Nenhum produto corresponde à busca."
              : "Nenhum produto ativo no catálogo."}
          </div>
        )}
      </section>
    </div>
  );
}
