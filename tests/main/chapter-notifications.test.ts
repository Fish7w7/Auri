import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

const created: FakeNotification[] = []
class FakeNotification extends EventEmitter {
  static isSupported() { return true }
  constructor(readonly options: { title: string; body: string }) { super(); created.push(this) }
  show() {}
}
vi.mock('electron', () => ({ Notification: FakeNotification }))

const { showNewChaptersNotification } = await import('@main/windows/chapter-notifications')
const work = (workId: string) => ({ workId, title: workId, newChapters: 2 })

describe('aviso de capítulos novos no Windows', () => {
  it('o clique na Central de notificações, depois de o aviso sair da tela, abre as obras do aviso', () => {
    const desktop = { openWork: vi.fn(), openChapterUpdates: vi.fn() }
    showNewChaptersNotification([work('a'), work('b'), work('c')], desktop as never)
    const notification = created.at(-1)!
    notification.emit('close')
    notification.emit('click')
    expect(desktop.openChapterUpdates).toHaveBeenCalledWith(['a', 'b', 'c'])
  })

  it('com uma obra, o clique abre os detalhes como ação do usuário', () => {
    const desktop = { openWork: vi.fn(), openChapterUpdates: vi.fn() }
    showNewChaptersNotification([work('x')], desktop as never)
    created.at(-1)!.emit('click')
    expect(desktop.openWork).toHaveBeenCalledWith('x', true)
    expect(desktop.openChapterUpdates).not.toHaveBeenCalled()
  })
})
