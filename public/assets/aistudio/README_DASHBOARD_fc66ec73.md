# Radar de Investimentos — Dashboard

Este dashboard foi acrescentado ao repositório `comparar_fundos_br` sem alterar a API central da biblioteca.

## O que oferece

- **Visão geral:** ofertas mais recentes, taxas e preços de compra/venda, tabela exportável e gráfico por vencimento.
- **Comparador:** comparação visual entre Tesouro Selic, IPCA+, Prefixado e demais modalidades disponibilizadas pela fonte.
- **Histórico:** série histórica de taxas e preços por tipo de título e vencimento.
- **Simulador:** usa `tesouro_direto_br` para montar uma carteira hipotética e calcular marcação a mercado histórica.
- **Fundos:** aciona a coleta original de cadastro e informes diários da CVM sob demanda.

## Instalação

Requer Python 3.12 ou 3.13, conforme `pyproject.toml` do projeto.

```bash
pip install -r requirements.txt
```

Ou, com Poetry:

```bash
poetry install --with dashboard
```

## Executar

Na raiz do repositório:

```bash
streamlit run app.py
```

O navegador abrirá o painel local. É necessária conexão com a internet para atualizar os dados do Tesouro Direto e da CVM.

## Observações metodológicas

- As taxas e preços exibidos são os dados publicados na data-base mais recente retornada pela biblioteca `tesouro_direto_br`.
- O histórico é limitado ao período e à cobertura disponibilizados pela fonte.
- A simulação é histórica e baseada nas rotinas da biblioteca `tesouro_direto_br`; não é projeção de retorno futuro nem recomendação de investimento.
- Os dados do Tesouro Direto podem variar ao longo do dia. A data-base é exibida no painel.
