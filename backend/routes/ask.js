import express from 'express';
import { requireUser } from '../middleware/auth.js';
import { HttpError, wrap } from '../middleware/errors.js';
import { aiEnabled, embedQuery, generateAnswer } from '../services/ai.js';
import { hybridSearch } from '../services/search.js';

export default function askRoutes(limits) {
    const router = express.Router();
    router.post('/', requireUser, limits.ask, wrap(async (req, res) => {
        if (!aiEnabled()) throw new HttpError(503, 'Document search is not available on this server');
        const question = typeof req.body.question === 'string' ? req.body.question.trim() : '';
        if (question.length < 3 || question.length > 500) throw new HttpError(400, 'Ask a question of 3 to 500 characters');

        try {
            const passages = await hybridSearch({ userId: req.userId, question, embedding: await embedQuery(question) });
            if (passages.length === 0) return res.json({ found: false, reason: 'empty', answer: '', sources: [] });
            const result = await generateAnswer(question, passages);
            res.json({
                found: result.found,
                answer: result.answer,
                sources: result.sources.map((n) => {
                    const p = passages[n - 1];
                    return { number: n, linkId: p.unique_id, title: p.title, page: p.page, excerpt: p.content.slice(0, 300) };
                }),
            });
        } catch (error) {
            console.error('Question failed:', error.message);
            throw new HttpError(502, 'The AI service did not answer. Please try again in a moment.');
        }
    }));
    return router;
}
