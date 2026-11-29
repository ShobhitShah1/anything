import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check } from 'lucide-react-native';
import { useCollection } from '../state/collection';
import { radius } from '../theme';

export type ActionMenuItem = {
  id: string;
  title: string;
  selected?: boolean;
  destructive?: boolean;
};

const MENU_WIDTH = 212;
const ITEM_HEIGHT = 46;

export function ActionMenu({
  actions,
  onSelect,
  style,
  children,
}: {
  actions: ActionMenuItem[];
  onSelect: (id: string) => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors, dark } = useCollection();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const triggerRef = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const openMenu = () => {
    if (!triggerRef.current) {
      setAnchor({ x: 16, y: insets.top + 64, w: 44, h: 44 });

      return;
    }

    triggerRef.current.measureInWindow((x, y, w, h) => {
      setAnchor({ x, y, w, h });
    });
  };

  const closeMenu = () => setAnchor(null);

  const estimatedHeight = actions.length * ITEM_HEIGHT + 12;
  const left = anchor
    ? Math.max(12, Math.min(anchor.x + anchor.w - MENU_WIDTH, width - MENU_WIDTH - 12))
    : 12;
  const preferBelow = anchor
    ? anchor.y + anchor.h + estimatedHeight + 12 <= height - insets.bottom
    : true;
  const top = anchor
    ? preferBelow
      ? Math.max(insets.top + 8, anchor.y + anchor.h + 6)
      : Math.max(insets.top + 8, anchor.y - estimatedHeight - 6)
    : insets.top + 64;

  return (
    <>
      <View ref={triggerRef} collapsable={false} style={style}>
        <Pressable onPress={openMenu}>{children}</Pressable>
      </View>
      <Modal
        accessibilityViewIsModal
        animationType="fade"
        onRequestClose={closeMenu}
        presentationStyle="overFullScreen"
        statusBarTranslucent
        transparent
        visible={anchor !== null}
      >
        <View style={{ flex: 1 }}>
          <Pressable
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onPress={closeMenu}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: dark ? 'rgba(0,0,0,0.28)' : 'rgba(24,24,28,0.1)' },
            ]}
          />
          <View
            style={{
              position: 'absolute',
              top,
              left,
              width: MENU_WIDTH,
              paddingVertical: 6,
              borderRadius: radius.group,
              borderCurve: 'continuous',
              backgroundColor: colors.paper,
              borderWidth: 0.5,
              borderColor: colors.line,
              shadowColor: '#000',
              shadowOpacity: dark ? 0.45 : 0.14,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 8 },
              elevation: 8,
            }}
          >
            {actions.map((action, index) => (
              <Pressable
                key={action.id}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: action.selected }}
                onPress={() => {
                  closeMenu();
                  onSelect(action.id);
                }}
                style={({ pressed }) => ({
                  minHeight: ITEM_HEIGHT,
                  paddingHorizontal: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  backgroundColor: pressed ? colors.soft : 'transparent',
                  borderTopWidth: index > 0 ? 0.5 : 0,
                  borderTopColor: colors.line,
                })}
              >
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontSize: 15,
                    fontWeight: action.selected ? '600' : '400',
                    color: action.destructive ? colors.danger : colors.ink,
                  }}
                >
                  {action.title}
                </Text>
                {action.selected && <Check size={16} color={colors.accent} strokeWidth={2.2} />}
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </>
  );
}
