"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.safeScrollTo = void 0;
var _reactNativeReanimated = require("react-native-reanimated");
/**
 * Scrolls only while the animated ref has a native view attached.
 * Supports callable UI refs (Reanimated < 4.7) and object UI refs (4.7+).
 *
 * @param animatedRef - Animated ref attached to the scroll view.
 * @param x - Horizontal scroll offset.
 * @param y - Vertical scroll offset.
 * @param animated - Whether to animate the scroll.
 * @example safeScrollTo(scrollViewRef, 0, 100, false);
 */
const safeScrollTo = (animatedRef, x, y, animated) => {
  "worklet";

  const node = typeof animatedRef === "function" ? animatedRef() : animatedRef.value;
  if (!node) {
    return;
  }
  (0, _reactNativeReanimated.scrollTo)(animatedRef, x, y, animated);
};
exports.safeScrollTo = safeScrollTo;
//# sourceMappingURL=safeScrollTo.js.map