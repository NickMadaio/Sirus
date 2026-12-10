import type { ElementInfo } from './element-info.js'

/** An element description for tests: a plain `div` unless told otherwise. */
export function elementInfo(over: Partial<ElementInfo> = {}): ElementInfo {
  return {
    tag: 'div',
    type: '',
    role: '',
    autocomplete: '',
    disabled: false,
    inForm: false,
    dataMethod: '',
    href: null,
    linkUrl: null,
    editable: false,
    name: '',
    id: '',
    ariaLabel: '',
    label: '',
    form: null,
    searchField: false,
    searchForm: false,
    ...over,
  }
}
