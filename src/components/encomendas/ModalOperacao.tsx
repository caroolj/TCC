import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { E } from './estilos';
import { ErroNegocio, mensagemErro } from '../../services/rpc';

export const AVISO_EXTERNO =
  'O DoceGestão apenas REGISTRA operações que você e o cliente já realizaram fora do app (Pix, dinheiro, cartão…). Nenhum dinheiro é movimentado por aqui.';

export function Linha({ rotulo, valor, cor, forte }: { rotulo: string; valor: string; cor?: string; forte?: boolean }) {
  return (
    <View style={E.linha}>
      <Text style={[E.linhaRotulo, forte && { fontWeight: 'bold', color: '#2C3E50' }]}>{rotulo}</Text>
      <Text style={[E.linhaValor, cor ? { color: cor } : null, forte && { fontSize: 15, fontWeight: 'bold' }]}>{valor}</Text>
    </View>
  );
}

interface Props {
  visivel: boolean;
  titulo: string;
  subtitulo?: string;
  onFechar: () => void;
  /** Executa a operação. Se lançar erro, a mensagem aparece no modal e nada é fechado. */
  onConfirmar: () => Promise<void>;
  textoConfirmar: string;
  corConfirmar?: string;
  desabilitarConfirmar?: boolean;
  mostrarAvisoExterno?: boolean;
  /** Pede uma confirmação extra (Alert) antes de executar — para ações difíceis de desfazer. */
  confirmacaoExtra?: { titulo: string; mensagem: string };
  onDadosDesatualizados?: () => void;
  children?: React.ReactNode;
}

export function ModalOperacao(p: Props) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const emAndamento = useRef(false);

  useEffect(() => { if (p.visivel) { setErro(null); setSalvando(false); emAndamento.current = false; } }, [p.visivel]);

  const executar = async () => {
    if (emAndamento.current) return;                 // evita toque duplo
    emAndamento.current = true; setSalvando(true); setErro(null);
    try {
      await p.onConfirmar();
    } catch (e: any) {
      setErro(mensagemErro(e));
      if (e instanceof ErroNegocio && e.codigo === 'RECEBIDO_DIVERGENTE') p.onDadosDesatualizados?.();
    } finally {
      emAndamento.current = false; setSalvando(false);
    }
  };

  const aoConfirmar = () => {
    if (emAndamento.current) return;
    if (p.confirmacaoExtra) {
      Alert.alert(p.confirmacaoExtra.titulo, p.confirmacaoExtra.mensagem, [
        { text: 'Voltar', style: 'cancel' },
        { text: 'Confirmar', style: 'destructive', onPress: executar },
      ]);
    } else {
      executar();
    }
  };

  return (
    <Modal visible={p.visivel} animationType="slide" transparent onRequestClose={() => { if (!salvando) p.onFechar(); }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={E.overlay}>
          <View style={E.modal}>
            <Text style={E.modalTitulo}>{p.titulo}</Text>
            {p.subtitulo ? <Text style={E.textoSuave}>{p.subtitulo}</Text> : null}
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {p.children}
              {p.mostrarAvisoExterno ? (
                <View style={E.aviso}><Text style={E.avisoTexto}>{AVISO_EXTERNO}</Text></View>
              ) : null}
              {erro ? <View style={E.erroCaixa}><Text style={E.erroTexto}>{erro}</Text></View> : null}
              <View style={E.modalBotoes}>
                <TouchableOpacity style={[E.botao, E.botaoSecundario, { flex: 1, marginRight: 10 }]} onPress={p.onFechar} disabled={salvando}>
                  <Text style={E.botaoSecundarioTexto}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[E.botao, { flex: 2, backgroundColor: p.corConfirmar ?? '#E74C3C' }, (salvando || p.desabilitarConfirmar) && E.desabilitado]}
                  onPress={aoConfirmar}
                  disabled={salvando || p.desabilitarConfirmar}
                >
                  {salvando ? <ActivityIndicator color="#FFF" /> : <Text style={E.botaoTexto}>{p.textoConfirmar}</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
