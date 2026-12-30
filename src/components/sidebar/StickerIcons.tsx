import type { ReactNode } from 'react'

/** Line icons for a sticker row's buttons, drawn like its padlock. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

/** An open eye, struck through when the sticker is hidden. */
export function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <Icon>
      <path d="M1.5 8 C3 5 5.3 3.5 8 3.5 S13 5 14.5 8 C13 11 10.7 12.5 8 12.5 S3 11 1.5 8 Z" />
      <circle cx="8" cy="8" r="2" />
      {hidden && <path d="M2.5 13.5 L13.5 2.5" />}
    </Icon>
  )
}

/** A painter's palette. */
export function ColorIcon() {
  return (
    <Icon>
      <path d="M8 1.8 a6.2 6.2 0 1 0 0 12.4 c1.2 0 1.6 -.8 1.3 -1.6 c-.4 -1.1 .2 -2 1.4 -2 h1.6 c1.2 0 1.9 -.9 1.9 -2.2 C14.2 4.6 11.4 1.8 8 1.8 Z" />
      <g fill="currentColor" stroke="none">
        <circle cx="4.8" cy="7.2" r="1.1" />
        <circle cx="7.3" cy="4.8" r="1.1" />
        <circle cx="10.6" cy="5.7" r="1.1" />
      </g>
    </Icon>
  )
}

/** Three sliders. */
export function SettingsIcon() {
  return (
    <Icon>
      <path d="M2 4 h6 M12 4 h2 M2 8 h2 M8 8 h6 M2 12 h7 M13 12 h1" />
      <circle cx="10" cy="4" r="1.6" />
      <circle cx="6" cy="8" r="1.6" />
      <circle cx="11" cy="12" r="1.6" />
    </Icon>
  )
}
