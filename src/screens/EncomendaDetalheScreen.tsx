import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '../context/AuthContext';
import { useCarregar } from '../hooks/useCarregar';
import { alterarStatus, listarReceitas, obterEncomenda } from '../services/encomendasService';
import { ErroNegocio, mensagemErro } from '../services/rpc';
import { EstadoTela } from '../components/encomendas/EstadoTela';
import { Banner, useAviso } from '../components/encomendas/Banner';
import { SituacaoBadge, StatusBadge } from '../components/encomendas/StatusBadge';
import { Linha } from '../components/encomendas/ModalOperacao';
import {
  AnularLancamentoModal, CancelarModal, DesfazerEntregaModal, DevolucaoModal, EditarDadosModal,
  EditarItensModal, EncerrarPrevisaoModal, LancamentoAlvo, PagamentoModal, PrevisaoModal,
} from '../components/encomendas/OperacoesEncomenda';
import { E } from '../components/encomendas/estilos';
import {
  descreverEvento, formatarDataHora, proximoStatus, ROTULO_STATUS, rotuloForma, statusAnterior, uuidCurto,
} from '../lib/encomendas';
import { formatarMoeda } from '../lib/custo';
import { StatusEncomenda } from '../types/encomendas';

type ModalAberto =
  | null | 'pagamento' | 'devolucao' | 'previsao' | 'encerrar' | 'cancelar' | 'desfazer' | 'dados' | 'itens'
  | { anular: 'pagamento' | 'devolucao'; alvo: LancamentoAlvo };

const R = formatarMoeda;

export default function EncomendaDetalheScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const id: string | undefined = route?.params?.id;
  const origem = route?.params?.origem as { name: string; params?: any } | undefined;
  const [modal, setModal] = useState<ModalAberto>(null);
  const [ocupado, setOcupado] = useState(false);
  const { aviso, mostrar } = useAviso();

  useEffect(() => {
    navigation.setOptions({
      title: 'Encomenda',
      headerLeft: () => (
        <TouchableOpacity style={{ marginLeft: 14 }} onPress={() => navigation.navigate(origem?.name ?? 'Encomendas', origem?.params)}>
          <Ionicons name="arrow-back" size={24} color="#FFF" />
        </TouchableOpacity>
      ),
    });
  }, [navigation, origem?.name]);

  const carregar = useCallback(async () => {
    if (!id) return null;
    const [detalhe, receitas] = await Promise.all([obterEncomenda(id), listarReceitas(user?.id ?? '')]);
    return { ...detalhe, receitas };
  }, [id, user?.id]);
  const { dados, carregando, atualizando, erro, recarregar, puxar } = useCarregar(carregar);

  const fechar = () => setModal(null);
  const concluido = (msg: string) => { setModal(null); mostrar(msg); recarregar(); };

  const executarStatus = async (novo: StatusEncomenda, confirmarSaldo = false) => {
    if (!dados || ocupado) return;
    setOcupado(true);
    try {
      await alterarStatus(dados.resumo.id, novo, confirmarSaldo);
      mostrar(`Status alterado para "${ROTULO_STATUS[novo]}".`);
      await recarregar();
    } catch (e) {
      if (e instanceof ErroNegocio && e.codigo === 'SALDO_PENDENTE') { pedirConfirmacaoSaldo(e.message); }
      else Alert.alert('Não foi possível alterar o status', mensagemErro(e));
    } finally { setOcupado(false); }
  };

  const pedirConfirmacaoSaldo = (msg: string) =>
    Alert.alert('Entregar com saldo pendente?', `${msg}\n\nO status de entrega é independente do pagamento: o saldo continuará pendente.`, [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Entregar mesmo assim', onPress: () => executarStatus('entregue', true) },
    ]);

  const avancar = () => {
    if (!dados) return;
    const prox = proximoStatus(dados.resumo.status);
    if (!prox) return;
    if (prox === 'entregue' && dados.resumo.saldo > 0) {
      pedirConfirmacaoSaldo(`Esta encomenda tem saldo de ${R(dados.resumo.saldo)} a receber.`);
    } else {
      executarStatus(prox);
    }
  };

  const voltar = () => {
    if (!dados) return;
    const ant = statusAnterior(dados.resumo.status);
    if (!ant) return;
    Alert.alert('Voltar uma etapa?', `A encomenda voltará de "${ROTULO_STATUS[dados.resumo.status]}" para "${ROTULO_STATUS[ant]}". Isso fica registrado no histórico.`, [
      { text: 'Cancelar', style: 'cancel' }, { text: 'Voltar etapa', onPress: () => executarStatus(ant) },
    ]);
  };

  const copiarSuporte = async () => {
    if (!dados) return;
    const texto = [
      'Módulo: Encomendas',
      `Número: ${dados.resumo.numero_visual}`,
      `ID curto: ${uuidCurto(dados.resumo.id)}`,
      `Conta: ${uuidCurto(user?.id ?? '')}`,
    ].join('\n');
    try { await Clipboard.setStringAsync(texto); mostrar('Dados para suporte copiados.'); }
    catch { Alert.alert('Não foi possível copiar', texto); }
  };

  const r = dados?.resumo;
  const pagAtivos = (dados?.pagamentos ?? []).filter(p => !p.anulado_em);
  let bloqueioItens: string | null = null;
  if (r) {
    if (r.status === 'entregue') bloqueioItens = 'Itens não podem ser alterados em encomenda entregue.';
    else if (r.status === 'cancelada') bloqueioItens = 'Itens não podem ser alterados em encomenda cancelada.';
    else if (pagAtivos.length > 0) bloqueioItens = 'Já existe recebimento ativo. Anule os recebimentos para liberar a edição dos itens.';
  }
  const aberta = !!r && r.status !== 'entregue' && r.status !== 'cancelada';
  const prox = r ? proximoStatus(r.status) : null;
  const ant = r ? statusAnterior(r.status) : null;

  const Acao = ({ rotulo, onPress, estilo, textoEstilo, icone }: any) => (
    <TouchableOpacity style={[E.botao, estilo, { marginBottom: 8 }, ocupado && E.desabilitado]} onPress={onPress} disabled={ocupado}>
      <Text style={textoEstilo ?? E.botaoTexto}>{icone ? `${icone}  ` : ''}{rotulo}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={E.container}>
      <EstadoTela carregando={carregando && !dados} erro={dados ? null : erro} onTentarNovamente={recarregar}
        vazio={!id || (!carregando && !dados && !erro)} textoVazio="Encomenda não encontrada.">
        {dados && r ? (
          <ScrollView contentContainerStyle={E.scroll} refreshControl={<RefreshControl refreshing={atualizando} onRefresh={puxar} />}>
            <Banner mensagem={aviso} />
            {erro ? <Text style={[E.erroTexto, { marginBottom: 8 }]}>{erro}</Text> : null}

            {/* Cabeçalho */}
            <View style={E.card}>
              <View style={E.linha}>
                <Text style={{ fontSize: 24, fontWeight: 'bold', color: '#2C3E50' }}>{r.numero_visual}</Text>
                <StatusBadge status={r.status} />
              </View>
              <Text style={{ fontSize: 16, fontWeight: '600', color: '#2C3E50' }}>{r.cliente_nome_snapshot}</Text>
              <Text style={E.textoSuave}>{r.cliente_telefone_snapshot || 'Sem telefone'} (dados do cadastro na criação)</Text>
              <View style={E.divisor} />
              <Linha rotulo="Data e horário" valor={formatarDataHora(r.data_entrega)} />
              <Linha rotulo="Modalidade" valor={r.tipo_entrega === 'entrega' ? 'Entrega' : 'Retirada'} />
              {r.tipo_entrega === 'entrega' ? <Linha rotulo="Endereço" valor={r.endereco_entrega ?? '—'} /> : null}
              {r.observacoes ? <Linha rotulo="Observações" valor={r.observacoes} /> : null}
              {r.entregue_em ? <Linha rotulo="Entregue em" valor={formatarDataHora(r.entregue_em)} /> : null}
              {r.cancelada_em ? <Linha rotulo="Cancelada em" valor={formatarDataHora(r.cancelada_em)} cor="#E74C3C" /> : null}
              {r.cancelamento_motivo ? <Linha rotulo="Motivo do cancelamento" valor={r.cancelamento_motivo} /> : null}
              {aberta ? (
                <TouchableOpacity onPress={() => setModal('dados')} style={{ marginTop: 6 }}>
                  <Text style={{ color: '#2980B9', fontWeight: 'bold' }}>Editar dados</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Itens */}
            <View style={E.card}>
              <Text style={E.cardTitulo}>Itens</Text>
              {dados.itens.map(i => (
                <View key={i.id} style={E.linha}>
                  <Text style={[E.texto, { flex: 1 }]}>{i.quantidade}x {i.descricao}</Text>
                  <Text style={E.linhaValor}>{R(i.subtotal)}</Text>
                </View>
              ))}
              <View style={E.divisor} />
              <Linha rotulo="Valor total" valor={R(r.total)} forte />
              {aberta ? (
                bloqueioItens ? <Text style={[E.textoSuave, { marginTop: 4 }]}>🔒 {bloqueioItens}</Text> : (
                  <TouchableOpacity onPress={() => setModal('itens')} style={{ marginTop: 6 }}>
                    <Text style={{ color: '#2980B9', fontWeight: 'bold' }}>Editar itens</Text>
                  </TouchableOpacity>
                )
              ) : null}
            </View>

            {/* Financeiro */}
            <View style={E.card}>
              <View style={E.linha}>
                <Text style={E.cardTitulo}>Financeiro</Text>
                <SituacaoBadge situacao={r.situacao_financeira} />
              </View>
              <Linha rotulo="Total recebido" valor={R(r.recebido)} />
              <Linha rotulo="Total devolvido" valor={R(r.devolvido)} />
              <Linha rotulo="Total retido" valor={r.status === 'cancelada' ? R(r.retido ?? 0) : '—'} cor={r.status === 'cancelada' && (r.retido ?? 0) > 0 ? '#E67E22' : undefined} />
              <Linha rotulo="Saldo pendente" valor={r.status === 'cancelada' ? '—' : R(r.saldo)} forte cor={r.status !== 'cancelada' && r.saldo > 0 ? '#E67E22' : '#27AE60'} />
              {r.status === 'cancelada' ? (
                <View>
                  <View style={E.divisor} />
                  <Linha rotulo="Previsão de devolução (total)" valor={r.devolucao_prevista === null ? 'Não definida' : R(r.devolucao_prevista)} />
                  {r.devolucao_pendente !== null ? <Linha rotulo="Devolução pendente" valor={R(r.devolucao_pendente)} /> : null}
                </View>
              ) : null}
              <Text style={[E.textoSuave, { marginTop: 8 }]}>Os valores são registros de operações feitas fora do app.</Text>
            </View>

            {/* Ações de status */}
            {aberta ? (
              <View style={{ marginBottom: 8 }}>
                {prox ? <Acao rotulo={prox === 'entregue' ? 'Marcar como entregue' : `Avançar para "${ROTULO_STATUS[prox]}"`} estilo={E.botaoAzul} onPress={avancar} /> : null}
                {ant ? <Acao rotulo={`Voltar para "${ROTULO_STATUS[ant]}"`} estilo={E.botaoContorno} textoEstilo={E.botaoContornoTexto} onPress={voltar} /> : null}
              </View>
            ) : null}
            {r.status === 'entregue' ? <Acao rotulo="Desfazer entrega" estilo={E.botaoContorno} textoEstilo={E.botaoContornoTexto} onPress={() => setModal('desfazer')} /> : null}

            {/* Ações financeiras */}
            {r.status !== 'cancelada' && r.saldo > 0 ? <Acao rotulo="Registrar recebimento" estilo={E.botaoVerde} onPress={() => setModal('pagamento')} /> : null}
            {r.status === 'cancelada' && r.recebido - r.devolvido > 0 ? <Acao rotulo="Registrar devolução" estilo={E.botaoAzul} onPress={() => setModal('devolucao')} /> : null}
            {r.status === 'cancelada' && r.recebido - r.devolvido > 0 ? (
              r.devolucao_prevista === null
                ? <Acao rotulo="Definir previsão de devolução" estilo={E.botaoContorno} textoEstilo={E.botaoContornoTexto} onPress={() => setModal('previsao')} />
                : <View style={{ flexDirection: 'row' }}>
                    <TouchableOpacity style={[E.botao, E.botaoContorno, { flex: 1, marginRight: 8, marginBottom: 8 }]} onPress={() => setModal('previsao')}>
                      <Text style={E.botaoContornoTexto}>Alterar previsão</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[E.botao, E.botaoContorno, { flex: 1, marginBottom: 8 }]} onPress={() => setModal('encerrar')}>
                      <Text style={E.botaoContornoTexto}>Encerrar previsão</Text>
                    </TouchableOpacity>
                  </View>
            ) : null}
            {r.status === 'cancelada' && r.recebido - r.devolvido === 0 && r.devolucao_prevista !== null ? (
              <Acao rotulo="Encerrar previsão" estilo={E.botaoContorno} textoEstilo={E.botaoContornoTexto} onPress={() => setModal('encerrar')} />
            ) : null}
            {aberta ? <Acao rotulo="Cancelar encomenda" estilo={E.botaoPrimario} onPress={() => setModal('cancelar')} /> : null}
            {r.status === 'entregue' ? <Text style={[E.textoSuave, { marginBottom: 8 }]}>Para cancelar uma encomenda entregue, desfaça a entrega primeiro.</Text> : null}
            {ocupado ? <ActivityIndicator style={{ marginVertical: 8 }} color="#E74C3C" /> : null}

            {/* Recebimentos */}
            <View style={[E.card, { marginTop: 8 }]}>
              <Text style={E.cardTitulo}>Recebimentos</Text>
              {dados.pagamentos.length === 0 ? <Text style={E.textoSuave}>Nenhum recebimento registrado.</Text> : dados.pagamentos.map(p => (
                <View key={p.id} style={{ marginBottom: 10, opacity: p.anulado_em ? 0.55 : 1 }}>
                  <View style={E.linha}>
                    <Text style={[E.texto, p.anulado_em ? { textDecorationLine: 'line-through' } : null]}>{R(p.valor)} · {rotuloForma(p.forma)} · {p.tipo}</Text>
                    {!p.anulado_em ? (
                      <TouchableOpacity disabled={ocupado} onPress={() => setModal({ anular: 'pagamento', alvo: { id: p.id, valor: p.valor, forma: p.forma, data: p.data_pagamento } })}>
                        <Text style={{ color: '#E74C3C', fontWeight: 'bold', fontSize: 13 }}>Anular</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={E.textoSuave}>{formatarDataHora(p.data_pagamento)}{p.observacoes ? ` · ${p.observacoes}` : ''}</Text>
                  {p.anulado_em ? <Text style={{ fontSize: 12, color: '#E74C3C' }}>Anulado em {formatarDataHora(p.anulado_em)}: {p.anulado_motivo}</Text> : null}
                </View>
              ))}
            </View>

            {/* Devoluções */}
            {(dados.devolucoes.length > 0 || r.status === 'cancelada') ? (
              <View style={E.card}>
                <Text style={E.cardTitulo}>Devoluções</Text>
                {dados.devolucoes.length === 0 ? <Text style={E.textoSuave}>Nenhuma devolução registrada.</Text> : dados.devolucoes.map(d => (
                  <View key={d.id} style={{ marginBottom: 10, opacity: d.anulado_em ? 0.55 : 1 }}>
                    <View style={E.linha}>
                      <Text style={[E.texto, d.anulado_em ? { textDecorationLine: 'line-through' } : null]}>{R(d.valor)} · {rotuloForma(d.forma)}</Text>
                      {!d.anulado_em ? (
                        <TouchableOpacity disabled={ocupado} onPress={() => setModal({ anular: 'devolucao', alvo: { id: d.id, valor: d.valor, forma: d.forma, data: d.data_devolucao } })}>
                          <Text style={{ color: '#E74C3C', fontWeight: 'bold', fontSize: 13 }}>Anular</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    <Text style={E.textoSuave}>{formatarDataHora(d.data_devolucao)}{d.observacoes ? ` · ${d.observacoes}` : ''}</Text>
                    {d.anulado_em ? <Text style={{ fontSize: 12, color: '#E74C3C' }}>Anulada em {formatarDataHora(d.anulado_em)}: {d.anulado_motivo}</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {/* Histórico */}
            <View style={E.card}>
              <Text style={E.cardTitulo}>Histórico</Text>
              {[...dados.historico].reverse().map(h => {
                const t = descreverEvento(h);
                return (
                  <View key={h.id} style={{ borderLeftWidth: 2, borderLeftColor: '#D5D8DC', paddingLeft: 10, marginBottom: 10 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: '#2C3E50' }}>{t.titulo}</Text>
                    {t.detalhe ? <Text style={E.textoSuave}>{t.detalhe}</Text> : null}
                    <Text style={{ fontSize: 11, color: '#95A5A6' }}>{formatarDataHora(h.created_at)}</Text>
                  </View>
                );
              })}
            </View>

            <TouchableOpacity style={[E.botao, E.botaoContorno, { marginTop: 4 }]} onPress={copiarSuporte}>
              <Text style={E.botaoContornoTexto}>Copiar dados para suporte</Text>
            </TouchableOpacity>
          </ScrollView>
        ) : null}
      </EstadoTela>

      {r ? (
        <>
          <PagamentoModal visivel={modal === 'pagamento'} encomenda={r} onFechar={fechar} onConcluido={concluido} onDadosDesatualizados={recarregar} />
          <DevolucaoModal visivel={modal === 'devolucao'} encomenda={r} onFechar={fechar} onConcluido={concluido} onDadosDesatualizados={recarregar} />
          <PrevisaoModal visivel={modal === 'previsao'} encomenda={r} onFechar={fechar} onConcluido={concluido} onDadosDesatualizados={recarregar} />
          <EncerrarPrevisaoModal visivel={modal === 'encerrar'} encomenda={r} onFechar={fechar} onConcluido={concluido} />
          <CancelarModal visivel={modal === 'cancelar'} encomenda={r} onFechar={fechar} onConcluido={concluido} onDadosDesatualizados={recarregar} />
          <DesfazerEntregaModal visivel={modal === 'desfazer'} encomenda={r} onFechar={fechar} onConcluido={concluido} />
          <EditarDadosModal visivel={modal === 'dados'} encomenda={r} onFechar={fechar} onConcluido={concluido} />
          <EditarItensModal visivel={modal === 'itens'} encomenda={r} itens={dados?.itens ?? []} receitas={dados?.receitas ?? []}
            bloqueio={bloqueioItens} onFechar={fechar} onConcluido={concluido} />
          <AnularLancamentoModal visivel={typeof modal === 'object' && modal !== null} encomenda={r}
            tipo={typeof modal === 'object' && modal ? modal.anular : 'pagamento'}
            lancamento={typeof modal === 'object' && modal ? modal.alvo : null}
            onFechar={fechar} onConcluido={concluido} onDadosDesatualizados={recarregar} />
        </>
      ) : null}
    </View>
  );
}
