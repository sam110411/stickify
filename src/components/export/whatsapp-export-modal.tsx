import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';

import { useTheme } from '@/hooks/use-theme';

export type WhatsAppExportModalProps = {
  visible: boolean;
  stickerUri: string | null;
  isAnimated?: boolean;
  initialPackName?: string;
  initialAuthor?: string;
  onExport: (packName: string, author: string) => Promise<void> | void;
  onClose: () => void;
};

export function WhatsAppExportModal({
  visible,
  stickerUri,
  isAnimated = false,
  initialPackName = 'My Stickers',
  initialAuthor = 'Stickify',
  onExport,
  onClose,
}: WhatsAppExportModalProps) {
  const theme = useTheme();
  const [packName, setPackName] = useState(initialPackName);
  const [author, setAuthor] = useState(initialAuthor);
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    const finalPackName = packName.trim() || 'My Stickers';
    const finalAuthor = author.trim() || 'Stickify';
    try {
      setExporting(true);
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await onExport(finalPackName, finalAuthor);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.separator }]}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>Export to WhatsApp</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                Enter a pack name and author for WhatsApp
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              disabled={exporting}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.closeBtn}>
              <SymbolView name="xmark.circle.fill" size={24} tintColor={theme.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Sticker Preview */}
          <View style={[styles.previewRow, { backgroundColor: theme.backgroundSelected }]}>
            <View style={styles.previewImageWrapper}>
              {stickerUri ? (
                <Image source={{ uri: stickerUri }} style={styles.previewImage} contentFit="contain" />
              ) : (
                <ActivityIndicator color={theme.tint} />
              )}
              {isAnimated && (
                <View style={styles.animatedBadge}>
                  <SymbolView name="play.fill" size={8} tintColor="#fff" />
                  <Text style={styles.animatedBadgeText}>30 FPS</Text>
                </View>
              )}
            </View>
            <View style={styles.previewTextWrapper}>
              <Text style={[styles.previewLabel, { color: theme.textSecondary }]}>
                {isAnimated ? 'Animated Sticker' : 'Static Sticker'}
              </Text>
              <Text style={[styles.previewSublabel, { color: theme.text }]}>
                Single sticker pack ready for WhatsApp
              </Text>
            </View>
          </View>

          {/* Form Inputs */}
          <View style={styles.form}>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Sticker Pack Name</Text>
              <TextInput
                value={packName}
                onChangeText={setPackName}
                placeholder="e.g., My Stickers"
                placeholderTextColor={theme.textSecondary}
                maxLength={30}
                style={[
                  styles.input,
                  {
                    color: theme.text,
                    backgroundColor: theme.backgroundSelected,
                    borderColor: theme.separator,
                  },
                ]}
                returnKeyType="next"
                autoCapitalize="words"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Sticker Pack Author</Text>
              <TextInput
                value={author}
                onChangeText={setAuthor}
                placeholder="e.g., Your Name"
                placeholderTextColor={theme.textSecondary}
                maxLength={30}
                style={[
                  styles.input,
                  {
                    color: theme.text,
                    backgroundColor: theme.backgroundSelected,
                    borderColor: theme.separator,
                  },
                ]}
                returnKeyType="done"
                autoCapitalize="words"
              />
            </View>
          </View>

          {/* Action Buttons */}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: '#25D366' }]}
              onPress={handleExport}
              disabled={exporting || !packName.trim() || !author.trim()}
              activeOpacity={0.85}>
              {exporting ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <SymbolView name="paperplane.fill" size={18} tintColor="#fff" />
                  <Text style={styles.primaryBtnText}>Export to WhatsApp</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={exporting}
              activeOpacity={0.7}>
              <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 16,
    gap: 12,
  },
  previewImageWrapper: {
    width: 60,
    height: 60,
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    width: 60,
    height: 60,
  },
  animatedBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  animatedBadgeText: {
    color: '#fff',
    fontSize: 8,
    fontWeight: '700',
  },
  previewTextWrapper: {
    flex: 1,
    gap: 2,
  },
  previewLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  previewSublabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  form: {
    gap: 12,
    marginBottom: 18,
  },
  inputGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    borderWidth: 1,
  },
  actions: {
    gap: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 14,
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  cancelBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
