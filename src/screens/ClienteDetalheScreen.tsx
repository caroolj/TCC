import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCarregar } from '../hooks/useCarregar';
import { arquivarCliente, listarEncomendasDoCliente, obterCliente, reativarCliente } from '../services/clientesService';
import { mensagemErro } from '../services/rpc';
import { EstadoTela } from '../components/encomendas/EstadoTela';
import { ClienteFormModal } from '../components/encomendas/ClienteFormModal';
import { Banner, useAviso } from '../components/encomendas/Banner';
import { SituacaoBadge, StatusBadge } from '../components/encomendas/StatusBadge';
import { Linha } from '../components/encomendas/ModalOperacao';
import { E } from '../components/encomendas/estilos';
import { formatarDataHora } from '../lib/encomendas';
import { formatarMoeda } from '../lib/custo';

export default function ClienteDetalheScreen({ route, navigation }: any) {
  const id: string | undefined = route?.params?.id;
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const { aviso, mostrar } = useAviso();

  useEffect(() => {
    navigation.setOptions({
      title: 'Cliente',
      headerLeft: () => (
        <TouchableOpacity style={{ marginLeft: 14 }} onPress={() => navigation.navigate('Clientes')}>
          <Ionicons name="arrow-back" size={24} color="#FFF" />
        </TouchableOpacity>
      ),
    });
  }, [navigation]);

  const carregar = useCallback(async () => {
    if (!id) return null;
    const [cliente, encomendas] = await Promise.all([obterCliente(id), listarEncomendasDoCliente(id)]);
    return { cliente, encomendas };
  }, [id]);
  const { dados, carregando, atualizando, erro, recarregar, puxar } = useCarregar(carregar);

  const alternarArquivo = () => {
    if (!dados || ocupado) return;
    const c = dados.cliente;
    const acao = c.ativo ? 'arquivar' : 'reativar';
    Alert.alert(c.ativo ? 'Arquivar cliente?' : 'Reativar cliente?',
      c.ativo ? 'O cliente some da lista padrão e não recebe novas encomendas. O histórico é mantido.' : 'O cliente volta a aparecer na lista e poderá receber novas encomendas.',
      [{ text: 'Voltar', style: 'cancel' }, {
        text: c.ativo ? 'Arquivar' : 'Reativar', style: c.ativo ? 'destructive' : 'default',
        onPress: async () => {
          setOcupado(true);
          try { if (c.ativo) await arquivarCliente(c.id); else await reativarCliente(c.id); mostrar(c.ativo ? 'Cliente arquivado.' : 'Cliente reativado.'); await recarregar(); }
          catch (e) { Alert.alert(`Não foi possível ${acao}`, mensagemErro(e)); }
          finally { setOcupado(false); }
        },
      }]);
  };

  return (
    <View style={E.container}>
      <EstadoTela carregando={carregando && !dados} erro={dados ? null : erro} onTentarNovamente={recarregar}
        vazio={!id || (!carregando && !dados && !erro)} textoVazio="Cliente não encontrado.">
        {dados ? (
          <ScrollView contentContainerStyle={E.scroll} refreshControl={<RefreshControl refreshing={atualizando} onRefresh={puxar} />}>
            <Banner mensagem={aviso} />
            <View style={E.card}>
              <Text style={E.titulo}>{dados.cliente.nome}</Text>
              {!dados.cliente.ativo ? <Text style={{ color: '#E67E22', fontWeight: 'bold', marginTop: 4 }}>ARQUIVADO</Text> : null}
              <View style={{ marginTop: 10 }}>
                <Linha rotulo="Telefone" valor={dados.cliente.telefone || '—'} />
                <Linha rotulo="Cliente desde" valor={formatarDataHora(dados.cliente.created_at).slice(0, 10)} />
                {dados.cliente.observacoes ? <Linha rotulo="Observações" valor={dados.cliente.observacoes} /> : null}
              </View>
              <View style={E.divisor} />
              <Linha rotulo="Encomendas" valor={String(dados.cliente.qtd_encomendas)} />
              <Linha rotulo="Em aberto" valor={String(dados.cliente.qtd_abertas)} />
              <Linha rotulo="Total encomendado (sem canceladas)" valor={formatarMoeda(dados.cliente.total_encomendado)} />
              <Linha rotulo="Recebido líquido" valor={formatarMoeda(dados.cliente.total_recebido_liquido)} />
            </View>

            <View style={{ flexDirection: 'row', marginBottom: 12 }}>
              <TouchableOpacity style={[E.botao, E.botaoContorno, { flex: 1, marginRight: 8 }]} onPress={() => setEditando(true)}>
                <Text style={E.botaoContornoTexto}>Editar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[E.botao, E.botaoContorno, { flex: 1 }, ocupado && E.desabilitado]} onPress={alternarArquivo} disabled={ocupado}>
                <Text style={E.botaoContornoTexto}>{dados.cliente.ativo ? 'Arquivar' : 'Reativar'}</Text>
              </TouchableOpacity>
            </View>
            {dados.cliente.ativo ? (
              <TouchableOpacity style={[E.botao, E.botaoPrimario, { marginBottom: 16 }]}
                onPress={() => navigation.navigate('NovaEncomenda', { clienteId: dados.cliente.id, origem: { name: 'ClienteDetalhe', params: { id: dados.cliente.id } } })}>
                <Text style={E.botaoTexto}>+ Nova encomenda para este cliente</Text>
              </TouchableOpacity>
            ) : null}

            <Text style={E.cardTitulo}>Histórico de encomendas</Text>
            {dados.encomendas.length === 0 ? (
              <Text style={[E.texto, { textAlign: 'center', marginTop: 10 }]}>Nenhuma encomenda para este cliente ainda.</Text>
            ) : dados.encomendas.map(enc => (
              <TouchableOpacity key={enc.id} style={E.card}
                onPress={() => navigation.navigate('EncomendaDetalhe', { id: enc.id, origem: { name: 'ClienteDetalhe', params: { id: dados.cliente.id } } })}>
                <View style={E.linha}>
                  <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#2C3E50' }}>{enc.numero_visual}</Text>
                  <StatusBadge status={enc.status} />
                </View>
                <Text style={E.textoSuave}>{formatarDataHora(enc.data_entrega)} · {enc.tipo_entrega === 'entrega' ? 'Entrega' : 'Retirada'}</Text>
                <View style={[E.linha, { marginTop: 8, marginBottom: 0 }]}>
                  <SituacaoBadge situacao={enc.situacao_financeira} />
                  <Text style={{ fontSize: 15, fontWeight: 'bold', color: '#16A085' }}>{formatarMoeda(enc.total)}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
      </EstadoTela>
      {dados ? (
        <ClienteFormModal visivel={editando} cliente={dados.cliente} onFechar={() => setEditando(false)}
          onSalvo={() => { setEditando(false); mostrar('Cliente atualizado.'); recarregar(); }} />
      ) : null}
    </View>
  );
}
