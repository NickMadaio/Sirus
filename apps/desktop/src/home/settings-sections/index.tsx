import type { PageId } from '../settings-pages.js'
import { AccessSection } from './access.js'
import { AboutSection } from './about.js'
import { BrainSection } from './brain.js'
import { ComputerSection } from './computer.js'
import { FoldersSection } from './folders.js'
import { ModelsSection } from './models.js'
import { NotificationsSection } from './notifications.js'
import { PermissionsSection } from './permissions.js'
import { QuitSection } from './quit.js'
import { SearchSection } from './search.js'
import { SkillsSection } from './skills.js'
import { SetupSection } from './setup.js'
import { ShortcutSection } from './shortcut.js'
import type { SectionProps } from './types.js'

/** The body of one settings page. */
export function SectionFor({ page, ...props }: SectionProps & { readonly page: PageId }) {
  switch (page) {
    case 'shortcut':
      return <ShortcutSection {...props} />
    case 'models':
      return <ModelsSection {...props} />
    case 'quit':
      return <QuitSection {...props} />
    case 'folders':
      return <FoldersSection {...props} />
    case 'brain':
      return <BrainSection {...props} />
    case 'skills':
      return <SkillsSection {...props} />
    case 'permissions':
      return <PermissionsSection {...props} />
    case 'computer':
      return <ComputerSection {...props} />
    case 'access':
      return <AccessSection {...props} />
    case 'search':
      return <SearchSection {...props} />
    case 'notifications':
      return <NotificationsSection {...props} />
    case 'setup':
      return <SetupSection {...props} />
    case 'about':
      return <AboutSection />
  }
}
