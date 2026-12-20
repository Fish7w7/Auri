import type { ChapterSite } from './chapter-site'

/**
 * Somente reconhece os endereços. O robots.txt e o llms.txt do site declaram que aplicativos e
 * extensões de terceiros não são autorizados, e as páginas respondem com um desafio do Cloudflare.
 * Por isso não há `listChapters` e o Auri não envia nenhuma consulta para este domínio.
 */
export const lycanToons: ChapterSite = {
  name: 'LycanToons',
  hosts: ['lycantoons.com', 'www.lycantoons.com'],
  readsPages: false,
  seriesUrl(url) {
    const [section, slug] = url.pathname.split('/').filter(Boolean)
    return section === 'series' && slug ? `https://lycantoons.com/series/${slug}` : null
  }
}
