import React, { useState, useCallback, useRef, useEffect } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  ScrollView, 
  TouchableOpacity, 
  TextInput, 
  Modal, 
  Alert, 
  ActivityIndicator,
  RefreshControl 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useFocusEffect } from '@react-navigation/native';
import { CompraInsumoModal, SugestaoCompra } from '../components/caixa/CompraInsumoModal';
import {
  formatarParaCampo, perguntaDeCompra, precisaAtualizarNomeMinimo, sugestaoAumento, sugestaoNovo,
} from '../lib/estoqueCompra';

const UNIDADES_MEDIDA = ['g', 'kg', 'ml', 'L', 'un'];

const lerNumero = (texto: string): number => {
  const t = texto.trim();
  if (!t) return 0;
  let limpo = t;
  if (t.includes(',')) {
    limpo = t.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    limpo = t.replace(/\./g, '');
  }
  return parseFloat(limpo) || 0;
};

const formatarMoeda = (valor: number): string => {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

export default function EstoqueScreen() {
  const { user } = useAuth();
  const [itensEstoque, setItensEstoque] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);

  const [nome, setNome] = useState('');
  const [quantidade, setQuantidade] = useState('');
  const [unidadeMedida, setUnidadeMedida] = useState('g');
  const [precoTotal, setPrecoTotal] = useState('');
  const [estoqueMinimo, setEstoqueMinimo] = useState('');
  
  const [salvando, setSalvando] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);

  // Pergunta "Isso foi uma compra?": quando o usuário responde Sim, o formulário some e abre o modal de compra
  // (o Fluxo de Caixa registra a saída). O formulário continua preenchido para o caso de ele voltar.
  const [compra, setCompra] = useState<SugestaoCompra | null>(null);

  // Aviso de sucesso (toast)
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mostrarToast = (t: string) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  };
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const carregarEstoque = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('estoque')
        .select('*')
        .eq('user_id', user.id)
        .order('nome', { ascending: true });

      if (error) throw error;
      if (data) setItensEstoque(data);
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível carregar o estoque.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      carregarEstoque();
    }, [user])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    carregarEstoque();
  }, [user]);

  const handleSalvarItem = () => {
    if (!nome.trim() || !quantidade.trim() || !precoTotal.trim()) {
      Alert.alert('Atenção', 'Preencha o nome, a quantidade comprada e o preço total.');
      return;
    }
    const qtdNum = lerNumero(quantidade);
    const precoNum = lerNumero(precoTotal);

    const original = editandoId ? itensEstoque.find((i) => i.id === editandoId) ?? null : null;
    const pergunta = perguntaDeCompra({ editando: !!editandoId, original, quantidadeNova: qtdNum, unidadeNova: unidadeMedida });

    if (pergunta.tipo === 'novo') {
      // Insumo novo: foi uma compra paga, ou é estoque que já existia?
      Alert.alert(
        'Isso foi uma compra?',
        `Você comprou e pagou ${formatarParaCampo(qtdNum)} ${unidadeMedida} de "${nome.trim()}" por ${formatarMoeda(precoNum)}?\n\n` +
        'Se sim, esse valor sai do Fluxo de Caixa. Se esse estoque você já tinha, ele entra só no estoque, sem mexer no caixa.',
        [
          { text: 'Voltar', style: 'cancel' },
          { text: 'Não, já tinha', onPress: () => salvarSomenteEstoque() },
          { text: 'Sim, foi compra', onPress: () => iniciarCompraNovo(qtdNum, precoNum) },
        ],
      );
      return;
    }

    if (pergunta.tipo === 'aumento' && original) {
      Alert.alert(
        'Isso foi uma compra?',
        `Você aumentou "${original.nome}" em ${formatarParaCampo(pergunta.delta)} ${original.unidade_medida}.\n\n` +
        'Se foi uma compra paga, o valor sai do Fluxo de Caixa e a quantidade é somada ao estoque. ' +
        'Se é só uma correção (ex.: você contou e tinha mais), o estoque é ajustado sem mexer no caixa.',
        [
          { text: 'Voltar', style: 'cancel' },
          { text: 'Não, só corrigir', onPress: () => salvarSomenteEstoque() },
          { text: 'Sim, foi compra', onPress: () => iniciarCompraAumento(original, qtdNum, precoNum) },
        ],
      );
      return;
    }

    // Redução, mesma quantidade, só preço/nome/mínimo, ou troca de unidade: é correção, salva direto.
    salvarSomenteEstoque();
  };

  /** "Não": salva só no Estoque, como sempre foi (insumo novo, ou edição que sobrescreve quantidade e preço). */
  const salvarSomenteEstoque = async () => {
    try {
      setSalvando(true);
      const dados = {
        nome: nome.trim(),
        quantidade: lerNumero(quantidade),
        unidade_medida: unidadeMedida,
        preco_total: lerNumero(precoTotal),
        estoque_minimo: lerNumero(estoqueMinimo),
      };

      if (editandoId) {
        const { error } = await supabase.from('estoque').update(dados).eq('id', editandoId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('estoque').insert([{ user_id: user?.id, ...dados }]);
        if (error) throw error;
      }

      setModalVisible(false);
      limparFormulario();
      carregarEstoque();
      mostrarToast('Salvo no estoque (sem lançamento no caixa).');
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao guardar item no estoque.');
    } finally {
      setSalvando(false);
    }
  };

  /** "Sim" para insumo novo: abre a compra com tudo preenchido. O insumo só é criado quando a compra é confirmada. */
  const iniciarCompraNovo = (qtdNum: number, precoNum: number) => {
    if (!(precoNum > 0)) {
      Alert.alert('Atenção', 'Para registrar a compra, informe o preço total pago (maior que zero).');
      return;
    }
    if (!(qtdNum > 0)) {
      Alert.alert('Atenção', 'Para registrar a compra, informe a quantidade comprada (maior que zero).');
      return;
    }
    setCompra(sugestaoNovo({ nome, unidade: unidadeMedida, quantidade: qtdNum, precoTotal: precoNum, estoqueMinimo: lerNumero(estoqueMinimo) }));
    setModalVisible(false);
  };

  /** "Sim" para aumento de quantidade: a compra é só a DIFERENÇA (quantidade e valor); o valor sugerido vem da edição. */
  const iniciarCompraAumento = (original: any, qtdNum: number, precoNum: number) => {
    setCompra(sugestaoAumento(original, qtdNum, precoNum));
    setModalVisible(false);
  };

  /** Compra confirmada: fecha tudo, aplica nome/mínimo se foram editados (a quantidade e o valor já foram pela compra). */
  const aoConcluirCompra = async (msg: string) => {
    const emEdicao = editandoId;
    const novoNome = nome.trim();
    const novoMinimo = lerNumero(estoqueMinimo);
    const original = emEdicao ? itensEstoque.find((i) => i.id === emEdicao) : null;
    setCompra(null);
    limparFormulario();
    mostrarToast(msg);
    if (emEdicao && original && precisaAtualizarNomeMinimo(original, novoNome, novoMinimo)) {
      const { error } = await supabase.from('estoque').update({ nome: novoNome, estoque_minimo: novoMinimo }).eq('id', emEdicao);
      if (error) Alert.alert('Atenção', 'A compra foi registrada, mas não foi possível salvar o nome/mínimo editados.');
    }
    carregarEstoque();
  };

  /** Fechou a compra sem confirmar: nada foi gravado; volta ao formulário como estava. */
  const aoFecharCompra = () => {
    setCompra(null);
    setModalVisible(true);
  };

  const handleExcluirItem = (id: string, nomeItem: string) => {
    Alert.alert(
      'Excluir do Estoque',
      `Deseja mesmo remover "${nomeItem}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { 
          text: 'Excluir', 
          style: 'destructive', 
          onPress: async () => {
            try {
              const { error } = await supabase.from('estoque').delete().eq('id', id);
              if (error) throw error;
              carregarEstoque();
            } catch (error: any) {
              Alert.alert('Erro', 'Não foi possível excluir o item.');
            }
          } 
        },
      ]
    );
  };

  const abrirEdicao = (item: any) => {
    setEditandoId(item.id);
    setNome(item.nome);
    setQuantidade(formatarParaCampo(item.quantidade));
    setUnidadeMedida(item.unidade_medida);
    setPrecoTotal(formatarParaCampo(item.preco_total));
    setEstoqueMinimo(Number(item.estoque_minimo) > 0 ? formatarParaCampo(item.estoque_minimo) : '');
    setModalVisible(true);
  };

  const fecharModal = () => {
    setModalVisible(false);
    limparFormulario();
  };

  const limparFormulario = () => {
    setEditandoId(null);
    setNome('');
    setQuantidade('');
    setUnidadeMedida('g');
    setPrecoTotal('');
    setEstoqueMinimo('');
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#E74C3C" />
      </View>
    );
  }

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
        <View style={styles.headerContainer}>
          <Text style={styles.headerTitle}>Controle de Estoque</Text>
          <Text style={styles.headerSubtitle}>
            {itensEstoque.length} {itensEstoque.length === 1 ? 'insumo registado' : 'insumos registados'}
          </Text>
        </View>

        {itensEstoque.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="cube-outline" size={40} color="#BDC3C7" />
            </View>
            <Text style={styles.emptyText}>Estoque vazio</Text>
            <Text style={styles.emptySubText}>
              Toque no botão "+" abaixo para cadastrar suas compras e preços pagos.
            </Text>
          </View>
        ) : (
          itensEstoque.map((item) => {
            const isBaixo = Number(item.quantidade) <= Number(item.estoque_minimo) && Number(item.estoque_minimo) > 0;
            const precoUnitario = Number(item.quantidade) > 0 ? Number(item.preco_total) / Number(item.quantidade) : 0;

            return (
              <View key={item.id} style={[styles.card, isBaixo && styles.cardAlerta]}>
                <View style={styles.cardLeft}>
                  <View style={[styles.iconBox, isBaixo && styles.iconBoxAlerta]}>
                    <Ionicons 
                      name={isBaixo ? "warning-outline" : "cube-outline"} 
                      size={20} 
                      color={isBaixo ? "#D35400" : "#E74C3C"} 
                    />
                  </View>
                  <View style={styles.cardInfo}>
                    <Text style={styles.itemName}>{item.nome}</Text>
                    <Text style={styles.itemDetalhe}>
                      Estoque: <Text style={{ fontWeight: 'bold' }}>{item.quantidade} {item.unidade_medida}</Text>
                      {isBaixo && <Text style={styles.alertaTexto}> (⚠️ Abaixo do mínimo!)</Text>}
                    </Text>
                    <Text style={styles.itemPreco}>
                      Total: {formatarMoeda(Number(item.preco_total))} ({formatarMoeda(precoUnitario)} / {item.unidade_medida})
                    </Text>
                  </View>
                </View>

                <View style={styles.acoesContainer}>
                  <TouchableOpacity
                    style={styles.editIconButton}
                    onPress={() => abrirEdicao(item)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="pencil-outline" size={18} color="#2C3E50" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteIconButton}
                    onPress={() => handleExcluirItem(item.id, item.nome)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="trash-outline" size={18} color="#E74C3C" />
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Botão Flutuante */}
      <TouchableOpacity 
        style={styles.fab} 
        onPress={() => setModalVisible(true)}
        activeOpacity={0.85}
      >
        <Ionicons name="add" size={30} color="#FFF" />
      </TouchableOpacity>

      {toast && (
        <View style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      {/* Compra paga (Fluxo de Caixa): aberta quando o usuário responde "Sim, foi compra" */}
      <CompraInsumoModal visivel={!!compra} sugestao={compra} onFechar={aoFecharCompra} onConcluido={aoConcluirCompra} />

      {/* Modal */}
      <Modal visible={modalVisible} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editandoId ? 'Editar Insumo' : 'Novo Insumo no Estoque'}</Text>
              <TouchableOpacity onPress={fecharModal}>
                <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 400 }}>
              <Text style={styles.label}>Nome do Produto / Embalagem *</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Farinha Rosa Branca 1kg"
                placeholderTextColor="#A6ACAF"
                value={nome}
                onChangeText={setNome}
              />

              <View style={styles.rowInputs}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>Quantidade *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: 1000 ou 2"
                    placeholderTextColor="#A6ACAF"
                    keyboardType="numeric"
                    value={quantidade}
                    onChangeText={setQuantidade}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Preço Total R$ *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: 6,50"
                    placeholderTextColor="#A6ACAF"
                    keyboardType="numeric"
                    value={precoTotal}
                    onChangeText={setPrecoTotal}
                  />
                </View>
              </View>

              <Text style={styles.label}>Unidade de Medida *</Text>
              <View style={styles.chipRow}>
                {UNIDADES_MEDIDA.map((un) => (
                  <TouchableOpacity
                    key={un}
                    style={[styles.chip, unidadeMedida === un && styles.chipActive]}
                    onPress={() => setUnidadeMedida(un)}
                  >
                    <Text style={[styles.chipText, unidadeMedida === un && styles.chipTextActive]}>{un}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Estoque Mínimo em {unidadeMedida} (Opcional)</Text>
              <TextInput
                style={styles.input}
                placeholder={`Ex: 1 ${unidadeMedida} (Deixe em branco p/ não avisar)`}
                placeholderTextColor="#A6ACAF"
                keyboardType="numeric"
                value={estoqueMinimo}
                onChangeText={setEstoqueMinimo}
              />
            </ScrollView>

            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={[styles.modalButton, styles.cancelButton]} 
                onPress={fecharModal}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.modalButton, styles.saveButton]} 
                onPress={handleSalvarItem}
                disabled={salvando}
              >
                {salvando ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveButtonText}>Guardar</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F7' },
  scrollContent: { padding: 20, paddingBottom: 100 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F4F6F7' },
  headerContainer: { marginBottom: 20 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  headerSubtitle: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, padding: 20 },
  emptyIconCircle: { width: 80, height: 80, borderRadius: 40, backgroundColor: '#EAEDED', justifyContent: 'center', alignItems: 'center', marginBottom: 15 },
  emptyText: { fontSize: 16, fontWeight: 'bold', color: '#34495E' },
  emptySubText: { fontSize: 13, color: '#95A5A6', textAlign: 'center', marginTop: 6, lineHeight: 18 },
  card: { 
    backgroundColor: '#FFF', 
    padding: 16, 
    borderRadius: 14, 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#EAEDED',
    elevation: 2,
  },
  cardAlerta: { borderColor: '#F5B041', backgroundColor: '#FEF9E7' },
  cardLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  iconBox: { width: 42, height: 42, borderRadius: 10, backgroundColor: '#FDEDEC', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  iconBoxAlerta: { backgroundColor: '#FCF3CF' },
  cardInfo: { flex: 1 },
  itemName: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', marginBottom: 2 },
  itemDetalhe: { fontSize: 13, color: '#5D6D7E', marginBottom: 2 },
  alertaTexto: { color: '#D35400', fontWeight: 'bold' },
  itemPreco: { fontSize: 12, color: '#16A085', fontWeight: '600' },
  acoesContainer: { flexDirection: 'row', alignItems: 'center' },
  editIconButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EAEDED', justifyContent: 'center', alignItems: 'center', marginLeft: 8 },
  deleteIconButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FDEDEC', justifyContent: 'center', alignItems: 'center', marginLeft: 8 },
  toast: { position: 'absolute', bottom: 105, left: 20, right: 90, backgroundColor: '#2C3E50', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, elevation: 8 },
  toastText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  fab: { 
    position: 'absolute', 
    bottom: 30, 
    right: 25, 
    backgroundColor: '#E74C3C', 
    width: 60, 
    height: 60, 
    borderRadius: 30, 
    justifyContent: 'center', 
    alignItems: 'center',
    elevation: 6,
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: '#FFF', padding: 22, borderRadius: 18, elevation: 8 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50' },
  label: { fontSize: 13, fontWeight: '600', color: '#34495E', marginBottom: 6, marginTop: 12 },
  input: { backgroundColor: '#F8F9FA', height: 48, borderRadius: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: '#E5E8E8', fontSize: 15, color: '#2C3E50' },
  rowInputs: { flexDirection: 'row' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  chip: { backgroundColor: '#EBEDEF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8, marginBottom: 8 },
  chipActive: { backgroundColor: '#2C3E50' },
  chipText: { fontSize: 13, color: '#5D6D7E', fontWeight: '500' },
  chipTextActive: { color: '#FFF', fontWeight: 'bold' },
  modalButtons: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 },
  modalButton: { flex: 1, height: 48, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  cancelButton: { backgroundColor: '#F2F4F4', marginRight: 10 },
  cancelButtonText: { color: '#7F8C8D', fontWeight: 'bold' },
  saveButton: { backgroundColor: '#E74C3C' },
  saveButtonText: { color: '#FFF', fontWeight: 'bold' },
});