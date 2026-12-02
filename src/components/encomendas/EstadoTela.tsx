import React from 'react';
import { View, Text, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { E } from './estilos';

interface Props {
  carregando: boolean;
  erro: string | null;
  vazio?: boolean;
  textoVazio?: string;
  icone?: string;
  onTentarNovamente: () => void;
  children?: React.ReactNode;
}

/** Padroniza os 4 estados de uma tela: carregando, erro, vazia e com dados. */
export function EstadoTela({ carregando, erro, vazio, textoVazio, icone, onTentarNovamente, children }: Props) {
  if (carregando) {
    return <View style={E.center}><ActivityIndicator size="large" color="#E74C3C" /></View>;
  }
  if (erro) {
    return (
      <View style={E.center}>
        <Ionicons name="cloud-offline-outline" size={46} color="#BDC3C7" />
        <Text style={[E.texto, { textAlign: 'center', marginTop: 10 }]}>{erro}</Text>
        <TouchableOpacity style={[E.botao, E.botaoContorno, { marginTop: 14 }]} onPress={onTentarNovamente}>
          <Text style={E.botaoContornoTexto}>Tentar novamente</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (vazio) {
    return (
      <View style={E.center}>
        <Ionicons name={(icone ?? 'file-tray-outline') as any} size={52} color="#BDC3C7" />
        <Text style={[E.texto, { textAlign: 'center', marginTop: 10, fontWeight: 'bold' }]}>{textoVazio ?? 'Nada por aqui ainda.'}</Text>
      </View>
    );
  }
  return <>{children}</>;
}
