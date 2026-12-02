import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCarregar } from '../hooks/useCarregar';
import { filtrarClientes, listarClientes } from '../services/clientesService';
import { EstadoTela } from '../components/encomendas/EstadoTela';
import { ClienteFormModal } from '../components/encomendas/ClienteFormModal';
import { Banner, useAviso } from '../components/encomendas/Banner';
import { E } from '../components/encomendas/estilos';
import { formatarMoeda } from '../lib/custo';

export default function ClientesScreen({ navigation }: any) {
  const [busca, setBusca] = useState('');
  const [mostrarArquivados, setMostrarArquivados] = useState(false);
  const [modalNovo, setModalNovo] = useState(false);
  const { aviso, mostrar } = useAviso();

  // Carrega todos (ativos e arquivados) uma vez; a busca e o filtro são feitos em memória.
  const carregar = useCallback(() => listarClientes({ incluirArquivados: true }), []);
  const { dados, carregando, atualizando, erro, recarregar, puxar } = useCarregar(carregar);

  const lista = useMemo(() => {
    const base = (dados ?? []).filter(c => mostrarArquivados || c.ativo);
    return filtrarClientes(base, busca);
  }, [dados, busca, mostrarArquivados]);

  return (
    <View style={E.container}>
      <EstadoTela carregando={carregando && !dados} erro={dados ? null : erro} onTentarNovamente={recarregar}
        vazio={!!dados && dados.length === 0} textoVazio="Nenhum cliente cadastrado ainda. Toque em + para começar." icone="people-outline">
        <ScrollView contentContainerStyle={E.scroll} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={atualizando} onRefresh={puxar} />}>
          <Text style={E.titulo}>Clientes</Text>
          <Text style={[E.subtitulo, { marginBottom: 14 }]}>Cadastro interno — clientes não acessam o app.</Text>
          <Banner mensagem={aviso} />
          {erro ? <Text style={[E.erroTexto, { marginBottom: 8 }]}>{erro}</Text> : null}

          <View style={E.busca}>
            <Ionicons name="search" size={18} color="#7F8C8D" />
            <TextInput style={[E.buscaInput, { marginLeft: 8 }]} value={busca} onChangeText={setBusca} placeholder="Buscar por nome ou telefone" />
            {busca ? <TouchableOpacity onPress={() => setBusca('')}><Ionicons name="close-circle" size={18} color="#BDC3C7" /></TouchableOpacity> : null}
          </View>
          <View style={E.chipRow}>
            <TouchableOpacity style={[E.chip, mostrarArquivados && E.chipAtivo]} onPress={() => setMostrarArquivados(!mostrarArquivados)}>
              <Text style={[E.chipTexto, mostrarArquivados && E.chipTextoAtivo]}>Mostrar arquivados</Text>
            </TouchableOpacity>
          </View>

          {lista.length === 0 ? (
            <Text style={[E.texto, { textAlign: 'center', marginTop: 30 }]}>
              {busca ? 'Nenhum cliente encontrado para essa busca.' : 'Nenhum cliente ativo.'}
            </Text>
          ) : lista.map(c => (
            <TouchableOpacity key={c.id} style={[E.card, !c.ativo && { opacity: 0.6 }]} onPress={() => navigation.navigate('ClienteDetalhe', { id: c.id })}>
              <View style={E.linha}>
                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#2C3E50', flex: 1 }}>{c.nome}</Text>
                {!c.ativo ? <Text style={{ fontSize: 11, color: '#7F8C8D', fontWeight: 'bold' }}>ARQUIVADO</Text> : null}
              </View>
              {c.telefone ? <Text style={E.textoSuave}>{c.telefone}</Text> : null}
              <View style={[E.linha, { marginTop: 8, marginBottom: 0 }]}>
                <Text style={E.textoSuave}>{c.qtd_encomendas} encomenda(s){c.qtd_abertas > 0 ? ` · ${c.qtd_abertas} em aberto` : ''}</Text>
                <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#16A085' }}>{formatarMoeda(c.total_encomendado)}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </EstadoTela>

      <TouchableOpacity style={E.fab} onPress={() => setModalNovo(true)}><Ionicons name="add" size={30} color="#FFF" /></TouchableOpacity>
      <ClienteFormModal visivel={modalNovo} onFechar={() => setModalNovo(false)}
        onSalvo={() => { setModalNovo(false); mostrar('Cliente cadastrado.'); recarregar(); }} />
    </View>
  );
}
