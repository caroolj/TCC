import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { E } from '../encomendas/estilos';
import { ModalOperacao, Linha } from '../encomendas/ModalOperacao';
import { CampoDataHora } from '../encomendas/CampoDataHora';
import { FORMAS, arred2, parseNumero } from '../../lib/encomendas';
import { rotuloCompetencia } from '../../lib/fluxoCaixa';
import { formatarMoeda } from '../../lib/custo';
import { novaChave, registrarPagamentoCustoFixo } from '../../services/fluxoCaixaService';
import { FormaPagamento } from '../../types/encomendas';
import { DespesaFixaMes } from '../../types/fluxoCaixa';

interface Props { custo: DespesaFixaMes | null; competencia: string; onFechar: () => void; onConcluido: (msg: string) => void }

/** Pagamento de um custo fixo cadastrado. A saída só existe depois deste registro (cadastrar não paga). */
export function PagarCustoFixoModal({ custo, competencia, onFechar, onConcluido }: Props) {
  const [valor, setValor] = useState('');
  const [forma, setForma] = useState<FormaPagamento | null>(null);
  const [data, setData] = useState<Date>(new Date());
  const [obs, setObs] = useState('');
  const [chave, setChave] = useState(novaChave());

  useEffect(() => {
    if (!custo) return;
    setValor(custo.valor_previsto > 0 ? String(custo.valor_previsto).replace('.', ',') : '');
    setForma(null); setData(new Date()); setObs(''); setChave(novaChave());
  }, [custo?.custo_fixo_id, competencia]);   // eslint-disable-line react-hooks/exhaustive-deps

  const v = useMemo(() => arred2(parseNumero(valor)), [valor]);
  const valido = Number.isFinite(v) && v > 0;

  if (!custo) return null;
  const confirmar = async () => {
    await registrarPagamentoCustoFixo({ custoFixoId: custo.custo_fixo_id, competencia, valor: v, forma, data, observacoes: obs, chave });
    onConcluido(`Pagamento de "${custo.nome}" registrado no caixa.`);
  };
  return (
    <ModalOperacao visivel titulo="Pagar custo fixo" onFechar={onFechar} onConfirmar={confirmar}
      textoConfirmar="Registrar pagamento" corConfirmar="#C0392B" desabilitarConfirmar={!valido} mostrarAvisoExterno
      subtitulo="Registre apenas pagamentos que já foram feitos.">
      <Linha rotulo="Custo fixo" valor={custo.nome} forte />
      <Linha rotulo="Referente a" valor={rotuloCompetencia(competencia)} />
      <Linha rotulo="Valor cadastrado" valor={formatarMoeda(custo.valor_previsto)} />
      <Text style={E.label}>Valor efetivamente pago (R$)</Text>
      <TextInput style={E.input} value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="0,00" />
      <Text style={E.textoSuave}>Pode ser diferente do cadastrado (ex.: conta de luz do mês). O cadastro não é alterado.</Text>

      <Text style={E.label}>Forma de pagamento (opcional)</Text>
      <View style={E.chipRow}>
        {FORMAS.map(f => (
          <TouchableOpacity key={f.valor} style={[E.chip, forma === f.valor && E.chipAtivo]} onPress={() => setForma(forma === f.valor ? null : f.valor)}>
            <Text style={[E.chipTexto, forma === f.valor && E.chipTextoAtivo]}>{f.rotulo}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={E.label}>Data do pagamento</Text>
      <CampoDataHora valor={data} onChange={setData} />

      <Text style={E.label}>Observações (opcional)</Text>
      <TextInput style={[E.input, E.inputMulti]} value={obs} onChangeText={setObs} multiline maxLength={500} />
    </ModalOperacao>
  );
}
