import React, { useEffect, useState } from 'react';
import { Text, TextInput } from 'react-native';
import { E } from '../encomendas/estilos';
import { ModalOperacao, Linha } from '../encomendas/ModalOperacao';
import { formatarMoeda } from '../../lib/custo';
import { formatarDataHora } from '../../lib/encomendas';
import { anularMovimentacao } from '../../services/fluxoCaixaService';
import { FluxoItem } from '../../types/fluxoCaixa';

interface Props { item: FluxoItem | null; onFechar: () => void; onConcluido: (msg: string) => void }

/** Anula (estorna) um lançamento manual/de pedido. O registro original é preservado com motivo e data. */
export function AnularModal({ item, onFechar, onConcluido }: Props) {
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (item) setMotivo(''); }, [item]);
  if (!item) return null;
  return (
    <ModalOperacao visivel titulo="Anular lançamento" onFechar={onFechar} textoConfirmar="Anular" corConfirmar="#C0392B"
      desabilitarConfirmar={motivo.trim().length < 3}
      confirmacaoExtra={{ titulo: 'Anular lançamento?', mensagem: 'O lançamento original será mantido no histórico, marcado como anulado, e um estorno entrará no caixa.' }}
      onConfirmar={async () => { await anularMovimentacao(item.registro_id, motivo.trim()); onConcluido('Lançamento anulado.'); }}>
      <Linha rotulo={item.descricao} valor={formatarMoeda(item.valor)} forte />
      <Text style={E.textoSuave}>{formatarDataHora(item.data_movimento)}</Text>
      <Text style={E.label}>Motivo da anulação</Text>
      <TextInput style={[E.input, E.inputMulti]} value={motivo} onChangeText={setMotivo} multiline maxLength={300} placeholder="Ex.: lançado em duplicidade" />
    </ModalOperacao>
  );
}
