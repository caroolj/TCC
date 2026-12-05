import React, { useEffect, useState } from 'react';
import { Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatarData } from '../../lib/encomendas';
import { E } from '../encomendas/estilos';

interface Props { valor: Date; onChange: (d: Date) => void; desabilitado?: boolean }

function interpretarTexto(t: string): Date | null {
  const m = t.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  // recusa datas inexistentes (ex.: 31/02)
  return isNaN(d.getTime()) || d.getDate() !== Number(m[1]) ? null : d;
}

/** Seletor só de data (mesmo padrão do CampoDataHora: Android em modal, iOS inline, web em texto DD/MM/AAAA). */
export function CampoData({ valor, onChange, desabilitado }: Props) {
  const [iosAberto, setIosAberto] = useState(false);
  const [texto, setTexto] = useState(formatarData(valor));
  useEffect(() => { setTexto(formatarData(valor)); }, [valor]);

  if (Platform.OS === 'web') {
    return (
      <TextInput style={E.input} value={texto} editable={!desabilitado} placeholder="DD/MM/AAAA"
        onChangeText={(t: string) => { setTexto(t); const d = interpretarTexto(t); if (d) onChange(d); }} />
    );
  }
  return (
    <View>
      <TouchableOpacity style={[E.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, desabilitado && E.desabilitado]}
        disabled={desabilitado}
        onPress={() => {
          if (Platform.OS === 'android') {
            DateTimePickerAndroid.open({ value: valor, mode: 'date', onChange: (ev: any, d?: Date) => { if (ev.type === 'set' && d) onChange(d); } });
          } else setIosAberto(!iosAberto);
        }}>
        <Text style={{ fontSize: 15, color: '#2C3E50' }}>{formatarData(valor)}</Text>
        <Ionicons name="calendar-outline" size={20} color="#7F8C8D" />
      </TouchableOpacity>
      {Platform.OS === 'ios' && iosAberto ? (
        <DateTimePicker value={valor} mode="date" display="spinner" locale="pt-BR" onChange={(_e: any, d?: Date) => { if (d) onChange(d); }} />
      ) : null}
    </View>
  );
}
