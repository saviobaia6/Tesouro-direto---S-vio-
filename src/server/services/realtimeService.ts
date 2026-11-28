import { logEvent } from "../logger.ts";
import { TESOURO_TRANSPARENTE_CSV_URL } from "./tesouroService.ts";

export interface SourceRealtimeCheck {
  id: string;
  nome: string;
  url: string;
  online: boolean;
  httpStatus: number | null;
  latencyMs: number;
  cadencia: "Tempo Real (Intraday)" | "Diário (Dia Útil)" | "Semanal / Mensal";
  isIntradayRealTime: boolean;
  ultimaDataOuHoraRemota: string | null;
  resumoDadoAoVivo: string;
  observacao: string;
}

export interface RealtimeVerificationReport {
  checkedAt: string;
  internetOnline: boolean;
  resumoTempoReal: string;
  ptaxIntraday: {
    compra: number | null;
    venda: number | null;
    dataHora: string | null;
  };
  focusMercado: Array<{
    indicador: string;
    anoReferencia: string;
    mediana: number;
    dataPublicacao: string;
  }>;
  fontes: SourceRealtimeCheck[];
}

async function timedFetch(
  url: string,
  init?: RequestInit,
  timeoutMs = 10_000
): Promise<{ ok: boolean; status: number | null; latencyMs: number; res?: Response; error?: string }> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent": "RadarDeInvestimentos/2.0 (verificacao-tempo-real)",
        ...(init?.headers ?? {}),
      },
    });
    const latencyMs = Math.round(performance.now() - start);
    return { ok: res.ok, status: res.status, latencyMs, res };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: false,
      status: null,
      latencyMs,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function formatUsDate(d: Date): string {
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${mm}-${dd}-${yyyy}`;
}

export async function verifyInternetAndRealtime(): Promise<RealtimeVerificationReport> {
  logEvent("info", "realtime", "Executando verificação direta de acesso à internet e tempo real");

  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);

  const ptaxTodayUrl = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='${formatUsDate(
    today
  )}'&$format=json`;
  const ptaxFallbackUrl = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='${formatUsDate(
    yesterday
  )}'&$format=json`;

  const focusUrl =
    "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?$top=12&$filter=Indicador%20eq%20'IPCA'%20or%20Indicador%20eq%20'Selic'&$orderby=Data%20desc&$format=json";
  const brasilApiUrl = "https://brasilapi.com.br/api/taxas/v1";
  const ckanMetaUrl =
    "https://www.tesourotransparente.gov.br/ckan/api/3/action/resource_show?id=796d2059-14e9-44e3-80c9-2d9e30b405c1";
  const cvmCadUrl = "https://dados.cvm.gov.br/dados/FI/CAD/DADOS/cad_fi.csv";
  const bcbSgs12Url = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/5?formato=json";

  const [ptaxProbe, focusProbe, brasilProbe, tesouroProbe, cvmProbe, sgsProbe] = await Promise.all([
    timedFetch(ptaxTodayUrl),
    timedFetch(focusUrl),
    timedFetch(brasilApiUrl),
    timedFetch(ckanMetaUrl),
    timedFetch(cvmCadUrl, { method: "HEAD" }),
    timedFetch(bcbSgs12Url),
  ]);

  // 1. PTAX Intraday
  let ptaxCompra: number | null = null;
  let ptaxVenda: number | null = null;
  let ptaxDataHora: string | null = null;
  let ptaxFinalStatus = ptaxProbe.status;
  let ptaxFinalLatency = ptaxProbe.latencyMs;

  if (ptaxProbe.ok && ptaxProbe.res) {
    const json = (await ptaxProbe.res.json().catch(() => null)) as {
      value?: Array<{ cotacaoCompra: number; cotacaoVenda: number; dataHoraCotacao: string }>;
    } | null;
    const list = json?.value ?? [];
    if (list.length > 0) {
      const last = list[list.length - 1];
      ptaxCompra = last.cotacaoCompra;
      ptaxVenda = last.cotacaoVenda;
      ptaxDataHora = last.dataHoraCotacao;
    } else {
      // Se ainda não houve boletim hoje (fim de semana/antes das 10h BRT), consulta dia anterior
      const fb = await timedFetch(ptaxFallbackUrl);
      ptaxFinalStatus = fb.status;
      ptaxFinalLatency = fb.latencyMs;
      if (fb.ok && fb.res) {
        const fbJson = (await fb.res.json().catch(() => null)) as {
          value?: Array<{ cotacaoCompra: number; cotacaoVenda: number; dataHoraCotacao: string }>;
        } | null;
        const fbList = fbJson?.value ?? [];
        if (fbList.length > 0) {
          const last = fbList[fbList.length - 1];
          ptaxCompra = last.cotacaoCompra;
          ptaxVenda = last.cotacaoVenda;
          ptaxDataHora = last.dataHoraCotacao;
        }
      }
    }
  }

  // 2. Focus Mercado (BCB Olinda)
  const focusMercado: RealtimeVerificationReport["focusMercado"] = [];
  if (focusProbe.ok && focusProbe.res) {
    const json = (await focusProbe.res.json().catch(() => null)) as {
      value?: Array<{ Indicador: string; DataReferencia: string; Mediana: number; Data: string }>;
    } | null;
    const seen = new Set<string>();
    for (const row of json?.value ?? []) {
      const k = `${row.Indicador}-${row.DataReferencia}`;
      if (seen.has(k)) continue;
      seen.add(k);
      focusMercado.push({
        indicador: row.Indicador,
        anoReferencia: row.DataReferencia,
        mediana: Number(row.Mediana.toFixed(2)),
        dataPublicacao: row.Data,
      });
      if (focusMercado.length >= 6) break;
    }
  }

  // 3. BrasilAPI Taxas
  let brasilSummary = brasilProbe.error || "Indisponível";
  if (brasilProbe.ok && brasilProbe.res) {
    const arr = (await brasilProbe.res.json().catch(() => [])) as Array<{ nome: string; valor: number }>;
    if (Array.isArray(arr) && arr.length > 0) {
      brasilSummary = arr.map((t) => `${t.nome}: ${t.valor}%`).join(" · ");
    }
  }

  // 4. Tesouro Transparente CKAN metadata
  let tesouroLastMod: string | null = null;
  let tesouroSummary = tesouroProbe.error || "Indisponível";
  if (tesouroProbe.ok && tesouroProbe.res) {
    const json = (await tesouroProbe.res.json().catch(() => null)) as {
      result?: { last_modified?: string; metadata_modified?: string; size?: string };
    } | null;
    tesouroLastMod = json?.result?.last_modified ?? json?.result?.metadata_modified ?? null;
    const sizeMb = json?.result?.size ? (Number(json.result.size) / (1024 * 1024)).toFixed(1) : null;
    tesouroSummary = sizeMb
      ? `Arquivo oficial ativo (${sizeMb} MB)`
      : "Recurso CKAN acessível";
  }

  // 5. CVM HEAD
  let cvmLastMod: string | null = null;
  let cvmSummary = cvmProbe.error || "Indisponível";
  if (cvmProbe.ok && cvmProbe.res) {
    cvmLastMod = cvmProbe.res.headers.get("last-modified");
    const len = cvmProbe.res.headers.get("content-length");
    cvmSummary = len
      ? `Cadastro CVM online (${(Number(len) / (1024 * 1024)).toFixed(1)} MB)`
      : "Cadastro CVM acessível";
  }

  // 6. BCB SGS CDI
  let sgsLastDate: string | null = null;
  let sgsSummary = sgsProbe.error || "Indisponível";
  if (sgsProbe.ok && sgsProbe.res) {
    const arr = (await sgsProbe.res.json().catch(() => [])) as Array<{ data: string; valor: string }>;
    if (arr.length > 0) {
      const last = arr[arr.length - 1];
      sgsLastDate = last.data;
      const annual = ((Math.pow(1 + Number(last.valor) / 100, 252) - 1) * 100).toFixed(2);
      sgsSummary = `CDI diário ${last.valor}% (${annual}% a.a.) em ${last.data}`;
    }
  }

  const fontes: SourceRealtimeCheck[] = [
    {
      id: "bcb_ptax",
      nome: "Banco Central — PTAX Intraday (Olinda)",
      url: "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/",
      online: ptaxProbe.ok,
      httpStatus: ptaxFinalStatus,
      latencyMs: ptaxFinalLatency,
      cadencia: "Tempo Real (Intraday)",
      isIntradayRealTime: true,
      ultimaDataOuHoraRemota: ptaxDataHora,
      resumoDadoAoVivo:
        ptaxVenda !== null
          ? `Compra R$ ${ptaxCompra?.toFixed(4)} · Venda R$ ${ptaxVenda.toFixed(4)}`
          : "Sem boletim intraday no momento",
      observacao:
        "Boletins oficiais publicados ao longo do pregão (10h, 11h, 12h e 13h BRT) diretamente pelo BC.",
    },
    {
      id: "bcb_sgs",
      nome: "Banco Central — API SGS (CDI / Selic / IPCA)",
      url: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados",
      online: sgsProbe.ok,
      httpStatus: sgsProbe.status,
      latencyMs: sgsProbe.latencyMs,
      cadencia: "Diário (Dia Útil)",
      isIntradayRealTime: false,
      ultimaDataOuHoraRemota: sgsLastDate,
      resumoDadoAoVivo: sgsSummary,
      observacao: "CDI e Selic over são divulgados após o fechamento de cada dia útil bancário.",
    },
    {
      id: "brasilapi_taxas",
      nome: "BrasilAPI — Taxas de Referência (Selic/CDI/IPCA)",
      url: brasilApiUrl,
      online: brasilProbe.ok,
      httpStatus: brasilProbe.status,
      latencyMs: brasilProbe.latencyMs,
      cadencia: "Diário (Dia Útil)",
      isIntradayRealTime: false,
      ultimaDataOuHoraRemota: new Date().toISOString().slice(0, 10),
      resumoDadoAoVivo: brasilSummary,
      observacao: "Consulta JSON direta sem cache local para conferência cruzada das taxas.",
    },
    {
      id: "tesouro_ckan",
      nome: "Tesouro Transparente — Preços e Taxas (CKAN)",
      url: TESOURO_TRANSPARENTE_CSV_URL,
      online: tesouroProbe.ok,
      httpStatus: tesouroProbe.status,
      latencyMs: tesouroProbe.latencyMs,
      cadencia: "Diário (Dia Útil)",
      isIntradayRealTime: false,
      ultimaDataOuHoraRemota: tesouroLastMod,
      resumoDadoAoVivo: tesouroSummary,
      observacao:
        "O portal oficial publica os arquivos abertos do Tesouro Direto uma vez ao dia útil (sem feed tick-a-tick de bolsa).",
    },
    {
      id: "bcb_focus",
      nome: "Banco Central — Boletim Focus (Expectativas)",
      url: "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/",
      online: focusProbe.ok,
      httpStatus: focusProbe.status,
      latencyMs: focusProbe.latencyMs,
      cadencia: "Semanal / Mensal",
      isIntradayRealTime: false,
      ultimaDataOuHoraRemota: focusMercado[0]?.dataPublicacao ?? null,
      resumoDadoAoVivo:
        focusMercado.length > 0
          ? `${focusMercado[0].indicador} ${focusMercado[0].anoReferencia}: ${focusMercado[0].mediana}%`
          : "Indisponível",
      observacao: "Medianas oficiais de mercado coletadas pelo BC.",
    },
    {
      id: "cvm_dados",
      nome: "CVM Dados Abertos — Cadastro e Cotas FI",
      url: cvmCadUrl,
      online: cvmProbe.ok,
      httpStatus: cvmProbe.status,
      latencyMs: cvmProbe.latencyMs,
      cadencia: "Diário (Dia Útil)",
      isIntradayRealTime: false,
      ultimaDataOuHoraRemota: cvmLastMod,
      resumoDadoAoVivo: cvmSummary,
      observacao: "Fundos brasileiros divulgam valor da cota em D+1/D+2 úteis conforme regulamento CVM.",
    },
  ];

  const onlineCount = fontes.filter((f) => f.online).length;
  const internetOnline = onlineCount > 0;

  return {
    checkedAt: new Date().toISOString(),
    internetOnline,
    resumoTempoReal: internetOnline
      ? `Conexão à internet ativa (${onlineCount}/${fontes.length} fontes oficiais responderam ao vivo). PTAX opera em tempo real intraday; Tesouro Transparente, CDI/Selic e CVM publicam atualização oficial diária por dia útil.`
      : "Sem resposta das fontes externas no momento; operando sobre cache local em disco.",
    ptaxIntraday: {
      compra: ptaxCompra,
      venda: ptaxVenda,
      dataHora: ptaxDataHora,
    },
    focusMercado,
    fontes,
  };
}
