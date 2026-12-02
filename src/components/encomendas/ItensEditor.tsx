import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ItemForm, ReceitaOpcao } from '../../types/encomendas';
import { novoItemForm, subtotalItemForm, totalItensForm } from '../../lib/encomendas';
import { formatarMoeda } from '../../lib/custo';
import { E } from './estilos';

interface Props {
  itens: ItemForm[];
  onChange: (itens: ItemForm[]) => void;
  receitas: ReceitaOpcao[];
  desabilitado?: boolean;
}

export function ItensEditor({ itens, onChange, receitas, desabilitado }: Props) {
  const [listaAberta, setListaAberta] = useState(false);

  const atualizar = (chave: string, parcial: Partial<ItemForm>) =>
    onChange(itens.map(i => (i.chave === chave ? { ...i, ...parcial } : i)));
  const remover = (chave: string) => onChange(itens.filter(i => i.chave !== chave));

  const addReceita = (r: ReceitaOpcao) => {
    const preco = r.preco_venda ?? r.preco_sugerido;
    onChange([...itens, novoItemForm({
      receita_id: r.id, descricao: r.nome,
      preco: preco === null || preco === undefined ? '' : String(preco).replace('.', ','),
    })]);
    setListaAberta(false);
  };

  return (
    <View>
      {itens.map((it, idx) => (
        <View key={it.chave} style={[E.resumo, { marginTop: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name={it.receita_id ? 'book-outline' : 'create-outline'} size={16} color="#7F8C8D" />
            <TextInput
              style={[E.input, { flex: 1, marginLeft: 8, height: 42 }]} editable={!desabilitado}
              value={it.descricao} onChangeText={(t: string) => atualizar(it.chave, { descricao: t })}
              placeholder={`Item ${idx + 1}: descrição`}
            />
            {!desabilitado ? (
              <TouchableOpacity onPress={() => remover(it.chave)} style={{ marginLeft: 10 }}>
                <Ionicons name="trash-outline" size={20} color="#E74C3C" />
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={E.textoSuave}>Quantidade</Text>
              <TextInput style={[E.input, { height: 42 }]} editable={!desabilitado} keyboardType="decimal-pad" value={it.quantidade}
                onChangeText={(t: string) => atualizar(it.chave, { quantidade: t })} />
            </View>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={E.textoSuave}>Preço unit. (R$)</Text>
              <TextInput style={[E.input, { height: 42 }]} editable={!desabilitado} keyboardType="decimal-pad" value={it.preco}
                onChangeText={(t: string) => atualizar(it.chave, { preco: t })} placeholder="0,00" />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Text style={E.textoSuave}>Subtotal</Text>
              <Text style={{ fontSize: 15, fontWeight: 'bold', color: '#16A085', marginTop: 12 }}>{formatarMoeda(subtotalItemForm(it))}</Text>
            </View>
          </View>
        </View>
      ))}

      {!desabilitado ? (
        <View style={{ marginTop: 10 }}>
          <View style={{ flexDirection: 'row' }}>
            <TouchableOpacity style={[E.botao, E.botaoAzul, { flex: 1, marginRight: 8, height: 42 }]} onPress={() => setListaAberta(!listaAberta)}>
              <Text style={E.botaoTexto}>+ Receita</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[E.botao, E.botaoContorno, { flex: 1, height: 42 }]} onPress={() => onChange([...itens, novoItemForm()])}>
              <Text style={E.botaoContornoTexto}>+ Item personalizado</Text>
            </TouchableOpacity>
          </View>
          {listaAberta ? (
            <View style={[E.resumo, { marginTop: 8, maxHeight: 220 }]}>
              {receitas.length === 0 ? (
                <Text style={E.textoSuave}>Nenhuma receita cadastrada. Use um item personalizado.</Text>
              ) : receitas.map(r => (
                <TouchableOpacity key={r.id} onPress={() => addReceita(r)} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#EAEDED' }}>
                  <Text style={E.texto}>{r.nome}  <Text style={E.textoSuave}>
                    {r.preco_venda ?? r.preco_sugerido ? formatarMoeda(Number(r.preco_venda ?? r.preco_sugerido)) : 'sem preço'}
                  </Text></Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#2C3E50', textAlign: 'right', marginTop: 12 }}>
        Total: {formatarMoeda(totalItensForm(itens))}
      </Text>
    </View>
  );
}
