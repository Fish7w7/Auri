import { z } from 'zod'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const MAX_POSTER_BYTES = 20 * 1024 * 1024

export const retrospectiveRequestSchema = z.object({ year: z.number().int().min(2000).max(2999) })

export const retrospectivePosterSchema = retrospectiveRequestSchema.extend({
  image: z.instanceof(Uint8Array).refine(
    (bytes) => bytes.length <= MAX_POSTER_BYTES && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte),
    'O pôster precisa ser uma imagem PNG.'
  )
})
