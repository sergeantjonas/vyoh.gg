import { m, useReducedMotion } from 'motion/react';
// Small enough for Vite to write it into the first script, which it should not.
import shapeSmall from '@/assets/orb-shape-128.avif?no-inline';
import shapeLarge from '@/assets/orb-shape-480.avif';
import { cn } from '@/lib/utils';

interface OrbGlyphProps {
  className?: string;
  /**
   * For an orb wider than 64px. The outline of every page is 2 kB, this one 16.
   * What shows when a page or a part breaks keeps the small one, because the
   * navigation has loaded it.
   */
  large?: boolean;
}

export function OrbGlyph({ className, large = false }: OrbGlyphProps) {
  const reducedMotion = useReducedMotion();
  const shape = `url(${large ? shapeLarge : shapeSmall})`;

  return (
    <span
      className={cn('relative inline-block aspect-square align-middle', className)}
      aria-hidden="true"
    >
      <m.span
        // Aura derives from --theme-color so the orb's halo tints with
        // the per-route theme. The picture of the orb can't be recolored
        // without flattening its 3D shading, so the halo is where the
        // brand mark expresses the theme.
        className="absolute inset-[-25%] rounded-full bg-[radial-gradient(circle,oklch(from_var(--theme-color)_l_c_h_/_0.55)_0%,oklch(from_var(--theme-color)_l_c_h_/_0.2)_45%,oklch(from_var(--theme-color)_l_c_h_/_0)_70%)] blur-md mix-blend-screen"
        {...(!reducedMotion
          ? {
              animate: { opacity: [0.55, 0.9, 0.55] },
              transition: {
                duration: 4.6,
                repeat: Number.POSITIVE_INFINITY,
                ease: 'easeInOut',
              },
            }
          : {})}
      />
      {/* Orb silhouette: a picture with only the outline is used as a CSS
          mask so the fill becomes var(--theme-color). That drops the orb's
          3D shading, but at navbar size that detail wasn't readable anyway,
          and the theme statement is much stronger this way.              */}
      <span
        aria-hidden="true"
        className="relative block size-full bg-[var(--theme-color)] transition-colors duration-300"
        style={{
          maskImage: shape,
          WebkitMaskImage: shape,
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          maskSize: 'contain',
          WebkitMaskSize: 'contain',
          maskPosition: 'center',
          WebkitMaskPosition: 'center',
          // The picture is black, so by luminance nothing would show.
          maskMode: 'alpha',
        }}
      />
    </span>
  );
}
