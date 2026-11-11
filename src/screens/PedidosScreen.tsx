import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Modal, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useFocusEffect } from '@react-navigation/native';
import { formatarMoeda } from '../lib/custo';

export default function PedidosScreen() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pedidos, setPedidos] = useState<any[]>([]);
  const [receitas, setReceitas] = useState<any[]>([]);

  // Estados Novo Pedido
  const [modalVisivel, setModalVisivel] = useState(false);
  const [clienteNome, setClienteNome] = useState('');
  const [contato, setContato] = useState('');
  const [dataEntrega, setDataEntrega] = useState('');
  const [formaEntrega, setFormaEntrega] = useState('');
  const [itensCarrinho, setItensCarrinho] = useState<any[]>([]);
  const [receitaSelecionadaId, setReceitaSelecionadaId] = useState('');
  const [quantidadeItem, setQuantidadeItem] = useState('1');
  const [salvando, setSalvando] = useState(false);

  // Estados Editar Pedido
  const [modalEditVisivel, setModalEditVisivel] = useState(false);
  const [pedidoEditandoId, setPedidoEditandoId] = useState('');
  const [editClienteNome, setEditClienteNome] = useState('');
  const [editContato, setEditContato] = useState('');
  const [editDataEntrega, setEditDataEntrega] = useState('');
  const [editFormaEntrega, setEditFormaEntrega] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);

  const carregarDados = async () => {
    if (!user) return;
    try {
      const [resPedidos, resReceitas] = await Promise.all([
        supabase
          .from('pedidos')
          .select(`*, pedido_itens (id, quantidade, preco_unitario, subtotal, receitas (nome))`)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('receitas')
          .select('*')
          .eq('user_id', user.id)
          .order('nome')
      ]);

      if (resPedidos.error) throw resPedidos.error;
      if (resReceitas.error) throw resReceitas.error;

      setPedidos(resPedidos.data || []);
      setReceitas(resReceitas.data || []);
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Falha ao carregar dados.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(useCallback(() => { carregarDados(); }, [user]));
  const onRefresh = () => { setRefreshing(true); carregarDados(); };

  // --- LÓGICA DE CRIAÇÃO ---
  const adicionarAoCarrinho = () => {
    if (!receitaSelecionadaId) { Alert.alert('Atenção', 'Selecione uma receita.'); return; }
    const qtd = parseInt(quantidadeItem);
    if (isNaN(qtd) || qtd <= 0) { Alert.alert('Atenção', 'Quantidade inválida.'); return; }

    const receita = receitas.find(r => r.id === receitaSelecionadaId);
    if (!receita) return;

    const precoUnitario = receita.preco_venda || 0;
    const subtotal = precoUnitario * qtd;
    const novoItem = { receita_id: receita.id, nome: receita.nome, quantidade: qtd, preco_unitario: precoUnitario, subtotal };
    
    setItensCarrinho([...itensCarrinho, novoItem]);
    setReceitaSelecionadaId('');
    setQuantidadeItem('1');
  };

  const removerDoCarrinho = (index: number) => {
    const novaLista = [...itensCarrinho];
    novaLista.splice(index, 1);
    setItensCarrinho(novaLista);
  };

  const totalCarrinho = itensCarrinho.reduce((acc, item) => acc + item.subtotal, 0);

  const handleSalvarPedido = async () => {
    if (!clienteNome.trim()) { Alert.alert('Atenção', 'Informe o nome do cliente.'); return; }
    if (itensCarrinho.length === 0) { Alert.alert('Atenção', 'Adicione doces ao pedido.'); return; }

    try {
      setSalvando(true);
      const { data: pedidoData, error: pedidoError } = await supabase
        .from('pedidos')
        .insert([{ 
          user_id: user?.id, 
          cliente_nome: clienteNome, 
          contato: contato,
          data_entrega: dataEntrega, 
          forma_entrega: formaEntrega,
          total_venda: totalCarrinho 
        }])
        .select()
        .single();

      if (pedidoError) throw pedidoError;

      const itensParaInserir = itensCarrinho.map(item => ({
        pedido_id: pedidoData.id,
        receita_id: item.receita_id,
        quantidade: item.quantidade,
        preco_unitario: item.preco_unitario,
        subtotal: item.subtotal
      }));

      const { error: itensError } = await supabase.from('pedido_itens').insert(itensParaInserir);
      if (itensError) throw itensError;

      fecharModalNovo();
      carregarDados();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Falha ao guardar.');
    } finally {
      setSalvando(false);
    }
  };

  const fecharModalNovo = () => {
    setModalVisivel(false); setClienteNome(''); setContato(''); setDataEntrega(''); setFormaEntrega(''); setItensCarrinho([]);
  };

  // --- LÓGICA DE EDIÇÃO E EXCLUSÃO ---
  const abrirEdicao = (pedido: any) => {
    setPedidoEditandoId(pedido.id);
    setEditClienteNome(pedido.cliente_nome);
    setEditContato(pedido.contato || '');
    setEditDataEntrega(pedido.data_entrega || '');
    setEditFormaEntrega(pedido.forma_entrega || '');
    setEditStatus(pedido.status || 'pendente');
    setModalEditVisivel(true);
  };

  const handleSalvarEdicao = async () => {
    if (!editClienteNome.trim()) { Alert.alert('Atenção', 'O nome não pode ficar vazio.'); return; }
    try {
      setSalvandoEdicao(true);
      const { error } = await supabase.from('pedidos')
        .update({ cliente_nome: editClienteNome, contato: editContato, data_entrega: editDataEntrega, forma_entrega: editFormaEntrega, status: editStatus })
        .eq('id', pedidoEditandoId);
      
      if (error) throw error;
      setModalEditVisivel(false);
      carregarDados();
    } catch (error: any) { Alert.alert('Erro', error.message || 'Erro ao atualizar.'); }
    finally { setSalvandoEdicao(false); }
  };

  const handleExcluirPedido = () => {
    Alert.alert('Apagar Pedido', `Excluir a encomenda de ${editClienteNome}?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: async () => {
          try {
            const { error } = await supabase.from('pedidos').delete().eq('id', pedidoEditandoId);
            if (error) throw error;
            setModalEditVisivel(false);
            carregarDados();
          } catch (err: any) { Alert.alert('Erro', err.message); }
      }}
    ]);
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color="#E74C3C" /></View>;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={styles.headerContainer}>
          <Text style={styles.headerTitle}>Gestão de Pedidos</Text>
          <Text style={styles.headerSubtitle}>{pedidos.length} encomendas registadas</Text>
        </View>

        {pedidos.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="receipt-outline" size={40} color="#BDC3C7" />
            <Text style={styles.emptyText}>Nenhum pedido registado</Text>
          </View>
        ) : (
          pedidos.map((pedido) => (
            <TouchableOpacity key={pedido.id} style={styles.cardPedido} onPress={() => abrirEdicao(pedido)} activeOpacity={0.7}>
              <View style={styles.pedidoHeader}>
                <Text style={styles.pedidoCliente}>{pedido.cliente_nome}</Text>
                <Text style={styles.pedidoStatus}>{pedido.status}</Text>
              </View>
              <Text style={styles.pedidoData}>Entrega: {pedido.data_entrega || 'Não definida'}</Text>
              
              <View style={styles.listaItensResumo}>
                {(pedido.pedido_itens || []).map((item: any) => (
                  <Text key={item.id} style={styles.itemResumoTexto}>
                    {item.quantidade}x {item.receitas?.nome}
                  </Text>
                ))}
              </View>
              
              <View style={styles.pedidoFooter}>
                <Text style={styles.pedidoTotalLabel}>Total:</Text>
                <Text style={styles.pedidoTotalValor}>{formatarMoeda(pedido.total_venda)}</Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <TouchableOpacity style={styles.fab} onPress={() => setModalVisivel(true)}><Ionicons name="add" size={30} color="#FFF" /></TouchableOpacity>

      {/* MODAL NOVO PEDIDO */}
      <Modal visible={modalVisivel} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Nova Encomenda</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.label}>Cliente *</Text>
              <TextInput style={styles.input} value={clienteNome} onChangeText={setClienteNome} placeholder="Ex: Maria Joana" />
              
              <Text style={styles.label}>Contato (WhatsApp/Telefone)</Text>
              <TextInput style={styles.input} value={contato} onChangeText={setContato} placeholder="Ex: 99999-9999" keyboardType="phone-pad" />

              <View style={styles.rowInputs}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>Data / Hora</Text>
                  <TextInput style={styles.input} value={dataEntrega} onChangeText={setDataEntrega} placeholder="Ex: Sábado 14h" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Entrega / Retirada</Text>
                  <TextInput style={styles.input} value={formaEntrega} onChangeText={setFormaEntrega} placeholder="Ex: Motoboy" />
                </View>
              </View>

              <View style={styles.divisor} />
              <Text style={styles.label}>Adicionar Doces ao Pedido</Text>
              <View style={styles.rowInputs}>
                <View style={{ flex: 2, marginRight: 8 }}>
                  <ScrollView style={styles.selectScroll} nestedScrollEnabled={true}>
                    {receitas.map((rec) => (
                      <TouchableOpacity key={rec.id} style={[styles.itemSelect, receitaSelecionadaId === rec.id && styles.itemSelectAtivo]} onPress={() => setReceitaSelecionadaId(rec.id)}>
                        <Text style={[styles.itemSelectText, receitaSelecionadaId === rec.id && styles.itemSelectTextAtivo]}>{rec.nome}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
                <View style={{ flex: 1 }}>
                  <TextInput style={styles.input} keyboardType="numeric" value={quantidadeItem} onChangeText={setQuantidadeItem} placeholder="Qtd" />
                  <TouchableOpacity style={styles.btnAdicionarItem} onPress={adicionarAoCarrinho}><Text style={styles.btnAdicionarItemText}>Inserir</Text></TouchableOpacity>
                </View>
              </View>

              {itensCarrinho.length > 0 && (
                <View style={styles.carrinhoContainer}>
                  {itensCarrinho.map((item, index) => (
                    <View key={index} style={styles.carrinhoItem}>
                      <Text style={styles.carrinhoItemText}>{item.quantidade}x {item.nome}</Text>
                      <View style={styles.carrinhoItemRight}>
                        <Text style={styles.carrinhoItemPreco}>{formatarMoeda(item.subtotal)}</Text>
                        <TouchableOpacity onPress={() => removerDoCarrinho(index)}><Ionicons name="trash" size={18} color="#E74C3C" /></TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  <Text style={styles.totalCarrinho}>Total: {formatarMoeda(totalCarrinho)}</Text>
                </View>
              )}

              <View style={styles.modalButtons}>
                <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={fecharModalNovo}><Text style={styles.cancelButtonText}>Cancelar</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.modalButton, styles.saveButton]} onPress={handleSalvarPedido} disabled={salvando}>
                  {salvando ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveButtonText}>Guardar</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL EDITAR PEDIDO */}
      <Modal visible={modalEditVisivel} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10}}>
              <Text style={styles.modalTitle}>Detalhes do Pedido</Text>
              <TouchableOpacity onPress={handleExcluirPedido}>
                <Ionicons name="trash-outline" size={24} color="#E74C3C" />
              </TouchableOpacity>
            </View>
            
            <Text style={styles.label}>Cliente</Text>
            <TextInput style={styles.input} value={editClienteNome} onChangeText={setEditClienteNome} />
            
            <Text style={styles.label}>Contato</Text>
            <TextInput style={styles.input} value={editContato} onChangeText={setEditContato} />
            
            <View style={styles.rowInputs}>
               <View style={{ flex: 1, marginRight: 8 }}>
                 <Text style={styles.label}>Data</Text>
                 <TextInput style={styles.input} value={editDataEntrega} onChangeText={setEditDataEntrega} />
               </View>
               <View style={{ flex: 1 }}>
                 <Text style={styles.label}>Entrega</Text>
                 <TextInput style={styles.input} value={editFormaEntrega} onChangeText={setEditFormaEntrega} />
               </View>
            </View>

            <Text style={styles.label}>Status do Pedido</Text>
            <View style={styles.chipRow}>
              {['pendente', 'entregue', 'cancelado'].map(status => (
                <TouchableOpacity key={status} style={[styles.chip, editStatus === status && styles.chipActive]} onPress={() => setEditStatus(status)}>
                  <Text style={[styles.chipText, editStatus === status && styles.chipTextActive]}>{status.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={() => setModalEditVisivel(false)}><Text style={styles.cancelButtonText}>Cancelar</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.modalButton, styles.saveButton, {backgroundColor: '#2980B9'}]} onPress={handleSalvarEdicao} disabled={salvandoEdicao}>
                {salvandoEdicao ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveButtonText}>Atualizar</Text>}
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
  emptyText: { fontSize: 16, fontWeight: 'bold', color: '#34495E', marginTop: 15 },
  cardPedido: { backgroundColor: '#FFF', padding: 16, borderRadius: 14, marginBottom: 12, borderWidth: 1, borderColor: '#EAEDED', elevation: 2 },
  pedidoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  pedidoCliente: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50' },
  pedidoStatus: { fontSize: 12, color: '#F39C12', fontWeight: 'bold', textTransform: 'uppercase' },
  pedidoData: { fontSize: 13, color: '#7F8C8D', marginBottom: 10 },
  listaItensResumo: { backgroundColor: '#F8F9FA', padding: 10, borderRadius: 8, marginBottom: 10 },
  itemResumoTexto: { fontSize: 13, color: '#34495E', marginBottom: 2 },
  pedidoFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#EAEDED', paddingTop: 10 },
  pedidoTotalLabel: { fontSize: 14, color: '#7F8C8D', fontWeight: 'bold' },
  pedidoTotalValor: { fontSize: 18, color: '#16A085', fontWeight: 'bold' },
  fab: { position: 'absolute', bottom: 30, right: 25, backgroundColor: '#E74C3C', width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', elevation: 6 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFF', padding: 22, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50', marginBottom: 10 },
  label: { fontSize: 13, fontWeight: '600', color: '#34495E', marginBottom: 6, marginTop: 10 },
  input: { backgroundColor: '#F8F9FA', height: 48, borderRadius: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: '#E5E8E8', fontSize: 15, color: '#2C3E50', marginBottom: 4 },
  divisor: { height: 1, backgroundColor: '#EAEDED', marginVertical: 15 },
  rowInputs: { flexDirection: 'row', alignItems: 'flex-start' },
  selectScroll: { maxHeight: 110, borderWidth: 1, borderColor: '#E5E8E8', borderRadius: 10, backgroundColor: '#F8F9FA' },
  itemSelect: { padding: 12, borderBottomWidth: 1, borderBottomColor: '#EAEDED' },
  itemSelectAtivo: { backgroundColor: '#2C3E50' },
  itemSelectText: { fontSize: 14, color: '#2C3E50' },
  itemSelectTextAtivo: { color: '#FFF', fontWeight: 'bold' },
  btnAdicionarItem: { backgroundColor: '#3498DB', padding: 12, borderRadius: 8, alignItems: 'center', marginTop: 6 },
  btnAdicionarItemText: { color: '#FFF', fontWeight: 'bold', fontSize: 13 },
  carrinhoContainer: { marginTop: 15, backgroundColor: '#F8F9FA', padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#EAEDED' },
  carrinhoItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, borderBottomWidth: 1, borderBottomColor: '#EAEDED', paddingBottom: 8 },
  carrinhoItemText: { fontSize: 14, color: '#2C3E50', flex: 1 },
  carrinhoItemRight: { flexDirection: 'row', alignItems: 'center' },
  carrinhoItemPreco: { fontSize: 14, fontWeight: 'bold', color: '#16A085', marginRight: 10 },
  totalCarrinho: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', textAlign: 'right', marginTop: 5 },
  chipRow: { flexDirection: 'row', marginTop: 6 },
  chip: { backgroundColor: '#EBEDEF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8 },
  chipActive: { backgroundColor: '#2C3E50' },
  chipText: { fontSize: 12, color: '#5D6D7E', fontWeight: 'bold' },
  chipTextActive: { color: '#FFF' },
  modalButtons: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20 },
  modalButton: { flex: 1, height: 48, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  cancelButton: { backgroundColor: '#F2F4F4', marginRight: 10 },
  cancelButtonText: { color: '#7F8C8D', fontWeight: 'bold' },
  saveButton: { backgroundColor: '#E74C3C' },
  saveButtonText: { color: '#FFF', fontWeight: 'bold' }
});