import React from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { E } from '../encomendas/estilos';
import { formatarMoeda } from '../../lib/custo';
import { PedidoEntregueSemEntrada } from '../../types/fluxoCaixa';

interface Props { itens: PedidoEntregueSemEntrada[]; onGerar: () => Promise<void> }

/**
 * Pedidos entregues ANTES desta versão não têm entrada no caixa (o Pedido entregue passou a gerá-la sozinho).
 * Mostra a prévia e só grava depois da confirmação. Não mexe no estoque (nenhuma baixa retroativa).
 */
export function PedidosSemEntradaCard({ itens, onGerar }: Props) {
  const prontos = itens.filter(i => i.situacao === 'pronto');
  const semTotal = itens.filter(i => i.situacao === 'sem_total_venda').length;
  const semData = itens.filter(i => i.situacao === 'sem_data_entrega').length;
  if (itens.length === 0) return null;
  const total = prontos.reduce((s, i) => s + (i.total_venda ?? 0), 0);
  const manuais = prontos.reduce((s, i) => s + i.entradas_manuais_ativas, 0);
  const confirmar = () => Alert.alert(
    'Gerar entradas dos pedidos já entregues',
    `${prontos.length} pedido(s), total ${formatarMoeda(total)}, cada um na data da sua entrega.`
    + (manuais > 0 ? `\n\nRecebimentos manuais antigos desses pedidos (${formatarMoeda(manuais)}) serão estornados para não contar em dobro.` : '')
    + '\n\nO estoque NÃO é alterado.',
    [{ text: 'Voltar', style: 'cancel' }, { text: 'Gerar entradas', onPress: () => { onGerar().catch(() => undefined); } }],
  );
  return (
    <View style={[E.card, { borderLeftWidth: 4, borderLeftColor: '#B9770E' }]}>
      <Text style={E.cardTitulo}>Pedidos entregues sem entrada no caixa</Text>
      <Text style={E.textoSuave}>
        {prontos.length > 0
          ? `${prontos.length} pedido(s) entregue(s) antes desta atualização somam ${formatarMoeda(total)} e ainda não aparecem no Fluxo de Caixa.`
          : 'Nenhum pedido pronto para gerar entrada.'}
        {semTotal > 0 ? ` ${semTotal} sem total_venda (não geram entrada).` : ''}
        {semData > 0 ? ` ${semData} sem data de entrega (não geram entrada).` : ''}
      </Text>
      {prontos.length > 0 ? (
        <TouchableOpacity style={[E.botao, E.botaoAzul, { marginTop: 10 }]} onPress={confirmar}>
          <Text style={E.botaoTexto}>Revisar e gerar entradas</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
