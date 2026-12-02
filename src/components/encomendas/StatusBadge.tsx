import React from 'react';
import { View, Text } from 'react-native';
import { StatusEncomenda, SituacaoFinanceira } from '../../types/encomendas';
import { COR_SITUACAO, COR_STATUS, ROTULO_SITUACAO, ROTULO_STATUS } from '../../lib/encomendas';
import { E } from './estilos';

export function StatusBadge({ status }: { status: StatusEncomenda }) {
  return (
    <View style={[E.badge, { backgroundColor: COR_STATUS[status] }]}>
      <Text style={E.badgeTexto}>{ROTULO_STATUS[status]}</Text>
    </View>
  );
}

export function SituacaoBadge({ situacao }: { situacao: SituacaoFinanceira }) {
  return (
    <View style={[E.badge, { backgroundColor: COR_SITUACAO[situacao] }]}>
      <Text style={E.badgeTexto}>{ROTULO_SITUACAO[situacao]}</Text>
    </View>
  );
}
