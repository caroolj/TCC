import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Modal, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useFocusEffect } from '@react-navigation/native';
import { formatarMoeda } from '../lib/custo';
import DateTimeField from '../components/DateTimeField';
import {
  ACAO_AVANCAR, FILTROS, FLUXO_PRINCIPAL, FiltroKey, STATUS_INFO, StatusPedido,
  contagemVazia, podeCancelar, proximoStatus, statusAnterior,
} from '../lib/statusPedido';
import { formatarDataCompleta, textoEntrega } from '../lib/entrega';
import {
  Pedido, atualizarStatus, buscarPedido, contarPedidosPorStatus, listarPedidos, traduzirErro,
} from '../services/pedidosService';

function StatusBadge({ status }: { status: StatusPedido }) {
  const info = STATUS_INFO[status];
  return (
    <View style={[styles.badge, { backgroundColor: info.fundo }]}>
      <Ionicons name={info.icone} size={14} color={info.cor} />
      <Text style={[styles.badgeText, { color: info.cor }]}>{info.label}</Text>
    </View>
  );
}

export default function PedidosScreen() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [receitas, setReceitas] = useState<any[]>([]);
  const [contagens, setContagens] = useState(contagemVazia());
  const [filtroAtual, setFiltroAtual] = useState<FiltroKey>('todos');
  const filtroRef = useRef<FiltroKey>('todos');
  const reqRef = useRef(0);

  // Aviso de sucesso (toast)
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mostrarToast = (t: string) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  };
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // Estados Novo Pedido
  const [modalVisivel, setModalVisivel] = useState(false);
  const [clienteNome, setClienteNome] = useState('');
  const [contato, setContato] = useState('');
  const [entregaEm, setEntregaEm] = useState<Date | null>(null);
  const [formaEntrega, setFormaEntrega] = useState('');
  const [itensCarrinho, setItensCarrinho] = useState<any[]>([]);
  const [receitaSelecionadaId, setReceitaSelecionadaId] = useState('');
  const [quantidadeItem, setQuantidadeItem] = useState('1');
  const [salvando, setSalvando] = useState(false);

  // Estados Editar Pedido
  const [modalEditVisivel, setModalEditVisivel] = useState(false);
  const [pedidoEditando, setPedidoEditando] = useState<Pedido | null>(null);
  const [editClienteNome, setEditClienteNome] = useState('');
  const [editContato, setEditContato] = useState('');
  const [editEntregaEm, setEditEntregaEm] = useState<Date | null>(null);
  const [editFormaEntrega, setEditFormaEntrega] = useState('');
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const [atualizandoStatus, setAtualizandoStatus] = useState(false);

  // --- CARREGAMENTO ---
  const carregarLista = async (filtroKey: FiltroKey) => {
    if (!user) return;
    const id = ++reqRef.current;
    try {
      const filtro = FILTROS.find((f) => f.key === filtroKey)!;
      const [lista, cont] = await Promise.all([
        listarPedidos(user.id, filtro.statuses),
        contarPedidosPorStatus(user.id),
      ]);
      if (id !== reqRef.current) return; // resposta antiga, ignora
      setPedidos(lista);
      setContagens(cont);
    } catch (error: any) {
      if (id === reqRef.current) Alert.alert('Erro', error.message || 'Falha ao carregar pedidos.');
    } finally {
      if (id === reqRef.current) { setCarregandoLista(false); setRefreshing(false); }
    }
  };

  const carregarTudo = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('receitas').select('*').eq('user_id', user.id).order('nome');
      if (error) throw error;
      setReceitas(data || []);
    } catch (error: any) {
      Alert.alert('Erro', traduzirErro(error));
    }
    await carregarLista(filtroRef.current);
    setLoading(false);
  };

  useFocusEffect(useCallback(() => { carregarTudo(); }, [user]));

  const onRefresh = () => { setRefreshing(true); carregarLista(filtroRef.current); };

  const selecionarFiltro = (key: FiltroKey) => {
    if (key === filtroRef.current) return;
    filtroRef.current = key;
    setFiltroAtual(key);
    setCarregandoLista(true);
    carregarLista(key);
  };

  const contagemDoFiltro = (statuses: StatusPedido[] | null) =>
    statuses
      ? statuses.reduce((s, k) => s + contagens[k], 0)
      : Object.values(contagens).reduce((s, n) => s + n, 0);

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
      // O status não é enviado: o banco aplica o padrão "recebido".
      const { data: pedidoData, error: pedidoError } = await supabase
        .from('pedidos')
        .insert([{
          user_id: user?.id,
          cliente_nome: clienteNome,
          contato: contato,
          entrega_em: entregaEm ? entregaEm.toISOString() : null,
          data_entrega: entregaEm ? formatarDataCompleta(entregaEm) : '', // compatibilidade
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
      mostrarToast('Pedido cadastrado como "Recebido".');
      carregarLista(filtroRef.current);
    } catch (error: any) {
      Alert.alert('Erro', traduzirErro(error) || 'Falha ao guardar.');
    } finally {
      setSalvando(false);
    }
  };

  const fecharModalNovo = () => {
    setModalVisivel(false); setClienteNome(''); setContato(''); setEntregaEm(null); setFormaEntrega(''); setItensCarrinho([]);
  };

  // --- LÓGICA DE EDIÇÃO, STATUS E EXCLUSÃO ---
  const abrirEdicao = (pedido: Pedido) => {
    setPedidoEditando(pedido);
    setEditClienteNome(pedido.cliente_nome);
    setEditContato(pedido.contato || '');
    setEditEntregaEm(pedido.entrega_em ? new Date(pedido.entrega_em) : null);
    setEditFormaEntrega(pedido.forma_entrega || '');
    setModalEditVisivel(true);
  };

  const handleSalvarEdicao = async () => {
    if (!pedidoEditando || !user) return;
    if (!editClienteNome.trim()) { Alert.alert('Atenção', 'O nome não pode ficar vazio.'); return; }
    try {
      setSalvandoEdicao(true);
      const dataOriginal = pedidoEditando.entrega_em ? new Date(pedidoEditando.entrega_em).getTime() : null;
      const dataNova = editEntregaEm ? editEntregaEm.getTime() : null;

      const campos: Record<string, any> = {
        cliente_nome: editClienteNome,
        contato: editContato,
        forma_entrega: editFormaEntrega,
      };
      if (dataOriginal !== dataNova) {
        campos.entrega_em = editEntregaEm ? editEntregaEm.toISOString() : null;
        campos.data_entrega = editEntregaEm ? formatarDataCompleta(editEntregaEm) : '';
      }

      const { data, error } = await supabase.from('pedidos')
        .update(campos)
        .eq('id', pedidoEditando.id)
        .eq('user_id', user.id)
        .select('id');

      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Pedido não encontrado.');

      setModalEditVisivel(false);
      mostrarToast('Pedido atualizado.');
      carregarLista(filtroRef.current);
    } catch (error: any) { Alert.alert('Erro', traduzirErro(error)); }
    finally { setSalvandoEdicao(false); }
  };

  const executarMudanca = async (para: StatusPedido, sucesso: string) => {
    if (!pedidoEditando || !user || atualizandoStatus) return;
    try {
      setAtualizandoStatus(true);
      await atualizarStatus(pedidoEditando.id, user.id, pedidoEditando.status, para);
      // só mostra o novo status depois da confirmação do banco
      setPedidoEditando({ ...pedidoEditando, status: para });
      mostrarToast(sucesso);
      await carregarLista(filtroRef.current);
    } catch (error: any) {
      Alert.alert('Não foi possível atualizar o status', error.message || 'Erro inesperado.');
      try {
        const atual = await buscarPedido(pedidoEditando.id, user.id);
        if (atual) setPedidoEditando(atual);
        else { setModalEditVisivel(false); Alert.alert('Pedido não encontrado', 'Este pedido não existe mais.'); }
      } catch { /* sem conexão: mantém o que está na tela */ }
      carregarLista(filtroRef.current);
    } finally {
      setAtualizandoStatus(false);
    }
  };

  const confirmar = (titulo: string, msg: string, textoOk: string, onOk: () => void, destrutivo = false) =>
    Alert.alert(titulo, msg, [
      { text: 'Voltar', style: 'cancel' },
      { text: textoOk, style: destrutivo ? 'destructive' : 'default', onPress: onOk },
    ]);

  const acaoAvancar = () => {
    if (!pedidoEditando) return;
    const prox = proximoStatus(pedidoEditando.status);
    if (!prox) return;
    if (prox === 'entregue') {
      confirmar(
        'Confirmar entrega',
        'Ao marcar como entregue, o valor deste pedido passa a contar no faturamento.',
        'Marcar como entregue',
        () => executarMudanca('entregue', 'Pedido entregue! ✅')
      );
    } else {
      executarMudanca(prox, `Pedido agora está: ${STATUS_INFO[prox].label}.`);
    }
  };

  const acaoVoltar = () => {
    if (!pedidoEditando) return;
    const ant = statusAnterior(pedidoEditando.status);
    if (ant) executarMudanca(ant, `Pedido voltou para: ${STATUS_INFO[ant].label}.`);
  };

  const acaoCancelar = () =>
    confirmar('Cancelar pedido', `Cancelar a encomenda de ${pedidoEditando?.cliente_nome}?`, 'Cancelar pedido',
      () => executarMudanca('cancelado', 'Pedido cancelado.'), true);

  const acaoReativar = () => executarMudanca('recebido', 'Pedido reativado como "Recebido".');

  const acaoDesfazerEntrega = () =>
    confirmar(
      'Desfazer entrega',
      'O pedido voltará para "Pronto para entrega" e deixará de contar no faturamento.',
      'Desfazer entrega',
      () => executarMudanca('pronto_entrega', 'Entrega desfeita. Pedido voltou para "Pronto para entrega".'),
      true
    );

  const handleExcluirPedido = () => {
    Alert.alert('Apagar Pedido', `Excluir a encomenda de ${editClienteNome}?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: async () => {
          try {
            const { error } = await supabase.from('pedidos').delete().eq('id', pedidoEditando?.id);
            if (error) throw error;
            setModalEditVisivel(false);
            mostrarToast('Pedido excluído.');
            carregarLista(filtroRef.current);
          } catch (err: any) { Alert.alert('Erro', traduzirErro(err)); }
      }}
    ]);
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color="#E74C3C" /></View>;

  const filtroInfo = FILTROS.find((f) => f.key === filtroAtual)!;
  const statusEdit = pedidoEditando?.status;
  const infoEdit = statusEdit ? STATUS_INFO[statusEdit] : null;
  const idxEdit = statusEdit ? FLUXO_PRINCIPAL.indexOf(statusEdit) : -1;
  const antEdit = statusEdit ? statusAnterior(statusEdit) : null;
  const proxEdit = statusEdit ? proximoStatus(statusEdit) : null;

  const mensagemVazia = () => {
    if (filtroAtual === 'todos') return { titulo: 'Nenhuma encomenda ainda', sub: 'Toque no botão + para registrar a primeira.' };
    return { titulo: `Nenhum pedido em "${filtroInfo.label}"`, sub: 'Quando houver pedidos nesta etapa, eles aparecerão aqui.' };
  };

  return (
    <View style={styles.container}>
      <View style={styles.topo}>
        <View style={styles.headerContainer}>
          <Text style={styles.headerTitle}>Gestão de Pedidos</Text>
          <Text style={styles.headerSubtitle}>
            {pedidos.length} {pedidos.length === 1 ? 'encomenda' : 'encomendas'}
            {filtroAtual !== 'todos' ? ` em "${filtroInfo.label}"` : ' registadas'}
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {FILTROS.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[styles.filtroChip, filtroAtual === f.key && styles.chipActive]}
              onPress={() => selecionarFiltro(f.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.chipText, filtroAtual === f.key && styles.chipTextActive]}>
                {f.label} ({contagemDoFiltro(f.statuses)})
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {carregandoLista ? (
          <ActivityIndicator color="#E74C3C" style={{ marginTop: 40 }} />
        ) : pedidos.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="receipt-outline" size={48} color="#B2BABB" />
            <Text style={styles.emptyText}>{mensagemVazia().titulo}</Text>
            <Text style={styles.emptySub}>{mensagemVazia().sub}</Text>
          </View>
        ) : (
          pedidos.map((pedido) => (
            <TouchableOpacity key={pedido.id} style={styles.cardPedido} onPress={() => abrirEdicao(pedido)} activeOpacity={0.7}>
              <View style={styles.pedidoHeader}>
                <Text style={styles.pedidoCliente} numberOfLines={1}>{pedido.cliente_nome}</Text>
                <StatusBadge status={pedido.status} />
              </View>
              <View style={styles.entregaRow}>
                <Ionicons name="calendar-outline" size={15} color="#7F8C8D" />
                <Text style={[styles.pedidoData, pedido.entrega_em ? styles.pedidoDataDestaque : null]}>
                  Entrega: {textoEntrega(pedido)}
                </Text>
              </View>

              <View style={styles.listaItensResumo}>
                {pedido.pedido_itens.map((item) => (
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

      {toast && (
        <View style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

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

              <Text style={styles.label}>Data e hora da entrega</Text>
              <DateTimeField value={entregaEm} onChange={setEntregaEm} />

              <Text style={styles.label}>Entrega / Retirada</Text>
              <TextInput style={styles.input} value={formaEntrega} onChangeText={setFormaEntrega} placeholder="Ex: Motoboy" />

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

      {/* MODAL DETALHES / EDIÇÃO */}
      <Modal visible={modalEditVisivel} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10}}>
              <Text style={styles.modalTitle}>Detalhes do Pedido</Text>
              <TouchableOpacity onPress={handleExcluirPedido}>
                <Ionicons name="trash-outline" size={24} color="#E74C3C" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Andamento */}
              {statusEdit && infoEdit && (
                <View style={styles.statusBox}>
                  <StatusBadge status={statusEdit} />
                  {statusEdit !== 'cancelado' && (
                    <View style={styles.stepper}>
                      {FLUXO_PRINCIPAL.map((s, i) => (
                        <View
                          key={s}
                          style={[styles.stepBar, { backgroundColor: i <= idxEdit ? infoEdit.cor : '#E5E8E8' }]}
                        />
                      ))}
                    </View>
                  )}

                  {proxEdit && ACAO_AVANCAR[statusEdit] && (
                    <TouchableOpacity
                      style={[styles.btnAcao, { backgroundColor: STATUS_INFO[proxEdit].cor }, atualizandoStatus && { opacity: 0.6 }]}
                      onPress={acaoAvancar}
                      disabled={atualizandoStatus}
                    >
                      {atualizandoStatus
                        ? <ActivityIndicator color="#FFF" />
                        : <Text style={styles.btnAcaoTexto}>{ACAO_AVANCAR[statusEdit]}</Text>}
                    </TouchableOpacity>
                  )}

                  {statusEdit === 'entregue' && (
                    <TouchableOpacity style={styles.btnAcaoOutline} onPress={acaoDesfazerEntrega} disabled={atualizandoStatus}>
                      <Text style={styles.btnAcaoOutlineTexto}>Desfazer entrega</Text>
                    </TouchableOpacity>
                  )}

                  {statusEdit === 'cancelado' && (
                    <TouchableOpacity style={styles.btnAcaoOutline} onPress={acaoReativar} disabled={atualizandoStatus}>
                      <Text style={styles.btnAcaoOutlineTexto}>Reativar pedido</Text>
                    </TouchableOpacity>
                  )}

                  <View style={styles.linksStatus}>
                    {antEdit && (
                      <TouchableOpacity onPress={acaoVoltar} disabled={atualizandoStatus}>
                        <Text style={styles.linkStatus}>← Voltar para {STATUS_INFO[antEdit].label}</Text>
                      </TouchableOpacity>
                    )}
                    {podeCancelar(statusEdit) && (
                      <TouchableOpacity onPress={acaoCancelar} disabled={atualizandoStatus}>
                        <Text style={[styles.linkStatus, { color: '#E74C3C' }]}>Cancelar pedido</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}

              <Text style={styles.label}>Cliente</Text>
              <TextInput style={styles.input} value={editClienteNome} onChangeText={setEditClienteNome} />

              <Text style={styles.label}>Contato</Text>
              <TextInput style={styles.input} value={editContato} onChangeText={setEditContato} />

              <Text style={styles.label}>Data e hora da entrega</Text>
              <DateTimeField value={editEntregaEm} onChange={setEditEntregaEm} />
              {!pedidoEditando?.entrega_em && pedidoEditando?.data_entrega ? (
                <Text style={styles.notaLegado}>
                  Data anterior (texto): "{pedidoEditando.data_entrega}". Escolha uma data acima para substituir.
                </Text>
              ) : null}

              <Text style={styles.label}>Entrega / Retirada</Text>
              <TextInput style={styles.input} value={editFormaEntrega} onChangeText={setEditFormaEntrega} />

              <View style={styles.modalButtons}>
                <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={() => setModalEditVisivel(false)}><Text style={styles.cancelButtonText}>Fechar</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.modalButton, styles.saveButton, {backgroundColor: '#2980B9'}]} onPress={handleSalvarEdicao} disabled={salvandoEdicao}>
                  {salvandoEdicao ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveButtonText}>Atualizar dados</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F7' },
  topo: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 6 },
  scrollContent: { padding: 20, paddingTop: 10, paddingBottom: 100 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerContainer: { marginBottom: 14 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  headerSubtitle: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, padding: 20 },
  emptyText: { fontSize: 16, fontWeight: 'bold', color: '#34495E', marginTop: 15, textAlign: 'center' },
  emptySub: { fontSize: 13, color: '#7F8C8D', marginTop: 6, textAlign: 'center' },
  cardPedido: { backgroundColor: '#FFF', padding: 16, borderRadius: 14, marginBottom: 12, borderWidth: 1, borderColor: '#EAEDED', elevation: 2 },
  pedidoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  pedidoCliente: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50', flex: 1, marginRight: 8 },
  entregaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  pedidoData: { fontSize: 13, color: '#7F8C8D', marginLeft: 6 },
  pedidoDataDestaque: { color: '#2C3E50', fontWeight: '600' },
  listaItensResumo: { backgroundColor: '#F8F9FA', padding: 10, borderRadius: 8, marginBottom: 10 },
  itemResumoTexto: { fontSize: 13, color: '#34495E', marginBottom: 2 },
  pedidoFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#EAEDED', paddingTop: 10 },
  pedidoTotalLabel: { fontSize: 14, color: '#7F8C8D', fontWeight: 'bold' },
  pedidoTotalValor: { fontSize: 18, color: '#16A085', fontWeight: 'bold' },
  badge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, alignSelf: 'flex-start' },
  badgeText: { fontSize: 12, fontWeight: 'bold', marginLeft: 4 },
  filtroChip: { backgroundColor: '#EBEDEF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8 },
  fab: { position: 'absolute', bottom: 30, right: 25, backgroundColor: '#E74C3C', width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', elevation: 6 },
  toast: { position: 'absolute', bottom: 105, left: 20, right: 90, backgroundColor: '#2C3E50', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, elevation: 8 },
  toastText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFF', padding: 22, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50', marginBottom: 10 },
  label: { fontSize: 13, fontWeight: '600', color: '#34495E', marginBottom: 6, marginTop: 10 },
  input: { backgroundColor: '#F8F9FA', height: 48, borderRadius: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: '#E5E8E8', fontSize: 15, color: '#2C3E50', marginBottom: 4 },
  notaLegado: { fontSize: 12, color: '#E67E22', marginTop: 2 },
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
  statusBox: { backgroundColor: '#F8F9FA', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: '#EAEDED', marginBottom: 6 },
  stepper: { flexDirection: 'row', marginTop: 12, marginBottom: 4 },
  stepBar: { flex: 1, height: 6, borderRadius: 3, marginRight: 4 },
  btnAcao: { height: 46, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginTop: 12 },
  btnAcaoTexto: { color: '#FFF', fontWeight: 'bold', fontSize: 14 },
  btnAcaoOutline: { height: 46, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginTop: 12, borderWidth: 1.5, borderColor: '#2C3E50' },
  btnAcaoOutlineTexto: { color: '#2C3E50', fontWeight: 'bold', fontSize: 14 },
  linksStatus: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  linkStatus: { fontSize: 13, fontWeight: '600', color: '#7F8C8D' },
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