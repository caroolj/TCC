import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView } from 'react-native';
import { E } from '../encomendas/estilos';
import { ModalOperacao, Linha } from '../encomendas/ModalOperacao';
import { CampoDataHora } from '../encomendas/CampoDataHora';
import { EstadoTela } from '../encomendas/EstadoTela';
import { FORMAS, arred2, parseNumero } from '../../lib/encomendas';
import { categoriasDe } from '../../lib/fluxoCaixa';
import { formatarMoeda } from '../../lib/custo';
import {
  listarPedidosParaCaixa, novaChave, registrarEntradaPedido, registrarMovimentacao,
} from '../../services/fluxoCaixaService';
import { useCarregar } from '../../hooks/useCarregar';
import { FormaPagamento } from '../../types/encomendas';
import { PedidoParaCaixa } from '../../types/fluxoCaixa';

export type ModoMovimentacao = 'entrada' | 'saida' | 'pedido';

interface Props { modo: ModoMovimentacao | null; onFechar: () => void; onConcluido: (msg: string) => void }

const TITULO: Record<ModoMovimentacao, string> = {
  entrada: 'Entrada manual', saida: 'Saída manual', pedido: 'Recebimento de pedido',
};

/** Seleção do pedido: lista só pedidos não cancelados e mostra o que já foi lançado no caixa (nunca status_pagamento). */
function SeletorPedido({ selecionado, onSelecionar }: { selecionado: string | null; onSelecionar: (p: PedidoParaCaixa) => void }) {
  const { dados, carregando, erro, recarregar } = useCarregar(listarPedidosParaCaixa);
  return (
    <EstadoTela carregando={carregando && !dados} erro={dados ? null : erro} onTentarNovamente={recarregar}
      vazio={!!dados && dados.length === 0} textoVazio="Nenhum pedido disponível." icone="receipt-outline">
      <ScrollView style={{ maxHeight: 190 }} nestedScrollEnabled>
        {(dados ?? []).map(p => (
          <TouchableOpacity key={p.id} style={[E.card, { padding: 10, marginBottom: 6 }, selecionado === p.id && { borderColor: '#2980B9', borderWidth: 2 }]}
            onPress={() => onSelecionar(p)}>
            <Text style={{ fontWeight: '600', color: '#2C3E50' }}>{p.cliente_nome}</Text>
            <Text style={E.textoSuave}>
              Total {p.total_venda === null ? 'não informado' : formatarMoeda(p.total_venda)} · já lançado no caixa {formatarMoeda(p.recebido_no_caixa)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </EstadoTela>
  );
}

export function MovimentacaoModal({ modo, onFechar, onConcluido }: Props) {
  const [valor, setValor] = useState('');
  const [descricao, setDescricao] = useState('');
  const [categoria, setCategoria] = useState('');
  const [forma, setForma] = useState<FormaPagamento | null>(null);
  const [data, setData] = useState<Date>(new Date());
  const [obs, setObs] = useState('');
  const [pedido, setPedido] = useState<PedidoParaCaixa | null>(null);
  const [chave, setChave] = useState(novaChave());

  // cada abertura = formulário limpo + nova chave de idempotência
  useEffect(() => {
    if (!modo) return;
    setValor(''); setDescricao(''); setForma(null); setData(new Date()); setObs(''); setPedido(null);
    setCategoria(modo === 'saida' ? '' : modo === 'entrada' ? 'outras_entradas' : 'venda');
    setChave(novaChave());
  }, [modo]);

  const v = useMemo(() => arred2(parseNumero(valor)), [valor]);
  const valorOk = Number.isFinite(v) && v > 0;
  const cats = categoriasDe(modo === 'saida' ? 'saida' : 'entrada');
  const restante = pedido && pedido.total_venda !== null && pedido.total_venda > 0
    ? arred2(pedido.total_venda - pedido.recebido_no_caixa) : null;
  const excede = restante !== null && valorOk && v > restante;
  const valido = valorOk && !excede && (modo === 'pedido' ? !!pedido : descricao.trim().length > 0 && !!categoria);

  const confirmar = async () => {
    if (!modo) return;
    if (modo === 'pedido') {
      await registrarEntradaPedido({ pedidoId: pedido!.id, valor: v, forma, data, observacoes: obs, chave });
      onConcluido('Recebimento registrado no caixa.');
    } else {
      await registrarMovimentacao({ natureza: modo, valor: v, descricao: descricao.trim(), categoria, forma, data, observacoes: obs, chave });
      onConcluido(modo === 'entrada' ? 'Entrada registrada no caixa.' : 'Saída registrada no caixa.');
    }
  };

  if (!modo) return null;
  return (
    <ModalOperacao visivel titulo={TITULO[modo]} onFechar={onFechar} onConfirmar={confirmar}
      textoConfirmar="Registrar" corConfirmar={modo === 'saida' ? '#C0392B' : '#27AE60'}
      desabilitarConfirmar={!valido} mostrarAvisoExterno
      subtitulo={modo === 'saida' ? 'Registre apenas pagamentos que já foram feitos.' : 'Registre apenas valores que já foram recebidos.'}>
      {modo === 'pedido' ? (
        <>
          <Text style={E.label}>Pedido</Text>
          <SeletorPedido selecionado={pedido?.id ?? null} onSelecionar={setPedido} />
          {pedido && restante !== null ? <Linha rotulo="Ainda sem lançamento no caixa" valor={formatarMoeda(Math.max(restante, 0))} /> : null}
        </>
      ) : (
        <>
          {modo === 'entrada' ? (
            <View style={E.aviso}><Text style={E.avisoTexto}>
              Recebimentos de Encomendas e devoluções a clientes já entram sozinhos no caixa quando registrados na própria encomenda. Não lance aqui de novo.
            </Text></View>
          ) : null}
          <Text style={E.label}>Descrição</Text>
          <TextInput style={E.input} value={descricao} onChangeText={setDescricao} maxLength={200}
            placeholder={modo === 'saida' ? 'Ex.: Compra de farinha' : 'Ex.: Venda de balcão'} />
          <Text style={E.label}>Categoria</Text>
          <View style={E.chipRow}>
            {cats.map(c => (
              <TouchableOpacity key={c.valor} style={[E.chip, categoria === c.valor && E.chipAtivo]} onPress={() => setCategoria(c.valor)}>
                <Text style={[E.chipTexto, categoria === c.valor && E.chipTextoAtivo]}>{c.rotulo}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      <Text style={E.label}>Valor (R$)</Text>
      <TextInput style={E.input} value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="0,00" />
      {excede ? <Text style={E.erroTexto}>O valor ultrapassa o total do pedido ({formatarMoeda(restante!)} restantes).</Text> : null}

      <Text style={E.label}>Forma de pagamento (opcional)</Text>
      <View style={E.chipRow}>
        {FORMAS.map(f => (
          <TouchableOpacity key={f.valor} style={[E.chip, forma === f.valor && E.chipAtivo]} onPress={() => setForma(forma === f.valor ? null : f.valor)}>
            <Text style={[E.chipTexto, forma === f.valor && E.chipTextoAtivo]}>{f.rotulo}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={E.label}>Data e hora em que ocorreu</Text>
      <CampoDataHora valor={data} onChange={setData} />

      <Text style={E.label}>Observações (opcional)</Text>
      <TextInput style={[E.input, E.inputMulti]} value={obs} onChangeText={setObs} multiline maxLength={500} />
    </ModalOperacao>
  );
}
