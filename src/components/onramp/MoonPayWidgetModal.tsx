import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { WebViewOpenWindowEvent } from 'react-native-webview/lib/WebViewTypes';

import Box from '@/src/components/shared/Box';
import { Theme } from '@/src/theme/theme';

interface Props {
  /** The signed widget link from latch-api. Null hides the modal. */
  url: string | null;
  /** The user tapped close. Hide the modal by clearing `url`. */
  onClose: () => void;
  /**
   * The modal has finished sliding away (iOS). Anything presented underneath it
   * should only be dismissed from here, not alongside `onClose`: dismissing a
   * native modal while the one above it is still animating out leaves a black
   * screen behind.
   */
  onDismiss?: () => void;
}

// Pop-ups the widget opens (help pages, an open-banking provider) go to an
// in-app Safari view stacked over the widget, so closing them lands back on
// the purchase rather than replacing it.
const openPopup = (event: WebViewOpenWindowEvent) => {
  const { targetUrl } = event.nativeEvent;
  if (!/^https:\/\//i.test(targetUrl)) return;
  WebBrowser.openBrowserAsync(targetUrl, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
  }).catch(() => {});
};

/**
 * MoonPay's widget, presented the way their go-live checklist asks for on iOS:
 * a fullscreen modal holding a WKWebView, with no browser chrome, Apple Pay
 * enabled, and camera and inline media allowed for KYC.
 *
 * Not SFSafariViewController: it routes through iCloud Private Relay when the
 * user has it on, so the IP MoonPay sees no longer matches the
 * `allowedIpAddress` latch-api signed into the link, and the widget refuses it.
 * A WKWebView in the app's own process uses the app's network path.
 *
 * iOS only. On Android the widget opens in a Custom Tab (see BuyXLMSheet),
 * because Android WebView supports neither Google Pay nor Google sign-in.
 */
const MoonPayWidgetModal = ({ url, onClose, onDismiss }: Props) => {
  const theme = useTheme<Theme>();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={url !== null}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <Box flex={1} backgroundColor="mainBackground" style={{ paddingTop: insets.top }}>
        {/* Only a way out. No URL, back or forward: the widget is the whole
            screen, as MoonPay requires. */}
        <Box flexDirection="row" justifyContent="flex-end" px="m" py="s">
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close MoonPay"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={24} color={theme.colors.textPrimary} />
          </TouchableOpacity>
        </Box>

        {url !== null && (
          <WebView
            // Loaded exactly as latch-api returned it: the signature covers the
            // query string, so any change invalidates it.
            source={{ uri: url }}
            style={styles.webview}
            // Apple Pay inside a WKWebView. WebKit turns off script injection
            // and postMessage for a page with this set, which this screen
            // doesn't use.
            enableApplePay
            // KYC: document and selfie capture run in the page.
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            // iOS still shows its own camera prompt (NSCameraUsageDescription);
            // skip WebKit's second, per-site prompt on top of it.
            mediaCapturePermissionGrantType="grant"
            javaScriptCanOpenWindowsAutomatically
            onOpenWindow={openPopup}
            // A stray back-swipe would leave the widget mid-checkout.
            allowsBackForwardNavigationGestures={false}
            startInLoadingState
            renderLoading={() => (
              <Box
                style={StyleSheet.absoluteFill}
                justifyContent="center"
                alignItems="center"
                backgroundColor="mainBackground"
              >
                <ActivityIndicator color={theme.colors.textPrimary} />
              </Box>
            )}
          />
        )}
      </Box>
    </Modal>
  );
};

const styles = StyleSheet.create({
  webview: { flex: 1 },
});

export default MoonPayWidgetModal;
