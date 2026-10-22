import React, { useState, useEffect, useCallback } from 'react';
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
  BackHandler,
  RefreshControl,
} from 'react-native';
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

  // Pasta selecionada
  const [receitaAtiva, setReceitaAtiva] = useState<any | null>(null);

  // Modal de Criar Receita
  const [modalNovaReceita, setModalNovaReceita] = useState(false);
  const [nomeNova, setNomeNova] = useState('');
  const [rendimentoQtd, setRendimentoQtd] = useState('1');
  const [rendimentoUn, setRendimentoUn] = useState('porção');
  const [salvandoReceita, setSalvandoReceita] = useState(false);

  // Modal de Editar Receita (Etapa 2)
  const [modalEditarReceita, setModalEditarReceita] = useState(false);
  const [editNome, setEditNome] = useState('');
  const [editRendimentoQtd, setEditRendimentoQtd] = useState('');
  const [editRendimentoUn, setEditRendimentoUn] = useState('');
  const [salvandoEdicaoReceita, setSalvandoEdicaoReceita] = useState(false);

  // Modal de Ingrediente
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
          .select(`
            *,
            receita_ingredientes (
              id,
              receita_id,
              estoque_id,
              quantidade,
              unidade,
              estoque (*)
            )
          `)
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

  useFocusEffect(
    useCallback(() => {
      carregarDados();
    }, [user])
  );

  useEffect(() => {
    const onBackPress = () => {
      if (modalEditarReceita) {
        setModalEditarReceita(false);
        return true;
      }
      if (modalIngrediente) {
        setModalIngrediente(false);
        return true;
      }
      if (modalNovaReceita) {
        setModalNovaReceita(false);
        return true;
      }
      if (receitaAtiva) {
        setReceitaAtiva(null);
        return true;
      }
      return false;
    };

    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => subscription.remove();
  }, [receitaAtiva, modalNovaReceita, modalIngrediente, modalEditarReceita]);

  const onRefresh = () => {
    setRefreshing(true);
    carregarDados();
  };

  const handleCriarReceita = async () => {
    if (!nomeNova.trim()) {
      Alert.alert('Atenção', 'Informe o nome da receita.');
      return;
    }

    const qtd = parseFloat(rendimentoQtd.replace(',', '.')) || 1;

    try {
      setSalvandoReceita(true);
      const { data, error } = await supabase
        .from('receitas')
        .insert([
          {
            user_id: user?.id,
            nome: nomeNova.trim(),
            rendimento_qtd: qtd > 0 ? qtd : 1,
            rendimento_unidade: rendimentoUn.trim() || 'porção',
          },
        ])
        .select(`
          *,
          receita_ingredientes (
            id, receita_id, estoque_id, quantidade, unidade, estoque (*)
          )
        `)
        .single();

      if (error) throw error;

      setModalNovaReceita(false);
      setNomeNova('');
      setRendimentoQtd('1');
      setRendimentoUn('porção');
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
    setEditRendimentoQtd(String(receitaAtiva.rendimento_qtd || 1).replace('.', ','));
    setEditRendimentoUn(receitaAtiva.rendimento_unidade || 'porção');
    setModalEditarReceita(true);
  };

  const handleSalvarEdicaoReceita = async () => {
    if (!editNome.trim()) {
      Alert.alert('Atenção', 'Informe o nome da receita.');
      return;
    }

    const qtd = parseFloat(editRendimentoQtd.replace(',', '.')) || 1;

    try {
      setSalvandoEdicaoReceita(true);
      const { error } = await supabase
        .from('receitas')
        .update({
          nome: editNome.trim(),
          rendimento_qtd: qtd > 0 ? qtd : 1,
          rendimento_unidade: editRendimentoUn.trim() || 'porção',
        })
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
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('receitas').delete().eq('id', id);
            if (error) throw error;
            setReceitaAtiva(null);
            carregarDados();
          } catch (error: any) {
            Alert.alert('Erro', error.message || 'Erro ao apagar receita.');
          }
        },
      },
    ]);
  };

  const handleSalvarIngrediente = async () => {
    if (!estoqueIdSel || !qtdUso.trim()) {
      Alert.alert('Atenção', 'Selecione um item do estoque e a quantidade usada.');
      return;
    }

    const qtd = parseFloat(qtdUso.replace(',', '.'));
    if (isNaN(qtd) || qtd <= 0) {
      Alert.alert('Atenção', 'Quantidade inválida.');
      return;
    }

    try {
      setSalvandoIngrediente(true);

      if (ingredienteEditandoId) {
        const { error } = await supabase
          .from('receita_ingredientes')
          .update({
            estoque_id: estoqueIdSel,
            quantidade: qtd,
            unidade: unidadeUso,
          })
          .eq('id', ingredienteEditandoId);

        if (error) throw error;
      } else {
        const { error } = await supabase.from('receita_ingredientes').insert([
          {
            user_id: user?.id,
            receita_id: receitaAtiva.id,
            estoque_id: estoqueIdSel,
            quantidade: qtd,
            unidade: unidadeUso,
          },
        ]);

        if (error) throw error;
      }

      setModalIngrediente(false);
      fecharModalIngrediente();
      carregarDados();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao salvar ingrediente.');
    } finally {
      setSalvandoIngrediente(false);
    }
  };

  const handleExcluirIngrediente = async (id: string) => {
    try {
      const { error } = await supabase.from('receita_ingredientes').delete().eq('id', id);
      if (error) throw error;
      carregarDados();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao remover ingrediente.');
    }
  };

  const abrirNovoIngrediente = () => {
    setIngredienteEditandoId(null);
    setEstoqueIdSel(estoque.length > 0 ? estoque[0].id : '');
    setQtdUso('');
    setUnidadeUso('g');
    setModalIngrediente(true);
  };

  const abrirEdicaoIngrediente = (ing: any) => {
    setIngredienteEditandoId(ing.id);
    setEstoqueIdSel(ing.estoque_id);
    setQtdUso(String(ing.quantidade).replace('.', ','));
    setUnidadeUso(ing.unidade);
    setModalIngrediente(true);
  };

  const fecharModalIngrediente = () => {
    setModalIngrediente(false);
    setIngredienteEditandoId(null);
    setEstoqueIdSel('');
    setQtdUso('');
    setUnidadeUso('g');
  };

  const calcularTotaisReceita = (ingredientes: any[]) => {
    let custoTotal = 0;
    let algumSemCusto = false;

    (ingredientes || []).forEach((ing) => {
      const itemEstoque = ing.estoque;
      if (!itemEstoque) {
        algumSemCusto = true;
        return;
      }
      const c = calcularCustoIngrediente(
        itemEstoque.preco_total,
        itemEstoque.quantidade,
        itemEstoque.unidade_medida,
        ing.quantidade,
        ing.unidade
      );
      if (c === null) {
        algumSemCusto = true;
      } else {
        custoTotal += c;
      }
    });

    return { custoTotal, algumSemCusto };
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#E74C3C" />
      </View>
    );
  }

  // Renderização condicional interna para evitar violar as regras dos React Hooks
  return (
    <View style={styles.container}>
      {receitaAtiva ? (
        // PASTA ABERTA
        (() => {
          const ingredientes = receitaAtiva.receita_ingredientes || [];
          const { custoTotal, algumSemCusto } = calcularTotaisReceita(ingredientes);
          const rendimento = receitaAtiva.rendimento_qtd || 1;
          const custoPorUnidade = custoTotal / rendimento;

          return (
            <>
              <View style={styles.headerPasta}>
                <TouchableOpacity
                  style={styles.btnVoltar}
                  onPress={() => setReceitaAtiva(null)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="arrow-back" size={22} color="#2C3E50" />
                  <Text style={styles.btnVoltarTexto}>Receitas</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.btnTrashPasta}
                  onPress={() => handleExcluirReceita(receitaAtiva.id, receitaAtiva.nome)}
                >
                  <Ionicons name="trash-outline" size={20} color="#E74C3C" />
                </TouchableOpacity>
              </View>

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
                <View style={styles.tituloRow}>
                  <Ionicons name="folder-open" size={28} color="#E67E22" style={{ marginRight: 8 }} />
                  <Text style={styles.nomeReceitaPasta}>{receitaAtiva.nome}</Text>
                  <TouchableOpacity style={styles.btnEditarReceita} onPress={abrirEdicaoReceita}>
                    <Ionicons name="pencil-outline" size={20} color="#2C3E50" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.rendimentoPastaText}>
                  Rendimento: <Text style={{ fontWeight: 'bold' }}>{rendimento} {receitaAtiva.rendimento_unidade}</Text>
                </Text>

                <View style={styles.cardsResumoRow}>
                  <View style={styles.cardResumo}>
                    <Text style={styles.cardResumoRotulo}>CUSTO TOTAL</Text>
                    <Text style={styles.cardResumoValor}>{formatarMoeda(custoTotal)}</Text>
                  </View>
                  <View style={[styles.cardResumo, styles.cardResumoDestaque]}>
                    <Text style={styles.cardResumoRotulo}>POR UNIDADE</Text>
                    <Text style={styles.cardResumoValorDestaque}>{formatarMoeda(custoPorUnidade)}</Text>
                    <Text style={styles.cardResumoSub}>/{receitaAtiva.rendimento_unidade}</Text>
                  </View>
                </View>

                {algumSemCusto && (
                  <View style={styles.bannerAviso}>
                    <Ionicons name="alert-circle-outline" size={18} color="#D35400" />
                    <Text style={styles.bannerAvisoTexto}>
                      Algum ingrediente usa unidade incompatível com o estoque ou teve o item removido.
                    </Text>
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
                    <Text style={styles.emptyPastaSub}>
                      Toque em "+ Adicionar" para calcular o custo a partir do estoque.
                    </Text>
                  </View>
                ) : (
                  ingredientes.map((ing: any) => {
                    const itemEstoque = ing.estoque;
                    const custoIng = itemEstoque
                      ? calcularCustoIngrediente(
                          itemEstoque.preco_total,
                          itemEstoque.quantidade,
                          itemEstoque.unidade_medida,
                          ing.quantidade,
                          ing.unidade
                        )
                      : null;

                    return (
                      <View key={ing.id} style={styles.cardIngrediente}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.nomeIngrediente}>
                            {itemEstoque ? itemEstoque.nome : 'Item não encontrado'}
                          </Text>
                          <Text style={styles.qtdIngrediente}>
                            Usa: {ing.quantidade} {ing.unidade}
                            {itemEstoque && ` (Estoque: ${itemEstoque.quantidade} ${itemEstoque.unidade_medida})`}
                          </Text>
                        </View>

                        <View style={styles.ingRight}>
                          <Text style={styles.custoIngredienteTexto}>
                            {custoIng !== null ? formatarMoeda(custoIng) : '—'}
                          </Text>

                          <TouchableOpacity
                            style={styles.btnActionIng}
                            onPress={() => abrirEdicaoIngrediente(ing)}
                          >
                            <Ionicons name="pencil-outline" size={16} color="#2C3E50" />
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.btnActionIng}
                            onPress={() => handleExcluirIngrediente(ing.id)}
                          >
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
        // LISTA DE PASTAS (RECEITAS)
        <>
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
              <Text style={styles.headerTitle}>Minhas Receitas</Text>
              <Text style={styles.headerSubtitle}>
                {receitas.length} {receitas.length === 1 ? 'receita cadastrada' : 'receitas cadastradas'}
              </Text>
            </View>

            {receitas.length === 0 ? (
              <View style={styles.emptyContainer}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="folder-open-outline" size={40} color="#BDC3C7" />
                </View>
                <Text style={styles.emptyText}>Nenhuma receita cadastrada</Text>
                <Text style={styles.emptySubText}>
                  Toque no botão "+" para criar a sua primeira receita em pasta.
                </Text>
              </View>
            ) : (
              receitas.map((rec) => {
                const { custoTotal } = calcularTotaisReceita(rec.receita_ingredientes || []);
                const rend = rec.rendimento_qtd || 1;
                const custoPorUn = custoTotal / rend;

                return (
                  <TouchableOpacity
                    key={rec.id}
                    style={styles.cardPasta}
                    onPress={() => setReceitaAtiva(rec)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.cardPastaIconBox}>
                      <Ionicons name="folder" size={26} color="#E67E22" />
                    </View>

                    <View style={styles.cardPastaInfo}>
                      <Text style={styles.cardPastaNome}>{rec.nome}</Text>
                      <Text style={styles.cardPastaRendimento}>
                        Rendimento: {rend} {rec.rendimento_unidade}
                      </Text>
                      <Text style={styles.cardPastaValores}>
                        Custo: <Text style={{ fontWeight: 'bold' }}>{formatarMoeda(custoTotal)}</Text>
                        {' • '}
                        <Text style={{ color: '#16A085' }}>{formatarMoeda(custoPorUn)}/un</Text>
                      </Text>
                    </View>

                    <Ionicons name="chevron-forward" size={20} color="#BDC3C7" />
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          <TouchableOpacity
            style={styles.fab}
            onPress={() => setModalNovaReceita(true)}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={30} color="#FFF" />
          </TouchableOpacity>
        </>
      )}

      {/* Modal Editar Receita (Etapa 2) */}
      <Modal visible={modalEditarReceita} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Editar Receita</Text>
              <TouchableOpacity onPress={() => setModalEditarReceita(false)}>
                <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Nome da Receita *</Text>
            <TextInput
              style={styles.input}
              value={editNome}
              onChangeText={setEditNome}
              placeholder="Ex: Bolo de Cenoura"
            />

            <View style={styles.rowInputs}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.label}>Rendimento (Qtd) *</Text>
                <TextInput
                  style={styles.input}
                  value={editRendimentoQtd}
                  onChangeText={setEditRendimentoQtd}
                  keyboardType="numeric"
                  placeholder="Ex: 10"
                />
              </View>

              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Unidade do Rendimento</Text>
                <TextInput
                  style={styles.input}
                  value={editRendimentoUn}
                  onChangeText={setEditRendimentoUn}
                  placeholder="Ex: mini potes, fatias"
                />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setModalEditarReceita(false)}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton]}
                onPress={handleSalvarEdicaoReceita}
                disabled={salvandoEdicaoReceita}
              >
                {salvandoEdicaoReceita ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <Text style={styles.saveButtonText}>Atualizar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Adicionar/Editar Ingrediente */}
      <Modal visible={modalIngrediente} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {ingredienteEditandoId ? 'Editar Ingrediente' : 'Adicionar Ingrediente'}
              </Text>
              <TouchableOpacity onPress={fecharModalIngrediente}>
                <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
              </TouchableOpacity>
            </View>

            {estoque.length === 0 ? (
              <View style={{ paddingVertical: 10 }}>
                <Text style={styles.emptyPastaTexto}>Você não possui insumos no estoque.</Text>
                <Text style={styles.emptyPastaSub}>
                  Cadastre compras no menu "Estoque" primeiro.
                </Text>
              </View>
            ) : (
              <>
                <Text style={styles.label}>Insumo do Estoque *</Text>
                <ScrollView style={{ maxHeight: 120, marginBottom: 10 }}>
                  {estoque.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        styles.itemEstoqueSelect,
                        estoqueIdSel === item.id && styles.itemEstoqueSelectAtivo,
                      ]}
                      onPress={() => {
                        setEstoqueIdSel(item.id);
                        if (!UNIDADES_RECEITA.includes(unidadeUso)) {
                          setUnidadeUso(item.unidade_medida);
                        }
                      }}
                    >
                      <Text
                        style={[
                          styles.itemEstoqueSelectText,
                          estoqueIdSel === item.id && styles.itemEstoqueSelectTextAtivo,
                        ]}
                      >
                        {item.nome} ({item.quantidade} {item.unidade_medida})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={styles.label}>Quantidade Usada na Receita *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 200"
                  keyboardType="numeric"
                  value={qtdUso}
                  onChangeText={setQtdUso}
                />

                <Text style={styles.label}>Unidade *</Text>
                <View style={styles.chipRow}>
                  {UNIDADES_RECEITA.map((un) => (
                    <TouchableOpacity
                      key={un}
                      style={[styles.chip, unidadeUso === un && styles.chipActive]}
                      onPress={() => setUnidadeUso(un)}
                    >
                      <Text
                        style={[styles.chipText, unidadeUso === un && styles.chipTextActive]}
                      >
                        {un}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={styles.modalButtons}>
                  <TouchableOpacity
                    style={[styles.modalButton, styles.cancelButton]}
                    onPress={fecharModalIngrediente}
                  >
                    <Text style={styles.cancelButtonText}>Cancelar</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.modalButton, styles.saveButton]}
                    onPress={handleSalvarIngrediente}
                    disabled={salvandoIngrediente}
                  >
                    {salvandoIngrediente ? (
                      <ActivityIndicator color="#FFF" />
                    ) : (
                      <Text style={styles.saveButtonText}>Guardar</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Modal Nova Receita */}
      <Modal visible={modalNovaReceita} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Nova Receita</Text>
              <TouchableOpacity onPress={() => setModalNovaReceita(false)}>
                <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Nome da Receita *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Bolo de Cenoura com Chocolate"
              value={nomeNova}
              onChangeText={setNomeNova}
            />

            <View style={styles.rowInputs}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.label}>Rendimento (Qtd) *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 10"
                  keyboardType="numeric"
                  value={rendimentoQtd}
                  onChangeText={setRendimentoQtd}
                />
              </View>

              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Unidade Rendimento</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: mini potes"
                  value={rendimentoUn}
                  onChangeText={setRendimentoUn}
                />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setModalNovaReceita(false)}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton]}
                onPress={handleCriarReceita}
                disabled={salvandoReceita}
              >
                {salvandoReceita ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <Text style={styles.saveButtonText}>Criar Pasta</Text>
                )}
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
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerContainer: { marginBottom: 20 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  headerSubtitle: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, padding: 20 },
  emptyIconCircle: { width: 80, height: 80, borderRadius: 40, backgroundColor: '#EAEDED', justifyContent: 'center', alignItems: 'center', marginBottom: 15 },
  emptyText: { fontSize: 16, fontWeight: 'bold', color: '#34495E' },
  emptySubText: { fontSize: 13, color: '#95A5A6', textAlign: 'center', marginTop: 6, lineHeight: 18 },

  cardPasta: {
    backgroundColor: '#FFF',
    padding: 16,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#EAEDED',
    elevation: 2,
  },
  cardPastaIconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#FFEAD2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  cardPastaInfo: { flex: 1 },
  cardPastaNome: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', marginBottom: 2 },
  cardPastaRendimento: { fontSize: 12, color: '#7F8C8D', marginBottom: 4 },
  cardPastaValores: { fontSize: 13, color: '#2C3E50' },

  headerPasta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: 5,
  },
  btnVoltar: { flexDirection: 'row', alignItems: 'center' },
  btnVoltarTexto: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', marginLeft: 6 },
  btnTrashPasta: { padding: 8 },

  tituloRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, marginBottom: 4 },
  nomeReceitaPasta: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50', flex: 1 },
  btnEditarReceita: { padding: 6, backgroundColor: '#EAEDED', borderRadius: 8, marginLeft: 8 },
  rendimentoPastaText: { fontSize: 14, color: '#7F8C8D', marginBottom: 16 },

  cardsResumoRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  cardResumo: {
    flex: 1,
    backgroundColor: '#FFF',
    padding: 14,
    borderRadius: 12,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#EAEDED',
  },
  cardResumoDestaque: { marginRight: 0, backgroundColor: '#E8F8F5', borderColor: '#A3E4D7' },
  cardResumoRotulo: { fontSize: 11, fontWeight: 'bold', color: '#7F8C8D', marginBottom: 4 },
  cardResumoValor: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50' },
  cardResumoValorDestaque: { fontSize: 18, fontWeight: 'bold', color: '#16A085' },
  cardResumoSub: { fontSize: 11, color: '#16A085' },

  bannerAviso: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FCF3CF',
    padding: 12,
    borderRadius: 10,
    marginBottom: 16,
  },
  bannerAvisoTexto: { fontSize: 12, color: '#D35400', marginLeft: 8, flex: 1 },

  secaoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  secaoTitulo: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50' },
  btnAddIng: { flexDirection: 'row', alignItems: 'center' },
  btnAddIngTexto: { fontSize: 14, fontWeight: 'bold', color: '#E74C3C', marginLeft: 4 },

  emptyPasta: { padding: 30, alignItems: 'center' },
  emptyPastaTexto: { fontSize: 14, fontWeight: 'bold', color: '#7F8C8D' },
  emptyPastaSub: { fontSize: 12, color: '#95A5A6', textAlign: 'center', marginTop: 4 },

  cardIngrediente: {
    backgroundColor: '#FFF',
    padding: 14,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#EAEDED',
  },
  nomeIngrediente: { fontSize: 15, fontWeight: 'bold', color: '#2C3E50' },
  qtdIngrediente: { fontSize: 12, color: '#7F8C8D', marginTop: 2 },
  ingRight: { flexDirection: 'row', alignItems: 'center' },
  custoIngredienteTexto: { fontSize: 14, fontWeight: 'bold', color: '#2C3E50', marginRight: 10 },
  btnActionIng: { padding: 6, marginLeft: 2 },

  itemEstoqueSelect: {
    padding: 10,
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#E5E8E8',
  },
  itemEstoqueSelectAtivo: { backgroundColor: '#2C3E50', borderColor: '#2C3E50' },
  itemEstoqueSelectText: { fontSize: 13, color: '#2C3E50' },
  itemEstoqueSelectTextAtivo: { color: '#FFF', fontWeight: 'bold' },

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
  label: { fontSize: 13, fontWeight: '600', color: '#34495E', marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: '#F8F9FA',
    height: 48,
    borderRadius: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#E5E8E8',
    fontSize: 15,
    color: '#2C3E50',
  },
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