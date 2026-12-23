import { font } from '@/src/theme/fonts';
import TokenIcon from '@/src/components/shared/TokenIcon';

import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';

const LATCH_LOGO = require('@/src/assets/images/logosym.png');
const STELLAR_LOGO = require('@/src/assets/token/stellar.png');

// The receipt is an image people send to others, so it looks the same in
// light and dark mode.
const C = {
  card: '#131313',
  border: 'rgba(255,255,255,0.08)',
  text: '#FFFFFF',
  muted: '#8C8C8C',
  dash: 'rgba(255,255,255,0.14)',
  green: '#8BB101',
  greenSoft: 'rgba(139,177,1,0.16)',
};

export interface ReceiptData {
  direction?: 'sent' | 'received';
  amount: string;
  code: string;
  iconUrl?: string | null;
  fiat?: string | null;
  dateText: string;
  from?: string;
  to?: string;
  fee?: string;
  ledger?: string | number;
  network: string;
  hash?: string;
  explorerUrl?: string;
}

interface Props {
  visible: boolean;
  receipt: ReceiptData;
  /** Plain-text version, sent alongside the image and used where images can't be. */
  message: string;
  onClose: () => void;
}

const short = (value?: string) =>
  value && value.length > 16 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value || '—';

const Row = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={styles.rowValue} numberOfLines={1}>
      {value}
    </Text>
  </View>
);

/** A row of short dashes, like the tear line on a paper receipt. */
const Perforation = () => (
  <View style={styles.perforation}>
    {Array.from({ length: 28 }, (_, i) => (
      <View key={i} style={styles.dash} />
    ))}
  </View>
);

const TransactionReceipt = ({ visible, receipt, message, onClose }: Props) => {
  const cardRef = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  const { direction, amount, code, iconUrl, fiat } = receipt;
  const title =
    direction === 'sent' ? 'Payment sent' : direction === 'received' ? 'Payment received' : 'Payment';
  const sign = direction === 'sent' ? '−' : direction === 'received' ? '+' : '';

  const share = async () => {
    setSharing(true);
    try {
      const url = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      await Share.share({ url, message });
    } catch {
      // Capturing failed: the text receipt still carries every detail.
      await Share.share({ message }).catch(() => {});
    } finally {
      setSharing(false);
    }
  };

  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity
          accessibilityLabel="Close receipt"
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />

        <View ref={cardRef} collapsable={false} style={styles.card}>
          <LinearGradient
            colors={['rgba(139,177,1,0.22)', 'rgba(139,177,1,0)']}
            style={styles.glow}
            pointerEvents="none"
          />

          <View style={styles.brandRow}>
            <View style={styles.brand}>
              <Image source={LATCH_LOGO} contentFit="contain" style={styles.brandLogo} />
              <Text style={styles.brandName}>LATCH</Text>
            </View>
            <Text style={styles.receiptTag}>RECEIPT</Text>
          </View>

          <View style={styles.hero}>
            <View style={styles.badge}>
              <TokenIcon iconUrl={iconUrl} size={48} />
            </View>
            <Text style={styles.title}>{title}</Text>

            <View style={styles.amountRow}>
              <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
                {sign}
                {parseFloat(amount || '0').toLocaleString('en-US', { maximumFractionDigits: 7 })}
              </Text>
              <Text style={styles.code}>{code}</Text>
            </View>
            {fiat ? <Text style={styles.fiat}>{fiat}</Text> : null}
            <Text style={styles.date}>{receipt.dateText}</Text>
          </View>

          <Perforation />

          <View style={styles.rows}>
            <Row label="From" value={short(receipt.from)} />
            <Row label="To" value={short(receipt.to)} />
            <Row label="Network fee" value={receipt.fee || '—'} />
            <Row label="Block" value={receipt.ledger != null ? String(receipt.ledger) : '—'} />
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Network</Text>
              <View style={styles.network}>
                <Image source={STELLAR_LOGO} contentFit="contain" style={styles.networkLogo} />
                <Text style={styles.rowValue}>{receipt.network}</Text>
              </View>
            </View>
          </View>

          {receipt.hash && receipt.explorerUrl ? (
            <>
              <Perforation />
              <View style={styles.verify}>
                <View style={styles.qr}>
                  <QRCode value={receipt.explorerUrl} size={64} color="#000" backgroundColor="#FFF" />
                </View>
                <View style={styles.verifyText}>
                  <Text style={styles.rowLabel}>Transaction hash</Text>
                  <Text style={styles.hash} numberOfLines={2}>
                    {receipt.hash}
                  </Text>
                  <Text style={styles.verifyHint}>Scan to verify on Stellar Expert</Text>
                </View>
              </View>
            </>
          ) : null}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Close"
            activeOpacity={0.8}
            onPress={onClose}
            style={[styles.button, styles.secondary]}
          >
            <Text style={[styles.buttonText, { color: C.text }]}>Close</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Share receipt"
            activeOpacity={0.8}
            disabled={sharing}
            onPress={share}
            style={[styles.button, styles.primary]}
          >
            {sharing ? (
              <ActivityIndicator color="#000" />
            ) : (
              <>
                <Ionicons name="share-outline" size={18} color="#000" />
                <Text style={styles.buttonText}>Share</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 20,
  },
  card: {
    backgroundColor: C.card,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 24,
    overflow: 'hidden',
  },
  glow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 200,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandLogo: {
    width: 22,
    height: 22,
  },
  brandName: {
    color: C.text,
    fontSize: 14,
    letterSpacing: 2,
    ...font('bold'),
  },
  receiptTag: {
    color: C.muted,
    fontSize: 11,
    letterSpacing: 1.6,
    ...font('medium'),
  },
  hero: {
    alignItems: 'center',
    marginTop: 28,
    marginBottom: 22,
  },
  badge: {
    borderRadius: 30,
    borderWidth: 4,
    borderColor: C.greenSoft,
  },
  title: {
    color: C.muted,
    fontSize: 14,
    marginTop: 10,
    ...font('medium'),
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    maxWidth: '100%',
  },
  amount: {
    color: C.text,
    fontSize: 40,
    letterSpacing: -1,
    flexShrink: 1,
    ...font('semibold'),
  },
  code: {
    color: C.text,
    fontSize: 16,
    marginTop: 10,
    ...font('semibold'),
  },
  fiat: {
    color: C.muted,
    fontSize: 15,
    marginTop: 2,
  },
  date: {
    color: C.muted,
    fontSize: 12,
    marginTop: 10,
    ...font('regular'),
  },
  perforation: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  dash: {
    width: 6,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: C.dash,
  },
  rows: {
    paddingVertical: 14,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  rowLabel: {
    color: C.muted,
    fontSize: 13,
    ...font('regular'),
  },
  rowValue: {
    color: C.text,
    fontSize: 13,
    flexShrink: 1,
    textAlign: 'right',
    ...font('medium'),
  },
  network: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  networkLogo: {
    width: 16,
    height: 16,
    borderRadius: 4,
  },
  verify: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 16,
  },
  qr: {
    backgroundColor: '#FFF',
    borderRadius: 10,
    padding: 6,
  },
  verifyText: {
    flex: 1,
    gap: 3,
  },
  hash: {
    color: C.text,
    fontSize: 11,
    lineHeight: 15,
    ...font('medium'),
  },
  verifyHint: {
    color: C.green,
    fontSize: 11,
    ...font('medium'),
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primary: {
    backgroundColor: '#FFFFFF',
  },
  secondary: {
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  buttonText: {
    color: '#000',
    fontSize: 16,
    ...font('semibold'),
  },
});

export default TransactionReceipt;
