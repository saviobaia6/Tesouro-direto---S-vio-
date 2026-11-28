import { Download } from "lucide-react";
import Plotly, { type Config, type Data, type Layout } from "plotly.js-dist-min";
import { useEffect, useRef, useState } from "react";
import { downloadCsv, fmtDateTime } from "../utils/formatters.ts";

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

  const effectiveHeight = isMobile ? Math.min(height, 275) : height;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const mergedLayout: Partial<Layout> = {
      paper_bgcolor: "#1E293B",
      plot_bgcolor: "#1E293B",
      font: {
        family: "DM Sans, system-ui, sans-serif",
        color: "#F8FAFC",
        size: isMobile ? 11 : 12,
      },
      margin: isMobile ? { t: 24, r: 10, b: 38, l: 44 } : { t: 28, r: 20, b: 48, l: 64 },
      hovermode: isMobile ? "closest" : "x unified",
      dragmode: isMobile ? false : "zoom",
      hoverlabel: {
        bgcolor: "#0B1120",
        bordercolor: "#10B981",
        font: { color: "#F8FAFC", family: "JetBrains Mono, monospace", size: 12 },
      },
      legend: {
        orientation: "h",
        yanchor: "bottom",
        y: 1.02,
        xanchor: "left",
        x: 0,
        font: { color: "#F8FAFC", size: isMobile ? 11 : 12 },
      },
      xaxis: {
        gridcolor: "#334155",
        zerolinecolor: "#334155",
        tickfont: { family: "JetBrains Mono, monospace", size: isMobile ? 11 : 12, color: "#94A3B8" },
      },
      yaxis: {
        gridcolor: "#334155",
        zerolinecolor: "#334155",
        tickfont: { family: "JetBrains Mono, monospace", size: isMobile ? 11 : 12, color: "#94A3B8" },
      },
      ...layout,
      height: effectiveHeight,
    };

    const config: Partial<Config> = {
      responsive: true,
      displaylogo: false,
      displayModeBar: isMobile ? false : "hover",
      modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
      scrollZoom: false,
      locale: "pt-BR",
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
  }, [data, layout, effectiveHeight, isMobile]);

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
