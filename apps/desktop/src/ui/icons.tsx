import type { ComponentChildren } from 'preact'

interface IconProps {
  readonly size?: number
  readonly class?: string
}

function Svg({
  size = 16,
  class: className,
  children,
}: IconProps & { children: ComponentChildren }) {
  return (
    <svg
      class={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export const SearchIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="7" cy="7" r="4.2" />
    <path d="M10.3 10.3 13.5 13.5" />
  </Svg>
)
export const GlobeIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="5.6" />
    <path d="M2.4 8h11.2M8 2.4c1.8 1.7 2.6 3.5 2.6 5.6S9.8 11.9 8 13.6C6.2 11.9 5.4 10.1 5.4 8S6.2 4.1 8 2.4Z" />
  </Svg>
)
export const FileIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 2h5l3 3v9H4z" />
    <path d="M9 2v3h3" />
  </Svg>
)
export const PencilIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.5 3.5 12.5 5.5 5.5 12.5 3 13l.5-2.5z" />
  </Svg>
)
export const TerminalIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <path d="m5 7 2 1.5L5 10M8.5 10H11" />
  </Svg>
)
export const ToolIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.5 3.2a3 3 0 0 0-3.7 3.7L2.8 9.9a1.3 1.3 0 0 0 1.8 1.8l3-3a3 3 0 0 0 3.7-3.7L8.8 6.5 7.5 5.2z" />
  </Svg>
)
export const BranchIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="4.5" cy="3.8" r="1.4" />
    <circle cx="4.5" cy="12.2" r="1.4" />
    <circle cx="11.5" cy="6.5" r="1.4" />
    <path d="M4.5 5.2v5.6M11.5 7.9c0 2-3 1.6-7 3" />
  </Svg>
)
export const PlusIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 3v10M3 8h10" />
  </Svg>
)
export const GearIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="2" />
    <path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" />
  </Svg>
)
export const ArrowUpIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 13V3.5M4 7.2 8 3.2l4 4" />
  </Svg>
)
export const StopIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4" y="4" width="8" height="8" rx="1.8" fill="currentColor" />
  </Svg>
)
export const ChevronIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 3.5 4.5 4.5L6 12.5" />
  </Svg>
)
export const CheckIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m3.2 8.5 3 3L12.8 4.8" />
  </Svg>
)
export const CrossIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m4 4 8 8M12 4l-8 8" />
  </Svg>
)
export const FolderIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.4 1.6h4.8A1.5 1.5 0 0 1 14 6.1v5.4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
  </Svg>
)
export const BookIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 3.5A1.5 1.5 0 0 1 4.5 2H13v10.5H4.5A1.5 1.5 0 0 0 3 14zM3 14a1.5 1.5 0 0 0 1.5 0M13 12.5V14H4.5" />
  </Svg>
)
export const BellIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3zM6.5 14a1.6 1.6 0 0 0 3 0" />
  </Svg>
)
export const LinkIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.8 9.2a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.8.8M9.2 6.8a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.8-.8" />
  </Svg>
)

const TOOL_ICONS: Readonly<Record<string, (p: IconProps) => preact.JSX.Element>> = {
  web_search: SearchIcon,
  web_read: GlobeIcon,
  read_file: FileIcon,
  write_file: FileIcon,
  edit_file: PencilIcon,
  run_command: TerminalIcon,
}

/** The icon for a tool by name; unknown tools get the wrench. */
export function iconForTool(name: string): (p: IconProps) => preact.JSX.Element {
  return TOOL_ICONS[name] ?? ToolIcon
}
