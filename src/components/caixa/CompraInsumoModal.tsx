import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Switch } from 'react-native';
import { E } from '../encomendas/estilos';
import { ModalOperacao } from '../encomendas/ModalOperacao';
import { CampoDataHora } from '../encomendas/CampoDataHora';
import { EstadoTela } from '../encomendas/EstadoTela';
import { FORMAS, arred2, parseNumero } from '../../lib/encomendas';
import { CATEGORIAS_COMPRA, UNIDADES_COMPRA } from '../../lib/fluxoCaixa';
import { listarInsumos, novaChave, registrarCompraInsumo, registrarCompraInsumoNovo } from '../../services/fluxoCaixaService';
import { useCarregar } from '../../hooks/useCarregar';
import { FormaPagamento } from '../../types/encomendas';
import { InsumoEstoque } from '../../types/fluxoCaixa';

/**
 * Compra sugerida pela tela de Estoque ("Isso foi uma compra?" → Sim). Com ela, o insumo não é escolhido aqui:
 *  - existente: aumento de quantidade de um insumo já cadastrado (soma quantidade e valor ao estoque);
 *  - novo: o insumo ainda NÃO existe; é criado junto com a compra, numa única operação no banco.
 * Quantidade e valor vêm preenchidos, mas o usuário confirma o que realmente pagou, a forma e a data.
 */
export interface SugestaoCompra {
  existente?: InsumoEstoque;
  novo?: { nome: string; unidade: string; estoqueMinimo: number | null };
  quantidade: string;
  valor: string;
}

interface Props { visivel: boolean; onFechar: () => void; onConcluido: (msg: string) => void; sugestao?: SugestaoCompra | null }

/**
 * Compra de insumo PAGA = saída efetiva no caixa. Se escolher um insumo do Estoque e deixar "Atualizar estoque"
 * ligado, o banco soma a quantidade e o valor pago ao estoque (custo médio) na mesma operação.
 * O consumo na entrega NÃO gera outra saída: a compra é o único evento de caixa.
 */
/** Só monta (e só consulta o Estoque) quando aberto; cada abertura = formulário limpo + nova chave de idempotência. */
export function CompraInsumoModal({ visivel, onFechar, onConcluido, sugestao }: Props) {
  return visivel ? <Formulario onFechar={onFechar} onConcluido={onConcluido} sugestao={sugestao ?? null} /> : null;
}

function Formulario({ onFechar, onConcluido, sugestao }: { onFechar: () => void; onConcluido: (msg: string) => void; sugestao: SugestaoCompra | null }) {
  const novo = sugestao?.novo ?? null;
  // Com sugestão, o insumo já é conhecido: não consulta o Estoque nem mostra a lista.
  const carregarInsumos = useCallback(
    () => (sugestao ? Promise.resolve(sugestao.existente ? [sugestao.existente] : []) : listarInsumos()),
    [sugestao],
  );
  const { dados: insumos, carregando, erro, recarregar } = useCarregar(carregarInsumos);
  const [estoqueId, setEstoqueId] = useState<string | null>(sugestao?.existente?.id ?? null);
  const [descricao, setDescricao] = useState('');
  const [quantidade, setQuantidade] = useState(sugestao?.quantidade ?? '');
  const [unidade, setUnidade] = useState<string | null>(null);
  const [valor, setValor] = useState(sugestao?.valor ?? '');
  const [categoria, setCategoria] = useState<'insumos' | 'embalagens'>('insumos');
  const [forma, setForma] = useState<FormaPagamento | null>(null);
  const [data, setData] = useState<Date>(new Date());
  const [obs, setObs] = useState('');
  const [atualizar, setAtualizar] = useState(true);
  const [chave, setChave] = useState(novaChave());

  const insumo = useMemo(() => (insumos ?? []).find(i => i.id === estoqueId) ?? null, [insumos, estoqueId]);
  const v = useMemo(() => arred2(parseNumero(valor)), [valor]);
  const q = useMemo(() => parseNumero(quantidade), [quantidade]);
  const valorOk = Number.isFinite(v) && v > 0;
  const qtdOk = !(insumo || novo) || (Number.isFinite(q) && q > 0);
  const descOk = !!insumo || !!novo || descricao.trim().length > 0;
  const valido = valorOk && qtdOk && descOk;

  const confirmar = async () => {
    if (novo) {
      await registrarCompraInsumoNovo({
        nome: novo.nome, unidade: novo.unidade, quantidade: q, valor: v, estoqueMinimo: novo.estoqueMinimo,
        categoria, forma, data, observacoes: obs, chave,
      });
      onConcluido('Insumo cadastrado e compra registrada no caixa.');
      return;
    }
    await registrarCompraInsumo({
      valor: v, descricao, categoria, forma, data, estoqueId: insumo ? insumo.id : null,
      quantidade: insumo ? q : Number.isFinite(q) && q > 0 ? q : null,
      unidade: insumo ? (unidade ?? insumo.unidade_medida) : null,
      atualizarEstoque: !!insumo && atualizar, observacoes: obs, chave,
    });
    onConcluido(insumo && atualizar ? 'Compra registrada no caixa e estoque atualizado.' : 'Compra registrada no caixa.');
  };

  return (
    <ModalOperacao visivel titulo="Compra de insumos" onFechar={onFechar} onConfirmar={confirmar}
      textoConfirmar="Registrar compra" corConfirmar="#D35400" desabilitarConfirmar={!valido} mostrarAvisoExterno
      subtitulo="Registre apenas compras que já foram pagas.">
      {novo ? (
        <View style={[E.card, { padding: 10, marginBottom: 6 }]}>
          <Text style={{ fontWeight: '700', color: '#2C3E50' }}>{novo.nome}</Text>
          <Text style={E.textoSuave}>Insumo novo: será cadastrado no Estoque em {novo.unidade} junto com esta compra.</Text>
        </View>
      ) : sugestao ? (
        <View style={[E.card, { padding: 10, marginBottom: 6 }]}>
          <Text style={{ fontWeight: '700', color: '#2C3E50' }}>{sugestao.existente?.nome}</Text>
          <Text style={E.textoSuave}>Em estoque agora: {sugestao.existente?.quantidade} {sugestao.existente?.unidade_medida}</Text>
        </View>
      ) : (<>
      <Text style={E.label}>Insumo do estoque (opcional)</Text>
      <EstadoTela carregando={carregando && !insumos} erro={insumos ? null : erro} onTentarNovamente={recarregar}
        vazio={!!insumos && insumos.length === 0} textoVazio="Nenhum insumo cadastrado no Estoque. Você ainda pode registrar a compra só com a descrição." icone="cube-outline">
        <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
          {(insumos ?? []).map(i => (
            <TouchableOpacity key={i.id} style={[E.card, { padding: 8, marginBottom: 5 }, estoqueId === i.id && { borderColor: '#D35400', borderWidth: 2 }]}
              onPress={() => { setEstoqueId(estoqueId === i.id ? null : i.id); setUnidade(null); }}>
              <Text style={{ fontWeight: '600', color: '#2C3E50' }}>{i.nome}</Text>
              <Text style={E.textoSuave}>Em estoque: {i.quantidade} {i.unidade_medida}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </EstadoTela>
      </>)}

      {novo ? (
        <>
          <Text style={E.label}>Quantidade comprada ({novo.unidade})</Text>
          <TextInput style={E.input} value={quantidade} onChangeText={setQuantidade} keyboardType="decimal-pad" placeholder="0" />
        </>
      ) : insumo ? (
        <>
          <Text style={E.label}>Quantidade comprada</Text>
          <TextInput style={E.input} value={quantidade} onChangeText={setQuantidade} keyboardType="decimal-pad" placeholder="0" />
          <Text style={E.label}>Unidade da compra</Text>
          <View style={E.chipRow}>
            {[insumo.unidade_medida, ...UNIDADES_COMPRA.filter(u => u !== insumo.unidade_medida)].map(u => (
              <TouchableOpacity key={u} style={[E.chip, (unidade ?? insumo.unidade_medida) === u && E.chipAtivo]} onPress={() => setUnidade(u)}>
                <Text style={[E.chipTexto, (unidade ?? insumo.unidade_medida) === u && E.chipTextoAtivo]}>{u}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={E.textoSuave}>Converto para a unidade do estoque ({insumo.unidade_medida}) quando for da mesma família (g/kg, ml/l).</Text>
          <View style={[E.linha, { marginTop: 10 }]}>
            <Text style={[E.linhaRotulo, { flex: 1 }]}>Atualizar estoque com esta compra</Text>
            <Switch value={atualizar} onValueChange={setAtualizar} />
          </View>
          <Text style={E.textoSuave}>
            {atualizar ? 'Soma a quantidade e o valor pago ao estoque (custo médio).' : 'O caixa registra a saída, mas o estoque não é alterado.'}
          </Text>
        </>
      ) : (
        <>
          <Text style={E.label}>Descrição</Text>
          <TextInput style={E.input} value={descricao} onChangeText={setDescricao} maxLength={200} placeholder="Ex.: Caixas de embalagem" />
        </>
      )}

      <Text style={E.label}>Valor pago (R$)</Text>
      <TextInput style={E.input} value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="0,00" />

      <Text style={E.label}>Categoria</Text>
      <View style={E.chipRow}>
        {CATEGORIAS_COMPRA.map(c => (
          <TouchableOpacity key={c.valor} style={[E.chip, categoria === c.valor && E.chipAtivo]} onPress={() => setCategoria(c.valor)}>
            <Text style={[E.chipTexto, categoria === c.valor && E.chipTextoAtivo]}>{c.rotulo}</Text>
          </TouchableOpacity>
        ))}
      </View>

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
