import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { E } from '../encomendas/estilos';
import { ModalOperacao } from '../encomendas/ModalOperacao';
import { CampoDataHora } from '../encomendas/CampoDataHora';
import { FORMAS, arred2, parseNumero } from '../../lib/encomendas';
import { categoriasDe } from '../../lib/fluxoCaixa';
import { novaChave, registrarMovimentacao } from '../../services/fluxoCaixaService';
import { FormaPagamento } from '../../types/encomendas';

/** Pedido entregue já gera a entrada sozinho; compra e custo fixo têm formulários próprios. Aqui: só lançamentos avulsos. */
export type ModoMovimentacao = 'entrada' | 'saida';

interface Props { modo: ModoMovimentacao | null; onFechar: () => void; onConcluido: (msg: string) => void }

const TITULO: Record<ModoMovimentacao, string> = { entrada: 'Entrada manual', saida: 'Saída manual' };

export function MovimentacaoModal({ modo, onFechar, onConcluido }: Props) {
  const [valor, setValor] = useState('');
  const [descricao, setDescricao] = useState('');
  const [categoria, setCategoria] = useState('');
  const [forma, setForma] = useState<FormaPagamento | null>(null);
  const [data, setData] = useState<Date>(new Date());
  const [obs, setObs] = useState('');
  const [chave, setChave] = useState(novaChave());

  // cada abertura = formulário limpo + nova chave de idempotência
  useEffect(() => {
    if (!modo) return;
    setValor(''); setDescricao(''); setForma(null); setData(new Date()); setObs('');
    setCategoria(modo === 'saida' ? '' : 'outras_entradas');
    setChave(novaChave());
  }, [modo]);

  const v = useMemo(() => arred2(parseNumero(valor)), [valor]);
  const valorOk = Number.isFinite(v) && v > 0;
  const cats = categoriasDe(modo === 'saida' ? 'saida' : 'entrada');
  const valido = valorOk && descricao.trim().length > 0 && !!categoria;

  const confirmar = async () => {
    if (!modo) return;
    await registrarMovimentacao({ natureza: modo, valor: v, descricao: descricao.trim(), categoria, forma, data, observacoes: obs, chave });
    onConcluido(modo === 'entrada' ? 'Entrada registrada no caixa.' : 'Saída registrada no caixa.');
  };

  if (!modo) return null;
  return (
    <ModalOperacao visivel titulo={TITULO[modo]} onFechar={onFechar} onConfirmar={confirmar}
      textoConfirmar="Registrar" corConfirmar={modo === 'saida' ? '#C0392B' : '#27AE60'}
      desabilitarConfirmar={!valido} mostrarAvisoExterno
      subtitulo={modo === 'saida' ? 'Registre apenas pagamentos que já foram feitos.' : 'Registre apenas valores que já foram recebidos.'}>
      {modo === 'entrada' ? (
        <View style={E.aviso}><Text style={E.avisoTexto}>
          Pedido entregue, recebimentos de Encomendas e devoluções já entram sozinhos no caixa. Compras de insumos e custos fixos têm lançamento próprio. Use aqui só entradas avulsas.
        </Text></View>
      ) : (
        <View style={E.aviso}><Text style={E.avisoTexto}>
          Para compra de insumos use "Compra de insumos" e para custos fixos cadastrados use "Pagar custo fixo": assim o estoque e o controle de pago/pendente ficam corretos.
        </Text></View>
      )}
      <Text style={E.label}>Descrição</Text>
      <TextInput style={E.input} value={descricao} onChangeText={setDescricao} maxLength={200}
        placeholder={modo === 'saida' ? 'Ex.: Taxa da maquininha' : 'Ex.: Venda de balcão'} />
      <Text style={E.label}>Categoria</Text>
      <View style={E.chipRow}>
        {cats.map(c => (
          <TouchableOpacity key={c.valor} style={[E.chip, categoria === c.valor && E.chipAtivo]} onPress={() => setCategoria(c.valor)}>
            <Text style={[E.chipTexto, categoria === c.valor && E.chipTextoAtivo]}>{c.rotulo}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={E.label}>Valor (R$)</Text>
      <TextInput style={E.input} value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="0,00" />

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
