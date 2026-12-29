import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { selectIntroWorks, StartupIntroStore } from '@main/app/startup-intro'
import type { Work } from '@shared/types/domain'

let root: string
let day: Date
const work = (id: string, patch: Partial<Work> = {}): Work => ({
  id, userStatus: 'reading', lastReadAt: '2026-12-20T10:00:00.000Z', hiddenFromHome: false, deletedAt: null,
  cover: { type: 'remote', sourceUrl: 'https://site.test/a.webp', customPath: null, updatedAt: null }, ...patch
} as Work)
const cover = (id: string) => writeFileSync(join(root, 'cache', 'covers', `${id}.webp`), id)
const store = () => new StartupIntroStore(root, () => day)
const many = (total: number) => Array.from({ length: total }, (_, index) => {
  cover(`obra-${index}`)
  return work(`obra-${index}`, { lastReadAt: `2026-12-${String(28 - index).padStart(2, '0')}T10:00:00.000Z` })
})

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'auri-intro-'))
  mkdirSync(join(root, 'data')); mkdirSync(join(root, 'cache', 'covers'), { recursive: true })
  day = new Date(2026, 11, 29, 9)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('capas da abertura', () => {
  it('é completa só na primeira abertura do dia', async () => {
    store().remember(many(8))
    const morning = store()
    expect(morning.kind()).toBe('full')
    expect(await morning.loadCovers()).toHaveLength(8)
    expect(store().kind()).toBe('short')
    day = new Date(2026, 11, 30, 0, 5)
    expect(store().kind()).toBe('full')
  })

  it('entrega no máximo 14 capas, da leitura mais recente para a mais antiga', async () => {
    store().remember(many(20))
    const covers = await store().loadCovers()
    expect(covers).toHaveLength(14)
    expect(covers[0]).toBe(`data:image/webp;base64,${Buffer.from('obra-0').toString('base64')}`)
  })

  it('usa a curta sem capas suficientes, inclusive quando o cache foi limpo depois', async () => {
    expect(store().kind()).toBe('short')
    store().remember(many(5))
    expect(store().kind()).toBe('short')
    store().remember(many(8))
    for (let index = 0; index < 4; index += 1) rmSync(join(root, 'cache', 'covers', `obra-${index}.webp`))
    expect(store().kind()).toBe('short')
    expect(await store().loadCovers()).toHaveLength(4)
    expect(JSON.parse(readFileSync(join(root, 'data', 'startup-intro.json'), 'utf8')).lastFullDay).toBeNull()
  })

  it('ignora arquivo inválido e identificadores que sairiam da pasta de capas', async () => {
    const path = join(root, 'data', 'startup-intro.json')
    writeFileSync(path, '{quebrado')
    expect(store().kind()).toBe('short')
    writeFileSync(join(root, 'segredo.webp'), 'segredo')
    writeFileSync(path, JSON.stringify({ workIds: ['../../segredo', 7, null] }))
    expect(await store().loadCovers()).toEqual([])
  })

  it('não falha quando a pasta não pode ser escrita e não grava títulos', () => {
    store().remember(many(6))
    expect(readFileSync(join(root, 'data', 'startup-intro.json'), 'utf8')).not.toContain('title')
    rmSync(join(root, 'data'), { recursive: true })
    expect(() => store().remember(many(7))).not.toThrow()
    expect(existsSync(join(root, 'data'))).toBe(false)
  })

  it('prioriza leituras e deixa de fora ocultas, abandonadas, apagadas e sem capa remota', () => {
    expect(selectIntroWorks([
      work('esperando', { userStatus: 'waiting', lastReadAt: '2026-12-28T10:00:00.000Z' }),
      work('antiga', { lastReadAt: null }), work('recente'),
      work('oculta', { hiddenFromHome: true }), work('abandonada', { userStatus: 'dropped' }),
      work('apagada', { deletedAt: '2026-12-01T00:00:00.000Z' }),
      work('sem-capa', { cover: { type: 'none', sourceUrl: null, customPath: null, updatedAt: null } })
    ])).toEqual(['recente', 'antiga', 'esperando'])
  })
})
