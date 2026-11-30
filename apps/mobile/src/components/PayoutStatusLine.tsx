import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react-native';
import { Text } from './AppText';
import { theme } from '../theme';
import { fontFamilies } from '../theme/typography';
import { payoutLine } from '../utils/payoutRelease';
import type { PayoutInfo, PayoutLine } from '../utils/payoutRelease';

const TONE: Record<PayoutLine['tone'], { color: string; background: string; border: string; Icon: typeof Clock }> = {
  warning: { color: theme.colors.warning, background: theme.colors.warningLight, border: theme.colors.warningBorder, Icon: Clock },
  success: { color: theme.colors.success, background: theme.colors.successLight, border: theme.colors.successLight, Icon: CheckCircle2 },
  danger: { color: theme.colors.danger, background: theme.colors.dangerLight, border: theme.colors.dangerBorder, Icon: AlertTriangle },
};

/** Shows where the money of an order is, with a live countdown while it is held in escrow. */
export function PayoutStatusLine({ type, escrowStatus, unlockAt, netPayout, payoutCode }: PayoutInfo) {
  const [now, setNow] = useState(() => new Date());
  const line = payoutLine({ type, escrowStatus, unlockAt, netPayout, payoutCode }, now);
  const ticking = Boolean(line?.ticking);

  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  // A refreshed order must not be judged against an old clock.
  useEffect(() => setNow(new Date()), [escrowStatus, unlockAt]);

  if (!line) return null;
  const { color, background, border, Icon } = TONE[line.tone];

  return (
    <View style={[styles.row, { backgroundColor: background, borderColor: border }]} accessibilityRole="text">
      <Icon size={14} color={color} />
      <Text style={[styles.text, { color }]}>{line.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: theme.radii.md,
    borderWidth: 1,
    marginTop: 8,
  },
  text: {
    flex: 1,
    fontSize: theme.typography.sizes.xs,
    fontFamily: fontFamilies.bold,
  },
});
