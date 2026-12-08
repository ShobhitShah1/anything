export function captureFrame(
  collapsedHeight: number,
  fullHeight: number,
  keyboardHeight: number,
  bottomInset: number,
  keyboardProgress: number,
  reveal: number,
  scrollOffset: number,
) {
  'worklet';

  const editorHeight = Math.max(58, fullHeight + keyboardHeight);
  const windowHeight = Math.max(collapsedHeight, editorHeight);
  const height = collapsedHeight + (editorHeight - collapsedHeight) * reveal;

  return {
    editorHeight,
    windowHeight,
    revealOffset: windowHeight - height,
    paddingBottom: bottomInset * (1 - keyboardProgress),
    translateY: keyboardHeight + scrollOffset,
  };
}
