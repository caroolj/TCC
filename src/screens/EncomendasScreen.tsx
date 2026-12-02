import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCarregar } from '../hooks/useCarregar';
import { LIMITE_LISTA, listarEncomendas } from '../services/encomendasService';
import { EstadoTela } from '../components/encomendas/EstadoTela';
import { SituacaoBadge, StatusBadge } from '../components/encomendas/StatusBadge';
import { E } from '../components/encomendas/estilos';
import { FILTROS_STATUS, formatarDataHora } from '../lib/encomendas';
import { FiltroStatus } from '../types/encomendas';
import { formatarMoeda } from '../lib/custo';

export default function EncomendasScreen({ navigation }: any) {
  const [filtro, setFiltro] = useState<FiltroStatus>('abertas');
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');

  // aplica a busca depois que a pessoa para de digitar (evita uma consulta por tecla)
  useEffect(() => { const t = setTimeout(() => setBuscaAplicada(busca), 350); return () => clearTimeout(t); }, [busca]);

  const carregar = useCallback(() => listarEncomendas({ status: filtro, busca: buscaAplicada }), [filtro, buscaAplicada]);
  const { dados, carregando, atualizando, erro, recarregar, puxar } = useCarregar(carregar);

  return (
    <View style={E.container}>
      <ScrollView contentContainerStyle={E.scroll} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={puxar} />}>
        <Text style={E.titulo}>Encomendas</Text>
        <Text style={[E.subtitulo, { marginBottom: 14 }]}>Pedidos sob encomenda, com recebimentos e histórico.</Text>

        <View style={E.busca}>
          <Ionicons name="search" size={18} color="#7F8C8D" />
          <TextInput style={[E.buscaInput, { marginLeft: 8 }]} value={busca} onChangeText={setBusca} placeholder="Buscar por cliente ou nº (#000001)" />
          {busca ? <TouchableOpacity onPress={() => setBusca('')}><Ionicons name="close-circle" size={18} color="#BDC3C7" /></TouchableOpacity> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
          <View style={{ flexDirection: 'row' }}>
            {FILTROS_STATUS.map(f => (
              <TouchableOpacity key={f.valor} style={[E.chip, filtro === f.valor && E.chipAtivo]} onPress={() => setFiltro(f.valor as FiltroStatus)}>
                <Text style={[E.chipTexto, filtro === f.valor && E.chipTextoAtivo]}>{f.rotulo}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        <EstadoTela carregando={carregando && !dados} erro={dados ? null : erro} onTentarNovamente={recarregar}
          vazio={!!dados && dados.itens.length === 0}
          textoVazio={buscaAplicada ? 'Nenhuma encomenda encontrada para essa busca.' : 'Nenhuma encomenda neste filtro.'} icone="receipt-outline">
          {erro ? <Text style={[E.erroTexto, { marginBottom: 8 }]}>{erro}</Text> : null}
          {(dados?.itens ?? []).map(enc => (
            <TouchableOpacity key={enc.id} style={E.card} onPress={() => navigation.navigate('EncomendaDetalhe', { id: enc.id })}>
              <View style={E.linha}>
                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#2C3E50' }}>{enc.numero_visual}</Text>
                <StatusBadge status={enc.status} />
              </View>
              <Text style={{ fontSize: 15, color: '#2C3E50', fontWeight: '600' }}>{enc.cliente_nome_snapshot}</Text>
              <Text style={E.textoSuave}>
                {formatarDataHora(enc.data_entrega)} · {enc.tipo_entrega === 'entrega' ? 'Entrega' : 'Retirada'} · {enc.qtd_itens} item(ns)
              </Text>
              <View style={[E.linha, { marginTop: 10, marginBottom: 0, alignItems: 'center' }]}>
                <SituacaoBadge situacao={enc.situacao_financeira} />
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#16A085' }}>{formatarMoeda(enc.total)}</Text>
                  {enc.status !== 'cancelada' && enc.saldo > 0 ? <Text style={{ fontSize: 12, color: '#E67E22' }}>Saldo {formatarMoeda(enc.saldo)}</Text> : null}
                  {enc.status === 'cancelada' && (enc.retido ?? 0) > 0 ? <Text style={{ fontSize: 12, color: '#E67E22' }}>Retido {formatarMoeda(enc.retido as number)}</Text> : null}
                </View>
              </View>
            </TouchableOpacity>
          ))}
          {dados?.truncado ? <Text style={[E.textoSuave, { textAlign: 'center' }]}>Mostrando as {LIMITE_LISTA} primeiras. Use a busca ou os filtros para refinar.</Text> : null}
        </EstadoTela>
      </ScrollView>
      <TouchableOpacity style={E.fab} onPress={() => navigation.navigate('NovaEncomenda')}><Ionicons name="add" size={30} color="#FFF" /></TouchableOpacity>
    </View>
  );
}
