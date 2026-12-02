import React, { useEffect, useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { Cliente } from '../../types/encomendas';
import { atualizarCliente, buscarPossiveisDuplicados, criarCliente, validarCliente } from '../../services/clientesService';
import { ModalOperacao } from './ModalOperacao';
import { E } from './estilos';

interface Props {
  visivel: boolean;
  cliente?: Cliente | null;           // se informado, é edição
  onFechar: () => void;
  onSalvo: (c: Cliente) => void;
}

export function ClienteFormModal({ visivel, cliente, onFechar, onSalvo }: Props) {
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [obs, setObs] = useState('');
  const [duplicados, setDuplicados] = useState<Cliente[]>([]);
  const [ciente, setCiente] = useState(false);   // usuário já viu o alerta de duplicidade

  useEffect(() => {
    if (!visivel) return;
    setNome(cliente?.nome ?? ''); setTelefone(cliente?.telefone ?? ''); setObs(cliente?.observacoes ?? '');
    setDuplicados([]); setCiente(false);
  }, [visivel, cliente]);

  const alterou = (fn: (v: string) => void) => (v: string) => { fn(v); setDuplicados([]); setCiente(false); };

  const confirmar = async () => {
    const dados = { nome, telefone, observacoes: obs };
    const erro = validarCliente(dados);
    if (erro) throw new Error(erro);
    if (!ciente) {
      const dup = await buscarPossiveisDuplicados(dados, cliente?.id);
      if (dup.length > 0) {
        setDuplicados(dup); setCiente(true);
        throw new Error('Encontramos cliente(s) parecido(s) (veja abaixo). Toque em "Salvar mesmo assim" se for outra pessoa.');
      }
    }
    const salvo = cliente ? await atualizarCliente(cliente.id, dados) : await criarCliente(dados);
    onSalvo(salvo);
  };

  return (
    <ModalOperacao
      visivel={visivel} titulo={cliente ? 'Editar cliente' : 'Novo cliente'}
      onFechar={onFechar} onConfirmar={confirmar}
      textoConfirmar={duplicados.length > 0 ? 'Salvar mesmo assim' : 'Salvar'} corConfirmar="#27AE60"
    >
      <Text style={E.label}>Nome *</Text>
      <TextInput style={E.input} value={nome} onChangeText={alterou(setNome)} placeholder="Ex: Maria Joana" />
      <Text style={E.label}>Telefone / WhatsApp</Text>
      <TextInput style={E.input} value={telefone} onChangeText={alterou(setTelefone)} placeholder="Ex: (11) 99999-9999" keyboardType="phone-pad" />
      <Text style={E.label}>Observações</Text>
      <TextInput style={[E.input, E.inputMulti]} value={obs} onChangeText={setObs} multiline placeholder="Preferências, alergias, endereço frequente…" />
      {duplicados.length > 0 ? (
        <View style={E.aviso}>
          <Text style={[E.avisoTexto, { fontWeight: 'bold', marginBottom: 4 }]}>Possível duplicidade:</Text>
          {duplicados.map(d => (
            <Text key={d.id} style={E.avisoTexto}>• {d.nome}{d.telefone ? ` — ${d.telefone}` : ''}{!d.ativo ? ' (arquivado)' : ''}</Text>
          ))}
        </View>
      ) : null}
      {cliente ? (
        <Text style={[E.textoSuave, { marginTop: 10 }]}>
          Alterar o nome ou telefone não muda as encomendas já criadas: elas guardam o nome e o telefone da época.
        </Text>
      ) : null}
    </ModalOperacao>
  );
}
