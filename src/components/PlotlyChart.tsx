import { Download } from "lucide-react";
import Plotly, { type Config, type Data, type Layout } from "plotly.js-dist-min";
import { useEffect, useRef } from "react";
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

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const mergedLayout: Partial<Layout> = {
      paper_bgcolor: "#111C31",
      plot_bgcolor: "#111C31",
      font: {
        family: "DM Sans, system-ui, sans-serif",
        color: "#CBD5E1",
        size: 12,
      },
      margin: { t: 28, r: 20, b: 48, l: 64 },
      hovermode: "x unified",
      hoverlabel: {
        bgcolor: "#0A111F",
        bordercolor: "#D6A84B",
        font: { color: "#FFFFFF", family: "JetBrains Mono, monospace", size: 12 },
      },
      legend: {
        orientation: "h",
        yanchor: "bottom",
        y: 1.02,
        xanchor: "left",
        x: 0,
        font: { color: "#CBD5E1", size: 12 },
      },
      xaxis: {
        gridcolor: "#1E2E4A",
        zerolinecolor: "#1E2E4A",
        tickfont: { family: "JetBrains Mono, monospace", size: 12, color: "#94A3B8" },
      },
      yaxis: {
        gridcolor: "#1E2E4A",
        zerolinecolor: "#1E2E4A",
        tickfont: { family: "JetBrains Mono, monospace", size: 12, color: "#94A3B8" },
      },
      ...layout,
      height,
    };

    const config: Partial<Config> = {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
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
  }, [data, layout, height]);

  return (
    <section
      aria-label={title}
      className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="heading-section text-base font-bold text-[#F1F5F9]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-[#94A3B8]">{subtitle}</p>}
        </div>
        {csvExport && csvExport.rows.length > 0 && (
          <button
            type="button"
            onClick={() => downloadCsv(csvExport.filename, csvExport.headers, csvExport.rows)}
            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-1.5 text-xs font-semibold text-[#CBD5E1] transition-colors hover:border-[#D6A84B] hover:text-white"
          >
            <Download className="h-3.5 w-3.5 text-[#D6A84B]" />
            Exportar CSV
          </button>
        )}
      </div>

      {data.length === 0 && emptyMessage ? (
        <div
          className="flex items-center justify-center rounded-lg border border-dashed border-[#1E2E4A] bg-[#0A111F]/60 px-4 py-8 text-center text-xs text-[#94A3B8]"
          style={{ minHeight: `${Math.min(height, 220)}px` }}
        >
          {emptyMessage}
        </div>
      ) : null}

      <div
        ref={containerRef}
        role="img"
        aria-label={`Gráfico: ${title}`}
        className={data.length === 0 && emptyMessage ? "hidden" : "w-full"}
        style={{ minHeight: data.length === 0 && emptyMessage ? undefined : `${height}px` }}
      />

      {(source || updatedAt) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#1E2E4A] pt-2.5 text-xs text-[#94A3B8]">
          <span>{source ? `Fonte: ${source} · SAVIO CDI` : "SAVIO CDI"}</span>
          {updatedAt && (
            <span className="font-mono tabular-nums">Atualizado em {fmtDateTime(updatedAt)}</span>
          )}
        </div>
      )}
    </section>
  );
}
