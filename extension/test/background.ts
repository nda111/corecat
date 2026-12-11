import { answerFamily } from '../src/family'
answerFamily({ app: 'tabcat', caps: ['open'], local: true, more: () => ({ test: true }), asked: async (type, m) => ({ ok: true, type, opened: m.url }) })
