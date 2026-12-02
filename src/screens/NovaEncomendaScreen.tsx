import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useCarregar } from '../hooks/useCarregar';
import { filtrarClientes, listarClientes, obterCliente } from '../services/clientesService';
import { criarEncomenda, listarReceitas, registrarPagamento } from '../services/encomendasService';
import { mensagemErro } from '../services/rpc';
import { ItensEditor } from '../components/encomendas/ItensEditor';
import { CampoDataHora } from '../components/encomendas/CampoDataHora';
import { ClienteFormModal } from '../components/encomendas/ClienteFormModal';
import { AVISO_EXTERNO, Linha } from '../components/encomendas/ModalOperacao';
import { EstadoTela } from '../components/encomendas/EstadoTela';
import { E } from '../components/encomendas/estilos';
import {
  arred2, EntradaInicial, FORMAS, gerarChave, montarItensPayload, totalItensForm, valorEntrada,
} from '../lib/encomendas';
import { formatarMoeda } from '../lib/custo';
import { Cliente, FormaPagamento, ItemForm, TipoEntrega } from '../types/encomendas';

const amanha10h = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; };

export default function NovaEncomendaScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const origem = route?.params?.origem as { name: string; params?: any } | undefined;
  const clienteParam: string | undefined = route?.params?.clienteId;

  const [cliente, setCliente] = useState<Pick<Cliente, 'id' | 'nome' | 'telefone'> | null>(null);
  const [data, setData] = useState(amanha10h());
  const [tipo, setTipo] = useState<TipoEntrega>('retirada');
  const [endereco, setEndereco] = useState('');
  const [obs, setObs] = useState('');
  const [itens, setItens] = useState<ItemForm[]>([]);
  const [entrada, setEntrada] = useState<EntradaInicial>('nenhuma');
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const emAndamento = useRef(false);
  const chaveEnc = useRef(gerarChave());   // mantida até sucesso: repetir o toque não duplica
  const chavePg = useRef(gerarChave());

  const [seletor, setSeletor] = useState(false);
  const [buscaCli, setBuscaCli] = useState('');
  const [novoCliente, setNovoCliente] = useState(false);

  const carregar = useCallback(async () => {
    const [clientes, receitas] = await Promise.all([listarClientes(), listarReceitas(user?.id ?? '')]);
    return { clientes, receitas };
  }, [user?.id]);
  const { dados, carregando, erro: erroCarga, recarregar } = useCarregar(carregar);

  useEffect(() => {
    navigation.setOptions({
      title: 'Nova encomenda',
      headerLeft: () => (
        <TouchableOpacity style={{ marginLeft: 14 }} onPress={() => navigation.navigate(origem?.name ?? 'Encomendas', origem?.params)}>
          <Ionicons name="arrow-back" size={24} color="#FFF" />
        </TouchableOpacity>
      ),
    });
  }, [navigation, origem?.name]);

  // cliente pré-selecionado (vindo do detalhe do cliente)
  useEffect(() => {
    if (!clienteParam) return;
    obterCliente(clienteParam).then(c => { if (c.ativo) setCliente(c); }).catch(() => {});
  }, [clienteParam]);

  const total = totalItensForm(itens);
  const valorEnt = valorEntrada(total, entrada);
  const saldo = arred2(total - valorEnt);

  const limpar = () => {
    setCliente(null); setData(amanha10h()); setTipo('retirada'); setEndereco(''); setObs(''); setItens([]);
    setEntrada('nenhuma'); setForma('pix'); setErro(null);
    chaveEnc.current = gerarChave(); chavePg.current = gerarChave();
  };

  const salvar = async () => {
    if (emAndamento.current) return;
    setErro(null);
    if (!cliente) return setErro('Selecione o cliente.');
    if (tipo === 'entrega' && endereco.trim() === '') return setErro('Informe o endereço de entrega.');
    const m = montarItensPayload(itens);
    if (!m.ok) return setErro(m.erro);

    emAndamento.current = true; setSalvando(true);
    let id: string | null = null;
    try {
      id = await criarEncomenda({ clienteId: cliente.id, dataEntrega: data, tipoEntrega: tipo, endereco, observacoes: obs, itens: m.payload, chave: chaveEnc.current });
    } catch (e) {
      setErro(mensagemErro(e));
      emAndamento.current = false; setSalvando(false);
      return;
    }
    // encomenda criada: a partir daqui nunca recriar (nova chave só após sair da tela)
    let falhaPagamento: string | null = null;
    if (entrada !== 'nenhuma' && valorEnt > 0) {
      try {
        await registrarPagamento({ encomendaId: id, forma, valor: valorEnt, tipo: entrada, chave: chavePg.current });
      } catch (e) { falhaPagamento = mensagemErro(e); }
    }
    emAndamento.current = false; setSalvando(false);
    limpar();
    if (falhaPagamento) {
      Alert.alert('Encomenda criada, mas o recebimento não foi registrado',
        `${falhaPagamento}\n\nAbra a encomenda e use "Registrar recebimento".`);
    }
    navigation.navigate('EncomendaDetalhe', { id, origem: { name: 'Encomendas' } });
  };

  const listaClientes = filtrarClientes(dados?.clientes ?? [], buscaCli);

  return (
    <View style={E.container}>
      <EstadoTela carregando={carregando && !dados} erro={dados ? null : erroCarga} onTentarNovamente={recarregar}>
        <ScrollView contentContainerStyle={E.scroll} keyboardShouldPersistTaps="handled">
          <Text style={E.cardTitulo}>Cliente</Text>
          <TouchableOpacity style={[E.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]} onPress={() => setSeletor(true)}>
            <Text style={{ fontSize: 15, color: cliente ? '#2C3E50' : '#95A5A6' }}>{cliente ? cliente.nome : 'Selecionar cliente…'}</Text>
            <Ionicons name="chevron-down" size={18} color="#7F8C8D" />
          </TouchableOpacity>
          {cliente?.telefone ? <Text style={E.textoSuave}>{cliente.telefone}</Text> : null}

          <Text style={[E.cardTitulo, { marginTop: 18 }]}>Entrega</Text>
          <Text style={E.label}>Data e horário *</Text>
          <CampoDataHora valor={data} onChange={setData} />
          <Text style={E.label}>Modalidade *</Text>
          <View style={E.chipRow}>
            {(['retirada', 'entrega'] as const).map(t => (
              <TouchableOpacity key={t} style={[E.chip, tipo === t && E.chipAtivo]} onPress={() => setTipo(t)}>
                <Text style={[E.chipTexto, tipo === t && E.chipTextoAtivo]}>{t === 'entrega' ? 'Entrega' : 'Retirada'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {tipo === 'entrega' ? (
            <View>
              <Text style={E.label}>Endereço de entrega *</Text>
              <TextInput style={E.input} value={endereco} onChangeText={setEndereco} placeholder="Rua, número, bairro" />
            </View>
          ) : null}

          <Text style={[E.cardTitulo, { marginTop: 18 }]}>Itens</Text>
          <ItensEditor itens={itens} onChange={setItens} receitas={dados?.receitas ?? []} />

          <Text style={E.label}>Observações</Text>
          <TextInput style={[E.input, E.inputMulti]} value={obs} onChangeText={setObs} multiline placeholder="Sabor, decoração, alergias…" />

          <Text style={[E.cardTitulo, { marginTop: 18 }]}>Entrada (opcional)</Text>
          <View style={E.chipRow}>
            {([['nenhuma', 'Nenhuma entrada'], ['sinal', `Sinal 50% (${formatarMoeda(valorEntrada(total, 'sinal'))})`], ['antecipado', `Antecipado 100% (${formatarMoeda(total)})`]] as const).map(([v, r]) => (
              <TouchableOpacity key={v} style={[E.chip, entrada === v && E.chipAtivo]} onPress={() => setEntrada(v)}>
                <Text style={[E.chipTexto, entrada === v && E.chipTextoAtivo]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {entrada !== 'nenhuma' ? (
            <View>
              <Text style={E.label}>Forma de pagamento da entrada</Text>
              <View style={E.chipRow}>
                {FORMAS.map(f => (
                  <TouchableOpacity key={f.valor} style={[E.chip, forma === f.valor && E.chipAtivo]} onPress={() => setForma(f.valor)}>
                    <Text style={[E.chipTexto, forma === f.valor && E.chipTextoAtivo]}>{f.rotulo}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={E.aviso}><Text style={E.avisoTexto}>{AVISO_EXTERNO}</Text></View>
            </View>
          ) : null}

          <View style={[E.card, { marginTop: 18 }]}>
            <Text style={E.cardTitulo}>Resumo financeiro</Text>
            <Linha rotulo="Valor total" valor={formatarMoeda(total)} forte />
            <Linha rotulo="Entrada registrada agora" valor={formatarMoeda(valorEnt)} />
            <Linha rotulo="Saldo a receber" valor={formatarMoeda(saldo)} forte cor={saldo > 0 ? '#E67E22' : '#27AE60'} />
          </View>

          {erro ? <View style={E.erroCaixa}><Text style={E.erroTexto}>{erro}</Text></View> : null}
          <TouchableOpacity style={[E.botao, E.botaoPrimario, { marginTop: 16 }, salvando && E.desabilitado]} onPress={salvar} disabled={salvando}>
            {salvando ? <ActivityIndicator color="#FFF" /> : <Text style={E.botaoTexto}>Criar encomenda</Text>}
          </TouchableOpacity>
        </ScrollView>
      </EstadoTela>

      {/* Seleção de cliente existente ou cadastro de novo */}
      <Modal visible={seletor} animationType="slide" transparent onRequestClose={() => setSeletor(false)}>
        <View style={E.overlay}>
          <View style={[E.modal, { minHeight: '60%' }]}>
            <Text style={E.modalTitulo}>Selecionar cliente</Text>
            <View style={E.busca}>
              <Ionicons name="search" size={18} color="#7F8C8D" />
              <TextInput style={[E.buscaInput, { marginLeft: 8 }]} value={buscaCli} onChangeText={setBuscaCli} placeholder="Buscar por nome ou telefone" />
            </View>
            <TouchableOpacity style={[E.botao, E.botaoAzul, { marginBottom: 10 }]} onPress={() => { setSeletor(false); setNovoCliente(true); }}>
              <Text style={E.botaoTexto}>+ Cadastrar novo cliente</Text>
            </TouchableOpacity>
            <ScrollView keyboardShouldPersistTaps="handled">
              {listaClientes.length === 0 ? <Text style={[E.textoSuave, { textAlign: 'center', marginTop: 20 }]}>Nenhum cliente encontrado.</Text> : null}
              {listaClientes.map(c => (
                <TouchableOpacity key={c.id} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EAEDED' }}
                  onPress={() => { setCliente(c); setSeletor(false); setBuscaCli(''); }}>
                  <Text style={{ fontSize: 15, color: '#2C3E50', fontWeight: '600' }}>{c.nome}</Text>
                  {c.telefone ? <Text style={E.textoSuave}>{c.telefone}</Text> : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={[E.botao, E.botaoSecundario, { marginTop: 10 }]} onPress={() => setSeletor(false)}>
              <Text style={E.botaoSecundarioTexto}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <ClienteFormModal visivel={novoCliente} onFechar={() => setNovoCliente(false)}
        onSalvo={c => { setNovoCliente(false); setCliente(c); recarregar(); }} />
    </View>
  );
}
