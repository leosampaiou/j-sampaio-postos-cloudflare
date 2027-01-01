import type { MonthlyRevenueComparisonPoint } from "@shared/monthlyRevenueComparison";
import {
  buildMonthlyRevenueChartGeometry,
  MONTHLY_REVENUE_CHART,
} from "@shared/monthlyRevenueChartGeometry";

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });

const axisMoney = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  });

export default function MonthlyRevenueChart({
  data,
  selectedMonthLabel,
  comparisonMonthLabel,
}: {
  data: readonly MonthlyRevenueComparisonPoint[];
  selectedMonthLabel: string;
  comparisonMonthLabel: string;
}) {
  const geometry = buildMonthlyRevenueChartGeometry(data);
  const { width, height } = MONTHLY_REVENUE_CHART;

  return (
    <div className="monthly-revenue-chart">
      <div
        aria-label="Legenda do gráfico"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "8px 18px",
          justifyContent: "flex-end",
          margin: "0 4px 8px",
          color: "#596579",
          fontSize: 12,
        }}
      >
        <span style={{ alignItems: "center", display: "inline-flex", gap: 7 }}>
          <i
            aria-hidden="true"
            style={{
              background: "#d9dde4",
              border: "1px solid #b8c0cc",
              borderRadius: 3,
              height: 10,
              width: 10,
            }}
          />
          {comparisonMonthLabel}:{" "}
          <strong>{money(geometry.previousTotal)}</strong>
        </span>
        <span style={{ alignItems: "center", display: "inline-flex", gap: 7 }}>
          <i
            aria-hidden="true"
            style={{
              background: "#183b78",
              borderRadius: 3,
              height: 10,
              width: 10,
            }}
          />
          {selectedMonthLabel}: <strong>{money(geometry.currentTotal)}</strong>
        </span>
      </div>
      <div className="chart-wrap">
        <svg
          aria-labelledby="monthly-revenue-title monthly-revenue-description"
          className="monthly-revenue-svg"
          role="img"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          style={{
            display: "block",
            height: "100%",
            overflow: "visible",
            width: "100%",
          }}
        >
          <title id="monthly-revenue-title">
            Comparativo diário de faturamento: {selectedMonthLabel} e{" "}
            {comparisonMonthLabel}
          </title>
          <desc id="monthly-revenue-description">
            Faturamento de {comparisonMonthLabel} em área cinza clara e
            faturamento de {selectedMonthLabel} em azul.
          </desc>

          {geometry.previousAreaPath && (
            <path
              d={geometry.previousAreaPath}
              fill="#d9dde4"
              fillOpacity={0.62}
            />
          )}
          {geometry.currentAreaPath && (
            <path
              d={geometry.currentAreaPath}
              fill="#183b78"
              fillOpacity={0.12}
            />
          )}

          {geometry.grid.map(tick => (
            <g key={`grid-${tick.value}`}>
              <line
                x1={geometry.plotLeft}
                x2={geometry.plotRight}
                y1={tick.y}
                y2={tick.y}
                stroke="#e9edf3"
                strokeDasharray="4 5"
              />
              <text
                x={geometry.plotLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                fill="#7b8492"
                fontSize="12"
              >
                {axisMoney(tick.value)}
              </text>
            </g>
          ))}

          {geometry.previousLinePath && (
            <path
              d={geometry.previousLinePath}
              fill="none"
              stroke="#aab3c0"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {geometry.currentLinePath && (
            <path
              d={geometry.currentLinePath}
              fill="none"
              stroke="#183b78"
              strokeWidth="3.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {geometry.previousPoints.map(point => (
            <circle
              key={`previous-${point.day}`}
              cx={point.x}
              cy={point.y}
              r="3"
              fill="#aab3c0"
              stroke="#fff"
              strokeWidth="1.5"
              tabIndex={0}
              aria-label={`Dia ${point.day}, ${comparisonMonthLabel}: ${money(point.value)}`}
            >
              <title>
                Dia {point.day} · {comparisonMonthLabel}: {money(point.value)}
              </title>
            </circle>
          ))}
          {geometry.currentPoints.map(point => (
            <circle
              key={`current-${point.day}`}
              cx={point.x}
              cy={point.y}
              r="3.5"
              fill="#183b78"
              stroke="#fff"
              strokeWidth="1.5"
              tabIndex={0}
              aria-label={`Dia ${point.day}, ${selectedMonthLabel}: ${money(point.value)}`}
            >
              <title>
                Dia {point.day} · {selectedMonthLabel}: {money(point.value)}
              </title>
            </circle>
          ))}

          {geometry.xTicks.map(tick => (
            <text
              key={`day-${tick.day}`}
              x={tick.x}
              y={height - 9}
              textAnchor="middle"
              fill="#7b8492"
              fontSize="12"
            >
              {String(tick.day).padStart(2, "0")}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
