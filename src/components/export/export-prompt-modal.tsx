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

type ExportPromptModalProps = {
  visible: boolean;
  stickerUri: string | null;
  isAnimated?: boolean;
  onExportWhatsApp: (packName: string, authorName: string) => Promise<void> | void;
  onSaveInApp: () => void;
  onSavePhotos?: () => Promise<void> | void;
  onClose: () => void;
};

export function ExportPromptModal({
  visible,
  stickerUri,
  isAnimated = false,
  onExportWhatsApp,
  onSaveInApp,
  onSavePhotos,
  onClose,
}: ExportPromptModalProps) {
  const theme = useTheme();
  const [isConfiguringWhatsApp, setIsConfiguringWhatsApp] = useState(false);
  const [packName, setPackName] = useState('My Stickers');
  const [authorName, setAuthorName] = useState('Stickify');
  const [exportingWhatsApp, setExportingWhatsApp] = useState(false);
  const [savingPhotos, setSavingPhotos] = useState(false);
  const [photoSaved, setPhotoSaved] = useState(false);

  const handleWhatsApp = async () => {
    try {
      setExportingWhatsApp(true);
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const finalPackName = packName.trim() || 'My Stickers';
      const finalAuthor = authorName.trim() || 'Stickify';
      await onExportWhatsApp(finalPackName, finalAuthor);
    } finally {
      setExportingWhatsApp(false);
    }
  };

  const handleSaveInApp = async () => {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaveInApp();
  };

  const handleSavePhotos = async () => {
    if (!onSavePhotos) return;
    try {
      setSavingPhotos(true);
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await onSavePhotos();
      setPhotoSaved(true);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setSavingPhotos(false);
    }
  };

  const handleClose = () => {
    setIsConfiguringWhatsApp(false);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.separator }]}>
          {isConfiguringWhatsApp ? (
            /* WhatsApp Pack Info View */
            <>
              <View style={styles.header}>
                <TouchableOpacity
                  onPress={() => setIsConfiguringWhatsApp(false)}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  style={styles.backBtn}>
                  <SymbolView name="chevron.left" size={20} tintColor={theme.tint} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { color: theme.text }]}>WhatsApp Details</Text>
                  <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                    Set a pack name & author for WhatsApp
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={handleClose}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  style={styles.closeBtn}>
                  <SymbolView name="xmark.circle.fill" size={24} tintColor={theme.textSecondary} />
                </TouchableOpacity>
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
                    value={authorName}
                    onChangeText={setAuthorName}
                    placeholder="e.g., Stickify"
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
                  onPress={handleWhatsApp}
                  disabled={exportingWhatsApp || !packName.trim() || !authorName.trim()}
                  activeOpacity={0.85}>
                  {exportingWhatsApp ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <>
                      <SymbolView name="paperplane.fill" size={18} tintColor="#fff" />
                      <Text style={styles.primaryBtnText}>Export to WhatsApp</Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.textBtn}
                  onPress={() => setIsConfiguringWhatsApp(false)}
                  disabled={exportingWhatsApp}
                  activeOpacity={0.7}>
                  <Text style={[styles.textBtnText, { color: theme.textSecondary }]}>Back</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            /* Initial Ready View */
            <>
              {/* Header */}
              <View style={styles.header}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { color: theme.text }]}>Sticker Ready!</Text>
                  <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                    {isAnimated ? 'Animated Video Sticker' : 'Transparent Photo Sticker'}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={handleClose}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  style={styles.closeBtn}>
                  <SymbolView name="xmark.circle.fill" size={24} tintColor={theme.textSecondary} />
                </TouchableOpacity>
              </View>

              {/* Sticker Preview */}
              <View style={[styles.previewContainer, { backgroundColor: theme.backgroundSelected }]}>
                {stickerUri ? (
                  <Image source={{ uri: stickerUri }} style={styles.previewImage} contentFit="contain" />
                ) : (
                  <ActivityIndicator color={theme.tint} />
                )}
                {isAnimated && (
                  <View style={styles.animatedBadge}>
                    <SymbolView name="play.fill" size={10} tintColor="#fff" />
                    <Text style={styles.animatedBadgeText}>30 FPS Animated</Text>
                  </View>
                )}
              </View>

              {/* Action Buttons */}
              <View style={styles.actions}>
                {/* Primary: Export to WhatsApp */}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: '#25D366' }]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setIsConfiguringWhatsApp(true);
                  }}
                  activeOpacity={0.85}>
                  <SymbolView name="paperplane.fill" size={18} tintColor="#fff" />
                  <Text style={styles.primaryBtnText}>Export to WhatsApp</Text>
                </TouchableOpacity>

                {/* Secondary: Save in Stickify */}
                <TouchableOpacity
                  style={[styles.secondaryBtn, { backgroundColor: theme.backgroundSelected, borderColor: theme.separator }]}
                  onPress={handleSaveInApp}
                  activeOpacity={0.8}>
                  <SymbolView name="square.stack.fill" size={18} tintColor={theme.tint} />
                  <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Save in Stickify</Text>
                </TouchableOpacity>

                {/* Optional: Save to Photos */}
                {onSavePhotos && (
                  <TouchableOpacity
                    style={styles.textBtn}
                    onPress={handleSavePhotos}
                    disabled={savingPhotos || photoSaved}
                    activeOpacity={0.7}>
                    {savingPhotos ? (
                      <ActivityIndicator size="small" color={theme.textSecondary} />
                    ) : (
                      <Text style={[styles.textBtnText, { color: photoSaved ? '#34C759' : theme.textSecondary }]}>
                        {photoSaved ? '✓ Saved to Photos' : 'Also save to Photos'}
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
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
    padding: 24,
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
    alignItems: 'center',
    marginBottom: 16,
    gap: 8,
  },
  backBtn: {
    padding: 4,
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
  previewContainer: {
    width: '100%',
    height: 180,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    position: 'relative',
    overflow: 'hidden',
  },
  previewImage: {
    width: 150,
    height: 150,
  },
  animatedBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  animatedBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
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
    gap: 10,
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
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  textBtn: {
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBtnText: {
    fontSize: 13,
    fontWeight: '500',
  },
});
