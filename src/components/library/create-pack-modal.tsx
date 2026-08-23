import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { CreatePackInput } from '@/db/types';

type Props = {
  visible: boolean;
  onClose: () => void;
  onCreate: (input: CreatePackInput) => void;
};

export function CreatePackModal({ visible, onClose, onCreate }: Props) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('Stickify');

  const handleCreate = async () => {
    if (!name.trim()) return;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onCreate({
      name: name.trim(),
      author: author.trim() || 'Stickify',
    });
    setName('');
    setAuthor('Stickify');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}>
          <View style={styles.header}>
            <ThemedText type="subtitle">New Sticker Pack</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={16}
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
              <SymbolView name="xmark" size={16} tintColor="#8e8e93" weight="bold" />
            </Pressable>
          </View>

          <View style={styles.form}>
            <View style={styles.field}>
              <ThemedText type="smallBold" themeColor="textSecondary" style={styles.fieldLabel}>
                PACK NAME
              </ThemedText>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. My Favorites"
                placeholderTextColor="#636366"
                style={styles.input}
                autoFocus
                maxLength={40}
              />
            </View>

            <View style={styles.field}>
              <ThemedText type="smallBold" themeColor="textSecondary" style={styles.fieldLabel}>
                AUTHOR / CREATOR
              </ThemedText>
              <TextInput
                value={author}
                onChangeText={setAuthor}
                placeholder="Stickify"
                placeholderTextColor="#636366"
                style={styles.input}
                maxLength={30}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create Pack"
              disabled={!name.trim()}
              onPress={handleCreate}
              style={({ pressed }) => [
                styles.submitBtn,
                !name.trim() && styles.submitBtnDisabled,
                pressed && styles.pressed,
              ]}>
              <ThemedText type="button" style={{ color: '#ffffff' }}>
                Create Pack
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  form: {
    gap: Spacing.three,
  },
  field: {
    gap: Spacing.one,
  },
  fieldLabel: {
    fontSize: 11,
  },
  input: {
    backgroundColor: '#2c2c2e',
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    color: '#ffffff',
    fontSize: 16,
  },
  submitBtn: {
    backgroundColor: '#ff375f',
    borderRadius: 14,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.two,
  },
  submitBtnDisabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.7,
  },
});
