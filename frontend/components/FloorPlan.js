import React, { useMemo, useRef, useState } from "react";

import {
  View,
  Text,
  Image,
  Pressable,
  PanResponder,
  StyleSheet,
} from "react-native";

import { Ionicons } from "@expo/vector-icons";

import {
  OTHER_ROOM,
  MIN_ROOM_SIZE,
  itemValue,
  formatMoney,
  snap,
} from "../constants/rooms";

import { photoUrlFor } from "../api";

const MAX_TOKENS = 16;
const TILE_GAP = 3;
const VALUE_WEIGHT = 0.5;

// Generate a price-weighted mosaic of rectangular tiles.
function createMosaic(items, width, height) {
  if (!items.length || width <= 0 || height <= 0) {
    return [];
  }

  const weighted = [...items]
    .sort((a, b) => itemValue(b) - itemValue(a))
    .map((item) => ({
      item,
      weight: Math.pow(Math.max(1, Number(itemValue(item)) || 0), VALUE_WEIGHT),
    }));

  function divide(entries, x, y, w, h) {
    if (!entries.length) {
      return [];
    }

    if (entries.length === 1) {
      return [
        {
          item: entries[0].item,
          x,
          y,
          width: w,
          height: h,
        },
      ];
    }

    const total = entries.reduce((sum, entry) => sum + entry.weight, 0);

    let split = 1;
    let firstWeight = entries[0].weight;

    while (split < entries.length - 1) {
      const nextWeight = firstWeight + entries[split].weight;

      if (
        Math.abs(nextWeight - total / 2) >= Math.abs(firstWeight - total / 2)
      ) {
        break;
      }

      firstWeight = nextWeight;
      split++;
    }

    const ratio = firstWeight / total;

    const first = entries.slice(0, split);
    const second = entries.slice(split);

    // Split along the longest available dimension.
    if (w >= h) {
      const firstWidth = w * ratio;

      return [
        ...divide(first, x, y, firstWidth, h),

        ...divide(second, x + firstWidth, y, w - firstWidth, h),
      ];
    }

    const firstHeight = h * ratio;

    return [
      ...divide(first, x, y, w, firstHeight),

      ...divide(second, x, y + firstHeight, w, h - firstHeight),
    ];
  }

  return divide(weighted, 0, 0, width, height);
}

// Individual item image or fallback placeholder.
function Token({ item, styles }) {
  const [failed, setFailed] = useState(false);

  const uri = photoUrlFor(item);

  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        style={styles.tokenImage}
        resizeMode="cover"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <View style={styles.token}>
      <Text style={styles.tokenText}>
        {String(item.name ?? "?")
          .charAt(0)
          .toUpperCase()}
      </Text>
    </View>
  );
}

// Handles dragging and resizing rooms.
function useRoomGesture({
  room,
  editing,
  dimensions,
  canvasHeight,
  onUpdate,
  resizing = false,
}) {
  const latest = useRef(null);
  const start = useRef(null);

  latest.current = {
    room,
    editing,
    dimensions,
    canvasHeight,
    onUpdate,
    resizing,
  };

  return useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => latest.current.editing,

        onMoveShouldSetPanResponder: () => latest.current.editing,

        onPanResponderGrant: () => {
          start.current = {
            ...latest.current.room,
          };
        },

        onPanResponderMove: (_, gesture) => {
          const { dimensions, canvasHeight, onUpdate, resizing } =
            latest.current;

          if (!start.current || !dimensions.width || !dimensions.height) {
            return;
          }

          const original = start.current;

          const dx = snap((gesture.dx / dimensions.width) * 100);

          const dy = snap((gesture.dy / dimensions.height) * canvasHeight);

          let candidate;

          if (resizing) {
            candidate = {
              ...original,

              w: Math.min(
                100 - original.x,
                Math.max(MIN_ROOM_SIZE, original.w + dx),
              ),

              h: Math.min(
                canvasHeight - original.y,
                Math.max(MIN_ROOM_SIZE, original.h + dy),
              ),
            };
          } else {
            candidate = {
              ...original,

              x: Math.max(0, Math.min(100 - original.w, original.x + dx)),

              y: Math.max(
                0,
                Math.min(canvasHeight - original.h, original.y + dy),
              ),
            };
          }

          onUpdate(candidate, canvasHeight);
        },

        onPanResponderRelease: () => {
          start.current = null;
        },

        onPanResponderTerminate: () => {
          start.current = null;
        },

        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );
}

// Individual room within the floor plan.
function Room({
  room,
  items,
  editing,
  selected,
  onSelect,
  onUpdate,
  canvasHeight,
  dimensions,
  maxTotal,
  styles,
  colors,
}) {
  const moveGesture = useRoomGesture({
    room,
    editing,
    dimensions,
    canvasHeight,
    onUpdate,
  });

  const resizeGesture = useRoomGesture({
    room,
    editing,
    dimensions,
    canvasHeight,
    onUpdate,
    resizing: true,
  });

  const [tokenArea, setTokenArea] = useState({
    width: 0,
    height: 0,
  });

  const total = items.reduce((sum, item) => sum + itemValue(item), 0);

  const isSelected = selected === room.key;

  // Display the most valuable items first.
  const visibleItems = useMemo(
    () =>
      [...items]
        .sort((a, b) => itemValue(b) - itemValue(a))
        .slice(0, MAX_TOKENS),
    [items],
  );

  const remainingItems = items.length - visibleItems.length;

  // Recalculate the mosaic whenever items or room size change.
  const mosaic = useMemo(
    () => createMosaic(visibleItems, tokenArea.width, tokenArea.height),
    [visibleItems, tokenArea.width, tokenArea.height],
  );

  const position = {
    left: `${room.x}%`,
    top: `${(room.y / canvasHeight) * 100}%`,
    width: `${room.w}%`,
    height: `${(room.h / canvasHeight) * 100}%`,
  };

  const content = (
    <>
      {/* Value-based background shading */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          {
            backgroundColor: colors.accent,
            opacity: total ? 0.08 + 0.3 * (total / maxTotal) : 0,
          },
        ]}
      />

      {/* Room name */}
      <Text style={styles.roomLabel} numberOfLines={1}>
        {room.label}
      </Text>

      {/* Item count and total room value */}
      <Text style={styles.roomMeta} numberOfLines={1}>
        {items.length} items
        {total ? ` · ${formatMoney(total)}` : ""}
      </Text>

      {/* Price-weighted image mosaic */}
      {!editing && (
        <View
          style={styles.tokens}
          onLayout={({ nativeEvent: { layout } }) => {
            setTokenArea((previous) => {
              if (
                previous.width === layout.width &&
                previous.height === layout.height
              ) {
                return previous;
              }

              return {
                width: layout.width,
                height: layout.height,
              };
            });
          }}
        >
          {mosaic.map((tile) => (
            <View
              key={tile.item.id}
              style={[
                styles.mosaicTile,
                {
                  left: tile.x + TILE_GAP / 2,
                  top: tile.y + TILE_GAP / 2,

                  width: Math.max(0, tile.width - TILE_GAP),

                  height: Math.max(0, tile.height - TILE_GAP),
                },
              ]}
            >
              <Token item={tile.item} styles={styles} />
            </View>
          ))}

          {/* Additional items indicator */}
          {remainingItems > 0 && (
            <View style={styles.moreBadge}>
              <Text style={styles.more}>+{remainingItems}</Text>
            </View>
          )}
        </View>
      )}
    </>
  );

  // Editable room with movement and resize handles.
  if (editing) {
    return (
      <View
        style={[styles.room, position, styles.editableRoom]}
        {...moveGesture.panHandlers}
      >
        {content}

        <View style={styles.moveIcon}>
          <Ionicons name="move-outline" size={18} color={colors.mutedText} />
        </View>

        <View style={styles.resizeHandle} {...resizeGesture.panHandlers}>
          <Ionicons name="resize-outline" size={17} color="#ffffff" />
        </View>
      </View>
    );
  }

  // Selectable room in normal viewing mode.
  return (
    <Pressable
      onPress={() => onSelect(isSelected ? null : room.key)}
      accessibilityRole="button"
      accessibilityLabel={`${room.label}, ${items.length} items`}
      style={[
        styles.room,
        position,
        selected && !isSelected && styles.dimmed,
        isSelected && styles.roomSelected,
      ]}
    >
      {content}
    </Pressable>
  );
}

// Main floor plan component.
export default function FloorPlan({
  layout,
  grouped,
  selected,
  onSelect,
  colors,
  editing = false,
  onUpdate,
  canvasHeight = 100,
}) {
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [dimensions, setDimensions] = useState({
    width: 0,
    height: 0,
  });

  const maxTotal = Math.max(
    1,
    ...Object.values(grouped).map((items) =>
      items.reduce((sum, item) => sum + itemValue(item), 0),
    ),
  );

  const otherItems = grouped[OTHER_ROOM.key] ?? [];

  return (
    <View>
      <View
        style={[
          styles.house,
          {
            aspectRatio: (100 / canvasHeight) * 1.5,
          },
        ]}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;

          setDimensions({ width, height });
        }}
      >
        {/* Vertical editing grid lines */}
        {editing &&
          Array.from({ length: 19 }, (_, index) => (
            <View
              key={`vertical-${index}`}
              pointerEvents="none"
              style={[
                styles.verticalLine,
                {
                  left: `${(index + 1) * 5}%`,
                },
              ]}
            />
          ))}

        {/* Horizontal editing grid lines */}
        {editing &&
          Array.from(
            {
              length: Math.ceil(canvasHeight / 5) - 1,
            },
            (_, index) => (
              <View
                key={`horizontal-${index}`}
                pointerEvents="none"
                style={[
                  styles.horizontalLine,
                  {
                    top: `${((index + 1) * 5 * 100) / canvasHeight}%`,
                  },
                ]}
              />
            ),
          )}

        {/* Render all rooms */}
        {layout.map((room) => (
          <Room
            key={room.key}
            room={room}
            items={grouped[room.key] ?? []}
            editing={editing}
            selected={selected}
            onSelect={onSelect}
            onUpdate={onUpdate}
            canvasHeight={canvasHeight}
            dimensions={dimensions}
            maxTotal={maxTotal}
            styles={styles}
            colors={colors}
          />
        ))}
      </View>

      {/* Unassigned items button */}
      {!editing && otherItems.length > 0 && (
        <Pressable
          onPress={() =>
            onSelect(selected === OTHER_ROOM.key ? null : OTHER_ROOM.key)
          }
          style={[
            styles.otherChip,

            selected === OTHER_ROOM.key && styles.roomSelected,
          ]}
        >
          <Text style={styles.roomMeta}>
            Unassigned: {otherItems.length} ·{" "}
            {formatMoney(
              otherItems.reduce((sum, item) => sum + itemValue(item), 0),
            )}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// Styles
const makeStyles = (c) =>
  StyleSheet.create({
    house: {
      width: "100%",
      backgroundColor: c.background,
      borderWidth: 1,
      borderColor: c.border,
      overflow: "hidden",
    },

    room: {
      position: "absolute",
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      padding: 6,
      overflow: "hidden",
    },

    editableRoom: {
      borderColor: c.accent,
    },

    roomSelected: {
      borderWidth: 2,
      borderColor: c.accent,
    },

    dimmed: {
      opacity: 0.45,
    },

    roomLabel: {
      color: c.text,
      fontWeight: "700",
      fontSize: 13,
    },

    roomMeta: {
      color: c.mutedText,
      fontSize: 11,
      marginTop: 2,
    },

    moveIcon: {
      position: "absolute",
      top: 6,
      right: 6,
    },

    resizeHandle: {
      position: "absolute",
      bottom: 0,
      right: 0,
      width: 26,
      height: 26,
      backgroundColor: c.accent,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 5,
    },

    verticalLine: {
      position: "absolute",
      top: 0,
      bottom: 0,
      width: 1,
      backgroundColor: c.border,
      opacity: 0.35,
    },

    horizontalLine: {
      position: "absolute",
      left: 0,
      right: 0,
      height: 1,
      backgroundColor: c.border,
      opacity: 0.35,
    },

    tokens: {
      flex: 1,
      minHeight: 0,
      position: "relative",
      marginTop: 6,
      overflow: "hidden",
      borderRadius: 4,
    },

    mosaicTile: {
      position: "absolute",
      overflow: "hidden",
      borderRadius: 5,
      backgroundColor: c.border,
    },

    token: {
      width: "100%",
      height: "100%",
      backgroundColor: c.accent,
      alignItems: "center",
      justifyContent: "center",
    },

    tokenImage: {
      width: "100%",
      height: "100%",
    },

    tokenText: {
      color: "#fff",
      fontSize: 16,
      fontWeight: "700",
    },

    moreBadge: {
      position: "absolute",
      bottom: 6,
      right: 6,
      backgroundColor: "rgba(0, 0, 0, 0.65)",
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 5,
      zIndex: 2,
    },

    more: {
      color: "#fff",
      fontSize: 11,
      fontWeight: "600",
    },

    otherChip: {
      alignSelf: "flex-start",
      marginTop: 8,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
  });
