import { cn } from 'cn'
import type { ComponentProps, ReactNode } from 'react'

/** A radio button with its label: the ring takes the theme's colour and the dot pops in */
export function Radio({ children, className, disabled, ...props }: Omit<ComponentProps<'input'>, 'type'> & { children: ReactNode }) {
  return (
    <label className={cn('group flex items-center gap-2 transition-opacity duration-200', disabled ? 'opacity-45' : 'cursor-pointer', className)}>
      <input
        type="radio" disabled={disabled} {...props}
        className="border-input bg-card group-hover:enabled:border-primary/60 checked:border-primary! checked:bg-primary before:bg-primary-foreground focus-visible:ring-ring/40 grid size-4 shrink-0 cursor-[inherit] appearance-none place-items-center rounded-full border transition-[background-color,border-color,box-shadow] duration-200 outline-none before:size-1.5 before:scale-0 before:rounded-full before:transition-transform before:duration-200 before:ease-[cubic-bezier(.34,1.56,.64,1)] checked:before:scale-100 focus-visible:ring-3"
      />
      {children}
    </label>
  )
}
