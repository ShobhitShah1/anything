import { Text, View } from 'react-native';
import { ChevronDown, type LucideIcon } from 'lucide-react-native';
import { useCollection } from '../state/collection';
import { ActionMenu } from './action-menu';

export function ChoiceMenu<T extends string>({
  label,
  value,
  options,
  onSelect,
  icon: Icon,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onSelect: (value: T) => void;
  icon?: LucideIcon;
}) {
  const { colors } = useCollection();
  const selected = options.find((option) => option.value === value);

  return (
    <ActionMenu
      actions={options.map((option) => ({
        id: option.value,
        title: option.label,
        selected: option.value === value,
      }))}
      onSelect={(id) => {
        const option = options.find((entry) => entry.value === id);

        if (option) onSelect(option.value);
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label || ''}`}
        accessibilityHint="Opens choices"
        style={{
          minHeight: 44,
          paddingHorizontal: 4,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 9,
        }}
      >
        {Icon && <Icon size={17} strokeWidth={1.6} color={colors.muted} />}
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={{ fontSize: 15, color: colors.ink, flexShrink: 1 }}
        >
          {selected?.label}
        </Text>
        <ChevronDown size={13} color={colors.muted} />
      </View>
    </ActionMenu>
  );
}
