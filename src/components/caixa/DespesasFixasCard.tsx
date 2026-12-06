import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { E } from '../encomendas/estilos';
import { formatarMoeda } from '../../lib/custo';
import { formatarDataHora } from '../../lib/encomendas';
import { rotuloCompetencia } from '../../lib/fluxoCaixa';
import { DespesaFixaMes } from '../../types/fluxoCaixa';

interface Props {
  competencia: string;                    // YYYY-MM-01
  itens: DespesaFixaMes[];
  onMesAnterior: () => void;
  onProximoMes: () => void;
  onPagar: (c: DespesaFixaMes) => void;
}

/**
 * Custos fixos cadastrados x pagos no mês. "Pendente" NÃO é saída: só o pagamento registrado entra no caixa.
 * O cadastro dos custos continua na tela Financeiro; aqui só se registra o pagamento.
 */
export function DespesasFixasCard({ competencia, itens, onMesAnterior, onProximoMes, onPagar }: Props) {
  const pagos = itens.filter(i => i.situacao === 'pago');
  const totalPago = pagos.reduce((s, i) => s + (i.valor_pago ?? 0), 0);
  const totalPendente = itens.filter(i => i.situacao === 'pendente').reduce((s, i) => s + i.valor_previsto, 0);
  return (
    <View style={E.card}>
      <View style={[E.linha, { marginBottom: 6 }]}>
        <Text style={E.cardTitulo}>Despesas fixas do mês</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={onMesAnterior} hitSlop={10} accessibilityLabel="Mês anterior"><Ionicons name="chevron-back" size={20} color="#2C3E50" /></TouchableOpacity>
          <Text style={{ marginHorizontal: 8, fontWeight: 'bold', color: '#2C3E50' }}>{rotuloCompetencia(competencia)}</Text>
          <TouchableOpacity onPress={onProximoMes} hitSlop={10} accessibilityLabel="Próximo mês"><Ionicons name="chevron-forward" size={20} color="#2C3E50" /></TouchableOpacity>
        </View>
      </View>
      {itens.length === 0 ? (
        <Text style={E.textoSuave}>Nenhum custo fixo cadastrado. Cadastre em Financeiro → Custos fixos mensais.</Text>
      ) : (
        <>
          <Text style={E.textoSuave}>Pago: {formatarMoeda(totalPago)} · Pendente: {formatarMoeda(totalPendente)} (pendente não conta como saída)</Text>
          {itens.map(i => (
            <View key={i.custo_fixo_id} style={[E.linha, { marginTop: 10, alignItems: 'center' }]}>
              <View style={{ flexShrink: 1, paddingRight: 8 }}>
                <Text style={{ fontWeight: '600', color: '#2C3E50' }}>{i.nome}</Text>
                <Text style={E.textoSuave}>
                  {i.situacao === 'pago'
                    ? `Pago ${formatarMoeda(i.valor_pago ?? 0)}${i.data_pagamento ? ` em ${formatarDataHora(i.data_pagamento)}` : ''}`
                    : `Pendente · cadastrado ${formatarMoeda(i.valor_previsto)}`}
                </Text>
              </View>
              {i.situacao === 'pago' ? (
                <View style={[E.badge, { backgroundColor: '#16A085' }]}><Text style={E.badgeTexto}>Pago</Text></View>
              ) : (
                <TouchableOpacity style={[E.botao, { backgroundColor: '#C0392B', paddingVertical: 8, paddingHorizontal: 14 }]} onPress={() => onPagar(i)}>
                  <Text style={E.botaoTexto}>Pagar</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
