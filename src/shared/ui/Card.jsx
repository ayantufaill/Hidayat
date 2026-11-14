import { forwardRef } from 'react'
import { cn } from './utils'

/**
 * Card container with optional interactive hover effects and status variant.
 * @param {object} props
 * @param {boolean} [props.interactive] - Enables hover elevation and focus ring
 * @param {string} [props.variant] - Left border color for status indication
 * @param {string} [props.className] - Additional CSS classes
 * @example
 * <Card interactive><CardHeader>Title</CardHeader><CardContent>Body</CardContent></Card>
 */
export const Card = forwardRef(({ interactive, variant, className, children, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] text-neutral-900 dark:text-neutral-100 rounded-2xl shadow-xs transition-colors duration-200',
      interactive && 'cursor-pointer hover:border-neutral-300 dark:hover:border-[#2a4436] dark:hover:bg-[#14221b] focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none',
      variant && `border-l-4 border-l-${variant}`,
      className
    )}
    tabIndex={interactive ? 0 : undefined}
    {...props}
  >
    {children}
  </div>
))
Card.displayName = 'Card'

export const CardHeader = forwardRef(({ className, children, ...props }, ref) => (
  <div ref={ref} className={cn('px-6 pt-6 pb-2', className)} {...props}>{children}</div>
))
CardHeader.displayName = 'CardHeader'

export const CardContent = forwardRef(({ className, children, ...props }, ref) => (
  <div ref={ref} className={cn('px-6 py-4', className)} {...props}>{children}</div>
))
CardContent.displayName = 'CardContent'

export const CardFooter = forwardRef(({ className, children, ...props }, ref) => (
  <div ref={ref} className={cn('px-6 pb-6 pt-3 border-t border-neutral-100 dark:border-[#1a2e23]', className)} {...props}>{children}</div>
))
CardFooter.displayName = 'CardFooter'
