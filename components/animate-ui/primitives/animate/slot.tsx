'use client';

import * as React from 'react';
import { motion, isMotionComponent, type HTMLMotionProps } from 'motion/react';
import { cn } from '@/lib/utils';

type AnyProps = Record<string, unknown>;

type DOMMotionProps<T extends HTMLElement = HTMLElement> = Omit<
  HTMLMotionProps<keyof HTMLElementTagNameMap>,
  'ref'
> & { ref?: React.Ref<T> };

type WithAsChild<Base extends object> =
  | (Base & { asChild: true; children: React.ReactElement })
  | (Base & { asChild?: false | undefined });

type SlotProps<T extends HTMLElement = HTMLElement> = {
  children?: React.ReactNode;
} & DOMMotionProps<T>;

function useMergedRefs<T>(
  childRef: React.Ref<T> | undefined,
  slotRef: React.Ref<T> | undefined,
): React.RefCallback<T> {
  return React.useCallback((node: T | null) => {
    for (const ref of [childRef, slotRef]) {
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    }
  }, [childRef, slotRef]);
}

function mergeProps<T extends HTMLElement>(
  childProps: AnyProps,
  slotProps: DOMMotionProps<T>,
): AnyProps {
  const merged: AnyProps = { ...childProps, ...slotProps };

  if (childProps.className || slotProps.className) {
    merged.className = cn(
      childProps.className as string,
      slotProps.className as string,
    );
  }

  if (childProps.style || slotProps.style) {
    merged.style = {
      ...(childProps.style as React.CSSProperties),
      ...(slotProps.style as React.CSSProperties),
    };
  }

  return merged;
}

// Keep the motion component stable while forwarding its props to the single child.
const MotionChild = motion.create(function Child({
  element,
  ...props
}: { element: React.ReactElement<AnyProps> }) {
  return React.cloneElement(element, props);
});

function Slot<T extends HTMLElement = HTMLElement>({
  children,
  ref,
  ...props
}: SlotProps<T>) {
  const element = React.isValidElement<AnyProps>(children) ? children : null;
  const { ref: childRef, ...childProps } = element?.props ?? {};
  const mergedRef = useMergedRefs(childRef as React.Ref<T>, ref);
  if (!element) return null;

  const mergedProps = { ...mergeProps(childProps, props), ref: mergedRef };
  if (isMotionComponent(element.type)) return React.cloneElement(element, mergedProps);
  return <MotionChild element={element} {...mergedProps} />;
}

export {
  Slot,
  type SlotProps,
  type WithAsChild,
  type DOMMotionProps,
  type AnyProps,
};
