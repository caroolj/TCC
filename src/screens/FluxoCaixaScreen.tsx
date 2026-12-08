import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCarregar } from '../hooks/useCarregar';
import {
  LIMITE_FLUXO, gerarEntradasPedidosEntregues, listarDespesasFixas, listarFluxo, listarPedidosEntreguesSemEntrada,
  resumoFluxo, totaisFluxo,
} from '../services/fluxoCaixaService';
import { mensagemErro } from '../services/rpc';
import { EstadoTela } from '../components/encomendas/EstadoTela';
import { Banner, useAviso } from '../components/encomendas/Banner';
import { E } from '../components/encomendas/estilos';
import { MovimentacaoModal, ModoMovimentacao } from '../components/caixa/MovimentacaoModal';
import { AnularModal } from '../components/caixa/AnularModal';
import { CampoData } from '../components/caixa/CampoData';
import { DetalheMovimentacaoModal } from '../components/caixa/DetalheMovimentacaoModal';
import { CompraInsumoModal } from '../components/caixa/CompraInsumoModal';
import { PagarCustoFixoModal } from '../components/caixa/PagarCustoFixoModal';
import { DespesasFixasCard } from '../components/caixa/DespesasFixasCard';
import { PedidosSemEntradaCard } from '../components/caixa/PedidosSemEntradaCard';
import {
  CATEGORIAS_FILTRO, COR_ORIGEM, PRESETS, PresetPeriodo, ROTULO_CATEGORIA, ROTULO_ORIGEM,
  competenciaDe, ehEstorno, formatarPeriodo, periodoPreset, rotuloMovimento, validarPeriodoPersonalizado,
} from '../lib/fluxoCaixa';
import { TEXTO_FLUXO } from '../lib/textosFinanceiros';
import { formatarDataHora, rotuloForma } from '../lib/encomendas';
import { formatarMoeda } from '../lib/custo';
import { DespesaFixaMes, FiltroNatureza, FluxoItem } from '../types/fluxoCaixa';

const NATUREZAS: { valor: FiltroNatureza; rotulo: string }[] = [
  { valor: 'todas', rotulo: 'Tudo' }, { valor: 'entrada', rotulo: 'Entradas' }, { valor: 'saida', rotulo: 'Saídas' },
];

function Indicador({ titulo, valor, cor, icone }: { titulo: string; valor: string; cor: string; icone: string }) {
  return (
    <View style={[E.card, { flex: 1, marginHorizontal: 3, padding: 12, borderTopWidth: 3, borderTopColor: cor }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
        <Ionicons name={icone as any} size={14} color={cor} />
        <Text style={{ fontSize: 11, fontWeight: 'bold', color: '#7F8C8D', marginLeft: 4, flexShrink: 1 }}>{titulo}</Text>
      </View>
      <Text style={{ fontSize: 15, fontWeight: 'bold', color: cor }} numberOfLines={1} adjustsFontSizeToFit>{valor}</Text>
    </View>
  );
}

export default function FluxoCaixaScreen({ navigation }: any) {
  const hoje = new Date();
  const [preset, setPreset] = useState<PresetPeriodo>('mes');
  const [persIni, setPersIni] = useState<Date>(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
  const [persFim, setPersFim] = useState<Date>(hoje);
  const [persAplicado, setPersAplicado] = useState<{ inicio: Date; fim: Date }>({ inicio: persIni, fim: persFim });
  const [erroPeriodo, setErroPeriodo] = useState<string | null>(null);
  const [natureza, setNatureza] = useState<FiltroNatureza>('todas');
  const [categoria, setCategoria] = useState<string | null>(null);
  const [novo, setNovo] = useState<ModoMovimentacao | null>(null);
  const [compra, setCompra] = useState(false);
  const [mesFixas, setMesFixas] = useState<Date>(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
  const [pagarFixo, setPagarFixo] = useState<DespesaFixaMes | null>(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const [detalhe, setDetalhe] = useState<FluxoItem | null>(null);
  const [anular, setAnular] = useState<FluxoItem | null>(null);
  const { aviso, mostrar } = useAviso();

  const periodo = useMemo(() => periodoPreset(preset, new Date(), persAplicado), [preset, persAplicado]);

  const carregar = useCallback(async () => {
    const filtro = { inicio: periodo.inicio, fim: periodo.fim, natureza, categoria };
    // Os dois blocos abaixo dependem das migrations 08/09: se ainda não foram aplicadas, o resto da tela continua funcionando.
    const [lista, resumo, filtrado, fixas, semEntrada] = await Promise.all([
      listarFluxo(filtro), resumoFluxo(periodo.inicio, periodo.fim), totaisFluxo(filtro),
      listarDespesasFixas(competenciaDe(mesFixas)).catch(() => null),
      listarPedidosEntreguesSemEntrada().catch(() => null),
    ]);
    return { ...lista, resumo, filtrado, fixas, semEntrada };
  }, [periodo.inicio, periodo.fim, natureza, categoria, mesFixas]);
  const { dados, carregando, atualizando, erro, recarregar, puxar } = useCarregar(carregar);

  const aplicarPersonalizado = () => {
    const e = validarPeriodoPersonalizado(persIni, persFim);
    setErroPeriodo(e);
    if (!e) setPersAplicado({ inicio: persIni, fim: persFim });
  };

  const concluido = (msg: string) => { setNovo(null); setCompra(false); setPagarFixo(null); setAnular(null); setDetalhe(null); mostrar(msg); recarregar(); };
  const mudarMes = (d: number) => setMesFixas(m => new Date(m.getFullYear(), m.getMonth() + d, 1));
  const gerarEntradas = async () => {
    try {
      const g = await gerarEntradasPedidosEntregues();
      concluido(`${g.gerados} entrada(s) gerada(s) (${formatarMoeda(g.valorTotal)}).${g.ignorados > 0 ? ` ${g.ignorados} pedido(s) ignorado(s) por não terem total_venda ou data de entrega.` : ''}`);
    } catch (e) { mostrar(mensagemErro(e)); }
  };
  const r = dados?.resumo;
  const jaAnulados = new Set((dados?.itens ?? []).filter(ehEstorno).map(x => x.registro_id));

  return (
    <View style={E.container}>
      <ScrollView contentContainerStyle={E.scroll} refreshControl={<RefreshControl refreshing={atualizando} onRefresh={puxar} />}>
        <Text style={E.titulo}>Fluxo de Caixa</Text>
        <Text style={[E.subtitulo, { marginBottom: 14 }]}>{TEXTO_FLUXO.subtitulo}</Text>
        <Banner mensagem={aviso} />

        {/* Período */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row' }}>
            {PRESETS.map(p => (
              <TouchableOpacity key={p.valor} style={[E.chip, preset === p.valor && E.chipAtivo]} onPress={() => setPreset(p.valor)}>
                <Text style={[E.chipTexto, preset === p.valor && E.chipTextoAtivo]}>{p.rotulo}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
        {preset === 'personalizado' ? (
          <View style={E.card}>
            <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1, marginRight: 8 }}><Text style={E.label}>De</Text><CampoData valor={persIni} onChange={setPersIni} /></View>
              <View style={{ flex: 1 }}><Text style={E.label}>Até</Text><CampoData valor={persFim} onChange={setPersFim} /></View>
            </View>
            {erroPeriodo ? <Text style={[E.erroTexto, { marginTop: 6 }]}>{erroPeriodo}</Text> : null}
            <TouchableOpacity style={[E.botao, E.botaoAzul, { marginTop: 10 }]} onPress={aplicarPersonalizado}>
              <Text style={E.botaoTexto}>Aplicar período</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <Text style={[E.textoSuave, { marginVertical: 6 }]}>{periodo.rotulo}: {formatarPeriodo(periodo)}</Text>

        {/* Resumo superior */}
        <View style={{ flexDirection: 'row', marginHorizontal: -3 }}>
          <Indicador titulo={TEXTO_FLUXO.entradas} valor={r ? formatarMoeda(r.entradas) : '—'} cor="#16A085" icone="arrow-down-circle-outline" />
          <Indicador titulo={TEXTO_FLUXO.saidas} valor={r ? formatarMoeda(r.saidas) : '—'} cor="#C0392B" icone="arrow-up-circle-outline" />
          <Indicador titulo={TEXTO_FLUXO.saldo} valor={r ? formatarMoeda(r.saldo) : '—'} cor={r && r.saldo < 0 ? '#C0392B' : '#2C3E50'} icone="wallet-outline" />
        </View>
        <Text style={[E.textoSuave, { marginTop: 4 }]}>{TEXTO_FLUXO.formulaSaldo}</Text>
        <Text style={[E.textoSuave, { marginTop: 2 }]}>{TEXTO_FLUXO.avisoPresumida}</Text>
        {r ? (
          <Text style={[E.textoSuave, { marginTop: 2 }]}>
            Entradas: {TEXTO_FLUXO.rotuloPedidosPresumidos} {formatarMoeda(r.entradas_pedidos)} · {TEXTO_FLUXO.rotuloEncomendasRecebidas} {formatarMoeda(r.entradas_encomendas)} · manuais {formatarMoeda(r.entradas_manuais)}
          </Text>
        ) : null}
        {r ? (
          <Text style={[E.textoSuave, { marginTop: 2 }]}>
            Saídas: compras de insumos {formatarMoeda(r.saidas_compras)} · custos fixos {formatarMoeda(r.saidas_custos_fixos)} · devoluções {formatarMoeda(r.saidas_encomendas)} · manuais {formatarMoeda(r.saidas_manuais)}
          </Text>
        ) : null}
        <View style={E.aviso}><Text style={E.avisoTexto}>{TEXTO_FLUXO.naoELucro}</Text></View>

        {dados?.semEntrada && dados.semEntrada.length > 0 ? <PedidosSemEntradaCard itens={dados.semEntrada} onGerar={gerarEntradas} /> : null}
        {dados?.fixas ? (
          <DespesasFixasCard competencia={competenciaDe(mesFixas)} itens={dados.fixas}
            onMesAnterior={() => mudarMes(-1)} onProximoMes={() => mudarMes(1)} onPagar={setPagarFixo} />
        ) : null}

        {/* Filtros */}
        <View style={[E.chipRow, { marginTop: 12 }]}>
          {NATUREZAS.map(n => (
            <TouchableOpacity key={n.valor} style={[E.chip, natureza === n.valor && E.chipAtivo]} onPress={() => { setNatureza(n.valor); setCategoria(null); }}>
              <Text style={[E.chipTexto, natureza === n.valor && E.chipTextoAtivo]}>{n.rotulo}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row' }}>
            {CATEGORIAS_FILTRO(natureza).map(c => (
              <TouchableOpacity key={c.valor} style={[E.chip, categoria === c.valor && E.chipAtivo]} onPress={() => setCategoria(categoria === c.valor ? null : c.valor)}>
                <Text style={[E.chipTexto, categoria === c.valor && E.chipTextoAtivo]}>{c.rotulo}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
        {dados && (natureza !== 'todas' || categoria) ? (
          <Text style={[E.textoSuave, { marginBottom: 8 }]}>
            Filtro aplicado: entradas {formatarMoeda(dados.filtrado.entradas)} · saídas {formatarMoeda(dados.filtrado.saidas)} · saldo {formatarMoeda(dados.filtrado.saldo)} ({dados.filtrado.qtd_movimentos} mov.)
          </Text>
        ) : null}

        {/* Histórico */}
        <Text style={[E.cardTitulo, { marginTop: 8 }]}>Histórico de movimentações</Text>
        <EstadoTela carregando={carregando && !dados} erro={dados ? null : erro} onTentarNovamente={recarregar}
          vazio={!!dados && dados.itens.length === 0} textoVazio="Nenhuma movimentação com esses filtros neste período." icone="wallet-outline">
          {erro ? <Text style={[E.erroTexto, { marginBottom: 8 }]}>{erro}</Text> : null}
          {(dados?.itens ?? []).map(i => {
            const negativo = i.valor_assinado < 0;
            const cor = negativo ? '#C0392B' : '#16A085';
            return (
              <TouchableOpacity key={`${i.origem}-${i.movimento}-${i.registro_id}`} activeOpacity={0.7}
                style={[E.card, { borderLeftWidth: 4, borderLeftColor: cor }]} onPress={() => setDetalhe(i)}>
                <View style={E.linha}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
                    <View style={[E.badge, { backgroundColor: COR_ORIGEM[i.origem], marginRight: 6 }]}><Text style={E.badgeTexto}>{ROTULO_ORIGEM[i.origem]}</Text></View>
                    <View style={[E.badge, { backgroundColor: cor }]}><Text style={E.badgeTexto}>{rotuloMovimento(i)}</Text></View>
                  </View>
                  <Text style={{ fontSize: 16, fontWeight: 'bold', color: cor }}>{negativo ? '− ' : '+ '}{formatarMoeda(Math.abs(i.valor_assinado))}</Text>
                </View>
                <Text style={{ fontSize: 15, color: '#2C3E50', fontWeight: '600' }}>{i.descricao}</Text>
                <Text style={E.textoSuave}>
                  {ROTULO_CATEGORIA(i.categoria)}{i.forma ? ` · ${rotuloForma(i.forma)}` : ''} · {formatarDataHora(i.data_movimento)}
                </Text>
                {jaAnulados.has(i.registro_id) && !ehEstorno(i) ? <Text style={[E.textoSuave, { color: '#B9770E' }]}>Anulado — veja o estorno na lista.</Text> : null}
              </TouchableOpacity>
            );
          })}
          {dados?.truncado ? <Text style={[E.textoSuave, { textAlign: 'center' }]}>Mostrando as {LIMITE_FLUXO} movimentações mais recentes. Use os filtros para ver as demais.</Text> : null}
        </EstadoTela>
      </ScrollView>

      {menuAberto ? (
        <View style={{ position: 'absolute', right: 25, bottom: 100 }}>
          {([['compra', 'Compra de insumos', '#D35400'], ['fixo', 'Pagar custo fixo', '#34495E'], ['entrada', 'Entrada manual', '#27AE60'], ['saida', 'Saída manual', '#C0392B']] as const).map(([m, t, c]) => (
            <TouchableOpacity key={m} style={[E.botao, { backgroundColor: c, marginBottom: 8 }]}
              onPress={() => {
                setMenuAberto(false);
                if (m === 'compra') setCompra(true);
                else if (m === 'fixo') mostrar(dados?.fixas?.some(x => x.situacao === 'pendente')
                  ? 'Toque em "Pagar" ao lado do custo, no cartão "Despesas fixas do mês".'
                  : 'Não há custo fixo pendente neste mês. Cadastre custos em Financeiro ou mude o mês no cartão "Despesas fixas do mês".');
                else setNovo(m);
              }}>
              <Text style={E.botaoTexto}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      <TouchableOpacity style={E.fab} onPress={() => setMenuAberto(!menuAberto)} accessibilityLabel="Novo lançamento">
        <Ionicons name={menuAberto ? 'close' : 'add'} size={30} color="#FFF" />
      </TouchableOpacity>

      <DetalheMovimentacaoModal item={detalhe} jaAnulado={!!detalhe && jaAnulados.has(detalhe.registro_id)} onFechar={() => setDetalhe(null)}
        onAnular={i => { setDetalhe(null); setAnular(i); }}
        onVerEncomenda={id => { setDetalhe(null); navigation.navigate('EncomendaDetalhe', { id }); }} />
      <MovimentacaoModal modo={novo} onFechar={() => setNovo(null)} onConcluido={concluido} />
      <CompraInsumoModal visivel={compra} onFechar={() => setCompra(false)} onConcluido={concluido} />
      <PagarCustoFixoModal custo={pagarFixo} competencia={competenciaDe(mesFixas)} onFechar={() => setPagarFixo(null)} onConcluido={concluido} />
      <AnularModal item={anular} onFechar={() => setAnular(null)} onConcluido={concluido} />
    </View>
  );
}
