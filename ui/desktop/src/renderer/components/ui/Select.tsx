import React from 'react';

type Props = React.SelectHTMLAttributes<HTMLSelectElement> & {
  ref?: React.Ref<HTMLSelectElement>;
  /** `compact` is the small select of the preview toolbar. */
  variant?: 'default' | 'compact';
};

/**
 * S25-J: the one select. A native <select> (keyboard, screen readers and the OS picker for free) with the app's
 * look; raw <select> elsewhere is a lint error (custom/no-raw-select).
 */
export function Select({ className, variant = 'default', ref, ...rest }: Props) {
  const base = variant === 'compact' ? 'pv-select' : 'qv-select';
  const classes = className ? (className.split(/\s+/).includes(base) ? className : `${base} ${className}`) : base;
  return <select ref={ref} className={classes} {...rest} />;
}
