import type { StarterModel } from '@sirus/app-api'

const KIND_LABEL: Readonly<Record<StarterModel['kind'], string>> = {
  chat: 'Chat',
  coder: 'Code',
  vision: 'Images',
}

/** What the model is good for, in a word. */
export function kindLabel(model: Pick<StarterModel, 'kind'>): string {
  return KIND_LABEL[model.kind]
}

/** How it sits on this machine, as the row says it. */
export function fitText(model: Pick<StarterModel, 'fit'>): string {
  return model.fit === 'comfortable' ? 'Runs comfortably here' : 'A tight fit here'
}

/** The download size as the row and the button say it. */
export function sizeText(model: Pick<StarterModel, 'approxGb'>): string {
  return `~${model.approxGb.toFixed(1)} GB`
}

/** The installed tag as the row says it: plain, or naming the other build that is there. */
export function installedText(model: Pick<StarterModel, 'installedAs'>): string {
  return model.installedAs === undefined ? 'Installed' : `Installed as ${model.installedAs}`
}
