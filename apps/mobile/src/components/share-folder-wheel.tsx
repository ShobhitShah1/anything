import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolateColor,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ChevronRight, Folder as FolderIcon } from 'lucide-react-native';
import type { Folder } from '../shared/types';
import { useCollection } from '../state/collection';
import { haptic as triggerHaptic } from '../utils/haptics';
import { SaveProgress } from './save-progress';
import { type } from '../theme';

export const noFolder = { id: null, name: 'No folder' };
export const MAX_WHEEL_SLOTS = 8;

type Option = Folder | typeof noFolder;

const VIEWBOX_SIZE = 320;
const CENTER = VIEWBOX_SIZE / 2;
const INNER_RADIUS = 70;
const OUTER_RADIUS = 144;
const HOLE_RADIUS = 66;
const LABEL_RADIUS = (INNER_RADIUS + OUTER_RADIUS) / 2;
const HALF_GAP = 1.5;
const POP_SCALE = 1.028;
const LABEL_HEIGHT = 40;
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function point(r: number, angle: number) {
  return { x: CENTER + r * Math.cos(angle), y: CENTER + r * Math.sin(angle) };
}

function wedge(angle: number, span: number) {
  const halfOut = span / 2 - Math.asin(HALF_GAP / OUTER_RADIUS);
  const halfIn = span / 2 - Math.asin(HALF_GAP / INNER_RADIUS);
  const largeArc = halfOut * 2 > Math.PI ? 1 : 0;
  const a = point(OUTER_RADIUS, angle - halfOut);
  const b = point(OUTER_RADIUS, angle + halfOut);
  const c = point(INNER_RADIUS, angle + halfIn);
  const d = point(INNER_RADIUS, angle - halfIn);

  return `M ${a.x} ${a.y} A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${largeArc} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${largeArc} 0 ${d.x} ${d.y} Z`;
}

function slotAtPointer(dx: number, dy: number, count: number, deadZone: number) {
  'worklet';
  if (count <= 0) return -1;
  const dist = Math.hypot(dx, dy);
  if (dist <= deadZone) return -1;
  if (count === 1) return 0;

  const span = (Math.PI * 2) / count;
  const angle = Math.atan2(dy, dx);
  const norm = (((angle + Math.PI / 2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  return Math.floor((norm + span / 2) / span) % count;
}

function WheelSlice({
  slot,
  angle,
  span,
  count,
  size,
  scale,
  labelWidth,
  label,
  expandable,
  isFocused,
  activeSlot,
  activeColor,
  softColor,
  inkColor,
  activeInkColor,
  saving,
  onActivate,
}: {
  slot: number;
  angle: number;
  span: number;
  count: number;
  size: number;
  scale: number;
  labelWidth: number;
  label: string;
  expandable: boolean;
  isFocused: boolean;
  activeSlot: SharedValue<number>;
  activeColor: string;
  softColor: string;
  inkColor: string;
  activeInkColor: string;
  saving: boolean;
  onActivate: () => void;
}) {
  const labelPos = point(LABEL_RADIUS, angle);
  // Keep the horizontal label inside the rim, including on diagonal slices.
  const farY = Math.abs(labelPos.y - CENTER) * scale + (count <= 4 ? 17 : 14.5);
  const rim = OUTER_RADIUS * scale - 3;
  const rimWidth =
    2 * (Math.sqrt(Math.max(0, rim * rim - farY * farY)) - Math.abs(labelPos.x - CENTER) * scale);
  const fittedWidth = Math.min(labelWidth, Math.max(24, rimWidth));
  const roomyLabel = count <= 4 && fittedWidth >= 56;
  const textColor = isFocused ? activeInkColor : inkColor;
  const progress = useDerivedValue(() =>
    withSpring(activeSlot.get() === slot ? 1 : 0, {
      duration: 200,
      dampingRatio: 1,
      reduceMotion: ReduceMotion.System,
    }),
  );
  const sliceStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + (POP_SCALE - 1) * progress.get() }],
  }));
  const highlight = useAnimatedProps(() => ({ opacity: progress.get() }));
  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [inkColor, activeInkColor]),
  }));
  const path = count > 1 ? wedge(angle, span) : undefined;
  const ring = {
    cx: CENTER,
    cy: CENTER,
    r: LABEL_RADIUS,
    fill: 'none',
    strokeWidth: OUTER_RADIUS - INNER_RADIUS,
  };

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { zIndex: isFocused ? 2 : 1 }, sliceStyle]}
    >
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
        importantForAccessibility="no-hide-descendants"
      >
        {count === 1 ? (
          <>
            <Circle {...ring} stroke={softColor} />
            <AnimatedCircle {...ring} stroke={activeColor} animatedProps={highlight} />
          </>
        ) : (
          <>
            <Path d={path} fill={softColor} />
            <AnimatedPath d={path} fill={activeColor} animatedProps={highlight} />
          </>
        )}
      </Svg>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={expandable ? `Open folder ${label}` : label}
        accessibilityState={{ selected: isFocused, disabled: saving }}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'activate' && !saving) onActivate();
        }}
        style={{
          position: 'absolute',
          left: labelPos.x * scale - fittedWidth / 2,
          top: labelPos.y * scale - LABEL_HEIGHT / 2,
          width: fittedWidth,
          height: LABEL_HEIGHT,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          paddingHorizontal: 2,
        }}
      >
        <Animated.Text
          allowFontScaling={false}
          numberOfLines={2}
          ellipsizeMode="tail"
          style={[
            {
              flexShrink: 1,
              textAlign: 'center',
              includeFontPadding: false,
              fontSize: roomyLabel ? 13 : 11.5,
              lineHeight: roomyLabel ? 17 : 14.5,
              fontWeight: '600',
            },
            labelStyle,
          ]}
        >
          {label}
        </Animated.Text>
        {expandable && <ChevronRight size={13} strokeWidth={2.2} color={textColor} />}
      </View>
    </Animated.View>
  );
}

export function FolderWheel({
  options,
  selectedId,
  page = 0,
  size,
  saving,
  childrenByParent,
  parentId,
  onSelect,
  onOpen,
}: {
  options: readonly Option[];
  selectedId: string | null;
  page?: number;
  size: number;
  saving: boolean;
  childrenByParent: Map<string | null, Folder[]>;
  parentId?: string;
  onSelect: (id: string | null) => void;
  onOpen: (id: string | null) => void;
}) {
  const { colors, dark } = useCollection();
  const pageStart = page * MAX_WHEEL_SLOTS;
  const visible = useMemo(
    () => options.slice(pageStart, pageStart + MAX_WHEEL_SLOTS),
    [options, pageStart],
  );
  const count = visible.length;
  const selectedInPage = visible.findIndex((option) => option.id === selectedId);
  const focusSlot = selectedInPage >= 0 ? selectedInPage : 0;
  const activeSlot = useSharedValue(focusSlot);
  const span = count > 0 ? (Math.PI * 2) / count : Math.PI * 2;
  const scale = size / VIEWBOX_SIZE;
  const deadZone = HOLE_RADIUS * scale * 0.72;

  useEffect(() => {
    activeSlot.set(focusSlot);
  }, [activeSlot, focusSlot]);

  const commitSlot = (slot: number, haptic: boolean) => {
    if (slot < 0 || slot >= count) return;
    onSelect(visible[slot].id);
    if (haptic) triggerHaptic.tick();
  };

  const activateSlot = (slot: number) => {
    if (saving || slot < 0 || slot >= count) return;
    activeSlot.set(slot);
    const option = visible[slot];
    const expandable =
      !!option.id && option.id !== parentId && !!childrenByParent.get(option.id)?.length;
    if (slot !== focusSlot) {
      commitSlot(slot, true);
    } else {
      onSelect(option.id);
    }
    if (expandable) {
      onOpen(option.id);
    }
  };

  const pan = Gesture.Pan()
    .enabled(!saving && count > 0)
    .minDistance(6)
    .maxPointers(1)
    .onBegin((event) => {
      const slot = slotAtPointer(event.x - size / 2, event.y - size / 2, count, deadZone);
      if (slot >= 0 && slot !== activeSlot.get()) {
        activeSlot.set(slot);
        scheduleOnRN(commitSlot, slot, true);
      }
    })
    .onUpdate((event) => {
      const slot = slotAtPointer(event.x - size / 2, event.y - size / 2, count, deadZone);
      if (slot >= 0 && slot !== activeSlot.get()) {
        activeSlot.set(slot);
        scheduleOnRN(commitSlot, slot, true);
      }
    });

  const tap = Gesture.Tap()
    .enabled(!saving && count > 0)
    .onEnd((event, success) => {
      if (!success) return;
      const slot = slotAtPointer(event.x - size / 2, event.y - size / 2, count, deadZone);
      if (slot >= 0) {
        scheduleOnRN(activateSlot, slot);
      }
    });

  const gesture = Gesture.Exclusive(pan, tap);
  const activeColor = dark ? colors.aiBlue : colors.accent;
  const activeInkColor = dark ? colors.canvas : colors.paper;
  const labelWidth =
    count <= 2
      ? size * 0.36
      : Math.min(size * 0.31, 2 * LABEL_RADIUS * Math.sin(span / 2) * scale * 0.92);
  const focusedOption = visible[focusSlot] ?? visible[0];
  const globalIndex = focusedOption
    ? Math.max(
        0,
        options.findIndex((o) => o.id === focusedOption.id),
      )
    : 0;
  const holeDiameter = HOLE_RADIUS * 2 * scale;

  return (
    <>
      <View style={{ width: size, height: size, alignSelf: 'center' }}>
        <GestureDetector gesture={gesture}>
          <View style={StyleSheet.absoluteFill} collapsable={false}>
            {visible.map((option, slot) => {
              const angle = -Math.PI / 2 + slot * span;
              const expandable =
                !!option.id && option.id !== parentId && !!childrenByParent.get(option.id)?.length;
              const label = option.id === parentId ? 'This folder' : option.name;

              return (
                <WheelSlice
                  key={`${page}-${option.id ?? 'none'}`}
                  slot={slot}
                  angle={angle}
                  span={span}
                  count={count}
                  size={size}
                  scale={scale}
                  labelWidth={labelWidth}
                  label={label}
                  expandable={expandable}
                  isFocused={focusSlot === slot}
                  activeSlot={activeSlot}
                  activeColor={activeColor}
                  softColor={colors.soft}
                  inkColor={colors.ink}
                  activeInkColor={activeInkColor}
                  saving={saving}
                  onActivate={() => activateSlot(slot)}
                />
              );
            })}
          </View>
        </GestureDetector>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: CENTER * scale - holeDiameter / 2,
            top: CENTER * scale - holeDiameter / 2,
            width: holeDiameter,
            height: holeDiameter,
            borderRadius: holeDiameter / 2,
            backgroundColor: colors.paper,
            borderWidth: 1,
            borderColor: colors.line,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 10,
          }}
        >
          {saving ? (
            <SaveProgress color={activeColor} size={30} />
          ) : (
            <FolderIcon size={24} strokeWidth={1.5} color={colors.muted} />
          )}
          <Text
            allowFontScaling={false}
            style={{ color: colors.muted, fontSize: 10, marginTop: 3 }}
          >
            {globalIndex + 1} / {options.length}
          </Text>
        </View>
      </View>
      {!!focusedOption && (
        <Text
          allowFontScaling={false}
          textBreakStrategy="simple"
          style={{
            ...type.body,
            color: colors.ink,
            fontWeight: '600',
            textAlign: 'center',
            marginHorizontal: 12,
            marginTop: 2,
          }}
        >
          {focusedOption.name}
        </Text>
      )}
    </>
  );
}
