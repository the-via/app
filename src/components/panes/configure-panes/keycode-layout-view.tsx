import {
  CSSProperties,
  FC,
  ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import {
  KeycodeLayout,
  LayoutKey,
  getLayoutSize,
  wrapLayout,
} from 'src/utils/keycode-layouts';

const MAX_UNIT = 52;
// Below this the board wraps, then falls back to the grid.
const MIN_UNIT = 32;
// Hysteresis, so a scrollbar appearing can't flip the arrangement back.
const SWITCH_MARGIN = 24;
// Room for the description bar.
const BOTTOM_RESERVE = 30;

export type LayoutKeyRenderProps = {
  style: CSSProperties;
  unit: number;
};

const Scroller = styled.div`
  width: 100%;
  min-width: 0;
  /* The board must not widen the panes, or they can't shrink. */
  contain: inline-size;
  /* Contains the centring margin. */
  display: flow-root;
`;

const Board = styled.div`
  position: relative;
  margin: 0 auto;
`;

type Arrangement = 'full' | 'wrapped' | 'grid';
const RANK: Record<Arrangement, number> = {full: 0, wrapped: 1, grid: 2};

const getScrollParent = (element: HTMLElement): HTMLElement | null => {
  let parent = element.parentElement;
  while (parent) {
    const {overflowY} = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') return parent;
    parent = parent.parentElement;
  }
  return null;
};

export const KeycodeLayoutView: FC<{
  layout: KeycodeLayout;
  renderKey: (key: LayoutKey, props: LayoutKeyRenderProps) => ReactNode;
  fallback: ReactNode;
}> = ({layout, renderKey, fallback}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState({width: 0, height: 0});
  const arrangementRef = useRef<Arrangement>('full');

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const scrollParent = getScrollParent(element);
    const update = () => {
      let height = Infinity;
      if (scrollParent) {
        const offset =
          element.getBoundingClientRect().top -
          scrollParent.getBoundingClientRect().top +
          scrollParent.scrollTop;
        height = scrollParent.clientHeight - offset - BOTTOM_RESERVE;
      }
      setAvailable({width: element.clientWidth, height});
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    if (scrollParent) observer.observe(scrollParent);
    return () => observer.disconnect();
  }, []);

  const fit = (keys: LayoutKey[]) => {
    const size = getLayoutSize(keys);
    return {
      keys,
      size,
      byWidth: available.width / size.width,
      byHeight: available.height / size.height,
    };
  };

  const wrappedKeys =
    layout.splitX !== undefined ? wrapLayout(layout) : undefined;
  const previous = arrangementRef.current;
  const fitsWidth = (keys: LayoutKey[], arrangement: Arrangement) =>
    available.width >=
    getLayoutSize(keys).width * MIN_UNIT +
      (RANK[arrangement] < RANK[previous] ? SWITCH_MARGIN : 0);
  const arrangement: Arrangement = fitsWidth(layout.keys, 'full')
    ? 'full'
    : wrappedKeys && fitsWidth(wrappedKeys, 'wrapped')
      ? 'wrapped'
      : 'grid';
  if (available.width > 0) arrangementRef.current = arrangement;

  const {keys, size, byWidth, byHeight} = fit(
    arrangement === 'wrapped' && wrappedKeys ? wrappedKeys : layout.keys,
  );
  const tooNarrow = arrangement === 'grid';
  const unit = Math.floor(
    Math.max(MIN_UNIT, Math.min(MAX_UNIT, byWidth, byHeight)),
  );
  const gap = Math.max(4, Math.round(unit * 0.12));
  const boardHeight = size.height * unit;
  const spareHeight = Number.isFinite(available.height)
    ? available.height - boardHeight
    : 0;
  const offsetTop = Math.max(0, Math.floor(spareHeight / 2));

  return (
    <Scroller ref={ref}>
      {available.width > 0 && tooNarrow && fallback}
      {available.width > 0 && !tooNarrow && (
        <Board
          style={{
            width: size.width * unit,
            height: boardHeight,
            marginTop: offsetTop,
          }}
        >
          {keys.map((key) =>
            renderKey(key, {
              unit,
              style: {
                position: 'absolute',
                boxSizing: 'border-box',
                margin: 0,
                left: key.x * unit + gap / 2,
                top: key.y * unit + gap / 2,
                width: (key.w ?? 1) * unit - gap,
                height: (key.h ?? 1) * unit - gap,
              },
            }),
          )}
        </Board>
      )}
    </Scroller>
  );
};
