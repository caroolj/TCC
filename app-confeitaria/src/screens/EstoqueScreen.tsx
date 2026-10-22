import React, { useState, useCallback } from 'react';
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

  const handleSalvarItem = async () => {
    if (!nome.trim() || !quantidade.trim() || !precoTotal.trim()) {
      Alert.alert('Atenção', 'Preencha o nome, a quantidade comprada e o preço total.');
      return;
    }

    try {
      setSalvando(true);
      const qtdNum = lerNumero(quantidade);
      const precoNum = lerNumero(precoTotal);
      const minNum = lerNumero(estoqueMinimo);

      const dados = {
        nome: nome.trim(),
        quantidade: qtdNum,
        unidade_medida: unidadeMedida,
        preco_total: precoNum,
        estoque_minimo: minNum,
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
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao guardar item no estoque.');
    } finally {
      setSalvando(false);
    }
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

  const formatarParaCampo = (valor: number | string) =>
    String(Number(valor)).replace('.', ',');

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
          <Text style={styles.headerTitle}>Controlo de Estoque</Text>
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
                  <Text style={styles.label}>Qtd Comprada *</Text>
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