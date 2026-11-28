import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, Platform, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, {
  DateTimePickerAndroid, DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { formatarDataCompleta } from '../lib/entrega';

interface Props {
  value: Date | null;
  onChange: (d: Date | null) => void;
  placeholder?: string;
}

export default function DateTimeField({ value, onChange, placeholder = 'Selecionar data e hora' }: Props) {
  const [iosAberto, setIosAberto] = useState(false);
  const [tempIos, setTempIos] = useState<Date>(value ?? new Date());
  const [textoWeb, setTextoWeb] = useState('');

  // Fallback simples para web (o seletor nativo não existe no navegador)
  if (Platform.OS === 'web') {
    return (
      <TextInput
        style={styles.campo}
        placeholder="AAAA-MM-DD HH:mm"
        value={textoWeb || (value ? formatarDataCompleta(value) : '')}
        onChangeText={setTextoWeb}
        onBlur={() => {
          const d = new Date(textoWeb.replace(' ', 'T'));
          if (!isNaN(d.getTime())) onChange(d);
          setTextoWeb('');
        }}
      />
    );
  }

  const abrir = () => {
    const base = value ?? new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: base,
        mode: 'date',
        onChange: (e: DateTimePickerEvent, data?: Date) => {
          if (e.type !== 'set' || !data) return;
          DateTimePickerAndroid.open({
            value: data,
            mode: 'time',
            is24Hour: true,
            onChange: (e2: DateTimePickerEvent, hora?: Date) => {
              if (e2.type !== 'set' || !hora) return;
              const final = new Date(data);
              final.setHours(hora.getHours(), hora.getMinutes(), 0, 0);
              onChange(final);
            },
          });
        },
      });
    } else {
      setTempIos(base);
      setIosAberto(true);
    }
  };

  return (
    <View>
      <TouchableOpacity style={styles.campo} onPress={abrir} activeOpacity={0.7}>
        <Ionicons name="calendar-outline" size={18} color="#7F8C8D" />
        <Text style={[styles.texto, !value && styles.placeholder]} numberOfLines={1}>
          {value ? formatarDataCompleta(value) : placeholder}
        </Text>
        {value ? (
          <TouchableOpacity onPress={() => onChange(null)} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color="#B2BABB" />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>

      {Platform.OS === 'ios' && (
        <Modal visible={iosAberto} transparent animationType="slide">
          <View style={styles.overlay}>
            <View style={styles.sheet}>
              <DateTimePicker
                value={tempIos}
                mode="datetime"
                display="spinner"
                locale="pt-BR"
                onChange={(_e, d) => { if (d) setTempIos(d); }}
              />
              <View style={styles.botoes}>
                <TouchableOpacity style={[styles.botao, styles.botaoCancelar]} onPress={() => setIosAberto(false)}>
                  <Text style={styles.botaoCancelarTexto}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.botao, styles.botaoOk]}
                  onPress={() => { onChange(tempIos); setIosAberto(false); }}
                >
                  <Text style={styles.botaoOkTexto}>Concluir</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  campo: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8F9FA', height: 48,
    borderRadius: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: '#E5E8E8', marginBottom: 4,
  },
  texto: { flex: 1, marginLeft: 8, fontSize: 14, color: '#2C3E50' },
  placeholder: { color: '#95A5A6' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', padding: 20, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  botoes: { flexDirection: 'row', marginTop: 10 },
  botao: { flex: 1, height: 46, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  botaoCancelar: { backgroundColor: '#F2F4F4', marginRight: 10 },
  botaoCancelarTexto: { color: '#7F8C8D', fontWeight: 'bold' },
  botaoOk: { backgroundColor: '#E74C3C' },
  botaoOkTexto: { color: '#FFF', fontWeight: 'bold' },
});