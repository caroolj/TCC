import React, { useEffect, useState } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  ScrollView, 
  TouchableOpacity, 
  TextInput, 
  Modal, 
  Alert, 
  ActivityIndicator 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const UNIDADES_MEDIDA = ['g', 'kg', 'ml', 'L', 'un'];

export default function IngredientesScreen() {
  const { user } = useAuth();
  const [ingredientes, setIngredientes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);

  // Estados do formulário
  const [nome, setNome] = useState('');
  const [quantidade, setQuantidade] = useState('');
  const [unidadeMedida, setUnidadeMedida] = useState('g');
  const [salvando, setSalvando] = useState(false);

  const carregarIngredientes = async () => {
    if (!user) return;
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('ingredientes')
        .select('*')
        .eq('user_id', user.id)
        .order('nome', { ascending: true });

      if (error) throw error;
      if (data) setIngredientes(data);
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível carregar os ingredientes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    carregarIngredientes();
  }, [user]);

  const handleSalvarIngrediente = async () => {
    if (!nome.trim() || !quantidade.trim()) {
      Alert.alert('Atenção', 'Preencha o nome do ingrediente e a quantidade.');
      return;
    }

    try {
      setSalvando(true);
      const { error } = await supabase.from('ingredientes').insert([
        {
          user_id: user?.id,
          nome: nome.trim(),
          quantidade_embalagem: parseFloat(quantidade.replace(',', '.')) || 1,
          unidade_medida: unidadeMedida,
          preco_custo: 0,
          categoria: 'Geral',
        },
      ]);

      if (error) throw error;

      setModalVisible(false);
      limparFormulario();
      carregarIngredientes();
    } catch (error: any) {
      Alert.alert('Erro', error.message || 'Erro ao guardar ingrediente.');
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluirIngrediente = (id: string, nomeIngrediente: string) => {
    Alert.alert(
      'Excluir Ingrediente',
      `Deseja mesmo remover "${nomeIngrediente}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { 
          text: 'Excluir', 
          style: 'destructive', 
          onPress: async () => {
            try {
              const { error } = await supabase.from('ingredientes').delete().eq('id', id);
              if (error) throw error;
              carregarIngredientes();
            } catch (error: any) {
              Alert.alert('Erro', 'Não foi possível excluir o ingrediente.');
            }
          } 
        },
      ]
    );
  };

  const limparFormulario = () => {
    setNome('');
    setQuantidade('');
    setUnidadeMedida('g');
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2C3E50" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Cabeçalho */}
        <View style={styles.headerContainer}>
          <Text style={styles.headerTitle}>Ingredientes Base</Text>
          <Text style={styles.headerSubtitle}>
            {ingredientes.length} {ingredientes.length === 1 ? 'item registrado' : 'itens registrados'}
          </Text>
        </View>

        {ingredientes.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="nutrition-outline" size={40} color="#BDC3C7" />
            </View>
            <Text style={styles.emptyText}>Nenhum ingrediente registrado</Text>
            <Text style={styles.emptySubText}>
              Toque no botão "+" abaixo para adicionar os ingredientes das suas receitas.
            </Text>
          </View>
        ) : (
          ingredientes.map((item) => (
            <View key={item.id} style={styles.card}>
              <View style={styles.cardLeft}>
                <View style={styles.iconBox}>
                  <Ionicons name="restaurant-outline" size={20} color="#E74C3C" />
                </View>
                <View style={styles.cardInfo}>
                  <Text style={styles.itemName}>{item.nome}</Text>
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>
                      {item.quantidade_embalagem} {item.unidade_medida}
                    </Text>
                  </View>
                </View>
              </View>

              <TouchableOpacity 
                style={styles.deleteIconButton} 
                onPress={() => handleExcluirIngrediente(item.id, item.nome)}
                activeOpacity={0.7}
              >
                <Ionicons name="trash-outline" size={18} color="#E74C3C" />
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>

      {/* Botão Flutuante (FAB) */}
      <TouchableOpacity 
        style={styles.fab} 
        onPress={() => setModalVisible(true)}
        activeOpacity={0.85}
      >
        <Ionicons name="add" size={30} color="#FFF" />
      </TouchableOpacity>

      {/* Modal */}
      <Modal visible={modalVisible} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Novo Ingrediente</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close-circle-outline" size={26} color="#95A5A6" />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Nome do ingrediente</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Farinha de Trigo, Ovos, Açúcar..."
              placeholderTextColor="#A6ACAF"
              value={nome}
              onChangeText={setNome}
            />

            <Text style={styles.label}>Quantidade</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 1000, 500, 2..."
              placeholderTextColor="#A6ACAF"
              keyboardType="numeric"
              value={quantidade}
              onChangeText={setQuantidade}
            />

            <Text style={styles.label}>Unidade de medida</Text>
            <View style={styles.chipRow}>
              {UNIDADES_MEDIDA.map((un) => (
                <TouchableOpacity
                  key={un}
                  style={[styles.chip, unidadeMedida === un && styles.chipActive]}
                  onPress={() => setUnidadeMedida(un)}
                >
                  <Text style={[styles.chipText, unidadeMedida === un && styles.chipTextActive]}>{un}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={[styles.modalButton, styles.cancelButton]} 
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.modalButton, styles.saveButton]} 
                onPress={handleSalvarIngrediente}
                disabled={salvando}
              >
                {salvando ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveButtonText}>Salvar</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: '#F4F6F7' 
  },
  scrollContent: { 
    padding: 20, 
    paddingBottom: 100 
  },
  center: { 
    flex: 1, 
    justifyContent: 'center', 
    alignItems: 'center' 
  },
  headerContainer: { 
    marginBottom: 20 
  },
  headerTitle: { 
    fontSize: 22, 
    fontWeight: 'bold', 
    color: '#2C3E50' 
  },
  headerSubtitle: { 
    fontSize: 13, 
    color: '#7F8C8D', 
    marginTop: 2 
  },
  emptyContainer: { 
    alignItems: 'center', 
    justifyContent: 'center', 
    marginTop: 60, 
    padding: 20 
  },
  emptyIconCircle: { 
    width: 80, 
    height: 80, 
    borderRadius: 40, 
    backgroundColor: '#EAEDED', 
    justifyContent: 'center', 
    alignItems: 'center', 
    marginBottom: 15 
  },
  emptyText: { 
    fontSize: 16, 
    fontWeight: 'bold', 
    color: '#34495E' 
  },
  emptySubText: { 
    fontSize: 13, 
    color: '#95A5A6', 
    textAlign: 'center', 
    marginTop: 6, 
    lineHeight: 18 
  },
  card: { 
    backgroundColor: '#FFF', 
    padding: 16, 
    borderRadius: 14, 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2 
  },
  cardLeft: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    flex: 1 
  },
  iconBox: { 
    width: 42, 
    height: 42, 
    borderRadius: 10, 
    backgroundColor: '#FDEDEC', 
    justifyContent: 'center', 
    alignItems: 'center', 
    marginRight: 12 
  },
  cardInfo: { 
    flex: 1 
  },
  itemName: { 
    fontSize: 16, 
    fontWeight: 'bold', 
    color: '#2C3E50', 
    marginBottom: 4 
  },
  badge: { 
    alignSelf: 'flex-start', 
    backgroundColor: '#EAECEE', 
    paddingHorizontal: 8, 
    paddingVertical: 3, 
    borderRadius: 6 
  },
  badgeText: { 
    fontSize: 12, 
    fontWeight: '600', 
    color: '#5D6D7E' 
  },
  deleteIconButton: { 
    width: 36, 
    height: 36, 
    borderRadius: 18, 
    backgroundColor: '#FDEDEC', 
    justifyContent: 'center', 
    alignItems: 'center', 
    marginLeft: 10 
  },
  fab: { 
    position: 'absolute', 
    bottom: 30, 
    right: 25, 
    backgroundColor: '#E74C3C', 
    width: 60, 
    height: 60, 
    borderRadius: 30, 
    justifyContent: 'center', 
    alignItems: 'center',
    shadowColor: '#E74C3C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 6 
  },
  modalOverlay: { 
    flex: 1, 
    backgroundColor: 'rgba(0,0,0,0.45)', 
    justifyContent: 'center', 
    padding: 20 
  },
  modalContent: { 
    backgroundColor: '#FFF', 
    padding: 22, 
    borderRadius: 18, 
    elevation: 8 
  },
  modalHeader: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: 15 
  },
  modalTitle: { 
    fontSize: 18, 
    fontWeight: 'bold', 
    color: '#2C3E50' 
  },
  label: { 
    fontSize: 13, 
    fontWeight: '600', 
    color: '#34495E', 
    marginBottom: 6, 
    marginTop: 12 
  },
  input: { 
    backgroundColor: '#F8F9FA', 
    height: 48, 
    borderRadius: 10, 
    paddingHorizontal: 14, 
    borderWidth: 1, 
    borderColor: '#E5E8E8', 
    fontSize: 15, 
    color: '#2C3E50' 
  },
  chipRow: { 
    flexDirection: 'row', 
    flexWrap: 'wrap', 
    marginTop: 6 
  },
  chip: { 
    backgroundColor: '#EBEDEF', 
    paddingHorizontal: 14, 
    paddingVertical: 8, 
    borderRadius: 20, 
    marginRight: 8, 
    marginBottom: 8 
  },
  chipActive: { 
    backgroundColor: '#2C3E50' 
  },
  chipText: { 
    fontSize: 13, 
    color: '#5D6D7E', 
    fontWeight: '500' 
  },
  chipTextActive: { 
    color: '#FFF', 
    fontWeight: 'bold' 
  },
  modalButtons: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    marginTop: 22 
  },
  modalButton: { 
    flex: 1, 
    height: 48, 
    borderRadius: 10, 
    justifyContent: 'center', 
    alignItems: 'center' 
  },
  cancelButton: { 
    backgroundColor: '#F2F4F4', 
    marginRight: 10 
  },
  cancelButtonText: { 
    color: '#7F8C8D', 
    fontWeight: 'bold' 
  },
  saveButton: { 
    backgroundColor: '#E74C3C' 
  },
  saveButtonText: { 
    color: '#FFF', 
    fontWeight: 'bold' 
  },
});