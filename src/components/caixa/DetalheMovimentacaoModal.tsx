import React from 'react';
import { Modal, View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { E } from '../encomendas/estilos';
import { Linha } from '../encomendas/ModalOperacao';
import { formatarMoeda } from '../../lib/custo';
import { formatarDataHora, rotuloForma, uuidCurto } from '../../lib/encomendas';
import { ROTULO_CATEGORIA, ROTULO_ORIGEM, ehEstorno, podeAnularAqui, rotuloMovimento } from '../../lib/fluxoCaixa';
import { FluxoItem } from '../../types/fluxoCaixa';

interface Props {
  item: FluxoItem | null;
  jaAnulado: boolean;
  onFechar: () => void;
  onAnular: (i: FluxoItem) => void;
  onVerEncomenda: (encomendaId: string) => void;
}

const ORIGEM_TEXTO = {
  manual: 'Lançamento manual feito no Fluxo de Caixa.',
  pedido: 'Entrada automática: o Pedido foi entregue e é considerado 100% pago (valor = total do pedido). Para estornar, desfaça a entrega do pedido.',
  compra: 'Compra de insumo paga (saída efetiva). O consumo do estoque na entrega não gera outra saída.',
  custo_fixo: 'Pagamento de custo fixo cadastrado, referente a um mês. O cadastro em Financeiro não é alterado.',
  encomenda: 'Vem do registro de recebimentos/devoluções da Encomenda (aparece só aqui, sem cópia).',
} as const;

/** Consulta de uma movimentação. Nada aqui altera valores: só anulação (manual/Pedido), com histórico preservado. */
export function DetalheMovimentacaoModal({ item, jaAnulado, onFechar, onAnular, onVerEncomenda }: Props) {
  if (!item) return null;
  const negativo = item.valor_assinado < 0;
  const estorno = ehEstorno(item);
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onFechar}>
      <View style={E.overlay}>
        <View style={E.modal}>
          <Text style={E.modalTitulo}>Detalhes da movimentação</Text>
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={{ fontSize: 26, fontWeight: 'bold', color: negativo ? '#C0392B' : '#16A085', marginVertical: 6 }}>
              {negativo ? '− ' : '+ '}{formatarMoeda(Math.abs(item.valor_assinado))}
            </Text>
            <Linha rotulo="Descrição" valor={item.descricao} />
            <Linha rotulo="Tipo" valor={rotuloMovimento(item)} cor={negativo ? '#C0392B' : '#16A085'} />
            <Linha rotulo="Origem" valor={ROTULO_ORIGEM[item.origem]} />
            <Linha rotulo="Categoria" valor={ROTULO_CATEGORIA(item.categoria)} />
            <Linha rotulo={estorno ? 'Data do estorno' : 'Data do recebimento/pagamento'} valor={formatarDataHora(item.data_movimento)} />
            {item.forma ? <Linha rotulo="Forma de pagamento" valor={rotuloForma(item.forma)} /> : null}
            {item.referencia ? <Linha rotulo="Referência" valor={item.referencia} /> : null}
            {item.observacao ? <Linha rotulo="Observações" valor={item.observacao} /> : null}
            <Linha rotulo="Registro" valor={`#${uuidCurto(item.registro_id)}`} />
            <View style={E.resumo}><Text style={E.textoSuave}>{ORIGEM_TEXTO[item.origem]}</Text></View>
            {estorno ? (
              <View style={E.aviso}><Text style={E.avisoTexto}>Este é um estorno: o lançamento original continua no histórico e o valor acima desfaz o efeito dele no caixa.</Text></View>
            ) : null}
            {jaAnulado && !estorno ? (
              <View style={E.aviso}><Text style={E.avisoTexto}>Este lançamento foi anulado. O estorno aparece na lista, na data da anulação.</Text></View>
            ) : null}
            {item.origem === 'encomenda' && !estorno ? (
              <Text style={[E.textoSuave, { marginTop: 10 }]}>Para anular um recebimento ou devolução de Encomenda, use a tela da própria encomenda.</Text>
            ) : null}
            <View style={E.modalBotoes}>
              <TouchableOpacity style={[E.botao, E.botaoSecundario, { flex: 1, marginRight: 10 }]} onPress={onFechar}>
                <Text style={E.botaoSecundarioTexto}>Fechar</Text>
              </TouchableOpacity>
              {item.origem === 'encomenda' && item.encomenda_id ? (
                <TouchableOpacity style={[E.botao, E.botaoAzul, { flex: 2 }]} onPress={() => onVerEncomenda(item.encomenda_id!)}>
                  <Text style={E.botaoTexto}>Ver encomenda</Text>
                </TouchableOpacity>
              ) : podeAnularAqui(item) && !jaAnulado ? (
                <TouchableOpacity style={[E.botao, { flex: 2, backgroundColor: '#C0392B' }]} onPress={() => onAnular(item)}>
                  <Text style={E.botaoTexto}>Anular lançamento</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
