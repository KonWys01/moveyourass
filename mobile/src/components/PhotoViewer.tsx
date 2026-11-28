import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';

import type { Photo } from '@/api/types';
import { describeError } from '@/format';
import {
  DOUBLE_TAP_SCALE,
  NO_ZOOM,
  clampZoom,
  pageAfterSwipe,
  swipeOffset,
  zoomAt,
  type Zoom,
} from '@/gallery';
import { savePhoto } from '@/savePhoto';

type SaveState = 'idle' | 'saving' | 'saved' | { error: string };

const DOUBLE_TAP_MS = 300;
const TAP_SLOP = 10;
const ANIM_MS = 180;

type Touch = { pageX: number; pageY: number };

function fingers(e: GestureResponderEvent): Touch[] {
  return e.nativeEvent.touches as unknown as Touch[];
}

function spread(t: Touch[]) {
  return {
    dist: Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY),
    cx: (t[0].pageX + t[1].pageX) / 2,
    cy: (t[0].pageY + t[1].pageY) / 2,
  };
}

/**
 * Full-screen gallery: swipe sideways between the photos, pinch or
 * double tap to zoom, drag a zoomed photo around, save the current photo
 * to the phone.
 *
 * All gestures go through ONE responder that takes every touch from the
 * start. (A native horizontal list used to do the paging, and on Android
 * it grabbed the touches first, so pinching and dragging a zoomed photo
 * did not work.)
 */
export function PhotoViewer({
  photos,
  startIndex,
  onClose,
}: {
  photos: Photo[];
  startIndex: number;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(startIndex);
  const [save, setSave] = useState<SaveState>('idle');
  const current = photos[index];

  // animated values; plain refs mirror them for the gesture maths
  const pageX = useRef(new Animated.Value(-startIndex * width)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const zoom = useRef<Zoom>(NO_ZOOM);
  const page = useRef(startIndex);

  // keep the row in place when the screen rotates
  useEffect(() => {
    pageX.setValue(-page.current * width);
  }, [width, pageX]);

  const responder = useMemo(() => {
    const count = photos.length;
    let mode: 'none' | 'swipe' | 'pan' | 'pinch' = 'none';
    let startZoom: Zoom = NO_ZOOM;
    let pinch = { dist: 0, cx: 0, cy: 0 };
    let last = { x: 0, y: 0 };
    let start = { x: 0, y: 0, t: 0 };
    let moved = false;
    let lastTap = 0;

    // JS driver everywhere: these values are also set on every finger move
    const to = (v: Animated.Value, toValue: number) =>
      Animated.timing(v, { toValue, duration: ANIM_MS, useNativeDriver: false });
    const setZoom = (z: Zoom, animate = false) => {
      zoom.current = z;
      if (animate) {
        Animated.parallel([
          to(scale, z.scale),
          to(tx, z.x),
          to(ty, z.y),
        ]).start();
      } else {
        scale.setValue(z.scale);
        tx.setValue(z.x);
        ty.setValue(z.y);
      }
    };

    const goTo = (i: number) => {
      Animated.timing(pageX, {
        toValue: -i * width,
        duration: 220,
        useNativeDriver: false,
      }).start();
      if (i !== page.current) {
        page.current = i;
        setZoom(NO_ZOOM);
        setIndex(i);
        setSave('idle');
      }
    };

    const beginPinch = (t: Touch[]) => {
      mode = 'pinch';
      startZoom = zoom.current;
      pinch = spread(t);
    };
    const beginPan = (t: Touch[]) => {
      last = { x: t[0].pageX, y: t[0].pageY };
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const t = fingers(e);
        mode = 'none';
        moved = false;
        start = { x: t[0]?.pageX ?? 0, y: t[0]?.pageY ?? 0, t: Date.now() };
        if (t.length >= 2) beginPinch(t);
        else if (t[0]) beginPan(t);
      },
      onPanResponderMove: (e, g) => {
        const t = fingers(e);
        if (Math.abs(g.dx) > TAP_SLOP || Math.abs(g.dy) > TAP_SLOP) moved = true;

        if (t.length >= 2) {
          if (mode !== 'pinch') {
            if (mode === 'swipe') goTo(page.current); // swipe became a pinch
            beginPinch(t);
          }
          const now = spread(t);
          const z = zoomAt(
            startZoom,
            startZoom.scale * (now.dist / (pinch.dist || 1)),
            pinch.cx,
            pinch.cy,
            width,
            height,
          );
          // follow the fingers' centre too (two-finger drag)
          setZoom(
            clampZoom(
              { ...z, x: z.x + now.cx - pinch.cx, y: z.y + now.cy - pinch.cy },
              width,
              height,
            ),
          );
          moved = true;
          return;
        }
        if (!t[0]) return;

        if (mode === 'pinch') {
          // lifted one finger: keep dragging with the other one
          mode = zoom.current.scale > 1 ? 'pan' : 'none';
          beginPan(t);
          return;
        }
        if (zoom.current.scale > 1) {
          mode = 'pan';
          const dx = t[0].pageX - last.x;
          const dy = t[0].pageY - last.y;
          last = { x: t[0].pageX, y: t[0].pageY };
          const z = zoom.current;
          setZoom(clampZoom({ ...z, x: z.x + dx, y: z.y + dy }, width, height));
          return;
        }
        if (mode === 'swipe' || Math.abs(g.dx) > TAP_SLOP) {
          mode = 'swipe';
          pageX.setValue(-page.current * width + swipeOffset(page.current, count, g.dx));
        }
      },
      onPanResponderRelease: (_e, g) => {
        if (mode === 'swipe') {
          goTo(pageAfterSwipe(page.current, count, g.dx, g.vx, width));
          return;
        }
        if (zoom.current.scale < 1.05 && zoom.current !== NO_ZOOM) {
          setZoom(NO_ZOOM, true);
        }
        const tap = !moved && Date.now() - start.t < 250;
        if (!tap) return;
        const now = Date.now();
        if (now - lastTap < DOUBLE_TAP_MS) {
          lastTap = 0;
          setZoom(
            zoom.current.scale > 1
              ? NO_ZOOM
              : zoomAt(NO_ZOOM, DOUBLE_TAP_SCALE, start.x, start.y, width, height),
            true,
          );
        } else {
          lastTap = now;
        }
      },
      onPanResponderTerminate: () => {
        if (mode === 'swipe') goTo(page.current);
      },
    });
  }, [photos.length, width, height, pageX, scale, tx, ty]);

  async function download() {
    if (!current?.url || save === 'saving') return;
    setSave('saving');
    try {
      const result = await savePhoto(current.url, current.id);
      setSave(result === 'saved' ? 'saved' : 'idle');
    } catch (e) {
      setSave({ error: describeError(e) });
    }
  }

  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={s.root}>
        <View
          style={StyleSheet.absoluteFill}
          {...responder.panHandlers}
          testID="photo-gallery"
        >
          <Animated.View
            style={[
              s.row,
              {
                width: width * photos.length,
                transform: [{ translateX: pageX }],
              },
            ]}
          >
            {photos.map((photo, i) => {
              const near = Math.abs(i - index) <= 1; // load only neighbours
              const image = near ? (
                <Image
                  source={{ uri: photo.url ?? '' }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="contain"
                  accessibilityLabel="Zdjęcie z treningu"
                />
              ) : null;
              return (
                <View key={photo.id} style={{ width, height }}>
                  {i === index ? (
                    <Animated.View
                      style={[
                        StyleSheet.absoluteFill,
                        {
                          transform: [
                            { translateX: tx },
                            { translateY: ty },
                            { scale },
                          ],
                        },
                      ]}
                    >
                      {image}
                    </Animated.View>
                  ) : (
                    image
                  )}
                </View>
              );
            })}
          </Animated.View>
        </View>

        <Text style={s.counter}>
          {index + 1}/{photos.length}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zamknij"
          onPress={onClose}
          style={[s.round, s.close]}
          hitSlop={12}
        >
          <Text style={s.icon}>✕</Text>
        </Pressable>

        <View style={s.bottom}>
          {save === 'saved' && <Text style={s.note}>Zapisano w telefonie</Text>}
          {typeof save === 'object' && (
            <Text style={s.note}>Nie udało się zapisać: {save.error}</Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zapisz zdjęcie"
            onPress={download}
            disabled={!current?.url}
            style={s.saveButton}
            hitSlop={8}
          >
            {save === 'saving' ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={s.saveText}>↓ Zapisz</Text>
            )}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  row: { flexDirection: 'row', flex: 1 },
  counter: {
    position: 'absolute',
    pointerEvents: 'none',
    top: 52,
    alignSelf: 'center',
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  round: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  close: { top: 44, right: 16 },
  icon: { color: '#fff', fontSize: 20 },
  bottom: {
    position: 'absolute',
    pointerEvents: 'box-none',
    bottom: 40,
    left: 16,
    right: 16,
    alignItems: 'center',
    gap: 10,
  },
  note: {
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    overflow: 'hidden',
    textAlign: 'center',
  },
  saveButton: {
    minWidth: 120,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
