import { bridge } from '../ui/bridge.js'
import { FolderIcon } from '../ui/icons.js'
import { folderLabel } from './project-paths.js'

/** A quiet chip in the chat header: the folder this chat works in. Click shows it in Finder. */
export function FolderChip({ folder }: { readonly folder: string }) {
  const reveal = bridge().revealFolder
  const content = (
    <>
      <FolderIcon size={12} />
      <span class="folder-chip-text">{folderLabel(folder)}</span>
    </>
  )
  if (reveal === undefined) {
    return (
      <span class="folder-chip" title={folder}>
        {content}
      </span>
    )
  }
  return (
    <button
      type="button"
      class="folder-chip folder-chip-link"
      title={folder}
      aria-label={`Show ${folder} in Finder`}
      onClick={() => {
        void reveal(folder).catch(() => undefined)
      }}
    >
      {content}
    </button>
  )
}
