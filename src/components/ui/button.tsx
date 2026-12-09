import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Slot } from "radix-ui";

/**
 * Tastaturfokus gefüllter Knöpfe: Der Rand im Fokus (`border-ring`) hätte die Farbe der Fläche, sichtbar bliebe nur der
 * halbdurchsichtige Saum (≈ 2,4 : 1, WCAG 1.4.11 verlangt 3 : 1). Sie zeigen deshalb wie alles ohne eigenen Saum (globals.css)
 * einen deckenden 2-px-Rahmen in der Markenfarbe mit 2 px Abstand – er liegt auf der Fläche um den Knopf (nachgerechnet in
 * tests/unit/theme-contrast.test.ts).
 */
const FILLED_FOCUS =
  "focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring";

// Beim Drücken federt der Knopf leicht ein (97 %) – nur ohne „Bewegung reduzieren“ (`motion-safe:`); die Farbe wechselt immer.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,scale] duration-150 ease-out outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 motion-safe:active:not-aria-[haspopup]:scale-[0.97] dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: `bg-primary font-semibold text-primary-foreground shadow-sm hover:bg-primary/85 ${FILLED_FOCUS}`,
        // Grün (z. B. „Neues Mitglied“ auf dem Dashboard). Beim Darüberfahren dunkler bzw. im Dunkeln heller statt
        // durchscheinend – so bleibt die Schrift auch dann über 4,5:1.
        success: `bg-success font-semibold text-success-foreground shadow-sm hover:bg-[color-mix(in_oklch,var(--success),var(--foreground)_12%)] ${FILLED_FOCUS}`,
        outline:
          "border-border bg-card shadow-xs hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive: `bg-destructive/10 text-destructive hover:bg-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 ${FILLED_FOCUS}`,
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-9 gap-2 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-7 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-[min(var(--radius-md),12px)] px-3 text-sm in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4 text-base has-data-[icon=inline-end]:pr-3.5 has-data-[icon=inline-start]:pl-3.5",
        icon: "size-9",
        "icon-xs":
          "size-7 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-8 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-10",
      },
    },
    // Kleine Knöpfe bekommen am Handy (grober Zeiger) eine unsichtbar größere Tippfläche von etwa 40 px – sichtbar bleibt
    // alles gleich. Wie bei Checkbox und Radio über ein `::after`.
    compoundVariants: [
      // Knöpfe ohne Rahmen MIT Aufschrift (seit 09.12.2026): eine leichte graue Fläche schon in Ruhe – vorher sahen sie aus wie
      // Text und waren nur beim Darüberfahren als Knopf zu erkennen, am Handy nie (Design-Durchsicht vom 11.11.2026). Reine
      // Symbolknöpfe bleiben ohne Fläche; wo der Knopf schon auf einer Fläche steht, hebt `bg-transparent` das auf.
      {
        variant: "ghost",
        size: ["default", "xs", "sm", "lg"],
        className: "bg-muted/70 dark:bg-muted/40",
      },
      {
        size: ["sm", "icon-sm"],
        className:
          "pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-1",
      },
      {
        size: ["xs", "icon-xs"],
        className:
          "pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
