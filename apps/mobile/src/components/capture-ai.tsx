import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { ArrowDown, ArrowUp, ArrowUpRight, X } from 'lucide-react-native';
import Animated, { FadeIn, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { aiClient, getAiAccess, type AiAccess } from '../services/ai';
import { useCollection } from '../state/collection';
import { fonts, radius, type } from '../theme';
import { AiEditorLight } from './ai-editor-light';
import { BottomSheet } from './bottom-sheet';
import { MarkdownContent } from './markdown-content';
import { Field, IconButton } from './ui';
import { visibleErrorMessage } from '../utils/user-error';

export const captureActionsStyle = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 4,
    minHeight: 44,
  },
}).row;

export function CaptureAi({
  actions,
  onInsert,
  disabled,
}: {
  actions: ReactNode;
  onInsert: (text: string) => void;
  disabled: boolean;
}) {
  const { colors, user } = useCollection();
  const focused = useIsFocused();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState('');
  const [working, setWorking] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [status, setStatus] = useState<{ uid: string; access?: AiAccess; failed?: boolean }>();
  const request = useRef<AbortController | null>(null);
  const usageRequest = useRef<AbortController | null>(null);
  const uid = user?.uid;
  const current = uid && status?.uid === uid ? status : undefined;
  const access = current?.access;

  const loadUsage = useCallback(() => {
    if (!uid) return;

    usageRequest.current?.abort();
    const controller = new AbortController();

    usageRequest.current = controller;
    void getAiAccess(controller.signal).then(
      (access) => {
        if (!controller.signal.aborted) setStatus({ uid, access });
      },
      () => {
        if (!controller.signal.aborted) setStatus({ uid, failed: true });
      },
    );
  }, [uid]);

  useFocusEffect(
    useCallback(() => {
      loadUsage();

      return () => {
        usageRequest.current?.abort();
        request.current?.abort();
        request.current = null;
        setWorking(false);
      };
    }, [loadUsage]),
  );

  const generate = async () => {
    if (!access?.remaining || !prompt.trim() || request.current || disabled) return;

    const controller = new AbortController();

    request.current = controller;
    setWorking(true);
    setEditingPrompt(false);
    setGenerationError('');
    setResult('');
    Keyboard.dismiss();
    try {
      const answer = await aiClient().chat(
        [{ role: 'user', content: prompt.trim() }],
        false,
        AbortSignal.any([controller.signal, AbortSignal.timeout(85_000)]),
        (content) => {
          if (request.current === controller) setResult(content);
        },
      );

      if (request.current === controller) {
        setResult(answer.content);
        if (answer.truncated) setGenerationError('Response reached the length limit.');
      }
    } catch (error) {
      if (request.current === controller)
        setGenerationError(visibleErrorMessage(error, 'Could not generate a draft.'));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setWorking(false);
        setStatus(undefined);
        loadUsage();
      }
    }
  };

  const usage = access
    ? access.paid
      ? `${access.remaining} of ${access.limit} left this month`
      : `${access.remaining} of ${access.limit} free responses left`
    : current?.failed
      ? 'Usage unavailable'
      : uid
        ? 'Checking usage…'
        : '3 free responses with sign-in';
  const canGenerate = Boolean(access?.remaining);
  const hasResult = Boolean(result) && !working;
  const showDraft = working || (hasResult && !editingPrompt);
  const showUpgrade = !uid || (!!access && !access.paid);
  const close = () => {
    Keyboard.dismiss();
    setOpen(false);
  };
  const upgrade = () => {
    close();
    router.push(uid ? '/subscription' : '/settings');
  };
  const insert = () => {
    onInsert(result);
    setResult('');
    setPrompt('');
    setGenerationError('');
    setEditingPrompt(false);
    close();
  };
  const retryUsage = () => {
    setStatus(undefined);
    loadUsage();
  };

  return (
    <View>
      <View style={captureActionsStyle}>
        {actions}
        <View style={{ flex: 1 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`AI Draft. Anything Pro. ${usage}`}
          accessibilityState={{ expanded: open, disabled }}
          disabled={disabled}
          onPress={() => {
            Keyboard.dismiss();
            setOpen(true);
          }}
          style={({ pressed }) => ({
            minHeight: 44,
            justifyContent: 'center',
            paddingHorizontal: 5,
            opacity: disabled ? 0.45 : pressed ? 0.65 : 1,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text
              allowFontScaling={false}
              style={{ ...type.caption, color: colors.accent, fontWeight: '700' }}
            >
              AI
            </Text>
            <Text
              allowFontScaling={false}
              numberOfLines={1}
              style={{
                fontFamily: fonts.editorial,
                fontSize: 21,
                lineHeight: 25,
                color: colors.ink,
                fontStyle: 'italic',
              }}
            >
              Draft
            </Text>
            <Text
              allowFontScaling={false}
              style={{
                fontSize: 10,
                lineHeight: 15,
                color: colors.accent,
                fontWeight: '700',
                letterSpacing: 0.8,
              }}
            >
              PRO
            </Text>
          </View>
          <DraftUnderline active={focused && !disabled && !open} />
        </Pressable>
      </View>

      <BottomSheet
        floating
        open={open && !disabled}
        onDismiss={close}
        keyboardAvoiding
        padding={{ left: 20, right: 20, top: 12, bottom: 18 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0, flexShrink: 1 }}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Text
              allowFontScaling={false}
              accessibilityRole="header"
              style={{ ...type.small, color: colors.ink, fontWeight: '700', letterSpacing: 0.3 }}
            >
              AI Draft
            </Text>
            <IconButton label="Close AI draft" icon={X} width={44} iconSize={17} onPress={close} />
          </View>

          <View style={{ minHeight: 146, paddingTop: 6, paddingBottom: 14 }}>
            {showDraft ? (
              <Animated.View
                entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)}
                style={{ gap: 8 }}
              >
                <Text
                  allowFontScaling={false}
                  accessibilityLiveRegion="polite"
                  style={{ ...type.caption, color: colors.accent }}
                >
                  {working ? (result ? 'Writing your draft…' : 'Getting started…') : 'Preview'}
                </Text>
                {result ? (
                  <MarkdownContent text={result} streaming={working} />
                ) : (
                  <Text
                    allowFontScaling={false}
                    numberOfLines={3}
                    style={{ ...type.body, color: colors.muted }}
                  >
                    {prompt}
                  </Text>
                )}
              </Animated.View>
            ) : (
              <View style={{ gap: 8 }}>
                <Text
                  allowFontScaling={false}
                  style={{
                    fontFamily: fonts.editorial,
                    fontSize: 30,
                    lineHeight: 35,
                    letterSpacing: -0.8,
                    color: colors.ink,
                  }}
                >
                  {canGenerate
                    ? 'What should AI write?'
                    : current?.failed
                      ? 'Can’t load your usage'
                      : access?.paid && !access.remaining
                        ? 'Monthly limit reached'
                        : access && !access.remaining
                          ? 'You’ve used your free drafts'
                          : !uid
                            ? 'Try AI Draft'
                            : 'Checking your allowance…'}
                </Text>
                {canGenerate ? (
                  <Field
                    accessibilityLabel="AI prompt"
                    placeholder="Describe the draft you want…"
                    value={prompt}
                    onChangeText={setPrompt}
                    maxLength={8000}
                    multiline
                    style={{
                      minHeight: 82,
                      maxHeight: 156,
                      backgroundColor: 'transparent',
                      paddingHorizontal: 0,
                      paddingVertical: 5,
                      textAlignVertical: 'top',
                    }}
                  />
                ) : showUpgrade ? (
                  <Text allowFontScaling={false} style={{ ...type.body, color: colors.muted }}>
                    {uid
                      ? 'Anything Pro includes 100 AI drafts each month.'
                      : 'Sign in for three free drafts. Pro includes 100 each month.'}
                  </Text>
                ) : access?.paid ? (
                  <Text allowFontScaling={false} style={{ ...type.body, color: colors.muted }}>
                    Your allowance resets on the first of each month (UTC).
                  </Text>
                ) : null}
              </View>
            )}
            {!!generationError && !working && (
              <Text
                allowFontScaling={false}
                accessibilityLiveRegion="polite"
                style={{ ...type.small, color: colors.danger }}
              >
                {generationError}
              </Text>
            )}
          </View>

          <View
            pointerEvents="none"
            style={{ height: 4, overflow: 'hidden', borderRadius: 2, backgroundColor: colors.line }}
          >
            <AiEditorLight compact active={open && focused && !disabled} working />
          </View>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: 8,
              paddingVertical: 12,
            }}
          >
            <Text allowFontScaling={false} style={{ ...type.caption, color: colors.muted }}>
              {access?.paid ? 'PRO · MONTHLY' : access || !uid ? 'FREE TRIAL' : 'AI USAGE'}
            </Text>
            <Text
              allowFontScaling={false}
              accessibilityLiveRegion="polite"
              style={{ ...type.caption, color: colors.ink, fontVariant: ['tabular-nums'] }}
            >
              {access ? `${access.remaining} / ${access.limit} left` : usage}
            </Text>
          </View>

          {showDraft && hasResult ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <AiLink label="Edit prompt" onPress={() => setEditingPrompt(true)} />
              <DraftAction label="Add to draft" icon={ArrowDown} onPress={insert} />
            </View>
          ) : !working && (canGenerate || showUpgrade || current?.failed) ? (
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              {hasResult ? (
                <AiLink label="View draft" onPress={() => setEditingPrompt(false)} />
              ) : canGenerate && showUpgrade ? (
                <AiLink label="Explore Pro" onPress={upgrade} />
              ) : (
                <View />
              )}
              {canGenerate ? (
                <DraftAction
                  label={hasResult ? 'Draft again' : 'Generate draft'}
                  icon={ArrowUp}
                  disabled={!prompt.trim()}
                  onPress={() => void generate()}
                />
              ) : showUpgrade ? (
                <DraftAction
                  label={uid ? 'Explore Pro' : 'Sign in to try AI'}
                  icon={ArrowUpRight}
                  onPress={upgrade}
                />
              ) : (
                <DraftAction label="Retry usage" icon={ArrowUpRight} onPress={retryUsage} />
              )}
            </View>
          ) : null}
        </ScrollView>
      </BottomSheet>
    </View>
  );
}

function DraftUnderline({ active }: { active: boolean }) {
  const { colors } = useCollection();
  const id = useId().replace(/:/g, '');
  const reduced = useReducedMotion();

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        height: 3,
        marginTop: 2,
        opacity: 0.8,
        animationName:
          active && !reduced
            ? {
                '0%': { opacity: 0.55 },
                '50%': { opacity: 1 },
                '100%': { opacity: 0.55 },
              }
            : undefined,
        animationDuration: 3500,
        animationIterationCount: 'infinite',
        animationTimingFunction: 'ease-in-out',
      }}
    >
      <Svg width="100%" height="3">
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor={colors.aiBlue} />
            <Stop offset="0.52" stopColor={colors.aiRose} />
            <Stop offset="1" stopColor={colors.aiAmber} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="3" rx="1.5" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

function AiLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useCollection();

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: 'center' }}
    >
      <Text
        allowFontScaling={false}
        style={{ ...type.small, color: colors.accent, fontWeight: '600' }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function DraftAction({
  label,
  icon: Icon,
  onPress,
  disabled,
}: {
  label: string;
  icon: typeof ArrowUp;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useCollection();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 13,
        borderRadius: radius.sm,
        backgroundColor: colors.ink,
        opacity: disabled ? 0.35 : pressed ? 0.7 : 1,
      })}
    >
      <Text
        allowFontScaling={false}
        style={{ ...type.small, color: colors.paper, fontWeight: '700' }}
      >
        {label}
      </Text>
      <Icon size={16} color={colors.paper} />
    </Pressable>
  );
}
