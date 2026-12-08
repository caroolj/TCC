import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, RefreshControl, ScrollView, StyleSheet,
  Text, TouchableOpacity, View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from '@react-navigation/native';
import { formatarMoeda } from '../lib/custo';
import {
  Agrupamento, obterFaturamentoPeriodo, obterInsumosGiro,
} from '../services/analisesService';

const VISOES: { value: Agrupamento; label: string; descricao: string }[] = [
  { value: 'day', label: 'Diário', descricao: 'Últimos 7 dias' },
  { value: 'week', label: 'Semanal', descricao: 'Últimas 8 semanas' },
  { value: 'month', label: 'Mensal', descricao: 'Últimos 6 meses' },
];

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ALTURA_GRAFICO = 140;

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function intervalo(v: Agrupamento) {
  const h = new Date();
  const fim = fmt(h);
  if (v === 'day') {
    const i = new Date(h);
    i.setDate(h.getDate() - 6);
    return { inicio: fmt(i), fim };
  }
  if (v === 'week') {
    const i = new Date(h);
    i.setDate(h.getDate() - 49);
    return { inicio: fmt(i), fim };
  }
  return { inicio: fmt(new Date(h.getFullYear(), h.getMonth() - 5, 1)), fim };
}

function rotulo(periodo: string, v: Agrupamento) {
  const [ano, mes, dia] = periodo.split('-');
  if (v === 'month') return `${MESES[Number(mes) - 1]}/${ano.slice(2)}`;
  return `${dia}/${mes}`;
}

const compacto = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(Math.round(n));

const fmtQtd = (n: number) =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

export default function AnalisesScreen() {
  const qc = useQueryClient();
  const [visao, setVisao] = useState<Agrupamento>('day');
  const [refreshing, setRefreshing] = useState(false);

  const { inicio, fim } = useMemo(() => intervalo(visao), [visao]);

  const fat = useQuery({
    queryKey: ['analises', 'faturamento', visao, inicio, fim],
    queryFn: () => obterFaturamentoPeriodo(inicio, fim, visao),
  });

  const ins = useQuery({
    queryKey: ['analises', 'insumos', inicio, fim],
    queryFn: () => obterInsumosGiro(inicio, fim, 8),
  });

  // Atualiza sempre que a tela ganha foco
  useFocusEffect(
    useCallback(() => {
      qc.invalidateQueries({ queryKey: ['analises'] });
    }, [qc])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fat.refetch(), ins.refetch()]);
    setRefreshing(false);
  };

  const dados = fat.data ?? [];
  const totalPeriodo = useMemo(() => dados.reduce((s, d) => s + d.faturamento, 0), [dados]);
  const totalPedidos = useMemo(() => dados.reduce((s, d) => s + d.pedidos, 0), [dados]);
  const ticketMedio = totalPedidos > 0 ? totalPeriodo / totalPedidos : 0;
  const maxFat = Math.max(...dados.map((d) => d.faturamento), 0);

  const insumos = ins.data ?? [];
  const maxCusto = Math.max(...insumos.map((i) => i.custo_consumido), 0);

  const descricaoVisao = VISOES.find((v) => v.value === visao)?.descricao;

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#E74C3C']}
            tintColor="#E74C3C"
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.titulo}>Análises 📊</Text>
          <Text style={styles.subtitulo}>Considera os pedidos e as encomendas entregues.</Text>
        </View>

        {/* Seletor de visão */}
        <View style={styles.segmentado}>
          {VISOES.map((v) => (
            <TouchableOpacity
              key={v.value}
              style={[styles.segmento, visao === v.value && styles.segmentoAtivo]}
              onPress={() => setVisao(v.value)}
              activeOpacity={0.8}
            >
              <Text style={[styles.segmentoTexto, visao === v.value && styles.segmentoTextoAtivo]}>
                {v.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Faturamento */}
        <View style={styles.card}>
          <Text style={styles.cardRotulo}>Faturamento • {descricaoVisao}</Text>

          {fat.isLoading ? (
            <ActivityIndicator color="#E74C3C" style={{ marginVertical: 30 }} />
          ) : fat.error ? (
            <Text style={styles.erro}>
              Não foi possível carregar: {(fat.error as Error).message}
            </Text>
          ) : (
            <>
              <Text style={styles.valorGrande}>{formatarMoeda(totalPeriodo)}</Text>

              <View style={styles.indicadores}>
                <View style={styles.indicador}>
                  <Text style={styles.indicadorValor}>{totalPedidos}</Text>
                  <Text style={styles.indicadorRotulo}>entregas</Text>
                </View>
                <View style={styles.indicador}>
                  <Text style={styles.indicadorValor}>{formatarMoeda(ticketMedio)}</Text>
                  <Text style={styles.indicadorRotulo}>ticket médio</Text>
                </View>
              </View>

              {totalPedidos === 0 ? (
                <Text style={styles.vazio}>Nenhum pedido entregue neste período.</Text>
              ) : (
                <View style={styles.grafico}>
                  {dados.map((d) => {
                    const altura =
                      maxFat > 0 && d.faturamento > 0
                        ? Math.max((d.faturamento / maxFat) * ALTURA_GRAFICO, 4)
                        : 2;
                    return (
                      <View key={d.periodo} style={styles.colunaBarra}>
                        <Text style={styles.valorBarra}>
                          {d.faturamento > 0 ? compacto(d.faturamento) : ''}
                        </Text>
                        <View
                          style={[
                            styles.barra,
                            { height: altura },
                            d.faturamento === 0 && styles.barraVazia,
                          ]}
                        />
                        <Text style={styles.rotuloBarra}>{rotulo(d.periodo, visao)}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </View>

        {/* Insumos de maior giro */}
        <View style={styles.card}>
          <Text style={styles.cardRotulo}>Insumos de maior giro • {descricaoVisao}</Text>
          <Text style={styles.nota}>Ordenados pelo custo consumido nos pedidos e nas encomendas entregues.</Text>

          {ins.isLoading ? (
            <ActivityIndicator color="#E74C3C" style={{ marginVertical: 30 }} />
          ) : ins.error ? (
            <Text style={styles.erro}>
              Não foi possível carregar: {(ins.error as Error).message}
            </Text>
          ) : insumos.length === 0 ? (
            <Text style={styles.vazio}>Sem consumo de insumos neste período.</Text>
          ) : (
            insumos.map((i, idx) => {
              const pct = maxCusto > 0 ? Math.max((i.custo_consumido / maxCusto) * 100, 3) : 3;
              return (
                <View key={i.estoque_id} style={styles.insumoLinha}>
                  <Text style={styles.posicao}>{idx + 1}º</Text>
                  <View style={{ flex: 1 }}>
                    <View style={styles.insumoTopo}>
                      <Text style={styles.insumoNome} numberOfLines={1}>{i.nome}</Text>
                      <Text style={styles.insumoCusto}>{formatarMoeda(i.custo_consumido)}</Text>
                    </View>
                    <View style={styles.trilho}>
                      <View
                        style={[styles.preenchimento, { width: `${pct}%` as `${number}%` }]}
                      />
                    </View>
                    <Text style={styles.insumoQtd}>
                      {fmtQtd(i.quantidade_consumida)} {i.unidade} consumidos
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F7' },
  scrollContent: { padding: 20, paddingBottom: 60 },
  header: { marginBottom: 16 },
  titulo: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  subtitulo: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },

  segmentado: {
    flexDirection: 'row', backgroundColor: '#E5E8E8', borderRadius: 12, padding: 4, marginBottom: 16,
  },
  segmento: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  segmentoAtivo: { backgroundColor: '#2C3E50' },
  segmentoTexto: { fontSize: 13, fontWeight: '600', color: '#5D6D7E' },
  segmentoTextoAtivo: { color: '#FFF' },

  card: {
    backgroundColor: '#FFF', padding: 18, borderRadius: 16, marginBottom: 16,
    borderWidth: 1, borderColor: '#EAEDED', elevation: 2,
  },
  cardRotulo: { fontSize: 13, fontWeight: 'bold', color: '#7F8C8D' },
  nota: { fontSize: 11, color: '#95A5A6', marginTop: 2, marginBottom: 10 },
  valorGrande: { fontSize: 26, fontWeight: 'bold', color: '#2C3E50', marginTop: 6 },
  erro: { color: '#E74C3C', fontSize: 13, marginTop: 10 },
  vazio: { color: '#95A5A6', fontSize: 13, textAlign: 'center', marginVertical: 24 },

  indicadores: { flexDirection: 'row', marginTop: 12, marginBottom: 18 },
  indicador: { flex: 1 },
  indicadorValor: { fontSize: 16, fontWeight: 'bold', color: '#16A085' },
  indicadorRotulo: { fontSize: 11, color: '#7F8C8D', marginTop: 2 },

  grafico: {
    flexDirection: 'row', alignItems: 'flex-end', height: ALTURA_GRAFICO + 44,
    borderBottomWidth: 1, borderBottomColor: '#EAEDED',
  },
  colunaBarra: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 2 },
  valorBarra: { fontSize: 10, color: '#2C3E50', fontWeight: '600', minHeight: 14 },
  barra: { width: '70%', backgroundColor: '#E74C3C', borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  barraVazia: { backgroundColor: '#EAEDED' },
  rotuloBarra: { fontSize: 10, color: '#7F8C8D', marginTop: 4, marginBottom: 2 },

  insumoLinha: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 14 },
  posicao: { width: 28, fontSize: 13, fontWeight: 'bold', color: '#E74C3C', marginTop: 1 },
  insumoTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  insumoNome: { flex: 1, fontSize: 14, fontWeight: '600', color: '#2C3E50', marginRight: 8 },
  insumoCusto: { fontSize: 14, fontWeight: 'bold', color: '#16A085' },
  trilho: { height: 6, backgroundColor: '#EAEDED', borderRadius: 3, marginTop: 6, overflow: 'hidden' },
  preenchimento: { height: 6, backgroundColor: '#3498DB', borderRadius: 3 },
  insumoQtd: { fontSize: 11, color: '#7F8C8D', marginTop: 4 },
});