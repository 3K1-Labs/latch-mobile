import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@shopify/restyle';
import React from 'react';
import { ActivityIndicator } from 'react-native';

import Box from '@/src/components/shared/Box';
import Text from '@/src/components/shared/Text';
import { font } from '@/src/theme/fonts';
import { Theme } from '@/src/theme/theme';

export type StepStatus = 'done' | 'active' | 'pending' | 'error';

export interface DeployStep {
  label: string;
  status: StepStatus;
  caption?: string;
}

interface Props {
  steps: DeployStep[];
  reduceMotion?: boolean;
}

const INDICATOR = 24;

const StepIndicator = ({
  status,
  reduceMotion,
}: {
  status: StepStatus;
  reduceMotion?: boolean;
}) => {
  const theme = useTheme<Theme>();

  if (status === 'done') {
    return (
      <Box
        width={INDICATOR}
        height={INDICATOR}
        borderRadius={INDICATOR / 2}
        backgroundColor="timelineDone"
        justifyContent="center"
        alignItems="center"
      >
        <Ionicons name="checkmark" size={15} color={theme.colors.timelineDoneIcon} />
      </Box>
    );
  }

  if (status === 'error') {
    return (
      <Box
        width={INDICATOR}
        height={INDICATOR}
        borderRadius={INDICATOR / 2}
        backgroundColor="danger900"
        justifyContent="center"
        alignItems="center"
      >
        <Ionicons name="close" size={15} color={theme.colors.textWhite} />
      </Box>
    );
  }

  if (status === 'active') {
    return (
      <Box width={INDICATOR} height={INDICATOR} justifyContent="center" alignItems="center">
        {reduceMotion ? (
          <Box width={10} height={10} borderRadius={5} backgroundColor="textPrimary" />
        ) : (
          <ActivityIndicator size="small" color={theme.colors.textPrimary} />
        )}
      </Box>
    );
  }

  return (
    <Box
      width={INDICATOR}
      height={INDICATOR}
      borderRadius={INDICATOR / 2}
      borderWidth={2}
      borderColor="inputOutline"
    />
  );
};

/**
 * Setup progress as a vertical timeline: a mark per step, joined by a line
 * that fills in as each step finishes.
 */
const DeployTimeline = ({ steps, reduceMotion }: Props) => (
  <Box>
    {steps.map((step, index) => {
      const isLast = index === steps.length - 1;
      return (
        <Box
          key={step.label}
          flexDirection="row"
          accessible
          accessibilityLabel={`${step.label}${step.caption ? `. ${step.caption}` : ''}`}
          accessibilityState={{ busy: step.status === 'active', checked: step.status === 'done' }}
        >
          <Box alignItems="center" width={INDICATOR}>
            <StepIndicator status={step.status} reduceMotion={reduceMotion} />
            {!isLast && (
              <Box
                flex={1}
                width={2}
                borderRadius={1}
                style={{ marginVertical: 4, minHeight: 16 }}
                backgroundColor={step.status === 'done' ? 'timelineDone' : 'inputOutline'}
              />
            )}
          </Box>

          <Box flex={1} marginLeft="m" style={{ paddingBottom: isLast ? 0 : 20, gap: 2 }}>
            <Text
              variant="p6"
              lineHeight={24}
              letterSpacing={0}
              {...font('medium')}
              color={step.status === 'pending' ? 'textSubheading' : 'textPrimary'}
            >
              {step.label}
            </Text>
            {step.caption ? (
              <Text variant="p7" lineHeight={20} letterSpacing={0} color="textSubheading">
                {step.caption}
              </Text>
            ) : null}
          </Box>
        </Box>
      );
    })}
  </Box>
);

export default DeployTimeline;
