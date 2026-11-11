import React, { useState } from 'react';
import { 
  View, 
  Text, 
  TextInput, 
  TouchableOpacity, 
  StyleSheet, 
  KeyboardAvoidingView, 
  Platform, 
  ScrollView, 
  ActivityIndicator, 
  Alert 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nomeConfeitaria, setNomeConfeitaria] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;
    } catch (error: any) {
      Alert.alert('Erro no Login', error.message || 'Verifique suas credenciais.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setLoading(true);
    try {
      if (!nomeConfeitaria || !email || !password) {
        throw new Error('Preencha todos os campos obrigatórios.');
      }

      const { data: authData, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            nome_confeitaria: nomeConfeitaria,
          },
        },
      });

      if (authError) throw authError;

      if (authData.user) {
        Alert.alert(
          'Cadastro Realizado!',
          'Enviamos um e-mail de confirmação para você. Por favor, verifique sua caixa de entrada.',
          [{ text: 'OK', onPress: () => setIsRegistering(false) }]
        );
      }
    } catch (error: any) {
      Alert.alert('Erro no Cadastro', error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <View style={styles.logoContainer}>
          <View style={styles.iconCircle}>
            <Ionicons name="ice-cream-outline" size={60} color="#2C3E50" />
          </View>
          <Text style={styles.appTitle}>DoceGestão</Text>
        </View>

        <View style={styles.formContainer}>
          <Text style={styles.formTitle}>
            {isRegistering ? 'Cadastre sua Confeitaria' : 'Acesse sua Conta'}
          </Text>

          {isRegistering && (
            <TextInput
              style={styles.input}
              placeholder="Nome da Confeitaria"
              value={nomeConfeitaria}
              onChangeText={setNomeConfeitaria}
              autoCapitalize="words"
            />
          )}

          <TextInput
            style={styles.input}
            placeholder="E-mail"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />

          <TextInput
            style={styles.input}
            placeholder="Senha"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          <TouchableOpacity
            style={[styles.button, isRegistering ? styles.registerButton : styles.loginButton]}
            onPress={isRegistering ? handleRegister : handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.buttonText}>{isRegistering ? 'Cadastrar' : 'Entrar'}</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.switchButton}
            onPress={() => setIsRegistering(!isRegistering)}
          >
            <Text style={styles.switchButtonText}>
              {isRegistering ? 'Já tenho uma conta? Entrar' : 'Não tem conta? Cadastre-se'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF' },
  scrollContainer: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 30, paddingVertical: 40 },
  logoContainer: { alignItems: 'center', marginBottom: 30 },
  iconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#F2F4F4',
    justifyContent: 'center',
    alignItems: 'center',
  },
  appTitle: { fontSize: 30, fontWeight: 'bold', color: '#2C3E50', marginTop: 12 },
  formContainer: {
    backgroundColor: '#F8F9FA',
    padding: 25,
    borderRadius: 15,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  formTitle: { fontSize: 18, fontWeight: '600', color: '#34495E', marginBottom: 20, textAlign: 'center' },
  input: {
    backgroundColor: '#FFF',
    height: 50,
    borderRadius: 10,
    paddingHorizontal: 15,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#DCDCDC',
    fontSize: 16,
  },
  button: { height: 50, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginTop: 10 },
  loginButton: { backgroundColor: '#2C3E50' },
  registerButton: { backgroundColor: '#E74C3C' },
  buttonText: { color: '#FFF', fontSize: 16, fontWeight: 'bold' },
  switchButton: { marginTop: 20, alignItems: 'center' },
  switchButtonText: { color: '#2C3E50', fontSize: 14, fontWeight: '500' },
});