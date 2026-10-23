import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Modal, Alert, ActivityIndicator, BackHandler, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useFocusEffect } from '@react-navigation/native';
import { calcularCustoIngrediente, formatarMoeda } from '../lib/custo';

const UNIDADES_RECEITA = ['g', 'kg', 'ml', 'L', 'un'];

export default function ReceitasScreen() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [receitas, setReceitas] = useState<any[]>([]);
  const [estoque, setEstoque] = useState<any[]>([]);

  const [receitaAtiva, setReceitaAtiva] = useState<any | null>(null);

  // Modal Nova Receita
  const [modalNovaReceita, setModalNovaReceita] = useState(false);
  const [nomeNova, setNomeNova] = useState('');
  const [rendimentoQtd, setRendimentoQtd] = useState('1');
  const [precoVenda, setPrecoVenda] = useState('');
  const [salvandoReceita, setSalvandoReceita] = useState(false);

  // Modal Editar Receita
  const [modalEditarReceita, setModalEditarReceita] = useState(false);
  const [editNome, setEditNome] = useState('');
  const [editRendimentoQtd, setEditRendimentoQtd] = useState('');
  const [editPrecoVenda, setEditPrecoVenda] = useState('');
  const [salvandoEdicaoReceita, setSalvandoEdicaoReceita] = useState(false);

  // Modal Ingrediente
  const [modalIngrediente, setModalIngrediente] = useState(false);
  const [estoqueIdSel, setEstoqueIdSel] = useState('');
  const [qtdUso, setQtdUso] = useState('');
  const [unidadeUso, setUnidadeUso] = useState('g');
  const [ingredienteEditandoId, setIngredienteEditandoId] = useState<string | null>(null);
  const [salvandoIngrediente, setSalvandoIngrediente] = useState(false);

  const carregarDados = async () => {
    if (!user) return;
    try {
      const [resEstoque, resReceitas] = await Promise.all([
        supabase.from('estoque').select('*').eq('user_id', user.id).order('nome'),
        supabase
          .from('receitas')
          .select(`*, receita_ingredientes (id, receita_id, estoque_id, quantidade, unidade, estoque (*))`)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ]);

      if (resEstoque.error) throw resEstoque.error;
      if (resReceitas.error) throw resReceitas.error;

      setEstoque(resEstoque.data || []);
      const lista = resReceitas.data || [];
      setReceitas(lista);

      if (receitaAtiva) {
        const atualizada = lista.find((r) => r.id === receitaAtiva.id);
        setReceitaAtiva(atualizada || null);
      }
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao carregar receitas.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(useCallback(() => { carregarDados(); }, [user]));

  useEffect(() => {
    const onBackPress = () => {
      if (modalEditarReceita) { setModalEditarReceita(false); return true; }
      if (modalIngrediente) { setModalIngrediente(false); return true; }
      if (modalNovaReceita) { setModalNovaReceita(false); return true; }
      if (receitaAtiva) { setReceitaAtiva(null); return true; }
      return false;
    };
    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => subscription.remove();
  }, [receitaAtiva, modalNovaReceita, modalIngrediente, modalEditarReceita]);

  const onRefresh = () => { setRefreshing(true); carregarDados(); };

  const handleCriarReceita = async () => {
    if (!nomeNova.trim()) { Alert.alert('Atenção', 'Informe o nome da receita.'); return; }
    
    const qtd = parseFloat(rendimentoQtd.replace(',', '.')) || 1;
    const precoV = parseFloat(precoVenda.replace(',', '.')) || 0;

    try {
      setSalvandoReceita(true);
      const { data, error } = await supabase
        .from('receitas')
        .insert([{
          user_id: user?.id,
          nome: nomeNova.trim(),
          rendimento: qtd,
          preco_venda: precoV,
        }])
        .select(`*, receita_ingredientes (id, receita_id, estoque_id, quantidade, unidade, estoque (*))`)
        .single();

      if (error) throw error;
      setModalNovaReceita(false);
      setNomeNova(''); setRendimentoQtd('1'); setPrecoVenda('');
      await carregarDados();
      if (data) setReceitaAtiva(data);
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Não foi possível criar a receita.');
    } finally {
      setSalvandoReceita(false);
    }
  };

  const abrirEdicaoReceita = () => {
    if (!receitaAtiva) return;
    setEditNome(receitaAtiva.nome);
    setEditRendimentoQtd(String(receitaAtiva.rendimento || 1).replace('.', ','));
    setEditPrecoVenda(String(receitaAtiva.preco_venda || 0).replace('.', ','));
    setModalEditarReceita(true);
  };

  const handleSalvarEdicaoReceita = async () => {
    if (!editNome.trim()) { Alert.alert('Atenção', 'Informe o nome da receita.'); return; }
    const qtd = parseFloat(editRendimentoQtd.replace(',', '.')) || 1;
    const precoV = parseFloat(editPrecoVenda.replace(',', '.')) || 0;

    try {
      setSalvandoEdicaoReceita(true);
      const { error } = await supabase
        .from('receitas')
        .update({ nome: editNome.trim(), rendimento: qtd, preco_venda: precoV })
        .eq('id', receitaAtiva.id);
      if (error) throw error;
      setModalEditarReceita(false);
      await carregarDados();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Não foi possível atualizar a receita.');
    } finally {
      setSalvandoEdicaoReceita(false);
    }
  };

  const handleExcluirReceita = (id: string, nome: string) => {
    Alert.alert('Excluir Receita', `Deseja apagar "${nome}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: async () => {
          try {
            const { error } = await supabase.from('receitas').delete().eq('id', id);
            if (error) throw error;
            setReceitaAtiva(null); carregarDados();
          } catch (error: any) { Alert.alert('Erro', error.message || 'Erro ao apagar receita.'); }
        }
      },
    ]);
  };

  const handleSalvarIngrediente = async () => {
    if (!estoqueIdSel || !qtdUso.trim()) { Alert.alert('Atenção', 'Selecione um item do estoque e a quantidade.'); return; }
    const qtd = parseFloat(qtdUso.replace(',', '.'));
    if (isNaN(qtd) || qtd <= 0) { Alert.alert('Atenção', 'Quantidade inválida.'); return; }

    try {
      setSalvandoIngrediente(true);
      if (ingredienteEditandoId) {
        const { error } = await supabase.from('receita_ingredientes')
          .update({ estoque_id: estoqueIdSel, quantidade: qtd, unidade: unidadeUso })
          .eq('id', ingredienteEditandoId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('receita_ingredientes')
          .insert([{ user_id: user?.id, receita_id: receitaAtiva.id, estoque_id: estoqueIdSel, quantidade: qtd, unidade: unidadeUso }]);
        if (error) throw error;
      }
      setModalIngrediente(false); fecharModalIngrediente(); carregarDados();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao salvar ingrediente.');
    } finally {
      setSalvandoIngrediente(false);
    }
  };

  const handleExcluirIngrediente = async (id: string) => {
    try {
      const { error } = await supabase.from('receita_ingredientes').delete().eq('id', id);
      if (error) throw error; carregarDados();
    } catch (error: any) { Alert.alert('Erro', error.message || 'Erro ao remover ingrediente.'); }
  };

  const abrirNovoIngrediente = () => {
    setIngredienteEditandoId(null);
    setEstoqueIdSel(estoque.length > 0 ? estoque[0].id : '');
    setQtdUso(''); setUnidadeUso('g'); setModalIngrediente(true);
  };

  const abrirEdicaoIngrediente = (ing: any) => {
    setIngredienteEditandoId(ing.id); setEstoqueIdSel(ing.estoque_id);
    setQtdUso(String(ing.quantidade).replace('.', ',')); setUnidadeUso(ing.unidade); setModalIngrediente(true);
  };

  const fecharModalIngrediente = () => { setModalIngrediente(false); setIngredienteEditandoId(null); setEstoqueIdSel(''); setQtdUso(''); setUnidadeUso('g'); };

  const calcularTotaisReceita = (ingredientes: any[], precoVenda: number) => {
    let custoTotal = 0;
    let algumSemCusto = false;
    (ingredientes || []).forEach((ing) => {
      const itemEstoque = ing.estoque;
      if (!itemEstoque) { algumSemCusto = true; return; }
      const c = calcularCustoIngrediente(itemEstoque.preco_total, itemEstoque.quantidade, itemEstoque.unidade_medida, ing.quantidade, ing.unidade);
      if (c === null) algumSemCusto = true; else custoTotal += c;
    });
    
    const lucroRS = precoVenda - custoTotal;
    const margemPercentual = precoVenda > 0 ? (lucroRS / precoVenda) * 100 : 0;
    
    return { custoTotal, lucroRS, margemPercentual, algumSemCusto };
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color="#E74C3C" /></View>;

  return (
    <View style={styles.container}>
      {receitaAtiva ? (
        (() => {
          const ingredientes = receitaAtiva.receita_ingredientes || [];
          const rendimento = receitaAtiva.rendimento || 1;
          const precoV = receitaAtiva.preco_venda || 0;
          const { custoTotal, lucroRS, margemPercentual, algumSemCusto } = calcularTotaisReceita(ingredientes, precoV);
          const custoPorUnidade = custoTotal / rendimento;
          const lucroCor = lucroRS >= 0 ? '#16A085' : '#E74C3C'; // Verde se lucro, Vermelho se prejuízo

          return (
            <>
              <View style={styles.headerPasta}>
                <TouchableOpacity style={styles.btnVoltar} onPress={() => setReceitaAtiva(null)}>
                  <Ionicons name="arrow-back" size={22} color="#2C3E50" />
                  <Text style={styles.btnVoltarTexto}>Receitas</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnTrashPasta} onPress={() => handleExcluirReceita(receitaAtiva.id, receitaAtiva.nome)}>
                  <Ionicons name="trash-outline" size={20} color="#E74C3C" />
                </TouchableOpacity>
              </View>

              <ScrollView contentContainerStyle={styles.scrollContent}>
                <View style={styles.tituloRow}>
                  <Ionicons name="folder-open" size={28} color="#E67E22" style={{ marginRight: 8 }} />
                  <Text style={styles.nomeReceitaPasta}>{receitaAtiva.nome}</Text>
                  <TouchableOpacity style={styles.btnEditarReceita} onPress={abrirEdicaoReceita}>
                    <Ionicons name="pencil-outline" size={20} color="#2C3E50" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.rendimentoPastaText}>Rendimento: <Text style={{ fontWeight: 'bold' }}>{rendimento} un</Text></Text>

                <View style={styles.cardsResumoRow}>
                  <View style={styles.cardResumo}>
                    <Text style={styles.cardResumoRotulo}>CUSTO TOTAL</Text>
                    <Text style={styles.cardResumoValor}>{formatarMoeda(custoTotal)}</Text>
                    <Text style={styles.cardResumoSub}>Custo unitário: {formatarMoeda(custoPorUnidade)}</Text>
                  </View>
                  <View style={[styles.cardResumo, styles.cardResumoDestaque]}>
                    <Text style={styles.cardResumoRotulo}>PREÇO DE VENDA</Text>
                    <Text style={styles.cardResumoValorDestaque}>{formatarMoeda(precoV)}</Text>
                    <Text style={[styles.cardResumoSub, { color: lucroCor, fontWeight: 'bold' }]}>
                      Lucro: {formatarMoeda(lucroRS)} ({margemPercentual.toFixed(1)}%)
                    </Text>
                  </View>
                </View>

                {algumSemCusto && (
                  <View style={styles.bannerAviso}>
                    <Ionicons name="alert-circle-outline" size={18} color="#D35400" />
                    <Text style={styles.bannerAvisoTexto}>Algum ingrediente usa unidade incompatível com o estoque.</Text>
                  </View>
                )}

                <View style={styles.secaoHeader}>
                  <Text style={styles.secaoTitulo}>Ingredientes ({ingredientes.length})</Text>
                  <TouchableOpacity style={styles.btnAddIng} onPress={abrirNovoIngrediente}>
                    <Ionicons name="add-circle" size={20} color="#E74C3C" />
                    <Text style={styles.btnAddIngTexto}>Adicionar</Text>
                  </TouchableOpacity>
                </View>

                {ingredientes.length === 0 ? (
                  <View style={styles.emptyPasta}>
                    <Text style={styles.emptyPastaTexto}>Nenhum ingrediente adicionado.</Text>
                  </View>
                ) : (
                  ingredientes.map((ing: any) => {
                    const itemEstoque = ing.estoque;
                    const custoIng = itemEstoque ? calcularCustoIngrediente(itemEstoque.preco_total, itemEstoque.quantidade, itemEstoque.unidade_medida, ing.quantidade, ing.unidade) : null;

                    return (
                      <View key={ing.id} style={styles.cardIngrediente}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.nomeIngrediente}>{itemEstoque ? itemEstoque.nome : 'Não encontrado'}</Text>
                          <Text style={styles.qtdIngrediente}>Usa: {ing.quantidade} {ing.unidade}</Text>
                        </View>
                        <View style={styles.ingRight}>
                          <Text style={styles.custoIngredienteTexto}>{custoIng !== null ? formatarMoeda(custoIng) : '—'}</Text>
                          <TouchableOpacity style={styles.btnActionIng} onPress={() => abrirEdicaoIngrediente(ing)}>
                            <Ionicons name="pencil-outline" size={16} color="#2C3E50" />
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.btnActionIng} onPress={() => handleExcluirIngrediente(ing.id)}>
                            <Ionicons name="trash-outline" size={16} color="#E74C3C" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })
                )}
              </ScrollView>
            </>
          );
        })()
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.scrollContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
            <View style={styles.headerContainer}>
              <Text style={styles.headerTitle}>Minhas Receitas</Text>
              <Text style={styles.headerSubtitle}>{receitas.length} receitas cadastradas</Text>
            </View>

            {receitas.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="folder-open-outline" size={40} color="#BDC3C7" />
                <Text style={styles.emptyText}>Nenhuma receita cadastrada</Text>
              </View>
            ) : (
              receitas.map((rec) => {
                const precoV = rec.preco_venda || 0;
                const { custoTotal, lucroRS } = calcularTotaisReceita(rec.receita_ingredientes || [], precoV);
                const lucroCor = lucroRS >= 0 ? '#16A085' : '#E74C3C';

                return (
                  <TouchableOpacity key={rec.id} style={styles.cardPasta} onPress={() => setReceitaAtiva(rec)}>
                    <View style={styles.cardPastaIconBox}><Ionicons name="folder" size={26} color="#E67E22" /></View>
                    <View style={styles.cardPastaInfo}>
                      <Text style={styles.cardPastaNome}>{rec.nome}</Text>
                      <Text style={styles.cardPastaRendimento}>Rende: {rec.rendimento || 1} un</Text>
                      <Text style={styles.cardPastaValores}>Custo: <Text style={{ fontWeight: 'bold' }}>{formatarMoeda(custoTotal)}</Text> • Venda: {formatarMoeda(precoV)}</Text>
                      <Text style={{ fontSize: 12, color: lucroCor, fontWeight: '500', marginTop: 2 }}>
                        Lucro Bruto: {formatarMoeda(lucroRS)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#BDC3C7" />
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
          <TouchableOpacity style={styles.fab} onPress={() => setModalNovaReceita(true)}><Ionicons name="add" size={30} color="#FFF" /></TouchableOpacity>
        </>
      )}

      {/* Modal Nova Receita */}
      <Modal visible={modalNovaReceita} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Nova Receita</Text>
            <Text style={styles.label}>Nome *</Text>
            <TextInput style={styles.input} value={nomeNova} onChangeText={setNomeNova} />
            
            <View style={styles.rowInputs}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.label}>Rendimento (un) *</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={rendimentoQtd} onChangeText={setRendimentoQtd} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Preço Venda (R$)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={precoVenda} onChangeText={setPrecoVenda} />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={() => setModalNovaReceita(false)}><Text style={styles.cancelButtonText}>Cancelar</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.modalButton, styles.saveButton]} onPress={handleCriarReceita}><Text style={styles.saveButtonText}>Criar</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Editar Receita */}
      <Modal visible={modalEditarReceita} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Editar Receita</Text>
            <Text style={styles.label}>Nome *</Text>
            <TextInput style={styles.input} value={editNome} onChangeText={setEditNome} />
            
            <View style={styles.rowInputs}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.label}>Rendimento (un) *</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={editRendimentoQtd} onChangeText={setEditRendimentoQtd} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Preço Venda (R$)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={editPrecoVenda} onChangeText={setEditPrecoVenda} />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={() => setModalEditarReceita(false)}><Text style={styles.cancelButtonText}>Cancelar</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.modalButton, styles.saveButton]} onPress={handleSalvarEdicaoReceita}><Text style={styles.saveButtonText}>Atualizar</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Ingrediente */}
      <Modal visible={modalIngrediente} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{ingredienteEditandoId ? 'Editar Insumo' : 'Adicionar Insumo'}</Text>
            {estoque.length === 0 ? (
               <Text style={styles.emptyPastaTexto}>Cadastre itens no Estoque primeiro.</Text>
            ) : (
              <>
                <ScrollView style={{ maxHeight: 120, marginVertical: 10 }}>
                  {estoque.map((item) => (
                    <TouchableOpacity key={item.id} style={[styles.itemEstoqueSelect, estoqueIdSel === item.id && styles.itemEstoqueSelectAtivo]} onPress={() => { setEstoqueIdSel(item.id); if (!UNIDADES_RECEITA.includes(unidadeUso)) setUnidadeUso(item.unidade_medida); }}>
                      <Text style={[styles.itemEstoqueSelectText, estoqueIdSel === item.id && styles.itemEstoqueSelectTextAtivo]}>{item.nome} ({item.quantidade} {item.unidade_medida})</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <Text style={styles.label}>Quantidade Usada</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={qtdUso} onChangeText={setQtdUso} />
                <View style={styles.chipRow}>
                  {UNIDADES_RECEITA.map((un) => (
                    <TouchableOpacity key={un} style={[styles.chip, unidadeUso === un && styles.chipActive]} onPress={() => setUnidadeUso(un)}>
                      <Text style={[styles.chipText, unidadeUso === un && styles.chipTextActive]}>{un}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.modalButtons}>
                  <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={fecharModalIngrediente}><Text style={styles.cancelButtonText}>Cancelar</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.modalButton, styles.saveButton]} onPress={handleSalvarIngrediente}><Text style={styles.saveButtonText}>Guardar</Text></TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F7' },
  scrollContent: { padding: 20, paddingBottom: 100 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerContainer: { marginBottom: 20 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  headerSubtitle: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, padding: 20 },
  emptyText: { fontSize: 16, fontWeight: 'bold', color: '#34495E', marginTop: 15 },
  cardPasta: { backgroundColor: '#FFF', padding: 16, borderRadius: 14, flexDirection: 'row', alignItems: 'center', marginBottom: 12, borderWidth: 1, borderColor: '#EAEDED', elevation: 2 },
  cardPastaIconBox: { width: 48, height: 48, borderRadius: 12, backgroundColor: '#FFEAD2', justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  cardPastaInfo: { flex: 1 },
  cardPastaNome: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', marginBottom: 2 },
  cardPastaRendimento: { fontSize: 12, color: '#7F8C8D', marginBottom: 4 },
  cardPastaValores: { fontSize: 13, color: '#2C3E50' },
  headerPasta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 15, paddingBottom: 5 },
  btnVoltar: { flexDirection: 'row', alignItems: 'center' },
  btnVoltarTexto: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', marginLeft: 6 },
  btnTrashPasta: { padding: 8 },
  tituloRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, marginBottom: 4 },
  nomeReceitaPasta: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50', flex: 1 },
  btnEditarReceita: { padding: 6, backgroundColor: '#EAEDED', borderRadius: 8, marginLeft: 8 },
  rendimentoPastaText: { fontSize: 14, color: '#7F8C8D', marginBottom: 16 },
  cardsResumoRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  cardResumo: { flex: 1, backgroundColor: '#FFF', padding: 14, borderRadius: 12, marginRight: 8, borderWidth: 1, borderColor: '#EAEDED' },
  cardResumoDestaque: { marginRight: 0, backgroundColor: '#E8F8F5', borderColor: '#A3E4D7' },
  cardResumoRotulo: { fontSize: 11, fontWeight: 'bold', color: '#7F8C8D', marginBottom: 4 },
  cardResumoValor: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50' },
  cardResumoValorDestaque: { fontSize: 18, fontWeight: 'bold', color: '#16A085' },
  cardResumoSub: { fontSize: 11, color: '#7F8C8D' },
  bannerAviso: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FCF3CF', padding: 12, borderRadius: 10, marginBottom: 16 },
  bannerAvisoTexto: { fontSize: 12, color: '#D35400', marginLeft: 8, flex: 1 },
  secaoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  secaoTitulo: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50' },
  btnAddIng: { flexDirection: 'row', alignItems: 'center' },
  btnAddIngTexto: { fontSize: 14, fontWeight: 'bold', color: '#E74C3C', marginLeft: 4 },
  emptyPasta: { padding: 30, alignItems: 'center' },
  emptyPastaTexto: { fontSize: 14, fontWeight: 'bold', color: '#7F8C8D' },
  cardIngrediente: { backgroundColor: '#FFF', padding: 14, borderRadius: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: '#EAEDED' },
  nomeIngrediente: { fontSize: 15, fontWeight: 'bold', color: '#2C3E50' },
  qtdIngrediente: { fontSize: 12, color: '#7F8C8D', marginTop: 2 },
  ingRight: { flexDirection: 'row', alignItems: 'center' },
  custoIngredienteTexto: { fontSize: 14, fontWeight: 'bold', color: '#2C3E50', marginRight: 10 },
  btnActionIng: { padding: 6, marginLeft: 2 },
  itemEstoqueSelect: { padding: 10, backgroundColor: '#F8F9FA', borderRadius: 8, marginBottom: 6, borderWidth: 1, borderColor: '#E5E8E8' },
  itemEstoqueSelectAtivo: { backgroundColor: '#2C3E50', borderColor: '#2C3E50' },
  itemEstoqueSelectText: { fontSize: 13, color: '#2C3E50' },
  itemEstoqueSelectTextAtivo: { color: '#FFF', fontWeight: 'bold' },
  fab: { position: 'absolute', bottom: 30, right: 25, backgroundColor: '#E74C3C', width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', elevation: 6 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: '#FFF', padding: 22, borderRadius: 18, elevation: 8 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50', marginBottom: 15 },
  label: { fontSize: 13, fontWeight: '600', color: '#34495E', marginBottom: 6, marginTop: 10 },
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
  saveButtonText: { color: '#FFF', fontWeight: 'bold' }
});