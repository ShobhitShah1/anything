import type { ComponentProps, ReactNode } from 'react';
import { Text, type TextStyle } from 'react-native';
import { splitHighlightSegments } from '../utils/search';

export function getHighlightStyle(dark: boolean): { backgroundColor: string; color: string } {
  return dark
    ? {
        backgroundColor: '#564316',
        color: '#fce9a6',
      }
    : {
        backgroundColor: '#fae69c',
        color: '#1b1d22',
      };
}

export function renderHighlightedTextNodes(
  text: string,
  terms: readonly string[] | undefined,
  dark: boolean,
  highlightStyle?: TextStyle,
): string | ReactNode[] {
  if (!terms?.length || !text) return text;

  const segments = splitHighlightSegments(text, terms);
  if (segments.length === 1 && !segments[0].highlighted) return text;

  const markStyle = highlightStyle ?? getHighlightStyle(dark);

  return segments.map((segment, index) =>
    segment.highlighted ? (
      <Text key={index} allowFontScaling={false} style={markStyle}>
        {segment.text}
      </Text>
    ) : (
      segment.text
    ),
  );
}

export function HighlightedText({
  text,
  terms,
  dark,
  highlightStyle,
  style,
  ...props
}: Omit<ComponentProps<typeof Text>, 'children'> & {
  text: string;
  terms?: readonly string[];
  dark: boolean;
  highlightStyle?: TextStyle;
}) {
  return (
    <Text allowFontScaling={false} style={style} {...props}>
      {renderHighlightedTextNodes(text, terms, dark, highlightStyle)}
    </Text>
  );
}
