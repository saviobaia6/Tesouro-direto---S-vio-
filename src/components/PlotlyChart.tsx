import { Download } from "lucide-react";
import Plotly, { type Config, type Data, type Layout } from "plotly.js-dist-min";
import { useEffect, useRef, useState } from "react";
import { downloadCsv, fmtDateTime } from "../utils/formatters.ts";

// Padrão de Layout Plotly Fintech (Limpo, Responsivo e sem Poluição)
export const fintechLineLayout = (titulo?: string): Partial<Layout> => ({
  title: titulo ? { text: titulo, font: { color: "#F8FAFC", size: 14 } } : undefined,
  paper_bgcolor: "transparent",
  plot_bgcolor: "transparent",
  margin: { l: 8, r: 8, t: 28, b: 24 },
  showlegend: false,
  hovermode: "x unified" as const,
  hoverlabel: {
    bgcolor: "#1E293B",
    bordercolor: "#334155",
    font: { color: "#F8FAFC", family: "DM Sans, sans-serif", size: 12 },
  },
  xaxis: {
    showgrid: false,
    zeroline: false,
    color: "#94A3B8",
    tickfont: { size: 11, family: "JetBrains Mono, monospace" },
    fixedrange: true, // Evita zoom acidental ao rolar a tela no celular
  },
  yaxis: {
    showgrid: true,
    gridcolor: "rgba(148, 163, 184, 0.08)",
    zeroline: false,
    color: "#94A3B8",
    tickfont: { size: 11, family: "JetBrains Mono, monospace" },
    side: "right" as const, // Valores à direita ficam mais próximos do polegar
    fixedrange: true,
  },
});

export const fintechChartConfig: Partial<Config> = {
  responsive: true,
  displayModeBar: false, // Remove a barra de ferramentas técnica do Plotly
  displaylogo: false,
  scrollZoom: false,
  locale: "pt-BR",
};

// Configuração para Mini-Gráfico (Sparkline de 40px nos cards de Selic/CDI/IPCA)
export const sparklineLayout: Partial<Layout> = {
  paper_bgcolor: "transparent",
  plot_bgcolor: "transparent",
  margin: { l: 0, r: 0, t: 2, b: 2 },
  showlegend: false,
  hovermode: false,
  dragmode: false,
  xaxis: { visible: false, fixedrange: true },
  yaxis: { visible: false, fixedrange: true },
};

interface CsvExportConfig {
  filename: string;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
}

interface PlotlyChartProps {
  title: string;
  subtitle?: string;
  data: Data[];
  layout?: Partial<Layout>;
  height?: number;
  source?: string;
  updatedAt?: string | null;
  csvExport?: CsvExportConfig;
  emptyMessage?: string;
  sparkline?: boolean;
}

export function PlotlyChart({
  title,
  subtitle,
  data,
  layout,
  height = 360,
  source,
  updatedAt,
  csvExport,
  emptyMessage,
  sparkline = false,
}: PlotlyChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const effectiveHeight = sparkline ? (height || 40) : (isMobile ? Math.min(height, 275) : height);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const baseFintechLayout = sparkline
      ? { ...sparklineLayout }
      : {
          paper_bgcolor: "transparent",
          plot_bgcolor: "transparent",
          font: {
            family: "DM Sans, system-ui, sans-serif",
            color: "#F8FAFC",
            size: isMobile ? 11 : 12,
          },
          margin: isMobile ? { t: 24, r: 8, b: 32, l: 8 } : { t: 28, r: 16, b: 36, l: 16 },
          hovermode: "x unified" as const,
          dragmode: false,
          hoverlabel: {
            bgcolor: "#1E293B",
            bordercolor: "#334155",
            font: { color: "#F8FAFC", family: "JetBrains Mono, monospace", size: 12 },
          },
          legend: {
            orientation: "h" as const,
            yanchor: "bottom" as const,
            y: 1.02,
            xanchor: "left" as const,
            x: 0,
            font: { color: "#F8FAFC", size: isMobile ? 11 : 12 },
          },
          xaxis: {
            showgrid: false,
            zeroline: false,
            color: "#94A3B8",
            tickfont: { family: "JetBrains Mono, monospace", size: isMobile ? 11 : 12, color: "#94A3B8" },
            fixedrange: true,
          },
          yaxis: {
            showgrid: true,
            gridcolor: "rgba(148, 163, 184, 0.08)",
            zeroline: false,
            color: "#94A3B8",
            side: "right" as const,
            tickfont: { family: "JetBrains Mono, monospace", size: isMobile ? 11 : 12, color: "#94A3B8" },
            fixedrange: true,
          },
        };

    const mergedLayout: Partial<Layout> = {
      ...baseFintechLayout,
      ...layout,
      height: effectiveHeight,
    };

    const config: Partial<Config> = {
      ...fintechChartConfig,
    };

    let isDisposed = false;
    let isPlotReady = false;

    const tryResize = () => {
      if (isDisposed || !isPlotReady || !el.isConnected) return;
      if (el.getClientRects().length === 0 || el.clientWidth === 0 || el.clientHeight === 0) {
        return;
      }
      const plotEl = el as unknown as { _fullLayout?: unknown };
      if (!plotEl._fullLayout) return;

      try {
        void Promise.resolve(Plotly.Plots.resize(el)).catch(() => {
          // Ignore resize errors if element becomes hidden or unmounted mid-frame
        });
      } catch {
        // Ignore synchronous resize errors on transitional DOM states
      }
    };

    const observer = new ResizeObserver(() => {
      tryResize();
    });

    void Plotly.newPlot(el, data, mergedLayout, config)
      .then(() => {
        if (isDisposed) {
          try {
            Plotly.purge(el);
          } catch {
            // Ignore purge errors on unmounted element
          }
          return;
        }
        isPlotReady = true;
        observer.observe(el);
      })
      .catch(() => {
        // Ignore plot initialization errors if component unmounted
      });

    return () => {
      isDisposed = true;
      isPlotReady = false;
      observer.disconnect();
      try {
        Plotly.purge(el);
      } catch {
        // Ignore purge errors
      }
    };
  }, [data, layout, effectiveHeight, isMobile, sparkline]);

  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="heading-section text-base font-bold text-[#F8FAFC]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-[#94A3B8]">{subtitle}</p>}
        </div>
        {csvExport && csvExport.rows.length > 0 && (
          <button
            type="button"
            onClick={() => downloadCsv(csvExport.filename, csvExport.headers, csvExport.rows)}
            className="inline-flex min-h-[44px] sm:min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981] hover:text-[#10B981]"
          >
            <Download className="h-3.5 w-3.5 text-[#10B981]" />
            Exportar CSV
          </button>
        )}
      </div>

      {data.length === 0 && emptyMessage ? (
        <div
          className="flex items-center justify-center rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/60 px-4 py-8 text-center text-xs text-[#94A3B8]"
          style={{ minHeight: `${Math.min(effectiveHeight, 220)}px` }}
        >
          {emptyMessage}
        </div>
      ) : null}

      <div
        ref={containerRef}
        role="img"
        aria-label={`Gráfico: ${title}`}
        className={data.length === 0 && emptyMessage ? "hidden" : "w-full touch-pan-y"}
        style={{
          minHeight: data.length === 0 && emptyMessage ? undefined : `${effectiveHeight}px`,
        }}
      />

      {(source || updatedAt) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#334155] pt-2.5 text-xs text-[#94A3B8]">
          <span>{source ? `Fonte: ${source} · Sávio CDI` : "Sávio CDI"}</span>
          {updatedAt && (
            <span className="font-mono tabular-nums">Atualizado em {fmtDateTime(updatedAt)}</span>
          )}
        </div>
      )}
    </section>
  );
}

export interface SparklineProps {
  data: number[];
  color?: string;
  fillColor?: string;
  height?: number;
  className?: string;
}

export function FintechSparkline({
  data,
  color = "#10B981",
  fillColor = "rgba(16, 185, 129, 0.12)",
  height = 40,
  className = "",
}: SparklineProps) {
  const points = data.length > 1 ? data : data.length === 1 ? [data[0], data[0]] : [10, 10];
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 0.01;
  const paddingY = 4;
  const h = height - paddingY * 2;
  const w = 120;

  const coords = points.map((val, idx) => {
    const x = (idx / (points.length - 1 || 1)) * w;
    const y = paddingY + h - ((val - min) / range) * h;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const pathD = `M ${coords.join(" L ")}`;
  const areaD = `${pathD} L ${w},${height} L 0,${height} Z`;

  return (
    <div className={`w-full overflow-hidden ${className}`} style={{ height: `${height}px` }}>
      <svg
        viewBox={`0 0 ${w} ${height}`}
        className="w-full h-full"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={areaD} fill={fillColor} />
        <path d={pathD} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

