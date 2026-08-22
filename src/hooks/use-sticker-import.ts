import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Alert, Linking } from 'react-native';
import { useCallback, useState } from 'react';
import { useRouter } from 'expo-router';

/**
 * Picks a photo from the library and routes into the editor.
 * Cancellation is silent (user-initiated); a permanently denied photo
 * permission surfaces an actionable alert. Images are only read locally.
 */
export function useStickerImport() {
  const router = useRouter();
  const [isPicking, setIsPicking] = useState(false);

  const pickAndEdit = useCallback(async () => {
    if (isPicking) {
      return;
    }
    setIsPicking(true);
    try {
      const existing = await ImagePicker.getMediaLibraryPermissionsAsync();
      if (!existing.granted && !existing.canAskAgain) {
        Alert.alert(
          'Photos Access Is Off',
          'Stickify needs access to your photos to turn them into stickers. You can enable it in Settings.',
          [
            { text: 'Not Now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 1,
        exif: false,
      });

      if (result.canceled) {
        return;
      }

      const asset = result.assets[0];
      if (!asset?.uri) {
        return;
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.push({ pathname: '/editor', params: { uri: asset.uri } });
    } finally {
      setIsPicking(false);
    }
  }, [isPicking, router]);

  return { pickAndEdit, isPicking };
}
