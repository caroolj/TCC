import React, { useEffect, useState } from 'react';
import { Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatarDataHora } from '../../lib/encomendas';
import { E } from './estilos';

interface Props { valor: Date; onChange: (d: Date) => void; desabilitado?: boolean }

const dois = (n: number) => String(n).padStart(2, '0');
function interpretarTexto(t: string): Date | null {
  const m = t.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]));
  return isNaN(d.getTime()) ? null : d;
}

/** Seletor de data + horário (Android: 2 passos; iOS: seletor inline; web: texto DD/MM/AAAA HH:MM). */
export function CampoDataHora({ valor, onChange, desabilitado }: Props) {
  const [iosAberto, setIosAberto] = useState(false);
  const [texto, setTexto] = useState(formatarDataHora(valor));
  useEffect(() => { setTexto(formatarDataHora(valor)); }, [valor]);

  if (Platform.OS === 'web') {
    return (
      <TextInput
        style={E.input} value={texto} editable={!desabilitado} placeholder="DD/MM/AAAA HH:MM"
        onChangeText={(t: string) => { setTexto(t); const d = interpretarTexto(t); if (d) onChange(d); }}
      />
    );
  }

  const abrirAndroid = () => {
    DateTimePickerAndroid.open({
      value: valor, mode: 'date',
      onChange: (ev: any, data?: Date) => {
        if (ev.type !== 'set' || !data) return;
        DateTimePickerAndroid.open({
          value: data, mode: 'time', is24Hour: true,
          onChange: (ev2: any, hora?: Date) => {
            if (ev2.type !== 'set' || !hora) return;
            const r = new Date(data); r.setHours(hora.getHours(), hora.getMinutes(), 0, 0); onChange(r);
          },
        });
      },
    });
  };

  return (
    <View>
      <TouchableOpacity
        style={[E.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, desabilitado && E.desabilitado]}
        disabled={desabilitado}
        onPress={() => (Platform.OS === 'android' ? abrirAndroid() : setIosAberto(!iosAberto))}
      >
        <Text style={{ fontSize: 15, color: '#2C3E50' }}>{formatarDataHora(valor)}</Text>
        <Ionicons name="calendar-outline" size={20} color="#7F8C8D" />
      </TouchableOpacity>
      {Platform.OS === 'ios' && iosAberto ? (
        <DateTimePicker value={valor} mode="datetime" display="spinner" locale="pt-BR" onChange={(_e: any, d?: Date) => { if (d) onChange(d); }} />
      ) : null}
    </View>
  );
}
