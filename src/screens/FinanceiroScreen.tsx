import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform,
  Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from '@react-navigation/native';
import {
  criarCustoFixo, excluirCustoFixo, listarCustosFixos,
} from '../services/custosFixosService';
import { obterDRE } from '../services/dreService';
import { CATEGORIAS, CategoriaCusto } from '../types/financeiro';
import { AvisoLucroEstimado } from '../components/financeiro/AvisoLucroEstimado';
import { ROTULO_LUCRO_ESTIMADO } from '../lib/textosFinanceiros';

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

type Periodo = 'mes' | 'mes_anterior' | 'ano';
const PERIODOS: { value: Periodo; label: string }[] = [
  { value: 'mes', label: 'Este mês' },
  { value: 'mes_anterior', label: 'Mês anterior' },
  { value: 'ano', label: 'Ano até hoje' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function intervalo(p: Periodo) {
  const h = new Date();
  const y = h.getFullYear();
  const m = h.getMonth();
  if (p === 'mes') return { inicio: fmt(new Date(y, m, 1)), fim: fmt(new Date(y, m + 1, 0)) };
  if (p === 'mes_anterior') return { inicio: fmt(new Date(y, m - 1, 1)), fim: fmt(new Date(y, m, 0)) };
  return { inicio: fmt(new Date(y, 0, 1)), fim: fmt(h) };
}

function Linha({ label, valor, negativo, forte }: {
  label: string; valor: number; negativo?: boolean; forte?: boolean;
}) {
  return (
    <View style={styles.dreRow}>
      <Text style={[styles.dreLabel, forte && styles.forte]}>{label}</Text>
      <Text style={[styles.dreValor, forte && styles.forte]}>
        {negativo ? '− ' : ''}{brl(valor)}
      </Text>
    </View>
  );
}

export default function FinanceiroScreen() {
  const qc = useQueryClient();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [nome, setNome] = useState('');
  const [valor, setValor] = useState('');
  const [categoria, setCategoria] = useState<CategoriaCusto>('aluguel');

  const { inicio, fim } = useMemo(() => intervalo(periodo), [periodo]);

  const { data: custos = [], isLoading } = useQuery({
    queryKey: ['custos_fixos'],
    queryFn: listarCustosFixos,
  });

  const { data: dre, isLoading: carregandoDre, error: erroDre } = useQuery({
    queryKey: ['dre', inicio, fim],
    queryFn: () => obterDRE(inicio, fim),
  });

  const totalMensal = useMemo(() => custos.reduce((s, c) => s + c.valor, 0), [custos]);

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['custos_fixos'] });
    qc.invalidateQueries({ queryKey: ['dre'] });
  };

    useFocusEffect(
    useCallback(() => {
      qc.invalidateQueries({ queryKey: ['dre'] });
    }, [qc])
  );

  const criar = useMutation({
    mutationFn: criarCustoFixo,
    onSuccess: () => { refrescar(); setNome(''); setValor(''); },
    onError: (e: Error) => Alert.alert('Erro', e.message),
  });

  const excluir = useMutation({
    mutationFn: excluirCustoFixo,
    onSuccess: refrescar,
    onError: (e: Error) => Alert.alert('Erro', e.message),
  });

  const salvar = () => {
    const v = Number(valor.replace(',', '.'));
    if (!nome.trim() || valor.trim() === '' || !Number.isFinite(v) || v < 0) {
      Alert.alert('Atenção', 'Informe uma descrição e um valor válido.');
      return;
    }
    criar.mutate({ nome: nome.trim(), categoria, valor: v });
  };

  const confirmarExclusao = (id: string, n: string) => {
    if (Platform.OS === 'web') { excluir.mutate(id); return; }
    Alert.alert('Excluir custo', `Remover "${n}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => excluir.mutate(id) },
    ]);
  };

  const lucroPositivo = (dre?.lucro_liquido ?? 0) >= 0;

  const header = (
    <View>
      {/* Seletor de período */}
      <View style={styles.chips}>
        {PERIODOS.map((p) => (
          <Pressable
            key={p.value}
            onPress={() => setPeriodo(p.value)}
            style={[styles.chip, periodo === p.value && styles.chipActive]}
          >
            <Text style={[styles.chipText, periodo === p.value && styles.chipTextActive]}>
              {p.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* DRE simplificado */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Resultado do período (estimativa)</Text>
        {carregandoDre ? (
          <ActivityIndicator color="#E74C3C" style={{ marginVertical: 16 }} />
        ) : erroDre ? (
          <Text style={styles.erro}>Não foi possível calcular o DRE: {(erroDre as Error).message}</Text>
        ) : dre ? (
          <>
            <Linha label="Faturamento (pedidos e encomendas entregues)" valor={dre.faturamento} />
            <Linha label="Custos de insumos (estimados)" valor={dre.custos_variaveis} negativo />
            <Linha label="Custos fixos (rateio do período)" valor={dre.custos_fixos} negativo />
            <View style={styles.divisor} />
            <View style={styles.dreRow}>
              <Text style={[styles.dreLabel, styles.forte]}>{ROTULO_LUCRO_ESTIMADO}</Text>
              <Text style={[styles.lucro, { color: lucroPositivo ? '#27AE60' : '#E74C3C' }]}>
                {brl(dre.lucro_liquido)}
              </Text>
            </View>
            <Text style={styles.sub}>
              {dre.pedidos_entregues} entrega(s) concluída(s) (pedidos e encomendas)
              {dre.margem_liquida != null ? ` • margem estimada ${dre.margem_liquida.toFixed(1)}%` : ''}
            </Text>
            {dre.pedidos_entregues === 0 && (
              <Text style={styles.aviso}>Nenhum pedido ou encomenda entregue neste período.</Text>
            )}
          </>
        ) : null}
      </View>

      {/* Aviso: o resultado acima é uma estimativa */}
      <AvisoLucroEstimado />

      {/* Custos fixos */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Custos fixos mensais</Text>
        <Text style={styles.total}>{brl(totalMensal)}</Text>
      </View>

      <View style={styles.form}>
        <View style={styles.chips}>
          {CATEGORIAS.map((c) => (
            <Pressable
              key={c.value}
              onPress={() => setCategoria(c.value)}
              style={[styles.chip, categoria === c.value && styles.chipActive]}
            >
              <Text style={[styles.chipText, categoria === c.value && styles.chipTextActive]}>
                {c.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput style={styles.input} placeholder="Descrição (ex: Conta de luz)"
          value={nome} onChangeText={setNome} />
        <TextInput style={styles.input} placeholder="Valor mensal (R$)"
          keyboardType="decimal-pad" value={valor} onChangeText={setValor} />
        <Pressable style={styles.button} onPress={salvar} disabled={criar.isPending}>
          <Text style={styles.buttonText}>
            {criar.isPending ? 'Salvando...' : 'Adicionar custo'}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <FlatList
        data={custos}
        keyExtractor={(i) => i.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        refreshing={isLoading}
        onRefresh={refrescar}
        ListEmptyComponent={
          !isLoading ? <Text style={styles.empty}>Nenhum custo cadastrado.</Text> : null
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{item.nome}</Text>
              <Text style={styles.rowSub}>
                {CATEGORIAS.find((c) => c.value === item.categoria)?.label} • mensal
              </Text>
            </View>
            <Text style={styles.rowValue}>{brl(item.valor)}</Text>
            <Pressable onPress={() => confirmarExclusao(item.id, item.nome)} hitSlop={8}>
              <Text style={styles.delete}>✕</Text>
            </Pressable>
          </View>
        )}
        contentContainerStyle={{ paddingBottom: 24 }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#F5F6FA' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, elevation: 2 },
  cardTitle: { color: '#7F8C8D', fontSize: 13, marginBottom: 8 },
  total: { fontSize: 24, fontWeight: '700', color: '#2C3E50' },
  dreRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  dreLabel: { color: '#2C3E50', fontSize: 14 },
  dreValor: { color: '#2C3E50', fontSize: 14 },
  forte: { fontWeight: '700' },
  divisor: { height: 1, backgroundColor: '#EAEDED', marginVertical: 8 },
  lucro: { fontSize: 22, fontWeight: '800' },
  sub: { color: '#7F8C8D', fontSize: 12, marginTop: 6 },
  aviso: { color: '#E67E22', fontSize: 12, marginTop: 4 },
  erro: { color: '#E74C3C', fontSize: 13 },
  form: { marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#E5E8E8' },
  chipActive: { backgroundColor: '#E74C3C' },
  chipText: { color: '#2C3E50', fontSize: 13 },
  chipTextActive: { color: '#fff' },
  input: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#DDD',
    padding: 10, marginBottom: 8 },
  button: { backgroundColor: '#E74C3C', borderRadius: 8, padding: 12, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '600' },
  empty: { textAlign: 'center', color: '#999', marginTop: 24 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    borderRadius: 10, padding: 12, marginBottom: 8, gap: 10 },
  rowTitle: { fontWeight: '600', color: '#2C3E50' },
  rowSub: { color: '#7F8C8D', fontSize: 12, marginTop: 2 },
  rowValue: { fontWeight: '600', color: '#2C3E50' },
  delete: { color: '#E74C3C', fontSize: 18, paddingHorizontal: 4 },
});