import React from "react";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";

type BrandGlobeProps = {
  size?: number;
};

/**
 * Brand globe for the language step: an indigo AfuChat planet with a gloss
 * highlight, latitude/longitude curves and an orbiting ring. No plate or
 * background — the artwork floats on whatever surface it sits on.
 */
export default function BrandGlobe({ size = 64 }: BrandGlobeProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Planet">
      <Defs>
        <RadialGradient id="afuGlobeSphere" cx="30%" cy="24%" r="86%">
          <Stop offset="0%" stopColor="#8B84F4" />
          <Stop offset="42%" stopColor="#4C46C0" />
          <Stop offset="100%" stopColor="#1D1A5E" />
        </RadialGradient>
        <RadialGradient id="afuGlobeHalo" cx="50%" cy="50%" r="50%">
          <Stop offset="55%" stopColor="#5B54D6" stopOpacity="0.24" />
          <Stop offset="100%" stopColor="#5B54D6" stopOpacity="0" />
        </RadialGradient>
        <SvgLinearGradient id="afuGlobeRing" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#CFCAFF" stopOpacity="0.95" />
          <Stop offset="50%" stopColor="#8F87F2" stopOpacity="0.55" />
          <Stop offset="100%" stopColor="#CFCAFF" stopOpacity="0.2" />
        </SvgLinearGradient>
        <SvgLinearGradient id="afuGlobeLand" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#E6E2FF" stopOpacity="0.95" />
          <Stop offset="100%" stopColor="#A9A2FF" stopOpacity="0.78" />
        </SvgLinearGradient>
        <ClipPath id="afuGlobeClip">
          <Circle cx="32" cy="32" r="20" />
        </ClipPath>
      </Defs>

      {/* Soft brand halo, keeps the mark from looking flat on cream surfaces */}
      <Circle cx="32" cy="32" r="31" fill="url(#afuGlobeHalo)" />

      {/* Orbit ring behind the planet */}
      <Ellipse
        cx="32"
        cy="32"
        rx="27"
        ry="9.5"
        fill="none"
        stroke="url(#afuGlobeRing)"
        strokeWidth="1.5"
        transform="rotate(-18 32 32)"
      />
      <Circle cx="32" cy="32" r="20.6" fill="none" stroke="#8F87F2" strokeOpacity="0.22" strokeWidth="2.4" />
      <Circle cx="32" cy="32" r="20" fill="url(#afuGlobeSphere)" />

      <G clipPath="url(#afuGlobeClip)">
        {/* Continents */}
        <Path
          d="M14 24.5c3-2.4 5-4.3 7.7-4.4l2.6 2.6-2 2.7-3.5.7-2.1 3.1-3.6-.4-1.7-2.7zm12.6-7.6 3.9-2.6 4.6 1.5 1.3 3.4-3.2 1.5-3.2-1-3.4.8zm6.2 12.6 4.4-1.1 3.6 2-.8 3.5-2.7 1.6-2.3 4.9-3.3-.8-1.1-3.9-3.3-2 1.4-3.1zm-15.8 5.2 3.9-.8 3 2.8-1.2 4-3.5 1.5-2.7-2.8z"
          fill="url(#afuGlobeLand)"
        />
        {/* Latitude and longitude curves */}
        <Ellipse cx="32" cy="32" rx="9" ry="20" fill="none" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.9" />
        <Ellipse cx="32" cy="32" rx="16" ry="20" fill="none" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="0.9" />
        <Ellipse cx="32" cy="32" rx="20" ry="7" fill="none" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="0.9" />
        <Ellipse cx="32" cy="32" rx="20" ry="14" fill="none" stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="0.9" />
        {/* Top light sweep */}
        <Ellipse cx="25" cy="21" rx="12" ry="7" fill="#FFFFFF" opacity="0.18" transform="rotate(-28 25 21)" />
      </G>

      {/* Rim light + specular gloss */}
      <Circle cx="32" cy="32" r="20" fill="none" stroke="#D7D3FF" strokeOpacity="0.65" strokeWidth="0.9" />
      <Ellipse cx="24.5" cy="20.5" rx="7" ry="3.6" fill="#FFFFFF" opacity="0.4" transform="rotate(-30 24.5 20.5)" />
      <Ellipse cx="43" cy="40" rx="5" ry="2.4" fill="#C9C4FF" opacity="0.22" transform="rotate(-30 43 40)" />

      {/* Orbiting accent + sparkles */}
      <Circle cx="52" cy="21" r="2.1" fill="#CFCAFF" />
      <Circle cx="52" cy="21" r="4.2" fill="#CFCAFF" opacity="0.22" />
      <Path d="M13 44.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="#A9A2FF" opacity="0.85" />
    </Svg>
  );
}
