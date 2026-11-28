"""Dashboard interativo para análise do Tesouro Direto e fundos brasileiros."""
from __future__ import annotations

from datetime import date, timedelta
import warnings

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

warnings.filterwarnings("ignore", category=FutureWarning)

st.set_page_config(page_title="Radar de Investimentos | Tesouro Direto", page_icon="📈", layout="wide")

st.markdown("""
<style>
.block-container {padding-top: 1.5rem; padding-bottom: 2rem;}
[data-testid="stMetric"] {background: #111d32; border: 1px solid #263854; padding: 16px; border-radius: 12px;}
[data-testid="stSidebar"] {background: #101a2b;}
.small-muted {color:#9aa9bd;font-size:0.85rem;}
</style>
""", unsafe_allow_html=True)

@st.cache_data(ttl=3600, show_spinner=False)
def carregar_ofertas():
    import tesouro_direto_br as td
    dados = td.busca_tesouro_direto(tipo="taxa", agrupar=True).reset_index()
    dados["Data Base"] = pd.to_datetime(dados["Data Base"], errors="coerce")
    dados["Data Vencimento"] = pd.to_datetime(dados["Data Vencimento"], errors="coerce")
    for col in dados.columns:
        if any(x in str(col).lower() for x in ["taxa", "pu "]):
            dados[col] = pd.to_numeric(dados[col], errors="coerce")
    return dados.dropna(subset=["Data Base", "Tipo Titulo", "Data Vencimento"])

@st.cache_data(ttl=3600, show_spinner=False)
def carregar_historico():
    import tesouro_direto_br as td
    dados = td.busca_tesouro_direto(tipo="taxa", agrupar=True).reset_index()
    dados["Data Base"] = pd.to_datetime(dados["Data Base"], errors="coerce")
    dados["Data Vencimento"] = pd.to_datetime(dados["Data Vencimento"], errors="coerce")
    for col in dados.columns:
        if any(x in str(col).lower() for x in ["taxa", "pu "]):
            dados[col] = pd.to_numeric(dados[col], errors="coerce")
    return dados.dropna(subset=["Data Base", "Tipo Titulo", "Data Vencimento"])


def brl(v):
    return f"R$ {v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def pct(v):
    return f"{v:.2f}%".replace(".", ",")


def coluna(df, alternativas):
    for nome in alternativas:
        if nome in df.columns:
            return nome
    return None

st.title("Radar de Investimentos")
st.caption("Análise gráfica do Tesouro Direto integrada à biblioteca comparar_fundos_br")

with st.sidebar:
    st.header("Painel de controle")
    pagina = st.radio("Módulo", ["Visão geral", "Comparador de títulos", "Histórico de taxas", "Simulador de investimento", "Análise de fundos"])
    st.divider()
    st.caption("Dados públicos. As taxas e preços variam ao longo do pregão e podem sofrer atualização pelo Tesouro Nacional.")

try:
    with st.spinner("Consultando dados públicos do Tesouro Direto..."):
        ofertas = carregar_ofertas()
except Exception as exc:
    st.error("Não foi possível consultar os dados do Tesouro Direto agora.")
    st.exception(exc)
    st.info("Verifique a conexão com a internet e se a dependência tesouro-direto-br está instalada.")
    st.stop()

ultima_data = ofertas["Data Base"].max()
atual = ofertas[ofertas["Data Base"] == ultima_data].copy()
atual = atual.sort_values(["Tipo Titulo", "Data Vencimento"])

if pagina == "Visão geral":
    st.subheader("Mercado de títulos públicos")
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Data-base", ultima_data.strftime("%d/%m/%Y"))
    c2.metric("Títulos ofertados", f"{len(atual):,}".replace(",", "."))
    c3.metric("Tipos de título", str(atual["Tipo Titulo"].nunique()))
    taxa_col = coluna(atual, ["Taxa Compra Manha", "Taxa Venda Manha"])
    c4.metric("Maior taxa exibida", pct(atual[taxa_col].max()) if taxa_col and atual[taxa_col].notna().any() else "—")

    st.markdown("#### Ofertas disponíveis na última data-base")
    filtro = st.multiselect("Filtrar indexadores", sorted(atual["Tipo Titulo"].dropna().unique()), default=sorted(atual["Tipo Titulo"].dropna().unique()))
    tabela = atual[atual["Tipo Titulo"].isin(filtro)].copy()
    tabela["Vencimento"] = tabela["Data Vencimento"].dt.strftime("%d/%m/%Y")
    campos = ["Tipo Titulo", "Vencimento"] + [c for c in ["Taxa Compra Manha", "Taxa Venda Manha", "PU Compra Manha", "PU Venda Manha", "PU Base Manha"] if c in tabela.columns]
    st.dataframe(tabela[campos].rename(columns={"Tipo Titulo":"Título"}), use_container_width=True, hide_index=True)

    if taxa_col:
        fig = px.bar(tabela, x="Data Vencimento", y=taxa_col, color="Tipo Titulo", barmode="group", title="Taxas por vencimento — última data-base", labels={"Data Vencimento":"Vencimento", taxa_col:"Taxa (% a.a.)", "Tipo Titulo":"Título"})
        fig.update_layout(legend_title_text="Título", hovermode="x unified")
        st.plotly_chart(fig, use_container_width=True)
    st.download_button("Baixar ofertas em CSV", tabela.to_csv(index=False).encode("utf-8-sig"), file_name="ofertas_tesouro_direto.csv", mime="text/csv")

elif pagina == "Comparador de títulos":
    st.subheader("Compare taxas, preços e vencimentos")
    nomes = sorted(atual["Tipo Titulo"].dropna().unique())
    escolhidos = st.multiselect("Selecione os títulos", nomes, default=nomes[:min(3, len(nomes))])
    base = atual[atual["Tipo Titulo"].isin(escolhidos)].copy()
    if base.empty:
        st.warning("Selecione pelo menos um título.")
    else:
        taxa = coluna(base, ["Taxa Compra Manha", "Taxa Venda Manha"])
        preco = coluna(base, ["PU Compra Manha", "PU Venda Manha"])
        if taxa:
            fig = px.line(base.sort_values("Data Vencimento"), x="Data Vencimento", y=taxa, color="Tipo Titulo", markers=True, title="Taxa anual por vencimento", labels={taxa:"Taxa (% a.a.)", "Data Vencimento":"Vencimento", "Tipo Titulo":"Título"})
            st.plotly_chart(fig, use_container_width=True)
        if preco:
            fig2 = px.bar(base, x="Data Vencimento", y=preco, color="Tipo Titulo", barmode="group", title="Preço unitário de compra por vencimento", labels={preco:"Preço unitário (R$)", "Data Vencimento":"Vencimento"})
            st.plotly_chart(fig2, use_container_width=True)
        st.dataframe(base, use_container_width=True, hide_index=True)

elif pagina == "Histórico de taxas":
    st.subheader("Evolução histórica das taxas")
    hist = carregar_historico()
    tipos = sorted(hist["Tipo Titulo"].dropna().unique())
    tipo = st.selectbox("Tipo de título", tipos)
    subset = hist[hist["Tipo Titulo"] == tipo].copy()
    vencs = sorted(subset["Data Vencimento"].dropna().unique())
    venc = st.selectbox("Vencimento", vencs, format_func=lambda x: pd.Timestamp(x).strftime("%d/%m/%Y"))
    subset = subset[subset["Data Vencimento"] == venc].sort_values("Data Base")
    inicio = st.date_input("A partir de", value=max(subset["Data Base"].min().date(), date.today()-timedelta(days=365)))
    subset = subset[subset["Data Base"] >= pd.Timestamp(inicio)]
    metricas = [c for c in ["Taxa Compra Manha", "Taxa Venda Manha", "PU Compra Manha", "PU Venda Manha", "PU Base Manha"] if c in subset.columns]
    metric = st.selectbox("Indicador", metricas, index=0 if metricas else None) if metricas else None
    if metric:
        fig = px.line(subset, x="Data Base", y=metric, markers=False, title=f"{metric} — {tipo} — vencimento {pd.Timestamp(venc).strftime('%d/%m/%Y')}")
        fig.update_layout(yaxis_title=metric, xaxis_title="Data-base")
        st.plotly_chart(fig, use_container_width=True)
        st.dataframe(subset[["Data Base", metric]].tail(30), use_container_width=True, hide_index=True)
        st.download_button("Baixar série histórica CSV", subset.to_csv(index=False).encode("utf-8-sig"), file_name="historico_tesouro.csv", mime="text/csv")
    else:
        st.warning("Não há indicador histórico disponível para essa seleção.")

elif pagina == "Simulador de investimento":
    st.subheader("Simulação com marcação a mercado")
    st.caption("A simulação abaixo usa a biblioteca tesouro-direto-br para reconstruir a evolução histórica de uma aplicação. Não representa promessa de retorno futuro.")
    tipos = sorted(atual["Tipo Titulo"].dropna().unique())
    tipo = st.selectbox("Título", tipos)
    opcoes = atual[atual["Tipo Titulo"] == tipo].sort_values("Data Vencimento")
    vencimento = st.selectbox("Vencimento", opcoes["Data Vencimento"].dropna().unique(), format_func=lambda x: pd.Timestamp(x).strftime("%d/%m/%Y"))
    data_aplicacao = st.date_input("Data hipotética da aplicação", value=date(2024, 1, 2), max_value=ultima_data.date())
    valor = st.number_input("Valor aplicado (R$)", min_value=100.0, value=10000.0, step=500.0)
    # A quantidade é calculada pelo PU histórico da data de aplicação, não pelo preço atual.
    hist_sim = carregar_historico()
    pu_col = coluna(hist_sim, ["PU Compra Manha", "PU Base Manha"])
    serie_preco = hist_sim[(hist_sim["Tipo Titulo"] == tipo) & (hist_sim["Data Vencimento"] == pd.Timestamp(vencimento))].copy()
    serie_preco = serie_preco[serie_preco["Data Base"] <= pd.Timestamp(data_aplicacao)].sort_values("Data Base")
    pu = float(serie_preco.iloc[-1][pu_col]) if pu_col and not serie_preco.empty and pd.notna(serie_preco.iloc[-1][pu_col]) else None
    data_pu = serie_preco.iloc[-1]["Data Base"].strftime("%d/%m/%Y") if pu is not None else None
    st.write(f"PU de compra usado: **{brl(pu)}** (data-base {data_pu})" if pu else "Não há PU histórico anterior ou igual à data escolhida; selecione outra data ou título.")
    if st.button("Calcular evolução histórica", type="primary"):
        try:
            import tesouro_direto_br as td
            qtd = valor / pu if pu and pu > 0 else None
            if qtd is None:
                st.error("Não foi possível obter preço unitário para esse título.")
            else:
                carteira = td.Carteira(td.Titulo())
                carteira.add(td.Titulo(tipo, pd.Timestamp(vencimento).strftime("%Y-%m-%d"), data_aplicacao.strftime("%Y-%m-%d"), qtd))
                with st.spinner("Calculando marcação a mercado e custos..."):
                    serie = td.calcula_retorno_carteira(carteira)
                    retorno, por_titulo = td.calcula_mtm_carteira(serie)
                st.metric("Retorno acumulado calculado", pct(float(retorno.iloc[-1]) * 100))
                if "Rentabilidade Acumulada" in serie.columns:
                    fig = px.line(serie, y="Rentabilidade Acumulada", title="Rentabilidade acumulada da aplicação")
                    fig.update_yaxes(tickformat=".1%")
                    st.plotly_chart(fig, use_container_width=True)
                st.dataframe(serie.tail(20), use_container_width=True)
                st.download_button("Baixar simulação CSV", serie.to_csv().encode("utf-8-sig"), file_name="simulacao_tesouro.csv", mime="text/csv")
                st.info("A simulação histórica depende da disponibilidade de cotações na data de aplicação e utiliza as premissas de custos da biblioteca.")
        except Exception as exc:
            st.error("A simulação não foi concluída. Confira a data de aplicação e a disponibilidade de histórico do título.")
            st.exception(exc)

elif pagina == "Análise de fundos":
    st.subheader("Módulo de fundos — biblioteca original")
    st.markdown("O repositório já oferece coleta de informes diários da CVM, cadastro de fundos, cálculo de risco/retorno e comparação com benchmarks. A coleta pode ser pesada; por isso, a execução fica sob demanda.")
    c1, c2 = st.columns(2)
    ano_ini = c1.number_input("Ano inicial", min_value=2010, max_value=date.today().year, value=date.today().year-1)
    ano_fim = c2.number_input("Ano final", min_value=int(ano_ini), max_value=date.today().year, value=date.today().year)
    try:
        import comparar_fundos_br as comp_classes
        classes_disponiveis = ["Todas"] + comp_classes.get_classes()
    except Exception:
        classes_disponiveis = ["Todas"]
    classe = st.selectbox("Classe CVM", classes_disponiveis)
    if st.button("Carregar fundos da CVM", type="primary"):
        try:
            import comparar_fundos_br as comp
            with st.spinner("Baixando informes diários e cadastro da CVM; pode levar alguns minutos..."):
                cadastro = comp.get_cadastro_fundos(classe=comp.get_classes() if classe == "Todas" else [classe], output_format="pandas")
                diarios = comp.fundosbr(anos=range(int(ano_ini), int(ano_fim)+1), output_format="pandas")
                completo = comp.mesclar_bases(cadastro, diarios)
            st.success(f"Bases carregadas: {len(completo):,} registros")
            st.dataframe(completo.head(500), use_container_width=True, hide_index=True)
            st.download_button("Baixar base consolidada CSV", completo.to_csv(index=False).encode("utf-8-sig"), file_name="fundos_cvm.csv", mime="text/csv")
        except Exception as exc:
            st.error("Não foi possível carregar a base da CVM.")
            st.exception(exc)

st.divider()
st.markdown('<p class="small-muted">Fontes: Tesouro Transparente / Tesouro Direto e CVM, conforme disponibilidade das bibliotecas utilizadas. Ferramenta de estudo; não constitui recomendação individual de investimento.</p>', unsafe_allow_html=True)
