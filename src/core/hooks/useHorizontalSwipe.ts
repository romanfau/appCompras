import { useRef, type TouchEventHandler } from 'react';

export interface HorizontalSwipeHandlers {
  onTouchStart: TouchEventHandler<HTMLElement>;
  onTouchMove: TouchEventHandler<HTMLElement>;
  onTouchEnd: TouchEventHandler<HTMLElement>;
  onTouchCancel: TouchEventHandler<HTMLElement>;
}

interface UseHorizontalSwipeOptions {
  enabled?: boolean;
  minDistancePx?: number;
  maxVerticalRatio?: number;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
}

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);

function startsInsideHorizontalScroller(
  target: EventTarget | null,
  boundary: HTMLElement | null
): boolean {
  if (!(target instanceof HTMLElement)) return false;
  let current: HTMLElement | null = target;
  while (current && current !== boundary) {
    if (INTERACTIVE_TAGS.has(current.tagName)) return true;
    const style = window.getComputedStyle(current);
    const overflowX = style.overflowX;
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      current.scrollWidth > current.clientWidth + 4
    ) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Lightweight touch gesture hook for horizontal view navigation without
 * interfering with vertical scrolling, inner horizontal scrollers, or inputs.
 */
export function useHorizontalSwipe({
  enabled = true,
  minDistancePx = 56,
  maxVerticalRatio = 0.72,
  onSwipeLeft,
  onSwipeRight,
}: UseHorizontalSwipeOptions): HorizontalSwipeHandlers {
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    aborted: boolean;
  } | null>(null);

  const reset = () => {
    gestureRef.current = null;
  };

  const onTouchStart: TouchEventHandler<HTMLElement> = (e) => {
    if (!enabled || e.touches.length !== 1) {
      reset();
      return;
    }
    if (startsInsideHorizontalScroller(e.target, e.currentTarget)) {
      reset();
      return;
    }
    const touch = e.touches[0];
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      aborted: false,
    };
  };

  const onTouchMove: TouchEventHandler<HTMLElement> = (e) => {
    const state = gestureRef.current;
    if (!state || state.aborted) return;
    if (e.touches.length !== 1) {
      state.aborted = true;
      return;
    }
    const touch = e.touches[0];
    state.lastX = touch.clientX;
    state.lastY = touch.clientY;
    const dx = Math.abs(state.lastX - state.startX);
    const dy = Math.abs(state.lastY - state.startY);
    // Abort early once the user clearly intends a vertical scroll
    if (dy > 24 && dy > dx) {
      state.aborted = true;
    }
  };

  const onTouchEnd: TouchEventHandler<HTMLElement> = () => {
    const state = gestureRef.current;
    reset();
    if (!enabled || !state || state.aborted) return;

    const dx = state.lastX - state.startX;
    const dy = state.lastY - state.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX < minDistancePx) return;
    if (absY > absX * maxVerticalRatio) return;

    if (dx < 0) {
      onSwipeLeft();
    } else {
      onSwipeRight();
    }
  };

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel: reset,
  };
}
