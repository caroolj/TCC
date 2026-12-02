import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { E } from './estilos';

/** Mensagem de sucesso/aviso temporária no topo da tela. */
export function useAviso() {
  const [aviso, setAviso] = useState<string | null>(null);
  const timer = useRef<any>(null);
  const mostrar = useCallback((msg: string) => {
    setAviso(msg);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setAviso(null), 4500);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { aviso, mostrar };
}

export function Banner({ mensagem }: { mensagem: string | null }) {
  if (!mensagem) return null;
  return (
    <View style={{ backgroundColor: '#E8F8F5', borderColor: '#A3E4D7', borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12 }}>
      <Text style={{ color: '#0E6655', fontSize: 13, fontWeight: '600' }}>{mensagem}</Text>
    </View>
  );
}
