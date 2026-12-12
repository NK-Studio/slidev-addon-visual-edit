import type { DeckOptions } from '../server/api.ts'
import { createApi } from '../server/api.ts'
import { createNotifier } from '../server/notify.ts'

export default function setup(options: DeckOptions) {
  return [{
    name: 'slidev-addon-visual-edit',
    apply: 'serve',
    configureServer(server: any) {
      server.middlewares.use(createApi(options, createNotifier(server.watcher)))
    },
  }]
}
