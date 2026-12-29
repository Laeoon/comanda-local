interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * Isotipo PLAY · CAFÉ: aro circular limpio (sin fondo cuadrado) que usa
 * `var(--brand-ring)` (#111113 en modo claro, #FFFFFF en modo oscuro) y
 * triángulo play redondeado en Coral-Red #E63946.
 */
export function BrandLogo({ size = 28, className }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ display: 'block', flexShrink: 0 }}
    >
      <circle
        cx="50"
        cy="50"
        r="39"
        stroke="var(--brand-ring, currentColor)"
        strokeWidth="12"
      />
      <path
        d="M42.5 31.8C42.5 28.6 46.1 26.6 48.8 28.3L71.2 42.5C73.7 44.1 73.7 47.9 71.2 49.5L48.8 63.7C46.1 65.4 42.5 63.4 42.5 60.2V31.8Z"
        fill="var(--brand-coral, #E63946)"
        transform="translate(-2, 4)"
      />
    </svg>
  );
}
