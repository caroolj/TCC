import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import {
  EncomendaItem, EncomendaResumo, FormaPagamento, ItemForm, ReceitaOpcao, TipoEntrega,
} from '../../types/encomendas';
import {
  arred2, FORMAS, formatarDataHora, gerarChave, montarItensPayload, novoItemForm, parseNumero,
  rotuloForma, totalItensForm,
} from '../../lib/encomendas';
import { formatarMoeda } from '../../lib/custo';
import {
  anularDevolucao, anularPagamento, atualizarDadosEncomenda, cancelarEncomenda,
  definirDevolucaoPrevista, desfazerEntrega, encerrarDevolucaoPrevista, registrarDevolucao,
  registrarPagamento, substituirItens,
} from '../../services/encomendasService';
import { AVISO_EXTERNO, Linha, ModalOperacao } from './ModalOperacao';
import { CampoDataHora } from './CampoDataHora';
import { ItensEditor } from './ItensEditor';
import { E } from './estilos';

const R = (n: number) => formatarMoeda(n);

interface Base {
  visivel: boolean;
  encomenda: EncomendaResumo;
  onFechar: () => void;
  /** Chamado após sucesso: a tela recarrega os dados e mostra a mensagem. */
  onConcluido: (mensagem: string) => void;
  onDadosDesatualizados?: () => void;
}

function SeletorForma({ valor, onChange }: { valor: FormaPagamento; onChange: (f: FormaPagamento) => void }) {
  return (
    <View style={E.chipRow}>
      {FORMAS.map(f => (
        <TouchableOpacity key={f.valor} style={[E.chip, valor === f.valor && E.chipAtivo]} onPress={() => onChange(f.valor)}>
          <Text style={[E.chipTexto, valor === f.valor && E.chipTextoAtivo]}>{f.rotulo}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Uma chave de idempotência nova a cada abertura do modal; repetir o toque não duplica o lançamento. */
function useChave(visivel: boolean) {
  const ref = useRef(gerarChave());
  useEffect(() => { if (visivel) ref.current = gerarChave(); }, [visivel]);
  return ref;
}

// ====================== Registrar recebimento ======================
export function PagamentoModal(p: Base) {
  const e = p.encomenda;
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [valorTxt, setValorTxt] = useState('');
  const [data, setData] = useState(new Date());
  const [obs, setObs] = useState('');
  const chave = useChave(p.visivel);

  useEffect(() => {
    if (p.visivel) { setForma('pix'); setValorTxt(String(e.saldo).replace('.', ',')); setData(new Date()); setObs(''); }
  }, [p.visivel]);

  const valor = parseNumero(valorTxt);
  const valido = !isNaN(valor) && valor > 0 && arred2(valor) === valor && valor <= e.saldo;
  const sinal = arred2(e.total * 0.5);

  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Registrar recebimento" subtitulo={`Encomenda ${e.numero_visual} · ${e.cliente_nome_snapshot}`}
      onFechar={p.onFechar} textoConfirmar={valido ? `Confirmar recebimento de ${R(valor)}` : 'Confirmar recebimento'}
      corConfirmar="#27AE60" desabilitarConfirmar={!valido} mostrarAvisoExterno
      onDadosDesatualizados={p.onDadosDesatualizados}
      onConfirmar={async () => {
        await registrarPagamento({ encomendaId: e.id, forma, valor, data, observacoes: obs, chave: chave.current });
        p.onConcluido(`Recebimento de ${R(valor)} registrado.`);
      }}
    >
      <View style={E.resumo}>
        <Linha rotulo="Valor total" valor={R(e.total)} />
        <Linha rotulo="Já recebido" valor={R(e.recebido)} />
        <Linha rotulo="Saldo atual" valor={R(e.saldo)} forte />
      </View>
      <Text style={E.label}>Valor recebido (R$) *</Text>
      <TextInput style={E.input} value={valorTxt} onChangeText={setValorTxt} keyboardType="decimal-pad" placeholder="0,00" />
      <View style={E.chipRow}>
        {e.recebido === 0 ? (
          <TouchableOpacity style={E.chip} onPress={() => setValorTxt(String(sinal).replace('.', ','))}>
            <Text style={E.chipTexto}>Sinal 50% ({R(sinal)})</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={E.chip} onPress={() => setValorTxt(String(e.saldo).replace('.', ','))}>
          <Text style={E.chipTexto}>Saldo total ({R(e.saldo)})</Text>
        </TouchableOpacity>
      </View>
      {!isNaN(valor) && valor > e.saldo ? <Text style={[E.erroTexto, { marginTop: 4 }]}>O valor é maior que o saldo ({R(e.saldo)}).</Text> : null}
      <Text style={E.label}>Forma de pagamento *</Text>
      <SeletorForma valor={forma} onChange={setForma} />
      <Text style={E.label}>Data e hora do recebimento</Text>
      <CampoDataHora valor={data} onChange={setData} />
      <Text style={E.label}>Observações</Text>
      <TextInput style={E.input} value={obs} onChangeText={setObs} placeholder="Opcional" />
      {valido ? (
        <View style={E.resumo}>
          <Linha rotulo="Saldo após este recebimento" valor={R(arred2(e.saldo - valor))} forte cor={e.saldo - valor === 0 ? '#27AE60' : undefined} />
        </View>
      ) : null}
    </ModalOperacao>
  );
}

// ====================== Anular recebimento / devolução ======================
export interface LancamentoAlvo { id: string; valor: number; forma: string; data: string }

export function AnularLancamentoModal(p: Base & { tipo: 'pagamento' | 'devolucao'; lancamento: LancamentoAlvo | null }) {
  const e = p.encomenda;
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (p.visivel) setMotivo(''); }, [p.visivel]);
  const l = p.lancamento;
  if (!l) return null;

  const ehPag = p.tipo === 'pagamento';
  const novoRecebido = ehPag ? arred2(e.recebido - l.valor) : e.recebido;
  const novoDevolvido = ehPag ? e.devolvido : arred2(e.devolvido - l.valor);
  const cancelada = e.status === 'cancelada';
  const impossivel = ehPag && cancelada && novoRecebido < e.devolvido;

  return (
    <ModalOperacao
      visivel={p.visivel} titulo={ehPag ? 'Anular recebimento' : 'Anular devolução'}
      subtitulo={`Encomenda ${e.numero_visual} · ${R(l.valor)} (${rotuloForma(l.forma)}) em ${formatarDataHora(l.data)}`}
      onFechar={p.onFechar} textoConfirmar={ehPag ? 'Anular recebimento' : 'Anular devolução'} corConfirmar="#E74C3C"
      desabilitarConfirmar={motivo.trim() === '' || impossivel} mostrarAvisoExterno
      confirmacaoExtra={{ titulo: 'Anular lançamento?', mensagem: `O lançamento de ${R(l.valor)} será marcado como ANULADO (continua no histórico) e os totais serão recalculados.` }}
      onDadosDesatualizados={p.onDadosDesatualizados}
      onConfirmar={async () => {
        if (ehPag) await anularPagamento(l.id, motivo); else await anularDevolucao(l.id, motivo);
        p.onConcluido(ehPag ? 'Recebimento anulado.' : 'Devolução anulada.');
      }}
    >
      <View style={E.resumo}>
        <Linha rotulo="Recebido" valor={`${R(e.recebido)} → ${R(novoRecebido)}`} cor={ehPag ? '#E74C3C' : undefined} />
        {(cancelada || !ehPag) ? <Linha rotulo="Devolvido" valor={`${R(e.devolvido)} → ${R(novoDevolvido)}`} cor={!ehPag ? '#E74C3C' : undefined} /> : null}
        {cancelada ? <Linha rotulo="Retido" valor={`${R(e.recebido - e.devolvido)} → ${R(novoRecebido - novoDevolvido)}`} forte /> : <Linha rotulo="Saldo pendente" valor={`${R(e.saldo)} → ${R(arred2(e.total - novoRecebido))}`} forte />}
      </View>
      {impossivel ? (
        <View style={E.erroCaixa}><Text style={E.erroTexto}>
          Não é possível anular: o valor devolvido ({R(e.devolvido)}) ficaria maior que o recebido ({R(novoRecebido)}). Anule antes uma devolução.
        </Text></View>
      ) : null}
      {ehPag && cancelada && e.devolucao_prevista !== null && novoRecebido < e.devolucao_prevista ? (
        <View style={E.aviso}><Text style={E.avisoTexto}>A previsão de devolução ({R(e.devolucao_prevista)}) será reduzida para {R(novoRecebido)}.</Text></View>
      ) : null}
      <Text style={E.label}>Motivo da anulação *</Text>
      <TextInput style={E.input} value={motivo} onChangeText={setMotivo} placeholder="Ex: valor lançado errado" />
    </ModalOperacao>
  );
}

// ====================== Registrar devolução ======================
export function DevolucaoModal(p: Base) {
  const e = p.encomenda;
  const retido = arred2(e.recebido - e.devolvido);
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [valorTxt, setValorTxt] = useState('');
  const [data, setData] = useState(new Date());
  const [obs, setObs] = useState('');
  const chave = useChave(p.visivel);
  useEffect(() => {
    if (!p.visivel) return;
    setForma('pix'); setData(new Date()); setObs('');
    const sugestao = e.devolucao_pendente && e.devolucao_pendente > 0 ? e.devolucao_pendente : retido;
    setValorTxt(String(sugestao).replace('.', ','));
  }, [p.visivel]);

  const valor = parseNumero(valorTxt);
  const valido = !isNaN(valor) && valor > 0 && arred2(valor) === valor && valor <= retido;

  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Registrar devolução" subtitulo={`Encomenda ${e.numero_visual} · ${e.cliente_nome_snapshot}`}
      onFechar={p.onFechar} textoConfirmar={valido ? `Confirmar devolução de ${R(valor)}` : 'Confirmar devolução'}
      corConfirmar="#2980B9" desabilitarConfirmar={!valido} mostrarAvisoExterno
      onDadosDesatualizados={p.onDadosDesatualizados}
      onConfirmar={async () => {
        await registrarDevolucao({ encomendaId: e.id, forma, valor, data, observacoes: obs, chave: chave.current });
        p.onConcluido(`Devolução de ${R(valor)} registrada.`);
      }}
    >
      <View style={E.resumo}>
        <Linha rotulo="Total recebido" valor={R(e.recebido)} />
        <Linha rotulo="Já devolvido" valor={R(e.devolvido)} />
        <Linha rotulo="Retido atualmente" valor={R(retido)} forte />
        {e.devolucao_prevista !== null ? <Linha rotulo="Previsão de devolução (total)" valor={R(e.devolucao_prevista)} /> : null}
        {e.devolucao_pendente !== null ? <Linha rotulo="Devolução pendente" valor={R(e.devolucao_pendente)} /> : null}
      </View>
      <Text style={E.label}>Valor devolvido (R$) *</Text>
      <TextInput style={E.input} value={valorTxt} onChangeText={setValorTxt} keyboardType="decimal-pad" placeholder="0,00" />
      {!isNaN(valor) && valor > retido ? <Text style={[E.erroTexto, { marginTop: 4 }]}>Máximo permitido: {R(retido)} (o que ainda está retido).</Text> : null}
      <Text style={E.label}>Forma de devolução *</Text>
      <SeletorForma valor={forma} onChange={setForma} />
      <Text style={E.label}>Data e hora</Text>
      <CampoDataHora valor={data} onChange={setData} />
      <Text style={E.label}>Observações</Text>
      <TextInput style={E.input} value={obs} onChangeText={setObs} placeholder="Opcional" />
      {valido ? <View style={E.resumo}><Linha rotulo="Retido após esta devolução" valor={R(arred2(retido - valor))} forte /></View> : null}
    </ModalOperacao>
  );
}

// ====================== Definir / alterar previsão ======================
export function PrevisaoModal(p: Base) {
  const e = p.encomenda;
  const alterando = e.devolucao_prevista !== null;
  const [valorTxt, setValorTxt] = useState('');
  useEffect(() => {
    if (p.visivel) setValorTxt(String(e.devolucao_prevista ?? e.recebido).replace('.', ','));
  }, [p.visivel]);
  const valor = parseNumero(valorTxt);
  const valido = !isNaN(valor) && valor > 0 && arred2(valor) === valor && valor <= e.recebido && valor >= e.devolvido;

  return (
    <ModalOperacao
      visivel={p.visivel} titulo={alterando ? 'Alterar previsão de devolução' : 'Definir previsão de devolução'}
      subtitulo={`Encomenda ${e.numero_visual}`}
      onFechar={p.onFechar} textoConfirmar={valido ? `Salvar previsão de ${R(valor)}` : 'Salvar previsão'}
      corConfirmar="#2980B9" desabilitarConfirmar={!valido} onDadosDesatualizados={p.onDadosDesatualizados}
      onConfirmar={async () => {
        await definirDevolucaoPrevista(e.id, valor);
        p.onConcluido(alterando ? 'Previsão de devolução alterada.' : 'Previsão de devolução definida.');
      }}
    >
      <View style={E.resumo}>
        <Linha rotulo="Total recebido" valor={R(e.recebido)} />
        <Linha rotulo="Já devolvido" valor={R(e.devolvido)} />
        {alterando ? <Linha rotulo="Previsão atual (total)" valor={R(e.devolucao_prevista as number)} /> : null}
      </View>
      <Text style={E.label}>Valor TOTAL que pretende devolver (R$) *</Text>
      <TextInput style={E.input} value={valorTxt} onChangeText={setValorTxt} keyboardType="decimal-pad" placeholder="0,00" />
      <Text style={E.textoSuave}>É o total pretendido, já contando o que foi devolvido. Deve ficar entre {R(e.devolvido)} e {R(e.recebido)}.</Text>
      <View style={E.chipRow}>
        <TouchableOpacity style={E.chip} onPress={() => setValorTxt(String(e.recebido).replace('.', ','))}>
          <Text style={E.chipTexto}>Devolver tudo ({R(e.recebido)})</Text>
        </TouchableOpacity>
      </View>
      {valido ? (
        <View style={E.resumo}>
          <Linha rotulo="Ainda a devolver" valor={R(arred2(valor - e.devolvido))} />
          <Linha rotulo="Ficará retido" valor={R(arred2(e.recebido - valor))} forte />
        </View>
      ) : null}
      <View style={E.aviso}><Text style={E.avisoTexto}>A previsão é só um planejamento: nenhuma devolução acontece até você registrar a devolução real. {AVISO_EXTERNO}</Text></View>
    </ModalOperacao>
  );
}

export function EncerrarPrevisaoModal(p: Base) {
  const e = p.encomenda;
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (p.visivel) setMotivo(''); }, [p.visivel]);
  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Encerrar previsão de devolução" subtitulo={`Encomenda ${e.numero_visual}`}
      onFechar={p.onFechar} textoConfirmar="Encerrar previsão" corConfirmar="#E67E22"
      confirmacaoExtra={{ titulo: 'Encerrar previsão?', mensagem: 'A previsão será encerrada (fica no histórico). Você ainda poderá registrar devoluções reais depois.' }}
      onConfirmar={async () => { await encerrarDevolucaoPrevista(e.id, motivo); p.onConcluido('Previsão de devolução encerrada.'); }}
    >
      <View style={E.resumo}>
        <Linha rotulo="Previsão vigente (total)" valor={e.devolucao_prevista === null ? '—' : R(e.devolucao_prevista)} />
        <Linha rotulo="Já devolvido" valor={R(e.devolvido)} />
        <Linha rotulo="Retido atualmente" valor={R(arred2(e.recebido - e.devolvido))} forte />
      </View>
      <Text style={E.label}>Motivo (opcional)</Text>
      <TextInput style={E.input} value={motivo} onChangeText={setMotivo} placeholder="Ex: combinamos reter o sinal" />
    </ModalOperacao>
  );
}

// ====================== Cancelar encomenda ======================
export function CancelarModal(p: Base) {
  const e = p.encomenda;
  const [motivo, setMotivo] = useState('');
  const [modo, setModo] = useState<'depois' | 'total' | 'parcial'>('depois');
  const [parcialTxt, setParcialTxt] = useState('');
  useEffect(() => { if (p.visivel) { setMotivo(''); setModo('depois'); setParcialTxt(''); } }, [p.visivel]);

  const parcial = parseNumero(parcialTxt);
  const previsao: number | null = e.recebido === 0 ? null : modo === 'total' ? e.recebido : modo === 'parcial' ? parcial : null;
  const parcialOk = modo !== 'parcial' || (!isNaN(parcial) && parcial > 0 && arred2(parcial) === parcial && parcial <= e.recebido);
  const valido = motivo.trim() !== '' && parcialOk;

  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Cancelar encomenda" subtitulo={`${e.numero_visual} · ${e.cliente_nome_snapshot}`}
      onFechar={p.onFechar} textoConfirmar="Cancelar encomenda" corConfirmar="#E74C3C" desabilitarConfirmar={!valido}
      mostrarAvisoExterno={e.recebido > 0} onDadosDesatualizados={p.onDadosDesatualizados}
      confirmacaoExtra={{
        titulo: 'Cancelar esta encomenda?',
        mensagem: `A encomenda ${e.numero_visual} ficará CANCELADA e não poderá mais voltar a nenhum status. Os recebimentos (${R(e.recebido)}) são preservados.`,
      }}
      onConfirmar={async () => {
        await cancelarEncomenda(e.id, motivo, e.recebido, previsao);
        p.onConcluido(`Encomenda ${e.numero_visual} cancelada.`);
      }}
    >
      <View style={E.resumo}>
        <Linha rotulo="Valor total" valor={R(e.total)} />
        <Linha rotulo="Total recebido" valor={R(e.recebido)} forte cor={e.recebido > 0 ? '#E67E22' : undefined} />
      </View>
      <Text style={E.label}>Motivo do cancelamento *</Text>
      <TextInput style={E.input} value={motivo} onChangeText={setMotivo} placeholder="Ex: cliente desistiu" />
      {e.recebido > 0 ? (
        <View>
          <Text style={E.label}>O que fazer com os {R(e.recebido)} já recebidos?</Text>
          <View style={E.chipRow}>
            {([['depois', 'Decidir depois'], ['total', 'Devolver tudo'], ['parcial', 'Devolver parte']] as const).map(([v, r]) => (
              <TouchableOpacity key={v} style={[E.chip, modo === v && E.chipAtivo]} onPress={() => setModo(v)}>
                <Text style={[E.chipTexto, modo === v && E.chipTextoAtivo]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {modo === 'parcial' ? (
            <View>
              <Text style={E.label}>Valor total a devolver (R$)</Text>
              <TextInput style={E.input} value={parcialTxt} onChangeText={setParcialTxt} keyboardType="decimal-pad" placeholder="0,00" />
            </View>
          ) : null}
          <View style={E.resumo}>
            <Linha rotulo="Devolução prevista" valor={previsao === null || isNaN(previsao) ? 'Não definida' : R(previsao)} />
            <Linha rotulo="Ficará retido (previsto)" valor={previsao === null || isNaN(previsao) ? R(e.recebido) : R(arred2(e.recebido - previsao))} forte />
          </View>
          <Text style={E.textoSuave}>Nenhuma devolução é feita agora: depois você registra a devolução real, quando ela acontecer.</Text>
        </View>
      ) : null}
    </ModalOperacao>
  );
}

// ====================== Desfazer entrega ======================
export function DesfazerEntregaModal(p: Base) {
  const e = p.encomenda;
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (p.visivel) setMotivo(''); }, [p.visivel]);
  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Desfazer entrega" subtitulo={`Encomenda ${e.numero_visual} · entregue em ${formatarDataHora(e.entregue_em)}`}
      onFechar={p.onFechar} textoConfirmar="Desfazer entrega" corConfirmar="#E67E22" desabilitarConfirmar={motivo.trim() === ''}
      onConfirmar={async () => { await desfazerEntrega(e.id, motivo); p.onConcluido('Entrega desfeita: a encomenda voltou para "Pronta".'); }}
    >
      <Text style={E.texto}>A encomenda volta para <Text style={{ fontWeight: 'bold' }}>Pronta</Text> e deixa de contar como entregue (o faturamento do Financeiro usa a data de entrega). Os pagamentos não mudam.</Text>
      <Text style={E.label}>Motivo *</Text>
      <TextInput style={E.input} value={motivo} onChangeText={setMotivo} placeholder="Ex: entrega não aconteceu" />
    </ModalOperacao>
  );
}

// ====================== Editar dados ======================
export function EditarDadosModal(p: Base) {
  const e = p.encomenda;
  const [data, setData] = useState(new Date(e.data_entrega));
  const [tipo, setTipo] = useState<TipoEntrega>(e.tipo_entrega);
  const [endereco, setEndereco] = useState(e.endereco_entrega ?? '');
  const [obs, setObs] = useState(e.observacoes ?? '');
  useEffect(() => {
    if (p.visivel) { setData(new Date(e.data_entrega)); setTipo(e.tipo_entrega); setEndereco(e.endereco_entrega ?? ''); setObs(e.observacoes ?? ''); }
  }, [p.visivel]);
  const valido = tipo === 'retirada' || endereco.trim() !== '';
  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Editar dados da encomenda" subtitulo={e.numero_visual}
      onFechar={p.onFechar} textoConfirmar="Salvar alterações" corConfirmar="#27AE60" desabilitarConfirmar={!valido}
      onConfirmar={async () => {
        await atualizarDadosEncomenda(e.id, { dataEntrega: data, tipoEntrega: tipo, endereco, observacoes: obs });
        p.onConcluido('Dados da encomenda atualizados.');
      }}
    >
      <Text style={E.label}>Data e horário *</Text>
      <CampoDataHora valor={data} onChange={setData} />
      <Text style={E.label}>Modalidade *</Text>
      <View style={E.chipRow}>
        {(['retirada', 'entrega'] as const).map(t => (
          <TouchableOpacity key={t} style={[E.chip, tipo === t && E.chipAtivo]} onPress={() => setTipo(t)}>
            <Text style={[E.chipTexto, tipo === t && E.chipTextoAtivo]}>{t === 'entrega' ? 'Entrega' : 'Retirada'}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {tipo === 'entrega' ? (
        <View>
          <Text style={E.label}>Endereço de entrega *</Text>
          <TextInput style={E.input} value={endereco} onChangeText={setEndereco} placeholder="Rua, número, bairro" />
        </View>
      ) : null}
      <Text style={E.label}>Observações</Text>
      <TextInput style={[E.input, E.inputMulti]} value={obs} onChangeText={setObs} multiline />
      <Text style={[E.textoSuave, { marginTop: 8 }]}>O cliente da encomenda não pode ser trocado depois de criada.</Text>
    </ModalOperacao>
  );
}

// ====================== Editar itens ======================
export function EditarItensModal(p: Base & { itens: EncomendaItem[]; receitas: ReceitaOpcao[]; bloqueio: string | null }) {
  const e = p.encomenda;
  const [lista, setLista] = useState<ItemForm[]>([]);
  useEffect(() => {
    if (p.visivel) {
      setLista(p.itens.map(i => novoItemForm({
        receita_id: i.receita_id, descricao: i.descricao,
        quantidade: String(i.quantidade).replace('.', ','), preco: String(i.preco_unitario).replace('.', ','),
      })));
    }
  }, [p.visivel]);
  const montagem = montarItensPayload(lista);
  return (
    <ModalOperacao
      visivel={p.visivel} titulo="Editar itens" subtitulo={`${e.numero_visual} · total atual ${R(e.total)}`}
      onFechar={p.onFechar} textoConfirmar={`Salvar itens (${R(totalItensForm(lista))})`} corConfirmar="#27AE60"
      desabilitarConfirmar={!!p.bloqueio || !montagem.ok}
      onConfirmar={async () => {
        if (!montagem.ok) throw new Error(montagem.erro);
        await substituirItens(e.id, montagem.payload);
        p.onConcluido('Itens atualizados.');
      }}
    >
      {p.bloqueio ? <View style={E.erroCaixa}><Text style={E.erroTexto}>{p.bloqueio}</Text></View> : null}
      <ItensEditor itens={lista} onChange={setLista} receitas={p.receitas} desabilitado={!!p.bloqueio} />
      {!montagem.ok && lista.length > 0 ? <Text style={[E.erroTexto, { marginTop: 8 }]}>{montagem.erro}</Text> : null}
    </ModalOperacao>
  );
}

