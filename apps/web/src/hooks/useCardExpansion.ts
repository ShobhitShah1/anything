import { useLayoutEffect, useRef, type RefObject } from 'react';
import { usePresence, useReducedMotion } from 'framer-motion';

// Native dialogs live in the browser's top layer. Project viewport rectangles
// directly with transform-origin: 0 0 so opening, retargeting, and returning
// share exact coordinates even after scroll or resize.
export function useCardExpansion(
  ref: RefObject<HTMLElement | null>,
  id: string | undefined,
  sourceAttribute = 'data-card-id',
  cropToSource = false,
) {
  const [present, safeToRemove] = usePresence();
  const reduceMotion = useReducedMotion();
  const animation = useRef<Animation | null>(null);
  const liftedSource = useRef<{ element: HTMLElement; visibility: string } | null>(null);
  const snapshot = useRef<HTMLElement | null>(null);
  const snapshotAnimation = useRef<Animation | null>(null);
  const contentAnimation = useRef<Animation | null>(null);
  const backdropAnimation = useRef<Animation | null>(null);
  const sourceAnimation = useRef<Animation | null>(null);
  const cycle = useRef(0);
  const finishExit = useRef(safeToRemove);

  useLayoutEffect(() => {
    finishExit.current = safeToRemove;
  }, [safeToRemove]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const revision = ++cycle.current;

    // 1. Batch ALL DOM reads before mutating any styles or canceling WAAPI.
    const dialog = element.closest('dialog');
    const source = id
      ? [
          ...document.querySelectorAll<HTMLElement>(`[${sourceAttribute}="${CSS.escape(id)}"]`),
        ].findLast(
          (candidate) => candidate !== element && !candidate.closest('[data-expansion-snapshot]'),
        )
      : null;

    const style = getComputedStyle(element);
    const current = {
      transform: style.transform,
      opacity: style.opacity,
      clipPath: style.clipPath,
    };
    const editor = cropToSource ? element.querySelector<HTMLElement>('.capture-editor') : null;
    const editorOpacity = editor ? getComputedStyle(editor).opacity : '1';
    const backdrop =
      dialog?.querySelector<HTMLElement>(
        cropToSource ? '.capture-backdrop' : '[data-modal-backdrop]',
      ) ?? null;
    const backdropOpacity = backdrop ? getComputedStyle(backdrop).opacity : present ? '0' : '1';
    const sourceOpacity = source ? getComputedStyle(source).opacity : '1';
    const sourceStyle = source ? getComputedStyle(source) : null;
    const presentation = snapshot.current ? element.getBoundingClientRect() : null;
    const snapshotOpacity = snapshot.current
      ? getComputedStyle(snapshot.current).opacity
      : present
        ? '1'
        : '0';

    const previous = animation.current;
    const hadPrevious = Boolean(previous);

    // Cancel running animations & clean up stale snapshot, then measure resting target/origin rects.
    previous?.cancel();
    contentAnimation.current?.cancel();
    backdropAnimation.current?.cancel();
    sourceAnimation.current?.cancel();
    snapshotAnimation.current?.cancel();
    snapshot.current?.remove();
    snapshot.current = null;

    // Force top-left origin for rect-to-rect projection, centered for non-shared panels.
    const origin = source?.getBoundingClientRect();
    const hasSharedCandidate = Boolean(
      origin && origin.width > 0 && origin.height > 0 && !reduceMotion,
    );
    element.style.transformOrigin = hasSharedCandidate ? '0 0' : 'center center';
    const target = element.getBoundingClientRect();

    if (source && liftedSource.current?.element !== source) {
      if (liftedSource.current) {
        liftedSource.current.element.style.visibility = liftedSource.current.visibility;
      }
      liftedSource.current = { element: source, visibility: source.style.visibility };
      if (!cropToSource) {
        source.style.visibility = 'hidden';
      }
    } else if (source && !cropToSource) {
      source.style.visibility = 'hidden';
    }

    const shared = Boolean(origin && origin.width > 0 && origin.height > 0 && target.width > 0 && target.height > 0) && !reduceMotion;
    const cropInset =
      cropToSource && shared && origin && target.width
        ? Math.max(0, target.height - (origin.height * target.width) / origin.width) / 2
        : 0;

    const transform =
      shared && origin
        ? `translate(${origin.left - target.left}px, ${origin.top - target.top - (cropInset * origin.width) / target.width}px) scale(${origin.width / target.width}, ${cropToSource ? origin.width / target.width : origin.height / target.height})`
        : !reduceMotion
          ? 'translate3d(0, 12px, 0) scale(0.97)'
          : 'none';

    const scaleRatio = origin && target.width ? target.width / origin.width : 1;
    const crop =
      cropToSource && shared && origin && sourceStyle
        ? `inset(${cropInset}px 0px ${cropInset}px 0px round ${(['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'] as const).map((key) => `${(parseFloat(sourceStyle[key]) || 16) * scaleRatio}px`).join(' ')})`
        : 'none';
    const expandedCrop =
      cropToSource && shared ? `inset(0px 0px 0px 0px round ${style.borderRadius || '24px'})` : 'none';

    const duration = reduceMotion
      ? 100
      : cropToSource
        ? present
          ? 260
          : 200
        : present
          ? 270
          : 210;

    const timing: KeyframeAnimationOptions = {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'both',
    };

    element.style.willChange = 'transform, opacity';

    if (backdrop) {
      backdropAnimation.current = backdrop.animate(
        [{ opacity: present && !hadPrevious ? 0 : backdropOpacity }, { opacity: present ? 1 : 0 }],
        {
          duration: reduceMotion ? 90 : present ? 180 : 200,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'both',
        },
      );
    }

    if (cropToSource) {
      if (editor) {
        contentAnimation.current = editor.animate(
          present
            ? [{ opacity: hadPrevious ? editorOpacity : 0 }, { opacity: 1 }]
            : [{ opacity: editorOpacity }, { opacity: 0 }],
          present
            ? { duration: reduceMotion ? 90 : 150, delay: reduceMotion ? 0 : 45, fill: 'both' }
            : { duration: reduceMotion ? 80 : 120, fill: 'both' },
        );
      }

      if (shared && source && liftedSource.current) {
        if (present) {
          source.style.visibility = liftedSource.current.visibility;
          sourceAnimation.current = source.animate(
            [{ opacity: hadPrevious ? sourceOpacity : 1 }, { opacity: 0 }],
            { duration: 90, fill: 'both' },
          );
          void sourceAnimation.current.finished
            .then(() => {
              if (cycle.current === revision) source.style.visibility = 'hidden';
            })
            .catch(() => {});
        } else {
          source.style.visibility = 'hidden';
        }
      }

      animation.current = element.animate(
        present
          ? [
              hadPrevious
                ? current
                : { transform, opacity: shared ? 1 : 0, clipPath: crop },
              { transform: 'none', opacity: 1, clipPath: expandedCrop },
            ]
          : [
              current,
              {
                transform,
                opacity: shared ? 1 : 0,
                clipPath: crop,
              },
            ],
        timing,
      );

      void animation.current.finished
        .then(() => {
          if (cycle.current !== revision) return;
          element.style.willChange = '';
          if (!present) {
            element.style.visibility = 'hidden';
            sourceAnimation.current?.cancel();
            if (liftedSource.current) {
              liftedSource.current.element.style.visibility = liftedSource.current.visibility;
            }
            finishExit.current?.();
          }
        })
        .catch(() => {});
      return;
    }

    const blend = shared && source && origin && dialog && dialog !== element;
    if (blend && origin) {
      // Carry the real card snapshot cleanly through the morph without blurring or double-cloning.
      const clone = source.cloneNode(true) as HTMLElement;
      clone.inert = true;
      clone.dataset.expansionSnapshot = '';
      clone.setAttribute('aria-hidden', 'true');
      for (const node of [
        clone,
        ...clone.querySelectorAll<HTMLElement>('[id], [data-card-id], [data-image-id]'),
      ]) {
        node.removeAttribute('id');
        node.removeAttribute('data-card-id');
        node.removeAttribute('data-image-id');
        node.removeAttribute(sourceAttribute);
      }
      Object.assign(clone.style, {
        position: 'fixed',
        left: `${origin.left}px`,
        top: `${origin.top}px`,
        width: `${origin.width}px`,
        height: `${origin.height}px`,
        margin: '0',
        maxWidth: 'none',
        maxHeight: 'none',
        zIndex: '20',
        pointerEvents: 'none',
        visibility: 'visible',
        transformOrigin: '0 0',
        overflow: 'hidden',
        backdropFilter: 'none',
        willChange: 'transform, opacity',
      });
      dialog.appendChild(clone);
      snapshot.current = clone;

      const project = (box: DOMRect) =>
        `translate(${box.left - origin.left}px, ${box.top - origin.top}px) scale(${box.width / origin.width}, ${box.height / origin.height})`;

      snapshotAnimation.current = clone.animate(
        present
          ? [
              {
                transform: hadPrevious && presentation ? project(presentation) : 'none',
                opacity: snapshotOpacity,
              },
              { transform: project(target), opacity: 0 },
            ]
          : [
              {
                transform: presentation ? project(presentation) : project(target),
                opacity: snapshotOpacity,
              },
              { transform: 'none', opacity: 1 },
            ],
        timing,
      );
    }

    animation.current = element.animate(
      present
        ? [
            hadPrevious
              ? current
              : { transform, opacity: blend || !shared ? 0 : 1 },
            { transform: 'none', opacity: 1 },
          ]
        : [current, { transform, opacity: blend || !shared ? 0 : 1 }],
      timing,
    );

    void animation.current.finished
      .then(() => {
        if (cycle.current !== revision) return;
        element.style.willChange = '';
        if (present) {
          snapshot.current?.remove();
          snapshot.current = null;
        } else {
          element.style.visibility = 'hidden';
          if (liftedSource.current) {
            liftedSource.current.element.style.visibility = liftedSource.current.visibility;
          }
          finishExit.current?.();
        }
      })
      .catch(() => {
        /* A new interaction retargeted the in-flight animation. */
      });
  }, [id, present, reduceMotion, ref, sourceAttribute, cropToSource]);

  useLayoutEffect(
    () => () => {
      cycle.current++;
      animation.current?.cancel();
      snapshotAnimation.current?.cancel();
      contentAnimation.current?.cancel();
      backdropAnimation.current?.cancel();
      sourceAnimation.current?.cancel();
      snapshot.current?.remove();
      if (liftedSource.current) {
        liftedSource.current.element.style.visibility = liftedSource.current.visibility;
      }
      animation.current = null;
      liftedSource.current = null;
      snapshot.current = null;
    },
    [],
  );
}
