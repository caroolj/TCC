import React from 'react';
import { View, Text } from 'react-native';
import { E } from '../encomendas/estilos';
import { LUCRO_ESTIMADO } from '../../lib/textosFinanceiros';

/**
 * Aviso padrão para colocar junto do resultado do DRE ("Lucro Estimado").
 * `compacto` mostra só a frase-resumo (para cards pequenos).
 */
export function AvisoLucroEstimado({ compacto }: { compacto?: boolean }) {
  return (
    <View style={E.aviso}>
      <Text style={[E.avisoTexto, { fontWeight: 'bold' }]}>{LUCRO_ESTIMADO.rotulo} é uma estimativa</Text>
      <Text style={E.avisoTexto}>{LUCRO_ESTIMADO.resumo}</Text>
      {compacto ? null : (
        <>
          {LUCRO_ESTIMADO.criterios.map(c => <Text key={c} style={[E.avisoTexto, { marginTop: 4 }]}>• {c}</Text>)}
          <Text style={[E.avisoTexto, { marginTop: 6 }]}>{LUCRO_ESTIMADO.naoECaixa}</Text>
        </>
      )}
    </View>
  );
}
