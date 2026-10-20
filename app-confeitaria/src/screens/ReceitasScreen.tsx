import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { custoIngrediente, formatarReais, unidadesCompativeis } from '../lib/custo';

interface ItemEstoque {
  id: string;
  nome: string;
  quantidade: number;
  unidade_medida: string;
  preco_total: number;
}

interface IngredienteReceita {
  id: string;
  estoque_id: string;
  quantidade: number;
  unidade: string;
  estoque: ItemEstoque | null;
}

interface Receita {
  id: string;
  nome: string;
  rendimento_qtd: number;
  rendimento_unidade: string;
  receita_ingredientes: IngredienteReceita[];
}

// Lê números no formato brasileiro: "1.000" = mil, "1,5" = um e meio
const numero = (texto: string): number => {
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

function calcularCustos(receita: Receita) {
  let total = 0;
  let incompletos = 0;
  receita.receita_ingredientes.forEach((ing) => {
    const custo = ing.estoque ? custoIngrediente(ing.estoque, Number(ing.quantidade), ing.unidade) : null;
    if (custo === null) incompletos += 1;
    else total += custo;
  });
  const porUnidade = receita.rendimento_qtd > 0 ? total / Number(receita.rendimento_qtd) : 0;
  return { total, porUnidade, incompletos };
}

export default function ReceitasScreen() {
  const { user } = useAuth();
  const [receitas, setReceitas] = useState<Receita[]>([]);
  const [estoque, setEstoque] = useState<ItemEstoque[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal nova receita
  const [novaVisible, setNovaVisible] = useState(false);
  const [nomeReceita, setNomeReceita] = useState('');
  const [rendQtd, setRendQtd] = useState('');
  const [rendUnidade, setRendUnidade] = useState('');
  const [salvando, setSalvando] = useState(false);

  // Modal detalhe (ficha técnica)
  const [receitaAbertaId, setReceitaAbertaId] = useState<string | null>(null);
  const [itemSelecionado, setItemSelecionado] = useState<ItemEstoque | null>(null);
  const [qtdUsada, setQtdUsada] = useState('');
  const [unidadeUsada, setUnidadeUsada] = useState('g');
  const [adicionando, setAdicionando] = useState(false);
  const [editandoIngId, setEditandoIngId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  const receitaAberta = useMemo(
    () => receitas.find((r) => r.id === receitaAbertaId) || null,
    [receitas, receitaAbertaId]
  );

  const carregar = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const [rec, est] = await Promise.all([
        supabase
          .from('receitas')
          .select('*, receita_ingredientes(*, estoque(*))')
          .eq('user_id', user.id)
          .order('nome', { ascending: true }),
        supabase.from('estoque').select('*').eq('user_id', user.id).order('nome', { ascending: true }),
      ]);
      if (rec.error) throw rec.error;
      if (est.error) throw est.error;
      setReceitas((rec.data as Receita[]) || []);
      setEstoque((est.data as ItemEstoque[]) || []);
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Não foi possível carregar as receitas.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const handleCriarReceita = async () => {
    if (!nomeReceita.trim()) {
      Alert.alert('Atenção', 'Informe o nome da receita.');
      return;
    }
    const qtd = numero(rendQtd) || 1;
    try {
      setSalvando(true);
      const { error } = await supabase.from('receitas').insert([
        {
          user_id: user?.id,
          nome: nomeReceita.trim(),
          rendimento_qtd: qtd,
          rendimento_unidade: rendUnidade.trim() || 'porção',
        },
      ]);
      if (error) throw error;
      setNomeReceita('');
      setRendQtd('');
      setRendUnidade('');
      setNovaVisible(false);
      carregar();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Não foi possível criar a receita.');
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluirReceita = (receita: Receita) => {
    Alert.alert('Excluir receita', `Deseja mesmo remover "${receita.nome}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('receitas').delete().eq('id', receita.id);
          if (error) {
            Alert.alert('Erro', 'Não foi possível excluir a receita.');
            return;
          }
          setReceitaAbertaId(null);
          carregar();
        },
      },
    ]);
  };

  const escolherItem = (item: ItemEstoque) => {
    setItemSelecionado(item);
    const compativeis = unidadesCompativeis(item.unidade_medida);
    setUnidadeUsada(compativeis.includes(item.unidade_medida as any) ? item.unidade_medida : compativeis[0] || 'g');
  };

  const handleAdicionarIngrediente = async () => {
    if (!receitaAberta || !itemSelecionado) {
      Alert.alert('Atenção', 'Escolha um item do estoque.');
      return;
    }
    const qtd = numero(qtdUsada);
    if (qtd <= 0) {
      Alert.alert('Atenção', 'Informe a quantidade usada na receita.');
      return;
    }
    try {
      setAdicionando(true);
      const { error } = editandoIngId
        ? await supabase
            .from('receita_ingredientes')
            .update({ estoque_id: itemSelecionado.id, quantidade: qtd, unidade: unidadeUsada })
            .eq('id', editandoIngId)
        : await supabase.from('receita_ingredientes').insert([
            {
              user_id: user?.id,
              receita_id: receitaAberta.id,
              estoque_id: itemSelecionado.id,
              quantidade: qtd,
              unidade: unidadeUsada,
            },
          ]);
      if (error) throw error;
      limparFormIngrediente();
      carregar();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Não foi possível adicionar o ingrediente.');
    } finally {
      setAdicionando(false);
    }
  };

  const handleRemoverIngrediente = async (id: string) => {
    const { error } = await supabase.from('receita_ingredientes').delete().eq('id', id);
    if (error) {
      Alert.alert('Erro', 'Não foi possível remover o ingrediente.');
      return;
    }
    carregar();
  };

  const limparFormIngrediente = () => {
    setEditandoIngId(null);
    setItemSelecionado(null);
    setQtdUsada('');
  };

  const iniciarEdicaoIngrediente = (ing: IngredienteReceita) => {
    const item = estoque.find((e) => e.id === ing.estoque_id) || ing.estoque;
    if (!item) {
      Alert.alert('Atenção', 'O item do estoque não existe mais. Remova este ingrediente e adicione de novo.');
      return;
    }
    setEditandoIngId(ing.id);
    setItemSelecionado(item);
    setQtdUsada(String(Number(ing.quantidade)).replace('.', ','));
    setUnidadeUsada(ing.unidade);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  };

  const fecharDetalhe = () => {
    setReceitaAbertaId(null);
    limparFormIngrediente();
  };

  // Botão "voltar" do Android: fecha a pasta da receita em vez de sair da tela
  useEffect(() => {
    if (!receitaAbertaId) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      fecharDetalhe();
      return true;
    });
    return () => sub.remove();
  }, [receitaAbertaId]);

  if (loading && receitas.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#E74C3C" />
      </View>
    );
  }

  const custosAberta = receitaAberta ? calcularCustos(receitaAberta) : null;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.headerContainer}>
          <Text style={styles.headerTitle}>Minhas Receitas</Text>
          <Text style={styles.headerSubtitle}>Toque em uma receita para abrir e adicionar os ingredientes</Text>
        </View>

        {receitas.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="book-outline" size={40} color="#BDC3C7" />
            </View>
            <Text style={styles.emptyText}>Nenhuma receita criada ainda</Text>
            <Text style={styles.emptySubText}>
              Toque no botão "+" abaixo para cadastrar a sua primeira receita e calcular o custo de produção.
            </Text>
          </View>
        ) : (
          receitas.map((item) => {
            const c = calcularCustos(item);
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.card}
                activeOpacity={0.8}
                onPress={() => setReceitaAbertaId(item.id)}
              >
                <View style={styles.cardLeft}>
                  <View style={styles.iconBox}>
                    <Ionicons name="folder-outline" size={22} color="#E74C3C" />
                  </View>
                  <View style={styles.cardInfo}>
                    <Text style={styles.itemName}>{item.nome}</Text>
                    <Text style={styles.itemSub}>
                      Rende {item.rendimento_qtd} {item.rendimento_unidade} · {item.receita_ingredientes.length}{' '}
                      {item.receita_ingredientes.length === 1 ? 'ingrediente' : 'ingredientes'}
                    </Text>
                  </View>
                </View>
                <View style={styles.cardRight}>
                  <Text style={styles.costTitle}>Custo total</Text>
                  <Text style={styles.costValue}>{formatarReais(c.total)}</Text>
                  <Text style={styles.costUnit}>{formatarReais(c.porUnidade)} / un.</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#95A5A6" style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <TouchableOpacity style={styles.fab} onPress={() => setNovaVisible(true)} activeOpacity={0.85}>
        <Ionicons name="add" size={30} color="#FFF" />
      </TouchableOpacity>

      {/* Modal: nova receita */}
      <Modal visible={novaVisible} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Nova Receita</Text>
              <TouchableOpacity onPress={() => setNovaVisible(false)}>
                <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Nome da Receita *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Bolo de Cenoura com Chocolate"
              placeholderTextColor="#A6ACAF"
              value={nomeReceita}
              onChangeText={setNomeReceita}
            />

            <View style={styles.rowInputs}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.label}>Rendimento (qtd)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 10"
                  placeholderTextColor="#A6ACAF"
                  keyboardType="numeric"
                  value={rendQtd}
                  onChangeText={setRendQtd}
                />
              </View>
              <View style={{ flex: 1.4 }}>
                <Text style={styles.label}>Unidade</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: mini potes"
                  placeholderTextColor="#A6ACAF"
                  value={rendUnidade}
                  onChangeText={setRendUnidade}
                />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setNovaVisible(false)}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton]}
                onPress={handleCriarReceita}
                disabled={salvando}
              >
                {salvando ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveButtonText}>Criar Receita</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: ficha técnica */}
      {receitaAberta && custosAberta && (
        <View style={[styles.container, StyleSheet.absoluteFill]}>
            <View style={styles.detailHeader}>
              <TouchableOpacity onPress={fecharDetalhe} style={styles.detailBack}>
                <Ionicons name="arrow-back" size={24} color="#FFF" />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailTitle} numberOfLines={1}>
                  {receitaAberta.nome}
                </Text>
                <Text style={styles.detailSub}>
                  Rende {receitaAberta.rendimento_qtd} {receitaAberta.rendimento_unidade}
                </Text>
              </View>
              <TouchableOpacity onPress={() => handleExcluirReceita(receitaAberta)} style={styles.detailBack}>
                <Ionicons name="trash-outline" size={22} color="#FFF" />
              </TouchableOpacity>
            </View>

            <ScrollView ref={scrollRef} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
              <View style={styles.summaryRow}>
                <View style={styles.summaryBox}>
                  <Text style={styles.costTitle}>Custo total</Text>
                  <Text style={styles.summaryValue}>{formatarReais(custosAberta.total)}</Text>
                </View>
                <View style={styles.summaryBox}>
                  <Text style={styles.costTitle}>Custo por unidade</Text>
                  <Text style={styles.summaryValue}>{formatarReais(custosAberta.porUnidade)}</Text>
                </View>
              </View>

              {custosAberta.incompletos > 0 && (
                <Text style={styles.avisoTexto}>
                  ⚠️ {custosAberta.incompletos} ingrediente(s) sem custo calculado (unidade incompatível com o estoque).
                </Text>
              )}

              <Text style={styles.sectionTitle}>Ingredientes</Text>
              {receitaAberta.receita_ingredientes.length === 0 ? (
                <Text style={styles.emptySubText}>Nenhum ingrediente ainda. Adicione abaixo.</Text>
              ) : (
                receitaAberta.receita_ingredientes.map((ing) => {
                  const custo = ing.estoque
                    ? custoIngrediente(ing.estoque, Number(ing.quantidade), ing.unidade)
                    : null;
                  return (
                    <View key={ing.id} style={styles.ingRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemName}>{ing.estoque?.nome || 'Item removido'}</Text>
                        <Text style={styles.itemSub}>
                          {ing.quantidade} {ing.unidade}
                        </Text>
                      </View>
                      <Text style={styles.costValue}>{custo === null ? '—' : formatarReais(custo)}</Text>
                      <TouchableOpacity style={styles.editIconButton} onPress={() => iniciarEdicaoIngrediente(ing)}>
                        <Ionicons name="pencil-outline" size={16} color="#2C3E50" />
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.deleteIconButton} onPress={() => handleRemoverIngrediente(ing.id)}>
                        <Ionicons name="close" size={18} color="#E74C3C" />
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}

              <Text style={styles.sectionTitle}>{editandoIngId ? 'Editar ingrediente' : 'Adicionar ingrediente'}</Text>
              {estoque.length === 0 ? (
                <Text style={styles.emptySubText}>Cadastre itens na tela de Estoque primeiro.</Text>
              ) : (
                <>
                  <Text style={styles.label}>Item do estoque</Text>
                  <View style={styles.chipRow}>
                    {estoque.map((item) => (
                      <TouchableOpacity
                        key={item.id}
                        style={[styles.chip, itemSelecionado?.id === item.id && styles.chipActive]}
                        onPress={() => escolherItem(item)}
                      >
                        <Text style={[styles.chipText, itemSelecionado?.id === item.id && styles.chipTextActive]}>
                          {item.nome}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {itemSelecionado && (
                    <>
                      <View style={styles.rowInputs}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.label}>Quantidade usada</Text>
                          <TextInput
                            style={styles.input}
                            placeholder="Ex: 200"
                            placeholderTextColor="#A6ACAF"
                            keyboardType="numeric"
                            value={qtdUsada}
                            onChangeText={setQtdUsada}
                          />
                        </View>
                      </View>
                      <Text style={styles.label}>Unidade</Text>
                      <View style={styles.chipRow}>
                        {unidadesCompativeis(itemSelecionado.unidade_medida).map((un) => (
                          <TouchableOpacity
                            key={un}
                            style={[styles.chip, unidadeUsada === un && styles.chipActive]}
                            onPress={() => setUnidadeUsada(un)}
                          >
                            <Text style={[styles.chipText, unidadeUsada === un && styles.chipTextActive]}>{un}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <TouchableOpacity
                        style={[styles.modalButton, styles.saveButton, { marginTop: 14 }]}
                        onPress={handleAdicionarIngrediente}
                        disabled={adicionando}
                      >
                        {adicionando ? (
                          <ActivityIndicator color="#FFF" />
                        ) : (
                          <Text style={styles.saveButtonText}>{editandoIngId ? 'Salvar alteração' : 'Adicionar'}</Text>
                        )}
                      </TouchableOpacity>
                      {editandoIngId && (
                        <TouchableOpacity
                          style={[styles.modalButton, styles.cancelButton, { marginTop: 10, marginRight: 0 }]}
                          onPress={limparFormIngrediente}
                        >
                          <Text style={styles.cancelButtonText}>Cancelar edição</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </>
              )}
            </ScrollView>
          </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F7' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollContent: { padding: 20, paddingBottom: 100 },
  headerContainer: { marginBottom: 20 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  headerSubtitle: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, padding: 20 },
  emptyIconCircle: { width: 80, height: 80, borderRadius: 40, backgroundColor: '#EAEDED', justifyContent: 'center', alignItems: 'center', marginBottom: 15 },
  emptyText: { fontSize: 16, fontWeight: 'bold', color: '#34495E' },
  emptySubText: { fontSize: 13, color: '#95A5A6', textAlign: 'center', marginTop: 6, lineHeight: 18 },
  card: { backgroundColor: '#FFF', padding: 16, borderRadius: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, elevation: 2 },
  cardLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  iconBox: { width: 42, height: 42, borderRadius: 10, backgroundColor: '#FDEDEC', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  cardInfo: { flex: 1 },
  itemName: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50' },
  itemSub: { fontSize: 12, color: '#7F8C8D', marginTop: 2 },
  cardRight: { alignItems: 'flex-end', marginLeft: 8 },
  costTitle: { fontSize: 11, color: '#7F8C8D' },
  costValue: { fontSize: 15, fontWeight: 'bold', color: '#16A085' },
  costUnit: { fontSize: 11, color: '#16A085', marginTop: 1 },
  fab: { position: 'absolute', bottom: 30, right: 25, backgroundColor: '#E74C3C', width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', elevation: 6 },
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
  detailHeader: { backgroundColor: '#2C3E50', paddingTop: 14, paddingBottom: 14, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center' },
  detailBack: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  detailTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold' },
  detailSub: { color: '#BDC3C7', fontSize: 12, marginTop: 2 },
  summaryRow: { flexDirection: 'row', marginBottom: 12 },
  summaryBox: { flex: 1, backgroundColor: '#FFF', borderRadius: 14, padding: 14, marginRight: 8, elevation: 2 },
  summaryValue: { fontSize: 20, fontWeight: 'bold', color: '#16A085', marginTop: 4 },
  avisoTexto: { fontSize: 12, color: '#D35400', marginBottom: 10 },
  sectionTitle: { fontSize: 15, fontWeight: 'bold', color: '#2C3E50', marginTop: 18, marginBottom: 8 },
  ingRow: { backgroundColor: '#FFF', borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 8, elevation: 1 },
  editIconButton: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#EAEDED', justifyContent: 'center', alignItems: 'center', marginLeft: 10 },
  deleteIconButton: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#FDEDEC', justifyContent: 'center', alignItems: 'center', marginLeft: 10 },
});