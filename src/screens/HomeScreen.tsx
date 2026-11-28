import React, { useState, useCallback } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  ScrollView, 
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Alert 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { formatarMoeda } from '../lib/custo';
import { STATUS_EM_ANDAMENTO, STATUS_INFO, StatusPedido, normalizarStatus } from '../lib/statusPedido';
import { textoEntrega } from '../lib/entrega';

export default function HomeScreen({ navigation }: any) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Estados principais
  const [faturamentoMes, setFaturamentoMes] = useState(0);
  const [itensAbaixoMinimo, setItensAbaixoMinimo] = useState<any[]>([]);
  const [pedidosHoje, setPedidosHoje] = useState<any[]>([]);
  const [pedidosSemana, setPedidosSemana] = useState<any[]>([]);

  // Estado do Modal de Detalhes do Pedido
  const [pedidoSelecionado, setPedidoSelecionado] = useState<any | null>(null);
  const [modalPedidoVisible, setModalPedidoVisible] = useState(false);

  const carregarDashboard = async () => {
    if (!user) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      // 1. Insumos abaixo do estoque mínimo
      const { data: dataEstoque, error: errEstoque } = await supabase
        .from('estoque')
        .select('*')
        .eq('user_id', user.id);

      if (!errEstoque && dataEstoque) {
        const abaixo = dataEstoque.filter(
          (item) => Number(item.estoque_minimo) > 0 && Number(item.quantidade) <= Number(item.estoque_minimo)
        );
        setItensAbaixoMinimo(abaixo);
      }

      // 2. Buscar Pedidos REAIS no Supabase
      const { data: dataPedidos, error: errPedidos } = await supabase
        .from('pedidos')
        .select(`*, pedido_itens (quantidade, receitas(nome))`)
        .eq('user_id', user.id)
        .neq('status', 'cancelado') // Usando o status atualizado
        .order('created_at', { ascending: false });

      if (!errPedidos && dataPedidos) {
        let totalFat = 0;
        const hoje = new Date();
        const pendentesHoje: any[] = [];
        const pendentesSemana: any[] = [];

        dataPedidos.forEach((p) => {
           // Faturamento do mês: apenas pedidos ENTREGUES, na data da entrega (mesma regra do DRE)
          if (p.status === 'entregue') {
            const dtEntrega = new Date(p.entregue_em || p.created_at);
            if (dtEntrega.getMonth() === hoje.getMonth() && dtEntrega.getFullYear() === hoje.getFullYear()) {
              totalFat += Number(p.total_venda || 0);
            }
          }
          // Separar pedidos Pendentes para a lista
           if (STATUS_EM_ANDAMENTO.includes(normalizarStatus(p.status))) {
            // Agrupa os itens do carrinho numa única linha (Ex: 2x Bolo, 1x Torta)
            const produtosStr = (p.pedido_itens || [])
              .map((item: any) => `${item.quantidade}x ${item.receitas?.nome}`)
              .join(', ');

            const pedidoFormatado = {
              id: p.id,
              cliente_nome: p.cliente_nome,
              cliente_telefone: p.contato || '',
              produtos: produtosStr || 'Sem itens registados',
              valor_total: p.total_venda || 0,
              status_pagamento: 'pendente',
              tipo_entrega: p.forma_entrega || 'Não definida',
              endereco_entrega: '',
              status: normalizarStatus(p.status),
              data_entrega: textoEntrega(p, 'Sem data definida'),
            };

            // Distribuição simples: últimos 2 pedidos ficam no bloco "Hoje", os restantes no "Semana"
            if (pendentesHoje.length < 2) {
              pendentesHoje.push(pedidoFormatado);
            } else {
              pendentesSemana.push(pedidoFormatado);
            }
          }
        });

        setFaturamentoMes(totalFat);
        setPedidosHoje(pendentesHoje);
        setPedidosSemana(pendentesSemana);
      }
    } catch (error) {
      console.log('Erro no carregamento do Dashboard:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      carregarDashboard();
    }, [user])
  );

  const onRefresh = () => {
    setRefreshing(true);
    carregarDashboard();
  };

  const abrirDetalhesPedido = (pedido: any) => {
    setPedidoSelecionado(pedido);
    setModalPedidoVisible(true);
  };

  const formatarDataHora = (dataStr: string) => {
    if (!dataStr) return '';
    // Como mudámos a data para texto livre, testamos se é uma data formal primeiro
    const d = new Date(dataStr);
    if (isNaN(d.getTime())) return dataStr; // Se for texto livre (ex: "Sábado as 14h"), devolve como está
    return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const formatarTipoEntrega = (tipo: string) => {
    if (tipo.toLowerCase().includes('retirada')) return `📦 ${tipo}`;
    if (tipo.toLowerCase().includes('entrega') || tipo.toLowerCase().includes('motoboy')) return `🚗 ${tipo}`;
    return tipo;
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#E74C3C" />
      </View>
    );
  }

  const infoSel = pedidoSelecionado ? STATUS_INFO[pedidoSelecionado.status as StatusPedido] : null;  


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
        {/* Cabeçalho */}
        <View style={styles.header}>
          <Text style={styles.saudacao}>Visão Geral 🍰</Text>
          <Text style={styles.subtitulo}>Acompanhe suas vendas e necessidades do dia.</Text>
        </View>

        {/* Card Faturamento do Mês */}
        <TouchableOpacity 
          style={styles.cardFaturamento}
                    onPress={() => navigation?.navigate('Analises')}
          activeOpacity={0.85}
        >
          <View style={styles.faturamentoHeader}>
            <View style={styles.faturamentoIcone}>
              <Ionicons name="wallet-outline" size={24} color="#16A085" />
            </View>
            <Text style={styles.faturamentoRotulo}>Faturamento do Mês</Text>
          </View>
          <Text style={styles.faturamentoValor}>{formatarMoeda(faturamentoMes)}</Text>
          <Text style={styles.faturamentoSub}>Toque para atualizar ou arraste para baixo 🔄</Text>
        </TouchableOpacity>

        {/* Alertas de Compras */}
        <View style={styles.secaoHeader}>
          <Text style={styles.secaoTitulo}>Alertas de Compras ({itensAbaixoMinimo.length})</Text>
        </View>

        {itensAbaixoMinimo.length === 0 ? (
          <View style={styles.cardSucessoEstoque}>
            <Ionicons name="checkmark-circle-outline" size={20} color="#27AE60" />
            <Text style={styles.sucessoEstoqueTexto}>Todos os seus insumos estão acima do mínimo!</Text>
          </View>
        ) : (
          itensAbaixoMinimo.map((item) => (
            <TouchableOpacity 
              key={item.id} 
              style={styles.cardAlertaEstoque}
              onPress={() => navigation?.navigate('Estoque')}
              activeOpacity={0.8}
            >
              <Ionicons name="warning-outline" size={22} color="#D35400" style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.nomeInsumoAlerta}>{item.nome}</Text>
                <Text style={styles.qtdInsumoAlerta}>
                  Atual: <Text style={{ fontWeight: 'bold' }}>{item.quantidade} {item.unidade_medida}</Text> (Mínimo: {item.estoque_minimo} {item.unidade_medida})
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#D35400" />
            </TouchableOpacity>
          ))
        )}

        {/* Pedidos para Hoje */}
        <View style={[styles.secaoHeader, { marginTop: 22 }]}>
          <Text style={styles.secaoTitulo}>Pedidos Recentes ({pedidosHoje.length})</Text>
        </View>

        {pedidosHoje.length === 0 ? (
          <View style={styles.cardVazio}>
            <Text style={styles.vazioTexto}>Nenhum pedido recente.</Text>
          </View>
        ) : (
          pedidosHoje.map((ped) => (
            <TouchableOpacity 
              key={ped.id} 
              style={[styles.cardPedido, styles.cardPedidoHoje]}
              onPress={() => abrirDetalhesPedido(ped)}
              activeOpacity={0.85}
            >
              <View style={styles.cardPedidoTop}>
                <Text style={styles.clienteNome}>{ped.cliente_nome}</Text>
                <Text style={styles.pedidoValor}>{formatarMoeda(Number(ped.valor_total))}</Text>
              </View>
              <Text style={styles.pedidoProduto}>{ped.produtos}</Text>
              <View style={styles.entregaRow}>
                <Ionicons name="time-outline" size={14} color="#E74C3C" />
                <Text style={styles.entregaTexto}>{formatarDataHora(ped.data_entrega)}</Text>
                <Text style={[styles.badgePagamento, ped.status_pagamento === '100%' && styles.badgePagamentoPago]}>
                  PENDENTE
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}

        {/* Pedidos da Semana */}
        <View style={[styles.secaoHeader, { marginTop: 22 }]}>
          <Text style={styles.secaoTitulo}>Próximos Pedidos ({pedidosSemana.length})</Text>
        </View>

        {pedidosSemana.length === 0 ? (
          <View style={styles.cardVazio}>
            <Text style={styles.vazioTexto}>Nenhum pedido futuro.</Text>
          </View>
        ) : (
          pedidosSemana.map((ped) => (
            <TouchableOpacity 
              key={ped.id} 
              style={styles.cardPedido}
              onPress={() => abrirDetalhesPedido(ped)}
              activeOpacity={0.85}
            >
              <View style={styles.cardPedidoTop}>
                <Text style={styles.clienteNome}>{ped.cliente_nome}</Text>
                <Text style={styles.pedidoValor}>{formatarMoeda(Number(ped.valor_total))}</Text>
              </View>
              <Text style={styles.pedidoProduto}>{ped.produtos}</Text>
              <View style={styles.entregaRow}>
                <Ionicons name="calendar-outline" size={14} color="#7F8C8D" />
                <Text style={styles.entregaTextoSubtle}>{formatarDataHora(ped.data_entrega)}</Text>
                <Text style={[styles.badgePagamento, ped.status_pagamento === '100%' && styles.badgePagamentoPago]}>
                  PENDENTE
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      {/* Modal de Detalhes do Pedido Clicado */}
      <Modal visible={modalPedidoVisible} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {pedidoSelecionado && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Detalhes do Pedido</Text>
                  <TouchableOpacity onPress={() => setModalPedidoVisible(false)}>
                    <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.detalheCliente}>{pedidoSelecionado.cliente_nome}</Text>
                {pedidoSelecionado.cliente_telefone ? (
                  <Text style={styles.detalheSub}>📞 {pedidoSelecionado.cliente_telefone}</Text>
                ) : null}

               <View style={[styles.pagamentoBadgeLarge, { backgroundColor: infoSel?.fundo ?? '#FCF3CF' }]}>
                <Text style={[styles.pagamentoTextoLarge, { color: infoSel?.cor ?? '#D35400', fontWeight: 'bold' }]}>
                {(infoSel?.label ?? 'Recebido').toUpperCase()}
                  </Text>
                    </View>


                <Text style={styles.labelSecao}>Entrega</Text>
                <Text style={styles.detalheInfo}>{formatarTipoEntrega(pedidoSelecionado.tipo_entrega)}</Text>
                {pedidoSelecionado.endereco_entrega ? (
                  <Text style={styles.detalheSub}>📍 {pedidoSelecionado.endereco_entrega}</Text>
                ) : null}
                <Text style={styles.detalheSub}>🕒 {formatarDataHora(pedidoSelecionado.data_entrega)}</Text>

                <Text style={styles.labelSecao}>Itens Solicitados</Text>
                <Text style={styles.detalheInfo}>{pedidoSelecionado.produtos}</Text>

                <View style={styles.totalPedidoRow}>
                  <Text style={styles.totalPedidoRotulo}>Valor Total:</Text>
                  <Text style={styles.totalPedidoValor}>
                    {formatarMoeda(Number(pedidoSelecionado.valor_total))}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.btnFecharModal}
                  onPress={() => setModalPedidoVisible(false)}
                >
                  <Text style={styles.btnFecharTexto}>Fechar</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F7' },
  scrollContent: { padding: 20, paddingBottom: 60 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F4F6F7' },
  header: { marginBottom: 18 },
  saudacao: { fontSize: 22, fontWeight: 'bold', color: '#2C3E50' },
  subtitulo: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },

  cardFaturamento: {
    backgroundColor: '#FFF',
    padding: 18,
    borderRadius: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#EAEDED',
    elevation: 2,
  },
  faturamentoHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  faturamentoIcone: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#E8F8F5', justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  faturamentoRotulo: { fontSize: 13, fontWeight: 'bold', color: '#7F8C8D' },
  faturamentoValor: { fontSize: 26, fontWeight: 'bold', color: '#2C3E50', marginBottom: 2 },
  faturamentoSub: { fontSize: 11, color: '#95A5A6' },

  secaoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  secaoTitulo: { fontSize: 16, fontWeight: 'bold', color: '#2C3E50' },
  verMaisLink: { fontSize: 13, fontWeight: 'bold', color: '#E74C3C' },

  cardSucessoEstoque: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F8F5',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#A3E4D7',
  },
  sucessoEstoqueTexto: { fontSize: 13, color: '#16A085', fontWeight: '600', marginLeft: 8 },
  cardAlertaEstoque: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF9E7',
    padding: 14,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#F5B041',
  },
  nomeInsumoAlerta: { fontSize: 14, fontWeight: 'bold', color: '#2C3E50' },
  qtdInsumoAlerta: { fontSize: 12, color: '#D35400', marginTop: 2 },

  cardVazio: {
    backgroundColor: '#FFF',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAEDED',
  },
  vazioTexto: { fontSize: 13, color: '#95A5A6' },
  cardPedido: {
    backgroundColor: '#FFF',
    padding: 14,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EAEDED',
    elevation: 1,
  },
  cardPedidoHoje: { borderColor: '#F1948A', backgroundColor: '#FDEDEC' },
  cardPedidoTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  clienteNome: { fontSize: 15, fontWeight: 'bold', color: '#2C3E50' },
  pedidoValor: { fontSize: 14, fontWeight: 'bold', color: '#27AE60' },
  pedidoProduto: { fontSize: 13, color: '#5D6D7E', marginBottom: 8 },
  entregaRow: { flexDirection: 'row', alignItems: 'center' },
  entregaTexto: { fontSize: 12, color: '#E74C3C', fontWeight: 'bold', marginLeft: 6 },
  entregaTextoSubtle: { fontSize: 12, color: '#7F8C8D', marginLeft: 6 },
  badgePagamento: { marginLeft: 'auto', fontSize: 10, fontWeight: 'bold', color: '#D35400', backgroundColor: '#FCF3CF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgePagamentoPago: { color: '#27AE60', backgroundColor: '#E8F8F5' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: '#FFF', padding: 22, borderRadius: 18, elevation: 8, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2C3E50' },
  detalheCliente: { fontSize: 20, fontWeight: 'bold', color: '#2C3E50' },
  detalheSub: { fontSize: 13, color: '#7F8C8D', marginTop: 2 },
  detalheInfo: { fontSize: 14, fontWeight: '600', color: '#34495E', marginTop: 4 },
  labelSecao: { fontSize: 13, fontWeight: 'bold', color: '#2C3E50', marginTop: 16, marginBottom: 6 },
  pagamentoBadgeLarge: { backgroundColor: '#E8F8F5', padding: 10, borderRadius: 8, marginTop: 4 },
  pagamentoTextoLarge: { fontSize: 13, color: '#16A085' },
  totalPedidoRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, paddingTop: 12, borderTopWidth: 2, borderTopColor: '#EAEDED' },
  totalPedidoRotulo: { fontSize: 15, fontWeight: 'bold', color: '#2C3E50' },
  totalPedidoValor: { fontSize: 18, fontWeight: 'bold', color: '#27AE60' },
  btnFecharModal: { backgroundColor: '#2C3E50', height: 44, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginTop: 20 },
  btnFecharTexto: { color: '#FFF', fontWeight: 'bold', fontSize: 14 },
});